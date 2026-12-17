const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { cities } = require('../data/white-christmas-cities.json');

test('every city keeps its holiday forecast and canonical without retired report links', () => {
  for (const { slug } of cities) {
    const path = '/national-tools/white-christmas/cities/' + slug + '/';
    const html = fs.readFileSync('public' + path + 'index.html', 'utf8');
    assert.ok(html.includes('rel="canonical" href="https://chrisizworski.com' + path + '"'), slug);
    assert.ok(html.includes('data-wc-city-live') && html.includes('wc-support-cta'), slug);
    assert.doesNotMatch(html, /data-winter-report|\/my-winter\b/i, slug);
  }
});
