"""Small, reusable reader for ECMWF open data (IFS 0.25 degree) on public mirrors.

It reads a forecast step's JSON-lines .index file, downloads only the GRIB
messages it needs with HTTP Range requests, and decodes them with eccodes.
No API key or account is needed. ECMWF open data is CC-BY-4.0: anything built
from it must credit ECMWF and say the data was modified.

Only the standard library is needed to pick runs and read index files. Decoding
needs `eccodes` and `numpy` (installed in the GitHub Action, not in the site).
This module has no White Christmas logic so another tool can reuse it.
"""
from __future__ import annotations

import datetime as dt
import json
import os
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor

# Cloud mirrors first: ECMWF asks heavy users to prefer them over its own server.
MIRRORS = (
    ("aws", "https://ecmwf-forecasts.s3.eu-central-1.amazonaws.com"),
    ("google", "https://storage.googleapis.com/ecmwf-open-data"),
    ("ecmwf", "https://data.ecmwf.int/forecasts"),
)


def preferred_mirrors():
    """Mirror order, optionally overridden with ECMWF_MIRRORS=google,aws,ecmwf."""
    order = [x.strip() for x in os.environ.get("ECMWF_MIRRORS", "").split(",") if x.strip()]
    if not order:
        return MIRRORS
    by_name = dict(MIRRORS)
    return tuple((name, by_name[name]) for name in order if name in by_name) or MIRRORS


USER_AGENT = "national-white-christmas-ecmwf-reader/1.0 (+https://github.com/izworskic/national-white-christmas)"
ENS_MAX_STEP_HOURS = 360  # 00z and 12z ENS runs reach 15 days.
ATTRIBUTION = (
    "Contains modified ECMWF open data (IFS ensemble forecast). "
    "© European Centre for Medium-Range Weather Forecasts (ECMWF), {year}. Licensed under CC BY 4.0."
)
LICENSE_URL = "https://creativecommons.org/licenses/by/4.0/"


class NotPublished(Exception):
    """The requested run/step is not on any mirror yet."""


def ens_step_is_published(step_hours: int) -> bool:
    """ENS open data: 3-hourly to 144 h, then 6-hourly to 360 h."""
    if step_hours < 0 or step_hours > ENS_MAX_STEP_HOURS:
        return False
    return step_hours % 3 == 0 if step_hours <= 144 else step_hours % 6 == 0


def recent_long_runs(now: dt.datetime, count: int = 4) -> list[dt.datetime]:
    """Newest first: the latest 00z/12z run times at or before `now` (UTC)."""
    now = now.astimezone(dt.timezone.utc)
    run = now.replace(minute=0, second=0, microsecond=0, hour=0 if now.hour < 12 else 12)
    return [run - dt.timedelta(hours=12 * i) for i in range(count)]


def step_hours_between(run: dt.datetime, valid: dt.datetime) -> int | None:
    seconds = (valid - run).total_seconds()
    if seconds < 0 or seconds % 3600:
        return None
    return int(seconds // 3600)


def ens_path(run: dt.datetime, step_hours: int, ext: str) -> str:
    day = run.strftime("%Y%m%d")
    hh = run.strftime("%H")
    return f"{day}/{hh}z/ifs/0p25/enfo/{day}{hh}0000-{step_hours}h-enfo-ef.{ext}"


def _get(url: str, headers: dict | None = None, timeout: int = 60, attempts: int = 4) -> bytes:
    last = None
    for attempt in range(attempts):
        request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, **(headers or {})})
        try:
            with urllib.request.urlopen(request, timeout=timeout) as response:
                return response.read()
        except urllib.error.HTTPError as err:
            if err.code in (403, 404):
                raise
            last = err  # 429/5xx (for example S3 "SlowDown"): back off and retry
        except (urllib.error.URLError, TimeoutError, ConnectionError) as err:
            last = err
        time.sleep(2 * (attempt + 1))
    raise last if last else RuntimeError("download failed: " + url)


def parse_index(text: str) -> list[dict]:
    rows = []
    for line in text.splitlines():
        line = line.strip()
        if not line:
            continue
        row = json.loads(line)
        if "_offset" in row and "_length" in row:
            rows.append(row)
    return rows


def fetch_ens_index(run: dt.datetime, step_hours: int, mirrors=None) -> tuple[str, str, list[dict]]:
    """Return (mirror name, grib URL, index rows) from the first mirror that has the step."""
    mirrors = mirrors or preferred_mirrors()
    missing = 0
    errors = []
    for name, base in mirrors:
        url = f"{base}/{ens_path(run, step_hours, 'index')}"
        try:
            rows = parse_index(_get(url).decode("utf-8"))
        except urllib.error.HTTPError as err:
            if err.code in (403, 404):
                missing += 1
            errors.append(f"{name}: HTTP {err.code}")
            continue
        except Exception as err:  # network trouble on one mirror: try the next one
            errors.append(f"{name}: {err}")
            continue
        if rows:
            return name, f"{base}/{ens_path(run, step_hours, 'grib2')}", rows
    if missing == len(mirrors):
        raise NotPublished(f"{run:%Y-%m-%d %H}z +{step_hours}h is not published yet")
    raise RuntimeError("; ".join(errors) or "no mirror returned an index")


