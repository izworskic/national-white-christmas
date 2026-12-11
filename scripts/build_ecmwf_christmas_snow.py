#!/usr/bin/env python3
"""Build the ECMWF ensemble snow-on-the-ground grid for Christmas morning.

For each 0.25 degree land point in the lower 48 and Alaska it counts how many of
the 50 ECMWF ensemble members show at least 1 inch of snow on the ground at
12 UTC on December 25 (7 a.m. Eastern), and keeps the 10th, 50th and 90th
percentile snow depth in inches.

Snow depth = snow water equivalent (sd, m) * 1000 / snow density (rsn, kg/m3).

The newest 00z/12z run that reaches Christmas is used. ENS reaches 15 days
(360 h), so the first usable run is 12z on December 10. Before that, after
Christmas, or when no run is published yet, the script writes nothing and
exits 0 with a status line, so the scheduled Action stays green.

Usage: build_ecmwf_christmas_snow.py OUTPUT.json.gz [--now ISO8601]
"""
from __future__ import annotations

import argparse
import datetime as dt
import gzip
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import ecmwf_open_data as eod  # noqa: E402

SCHEMA = "wc-ecmwf-ens-christmas-snow/1"
THRESHOLD_INCHES = 1.0
MEMBERS = tuple(range(1, 51))
# Row-major, north to south, west to east. Ocean and big-lake points are null.
BOXES = (
    {"name": "conus", "south": 24.5, "north": 50.0, "west": -125.0, "east": -66.75},
    {"name": "alaska", "south": 54.5, "north": 71.5, "west": -170.0, "east": -129.5},
)
# 91 printable ASCII characters without '"' or '\\': index 0..89 are values,
# the last one marks "no value" (ocean). Depths above 89 inches are stored as 89.
ALPHABET = "".join(chr(c) for c in range(35, 127) if c != 92)
NULL_INDEX = len(ALPHABET) - 1
MAX_VALUE = NULL_INDEX - 1


def christmas_target(now: dt.datetime) -> dt.datetime:
    year = now.year + (1 if now > dt.datetime(now.year, 12, 25, 23, 59, 59, tzinfo=dt.timezone.utc) else 0)
    return dt.datetime(year, 12, 25, 12, tzinfo=dt.timezone.utc)


def candidate_runs(now: dt.datetime, target: dt.datetime) -> tuple[str, list[tuple[dt.datetime, int]]]:
    """Return (status, [(run, step)]) newest first. Status is ok, out_of_range or season_over."""
    if now >= target:
        return "season_over", []
    picked = []
    for run in eod.recent_long_runs(now, count=4):
        step = eod.step_hours_between(run, target)
        if step is None:
            continue
        if step > eod.ENS_MAX_STEP_HOURS:
            break  # older runs are even further from Christmas
        if eod.ens_step_is_published(step):
            picked.append((run, step))
    return ("ok" if picked else "out_of_range"), picked


def encode(values) -> str:
    """values: iterable of int or None -> compact string."""
    out = []
    for v in values:
        if v is None:
            out.append(ALPHABET[NULL_INDEX])
        else:
            out.append(ALPHABET[max(0, min(MAX_VALUE, int(v)))])
    return "".join(out)


def decode(text: str) -> list[int | None]:
    lookup = {ch: i for i, ch in enumerate(ALPHABET)}
    return [None if lookup[ch] == NULL_INDEX else lookup[ch] for ch in text]


def grid_stats(sd_members, rsn_members, land_mask):
    """Arrays shaped [members, rows, cols] (sd in m water, rsn in kg/m3) -> dict of int grids or None."""
    import numpy as np  # noqa: PLC0415

    sd = np.asarray(sd_members, dtype="float64")
    rsn = np.asarray(rsn_members, dtype="float64")
    with np.errstate(divide="ignore", invalid="ignore"):
        depth_m = np.where((sd > 0) & (rsn > 0), sd * 1000.0 / rsn, 0.0)
    depth_in = depth_m / 0.0254
    white = (depth_in >= THRESHOLD_INCHES - 1e-9).sum(axis=0)
    p10, p50, p90 = np.quantile(depth_in, [0.1, 0.5, 0.9], axis=0, method="linear")
    land = np.asarray(land_mask, dtype=bool)

    def ints(arr, rounder):
        out = rounder(arr).astype(int)
        return [None if not land.flat[i] else int(out.flat[i]) for i in range(out.size)]

    return {
        "white": ints(white, lambda a: a),
        "p10": ints(p10, np.floor),
        "p50": ints(p50, np.rint),
        "p90": ints(p90, np.ceil),
    }


