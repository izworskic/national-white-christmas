"use strict";
// Reads the ECMWF ensemble Christmas snow grid that the scheduled GitHub Action
// (.github/workflows/ecmwf-christmas-forecast.yml) publishes as a release asset,
// and answers one location. No new serverless function: the existing estimate
// function calls this, and the file is fetched at most once per warm instance
// every CACHE_MS. ECMWF open data is CC-BY-4.0; the attribution travels with it.
const zlib = require("node:zlib");

const DEFAULT_URL = "https://github.com/izworskic/national-white-christmas/releases/download/ecmwf-christmas-forecast/christmas-snow-ensemble.json.gz";
const SCHEMA = "wc-ecmwf-ens-christmas-snow/1";
const CACHE_MS = 20 * 60 * 1000;
const MISS_CACHE_MS = 10 * 60 * 1000;
const MAX_RUN_AGE_HOURS = 42; // two missed 12-hourly runs, then treat as unavailable
const MAX_LEAD_DAYS = 15.5;
const MAX_FUTURE_HOURS = 0.5;
const SEARCH_RINGS = 2; // nearest land point within 0.5 degree
let cache = null;

function dataUrl() { return process.env.WC_ECMWF_ENSEMBLE_URL || DEFAULT_URL; }
function round1(v) { return Math.round(v * 10) / 10; }
function rad(v) { return v * Math.PI / 180; }
function miles(lat1, lon1, lat2, lon2) {
  const dl = rad(lat2 - lat1), dn = rad(lon2 - lon1);
  const x = Math.sin(dl / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dn / 2) ** 2;
  return 3958.7613 * 2 * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
}

function decodeGrid(text, alphabet, nullChar) {
  const map = new Map([...alphabet].map((ch, i) => [ch, i]));
  const out = new Array(text.length);
  for (let i = 0; i < text.length; i++) out[i] = text[i] === nullChar ? null : (map.has(text[i]) ? map.get(text[i]) : null);
  return out;
}

function validatePayload(payload) {
  if (!payload || payload.schema !== SCHEMA || payload.status !== "ok") throw new Error("unexpected ensemble schema");
  const enc = payload.encoding || {};
  if (typeof enc.alphabet !== "string" || typeof enc.null !== "string" || !Array.isArray(payload.grids)) throw new Error("ensemble encoding missing");
  if (!Number.isInteger(payload.members) || payload.members < 10) throw new Error("ensemble member count missing");
  for (const g of payload.grids) {
    const n = g.nlat * g.nlon;
    for (const key of ["white", "p10", "p50", "p90"]) if (typeof g[key] !== "string" || g[key].length !== n) throw new Error("ensemble grid " + g.name + " has the wrong size");
  }
  return payload;
}

function parsePayload(buffer) {
  const bytes = Buffer.from(buffer);
  const text = bytes[0] === 0x1f && bytes[1] === 0x8b ? zlib.gunzipSync(bytes).toString("utf8") : bytes.toString("utf8");
  const payload = validatePayload(JSON.parse(text));
  const enc = payload.encoding;
  payload.grids = payload.grids.map(g => ({ ...g, white: decodeGrid(g.white, enc.alphabet, enc.null), p10: decodeGrid(g.p10, enc.alphabet, enc.null), p50: decodeGrid(g.p50, enc.alphabet, enc.null), p90: decodeGrid(g.p90, enc.alphabet, enc.null) }));
  return payload;
}

async function loadEnsemble({ fetchImpl = fetch, now = Date.now(), timeout = 3500 } = {}) {
  if (String(process.env.WC_ECMWF_ENSEMBLE_URL || "").toLowerCase() === "off") return null; // kill switch
  if (cache && now - cache.at < (cache.payload ? CACHE_MS : MISS_CACHE_MS)) return cache.payload;
  try {
    const response = await fetchImpl(dataUrl(), { headers: { accept: "application/octet-stream" }, redirect: "follow", signal: AbortSignal.timeout(timeout) });
    if (response.status === 404) { cache = { at: now, payload: null }; return null; }
    if (!response.ok) throw new Error("ensemble file returned " + response.status);
    const payload = parsePayload(await response.arrayBuffer());
    cache = { at: now, payload };
    return payload;
  } catch (err) {
    // Keep serving the last good file for a while if the download hiccups.
    if (cache && cache.payload && now - cache.at < 6 * 3600000) return cache.payload;
    cache = { at: now, payload: null };
    throw err;
  }
}