def select(rows: list[dict], param: str, numbers=None, ens_type: str = "pf") -> list[dict]:
    wanted = None if numbers is None else {str(n) for n in numbers}
    picked = [
        r for r in rows
        if r.get("param") == param and r.get("type") == ens_type and r.get("levtype", "sfc") == "sfc"
        and (wanted is None or str(r.get("number")) in wanted)
    ]
    return sorted(picked, key=lambda r: int(r.get("number") or 0))


def fetch_ens_messages(run: dt.datetime, step_hours: int, wanted, mirrors=None):
    """Download the GRIB messages for `wanted` [(param, member numbers)] from the first mirror that works.

    Returns (mirror name, {param: [message bytes in member order]}). Raises NotPublished when
    no mirror has the step yet; tries the next mirror when one is throttled or incomplete.
    """
    mirrors = mirrors or preferred_mirrors()
    missing = 0
    errors = []
    for name, base in mirrors:
        try:
            mirror, grib_url, rows = fetch_ens_index(run, step_hours, mirrors=((name, base),))
            picked = {}
            for param, numbers in wanted:
                found = select(rows, param, numbers)
                if numbers is not None and len(found) != len(list(numbers)):
                    raise RuntimeError(f"{param}: {len(found)} of {len(list(numbers))} members in the index")
                picked[param] = found
            flat = [row for param, _ in wanted for row in picked[param]]
            messages = download_messages(grib_url, flat)
        except NotPublished:
            missing += 1
            continue
        except Exception as err:  # throttled, cut off or incomplete: try the next mirror
            errors.append(f"{name}: {err}")
            continue
        out, i = {}, 0
        for param, _ in wanted:
            out[param] = messages[i:i + len(picked[param])]
            i += len(picked[param])
        return mirror, out
    if missing == len(mirrors):
        raise NotPublished(f"{run:%Y-%m-%d %H}z +{step_hours}h is not published yet")
    raise RuntimeError("; ".join(errors) or "no mirror returned the fields")


def download_messages(grib_url: str, rows: list[dict], workers: int = 6) -> list[bytes]:
    def one(row):
        start = int(row["_offset"])
        end = start + int(row["_length"]) - 1
        data = _get(grib_url, headers={"Range": f"bytes={start}-{end}"})
        if len(data) != int(row["_length"]) or not data.startswith(b"GRIB"):
            raise RuntimeError(f"bad GRIB range for {row.get('param')} member {row.get('number')}")
        return data

    with ThreadPoolExecutor(max_workers=workers) as pool:
        return list(pool.map(one, rows))


def decode(message: bytes):
    """Decode one GRIB message to (values[Nj, Ni] as float32, lats[Nj], lons[Ni])."""
    import eccodes  # noqa: PLC0415 - optional dependency, only needed in the Action
    import numpy as np  # noqa: PLC0415

    handle = eccodes.codes_new_from_message(message)
    try:
        ni = eccodes.codes_get(handle, "Ni")
        nj = eccodes.codes_get(handle, "Nj")
        lat0 = eccodes.codes_get(handle, "latitudeOfFirstGridPointInDegrees")
        lon0 = eccodes.codes_get(handle, "longitudeOfFirstGridPointInDegrees")
        di = eccodes.codes_get(handle, "iDirectionIncrementInDegrees")
        dj = eccodes.codes_get(handle, "jDirectionIncrementInDegrees")
        j_up = eccodes.codes_get(handle, "jScansPositively")
        if eccodes.codes_get(handle, "bitmapPresent"):
            raise RuntimeError("bitmapped fields are not supported")
        values = eccodes.codes_get_values(handle).astype("float32").reshape(nj, ni)
    finally:
        eccodes.codes_release(handle)
    lats = lat0 + (1 if j_up else -1) * dj * np.arange(nj)
    lons = ((lon0 + di * np.arange(ni) + 180.0) % 360.0) - 180.0
    return values, lats, lons


def box_indices(lats, lons, south: float, north: float, west: float, east: float):
    """Row indices north to south and column indices west to east inside a box."""
    import numpy as np  # noqa: PLC0415

    eps = 1e-6
    rows = np.where((lats >= south - eps) & (lats <= north + eps))[0]
    rows = rows[np.argsort(-lats[rows])]
    cols = np.where((lons >= west - eps) & (lons <= east + eps))[0]
    cols = cols[np.argsort(lons[cols])]
    return rows, cols