def build(run: dt.datetime, step: int, target: dt.datetime, now: dt.datetime) -> dict:
    import numpy as np  # noqa: PLC0415

    mirror, fields = eod.fetch_ens_messages(run, step, [("sd", MEMBERS), ("rsn", MEMBERS), ("lsm", [1])])
    decoded = [eod.decode(m) for m in fields["sd"] + fields["rsn"] + fields["lsm"]]
    lats, lons = decoded[0][1], decoded[0][2]
    for _, la, lo in decoded[1:]:
        if la.shape != lats.shape or lo.shape != lons.shape or not (np.allclose(la, lats) and np.allclose(lo, lons)):
            raise RuntimeError("members are on different grids")
    n = len(MEMBERS)
    sd_full = np.stack([d[0] for d in decoded[:n]])
    rsn_full = np.stack([d[0] for d in decoded[n:2 * n]])
    lsm_full = decoded[2 * n][0]

    grids = []
    for box in BOXES:
        r, c = eod.box_indices(lats, lons, box["south"], box["north"], box["west"], box["east"])
        sub = np.ix_(r, c)
        stats = grid_stats(sd_full[(slice(None),) + sub], rsn_full[(slice(None),) + sub], lsm_full[sub] >= 0.5)
        grids.append({
            **box,
            "north": float(lats[r[0]]), "south": float(lats[r[-1]]),
            "west": float(lons[c[0]]), "east": float(lons[c[-1]]),
            "dlat": 0.25, "dlon": 0.25, "nlat": int(len(r)), "nlon": int(len(c)),
            **{k: encode(v) for k, v in stats.items()},
        })
        land_points = sum(1 for v in stats["white"] if v is not None)
        if land_points < 1000:
            raise RuntimeError(f"{box['name']}: only {land_points} land points, refusing to publish")

    return {
        "schema": SCHEMA,
        "status": "ok",
        "generated_at": now.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "run": run.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "valid": target.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "step_hours": step,
        "members": len(MEMBERS),
        "threshold_inches": THRESHOLD_INCHES,
        "variable": "snow depth = sd * 1000 / rsn (m), counted at >= 1 inch",
        "model": "ECMWF IFS ensemble (ENS), 0.25 degree, perturbed members 1-50",
        "mirror": mirror,
        "attribution": eod.ATTRIBUTION.format(year=run.year),
        "license": "CC-BY-4.0",
        "license_url": eod.LICENSE_URL,
        "encoding": {"alphabet": ALPHABET, "null": ALPHABET[NULL_INDEX], "max": MAX_VALUE,
                     "order": "row-major, north to south, west to east"},
        "grids": grids,
    }


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("output", type=Path)
    parser.add_argument("--now", help="pretend current UTC time, ISO 8601 (testing)")
    args = parser.parse_args(argv)
    now = dt.datetime.fromisoformat(args.now.replace("Z", "+00:00")) if args.now else dt.datetime.now(dt.timezone.utc)
    if now.tzinfo is None:
        now = now.replace(tzinfo=dt.timezone.utc)
    target = christmas_target(now)
    status, runs = candidate_runs(now, target)
    if status != "ok":
        print(json.dumps({"status": status, "target": target.isoformat()}))
        return 0
    run_errors = 0
    for run, step in runs:
        try:
            payload = build(run, step, target, now)
        except eod.NotPublished as err:
            print(json.dumps({"status": "not_published", "run": run.isoformat(), "detail": str(err)}))
            continue
        except RuntimeError as err:
            # A mirror errored (e.g. HTTP 503 from AWS) while the others had nothing yet. Fall back to the
            # older run instead of crashing; fail the job below only if no run could be built.
            run_errors += 1
            print(json.dumps({"status": "run_error", "run": run.isoformat(), "detail": str(err)}))
            continue
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_bytes(gzip.compress(json.dumps(payload, separators=(",", ":")).encode("utf-8"), mtime=0))
        print(json.dumps({"status": "ok", "run": payload["run"], "valid": payload["valid"], "step_hours": step,
                          "mirror": payload["mirror"], "bytes": args.output.stat().st_size}))
        return 0
    print(json.dumps({"status": "not_published", "target": target.isoformat(), "run_errors": run_errors}))
    return 1 if run_errors else 0


if __name__ == "__main__":
    sys.exit(main())
