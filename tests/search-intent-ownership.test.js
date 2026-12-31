const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const hub = fs.readFileSync('public/national-tools/white-christmas/index.html', 'utf8');
const forecast = fs.readFileSync('public/national-tools/white-christmas/forecast/index.html', 'utf8');

test('White Christmas hub owns calculator/local-odds intent', () => {
  assert.match(hub, /<title>Christmas 2026 Snow Odds: White Christmas Calculator \| Chris Izworski<\/title>/);
  assert.match(hub, /<h1>White Christmas Calculator 2026<\/h1>/);
  assert.match(hub, /Enter your city, state or ZIP/i);
  assert.match(hub, /<link rel="canonical" href="https:\/\/chrisizworski\.com\/national-tools\/white-christmas\/">/);
});

test('White Christmas forecast answers 2026 snowfall intent without overstating the horizon', () => {
  assert.match(forecast, /<title>Will It Snow on Christmas 2026\? Local Odds \| Chris Izworski<\/title>/);
  assert.match(forecast, /Christmas 2026 U\.S\. weather outlook/);
  assert.match(forecast, /Check historical local snow-cover odds now/i);
  assert.match(forecast, /That is a White Christmas\. It is not a claim that snow will fall on December 25/);
  assert.match(forecast, /adds actual snowpack and short-range weather when those signals become meaningful/);
  assert.match(forecast, /It does not invent a months-ahead Christmas Day snowfall forecast/);
  assert.match(forecast, /<link rel="canonical" href="https:\/\/chrisizworski\.com\/national-tools\/white-christmas\/forecast\/">/);
});

test('calculator and forecast keep distinct canonical ownership', () => {
  assert.notEqual(
    hub.match(/<title>([^<]+)<\/title>/)?.[1],
    forecast.match(/<title>([^<]+)<\/title>/)?.[1],
  );
});

test('Michigan question-led metadata preserves distinct canonical and historical scope',()=>{const mi=fs.readFileSync('public/white-christmas-michigan/index.html','utf8');assert.match(mi,/<title>Will Michigan Have a White Christmas in 2026\? City Odds \| Chris Izworski<\/title>/);assert.match(mi,/Compare historical city odds/);assert.match(mi,/34\.7% historical probability/);assert.match(mi,/https:\/\/chrisizworski\.com\/white-christmas-michigan\//);assert.match(hub,/snow-on-the-ground odds/);assert.match(hub,/not an official NOAA Christmas forecast/);});
