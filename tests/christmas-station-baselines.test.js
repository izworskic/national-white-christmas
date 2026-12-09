const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { _test: t } = require("../api/national-white-christmas.js");

// [sid, name, state, lat, lon, elev, probability, valid, white, recentP, recentValid, recentWhite]
const DTW = ["USW00094847 6", "DETROIT METRO AP", "MI", 42.2313, -83.3308, 633, 40, 30, 12, 30, 10, 3];
const WINDSOR = ["CA006139520 6", "WINDSOR RIVERSIDE", "ON", 42.3333, -82.9333, 617, 34.6, 26, 9, null, 6, 2];
const THIN = ["USC00200000 6", "THIN COOP", "MI", 42.34, -83.06, 600, 50, 16, 8, null, 3, 1];
const FAR_A = ["USC00300001 6", "FAR A", "OH", 41.0, -81.0, 900, 50, 18, 9, null, 4, 2];
const FAR_B = ["USC00300002 6", "FAR B", "OH", 41.1, -81.1, 900, 40, 17, 7, null, 4, 1];

test("stored history picks the strong airport record over a thin closer station", () => {
  const r = t.storedClimatology(42.33, -83.05, [THIN, DTW, WINDSOR]);
  assert.equal(r.cache_status, "stored");
  assert.equal(r.baseline_type, "single_station");
  assert.equal(r.station.sid, "USW00094847 6");
  assert.equal(r.history.probability, 40);
  assert.equal(r.search_radius_miles, 50);
  assert.equal(r.confidence.level, "high");
});

test("stored history matches the live path's quality score for the same station", () => {
  const r = t.storedClimatology(42.33, -83.05, [DTW]);
  assert.equal(r.quality_score, t.stationQuality({ history: r.history, station: r.station }));
  assert.equal(r.history.coverage_ratio, 1);
});

test("stored history blends sparse stations and returns null when nothing is in range", () => {
  const blend = t.storedClimatology(41.05, -81.05, [FAR_A, FAR_B]);
  assert.equal(blend.baseline_type, "regional_blend");
  assert.equal(blend.stations.length, 2);
  assert.equal(t.storedClimatology(21.3, -157.8, [DTW, WINDSOR]), null);
  assert.equal(t.storedClimatology(42.33, -83.05, []), null);
});

test("the committed station file, when present, has the expected shape", { skip: !fs.existsSync(path.join(__dirname, "..", "data", "christmas-station-baselines.json")) }, () => {
  const file = require("../data/christmas-station-baselines.json");
  assert.equal(file.fields.length, 12);
  assert.ok(file.stations.length >= 1500);
  for (const row of file.stations) {
    assert.equal(row.length, 12);
    assert.ok(row[7] >= 15 && row[7] <= 30, `${row[0]} valid years ${row[7]}`);
    assert.ok(row[6] >= 0 && row[6] <= 100);
  }
});