function nearestLandPoint(grid, lat, lon) {
  const margin = grid.dlat / 2;
  if (lat > grid.north + margin || lat < grid.south - margin || lon < grid.west - margin || lon > grid.east + margin) return null;
  const j0 = Math.round((grid.north - lat) / grid.dlat), i0 = Math.round((lon - grid.west) / grid.dlon);
  // Compare every land point within SEARCH_RINGS. A point two cells away along a
  // short longitude step can be nearer in miles than a diagonal one cell away.
  let best = null;
  for (let j = j0 - SEARCH_RINGS; j <= j0 + SEARCH_RINGS; j++) for (let i = i0 - SEARCH_RINGS; i <= i0 + SEARCH_RINGS; i++) {
    if (j < 0 || i < 0 || j >= grid.nlat || i >= grid.nlon) continue;
    const k = j * grid.nlon + i;
    if (grid.white[k] == null) continue;
    const plat = grid.north - j * grid.dlat, plon = grid.west + i * grid.dlon, d = miles(lat, lon, plat, plon);
    if (!best || d < best.distance) best = { k, lat: plat, lon: plon, distance: d };
  }
  return best;
}

// One location's answer, or {available:false, reason} when the file can't be used.
function pointForecast(payload, lat, lon, target, now = new Date()) {
  if (!payload) return { available: false, reason: "not_published" };
  const run = new Date(payload.run), valid = new Date(payload.valid);
  if (!Number.isFinite(run.getTime()) || !Number.isFinite(valid.getTime())) return { available: false, reason: "bad_dates" };
  if (valid.toISOString().slice(0, 10) !== target.toISOString().slice(0, 10)) return { available: false, reason: "different_target" };
  const ageHours = (now - run) / 3600000;
  // A run dated in the future can't be real; allow a little clock skew and nothing more.
  if (ageHours < -MAX_FUTURE_HOURS) return { available: false, reason: "future_run", run: payload.run };
  if (ageHours > MAX_RUN_AGE_HOURS) return { available: false, reason: "stale_run", run: payload.run };
  const leadDays = (valid - run) / 86400000;
  if (leadDays > MAX_LEAD_DAYS || leadDays < 0) return { available: false, reason: "out_of_range" };
  for (const grid of payload.grids) {
    const point = nearestLandPoint(grid, lat, lon);
    if (!point) continue;
    const members = payload.members, white = grid.white[point.k];
    return {
      available: true,
      model: payload.model,
      run: payload.run,
      valid: payload.valid,
      lead_days: round1(leadDays),
      members,
      white_members: white,
      white_fraction: Math.round(white / members * 1000) / 1000,
      threshold_inches: payload.threshold_inches,
      depth_inches: { p10: grid.p10[point.k], p50: grid.p50[point.k], p90: grid.p90[point.k], capped_at: payload.encoding.max },
      grid_point: { latitude: point.lat, longitude: point.lon, distance_miles: round1(point.distance), spacing_degrees: grid.dlat },
      attribution: payload.attribution,
      license: payload.license,
      license_url: payload.license_url
    };
  }
  return { available: false, reason: "outside_grid" };
}

// How much of the final number the ensemble gets: 35% at 15 days, rising to 60% at 6 days.
function ensembleWeight(leadDays) {
  if (leadDays == null || leadDays === "") return 0;
  const d = Number(leadDays);
  if (!Number.isFinite(d) || d > MAX_LEAD_DAYS || d < 0) return 0;
  return Math.round(Math.min(0.6, Math.max(0.35, 0.35 + (15 - d) * (0.25 / 9))) * 1000) / 1000;
}

async function christmasEnsemble(lat, lon, target, { now = new Date(), fetchImpl } = {}) {
  const payload = await loadEnsemble({ fetchImpl, now: now.getTime() });
  return pointForecast(payload, lat, lon, target, now);
}

function _resetCache() { cache = null; }

module.exports = { christmasEnsemble, ensembleWeight, loadEnsemble, nearestLandPoint, parsePayload, pointForecast, validatePayload, DEFAULT_URL, SCHEMA, MAX_LEAD_DAYS, _resetCache };
