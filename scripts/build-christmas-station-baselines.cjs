#!/usr/bin/env node
// Store every U.S. station's 1991-2020 Christmas snow-depth history in the repo, so the
// estimate no longer depends on a live RCC-ACIS search for its historical anchor.
//
// Why: on 2026-12-09 the live search returned no usable history for central Detroit on one
// request and a single Windsor, Ontario station on the next, while Detroit Metro Airport has a
// complete record. The 1991-2020 record never changes, so it is fetched once here, state by
// state, with long timeouts, and the function reads it from disk. Live ACIS stays the fallback.
//
// The summaries use the function's own annualSnowRows and historicalSummary, so a station kept
// here gets exactly the numbers the live path would compute from the same ACIS record.
// The workflow re-runs it every February 2, when the recent window moves to the Christmas just past.
//
// Usage: node scripts/build-christmas-station-baselines.cjs [out.json]
const fs = require("node:fs");
const path = require("node:path");
const { _test: t } = require("../api/national-white-christmas.js");

const OUT = process.argv[2] || path.join(__dirname, "..", "data", "christmas-station-baselines.json");
const STATES = "AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY PR".split(" ");
const UA = "ChrisIzworskiWhiteChristmas/1.1 (+https://chrisizworski.com/national-tools/white-christmas/)";
const END_YEAR = t.historyEndYear();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function stateRecords(state) {
  const body = { state, sdate: "1991-12-25", edate: `${END_YEAR}-12-25`, meta: ["name", "state", "sids", "ll", "elev", "uid"], elems: [{ name: "snwd", interval: [1, 0, 0], duration: 1 }] };
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch("https://data.rcc-acis.org/MultiStnData", {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json", "user-agent": UA },
        body: new URLSearchParams({ params: JSON.stringify(body) }).toString(),
        signal: AbortSignal.timeout(120000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      if (!Array.isArray(json.data)) throw new Error(json.error || "no data array");
      return json.data;
    } catch (err) {
      console.error(`${state}: attempt ${attempt} failed: ${err.message}`);
      if (attempt === 3) throw err;
      await sleep(5000 * attempt);
    }
  }
}

function sidFor(meta) {
  const sids = Array.isArray(meta && meta.sids) ? meta.sids : [];
  return sids.find((x) => /\s6$/.test(String(x))) || sids.find(Boolean) || (meta && meta.uid != null ? `uid:${meta.uid}` : null);
}

(async () => {
  const bySid = new Map();
  const perState = {};
  for (const state of STATES) {
    const records = await stateRecords(state);
    let kept = 0;
    for (const record of records) {
      const meta = record.meta || {};
      const ll = Array.isArray(meta.ll) ? meta.ll : [];
      const lat = Number(ll[1]), lon = Number(ll[0]);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      const h = t.historicalSummary(t.annualSnowRows({ data: record.data }, 1991));
      if (!h) continue;
      const sid = sidFor(meta);
      if (!sid || bySid.has(sid)) continue;
      const elev = Number(meta.elev);
      bySid.set(sid, [sid, meta.name || "Climate station", meta.state || state, Math.round(lat * 1e5) / 1e5, Math.round(lon * 1e5) / 1e5, Number.isFinite(elev) ? Math.round(elev) : null, h.probability, h.valid_years, h.white_years, h.recent_probability, h.recent_valid_years, h.recent_white_years]);
      kept++;
    }
    perState[state] = { records: records.length, kept };
    console.error(`${state}: ${records.length} records, ${kept} with usable history`);
    await sleep(500);
  }
  const stations = [...bySid.values()].sort((a, b) => (a[0] < b[0] ? -1 : 1));
  if (stations.length < 1500) throw new Error(`only ${stations.length} stations kept; refusing to write a thin file`);
  const out = {
    version: 1,
    generated_at: new Date().toISOString(),
    source: `RCC-ACIS MultiStnData, daily snow depth (snwd) on December 25, 1991-${END_YEAR}, by state`,
    normal_period: "1991-2020",
    end_year: END_YEAR,
    recent_window: `${END_YEAR - 9}-${END_YEAR}`,
    min_valid_years: 15,
    fields: ["sid", "name", "state", "lat", "lon", "elev_ft", "probability", "valid_years", "white_years", "recent_probability", "recent_valid_years", "recent_white_years"],
    per_state: perState,
    stations,
  };
  fs.writeFileSync(OUT, JSON.stringify(out) + "\n");
  console.log(JSON.stringify({ stations: stations.length, bytes: fs.statSync(OUT).size, out: path.relative(process.cwd(), OUT) }));
})().catch((err) => { console.error(err); process.exit(1); });
