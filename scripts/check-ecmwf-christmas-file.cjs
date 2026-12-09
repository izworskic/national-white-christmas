#!/usr/bin/env node
// Refuse to publish an ensemble file the estimate function couldn't use.
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const ens = require(path.join(__dirname, "../lib/ecmwf-christmas-ensemble.js"));

const file = process.argv[2];
if (!file) { console.error("usage: check-ecmwf-christmas-file.cjs FILE.json.gz"); process.exit(2); }
const payload = ens.parsePayload(fs.readFileSync(file));
const valid = new Date(payload.valid), run = new Date(payload.run);
if (!(valid.getUTCMonth() === 11 && valid.getUTCDate() === 25 && valid.getUTCHours() === 12)) throw new Error("valid time is not Christmas morning: " + payload.valid);
if (!(run < valid) || (valid - run) / 86400000 > ens.MAX_LEAD_DAYS) throw new Error("run is not 0-15 days before Christmas: " + payload.run);
if (!/ECMWF/.test(payload.attribution) || payload.license !== "CC-BY-4.0") throw new Error("ECMWF attribution or license missing");
const checks = [["Minneapolis", 44.98, -93.27], ["Denver", 39.74, -104.99], ["Boston", 42.36, -71.06], ["Atlanta", 33.75, -84.39], ["Anchorage", 61.22, -149.9]];
// Judge freshness against the real clock, so a future-dated or stale run is never published.
// WC_ECMWF_CHECK_NOW is for tests only.
const now = process.env.WC_ECMWF_CHECK_NOW ? new Date(process.env.WC_ECMWF_CHECK_NOW) : new Date();
if (!Number.isFinite(now.getTime())) throw new Error("WC_ECMWF_CHECK_NOW is not a time");
const rows = checks.map(([name, lat, lon]) => {
  const p = ens.pointForecast(payload, lat, lon, valid, now);
  if (!p.available) throw new Error(name + ": no forecast (" + p.reason + ")");
  if (!(p.white_members >= 0 && p.white_members <= p.members)) throw new Error(name + ": bad member count");
  if (!(p.depth_inches.p10 <= p.depth_inches.p50 && p.depth_inches.p50 <= p.depth_inches.p90)) throw new Error(name + ": depth percentiles out of order");
  return name + " " + p.white_members + "/" + p.members;
});
console.log(JSON.stringify({ ok: true, run: payload.run, valid: payload.valid, sample: rows }));
