'use strict';

// These are two of the existing map requests. Never pick a visitor's location or
// forward the visitor's query, cookies or headers into a shared HTML response.
const points = [
  ['Grand Rapids', '42.962', '-85.656', 'MI'],
  ['Chicago', '41.837', '-87.685', 'IL']
];
const ttl = 300;
const stamp = new Intl.DateTimeFormat('en-US', {
  month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York', timeZoneName: 'short'
});
const percent = n => Number.isFinite(n) && n >= 0 && n <= 100;

async function readPoint(point, fetcher, signal) {
  const [, lat, lon, state] = point;
  const response = await fetcher('https://chrisizworski.com/api/national-white-christmas?' +
    new URLSearchParams({lat, lon, state}), { redirect: 'error', signal, headers: {Accept:'application/json'} });
  if (!response.ok) return null;
  return response.json();
}

function compose(html, readings, now, target, history) {
  const prefix = '<p>Choose a city to compare this year’s odds with its Christmas history.</p>';
  const year = target.slice(0, 4);
  if (!html.includes(prefix) || !html.includes('id="wc-map-title">White Christmas probability map ' + year + '<')) return html;
  const recent = readings.every((d,i) => {
    const [,lat,lon,state] = points[i];
    const age = now - Date.parse(d?.retrieved_at);
    return d?.target_date === target && d.location?.latitude === Number(lat) &&
      d.location.longitude === Number(lon) && d.location.stateCode === state &&
      age >= 0 && age <= 3600000 - ttl * 1000 && percent(d.estimate?.probability);
  });
  let summary;
  if (recent && readings.length === points.length) {
    const times = readings.map(d => Date.parse(d.retrieved_at));
    const labels = readings.map((d,i) => points[i][0] + ' ' + d.estimate.probability + '%');
    const limited = readings.some(d => d.degraded || d.estimate.confidence === 'low');
    summary = '<strong>' + labels.join(' · ') + '</strong> for at least an inch on the ground on Dec 25, ' +
      year + '. Model estimates, earliest check ' + stamp.format(Math.min(...times)) + '.' +
      (limited ? ' Some inputs are limited.' : '');
  } else {
    const values = points.map(([,lat,lon]) => history(Number(lat),Number(lon))?.history?.probability);
    if (!values.every(percent)) return html;
    summary = '<strong>Christmas snow cover, 1991–2020</strong> · ' +
      points.map(([city],i) => city + ' ' + Math.round(values[i]) + '%').join(' · ') +
      '. These historical odds measure at least an inch on the ground. This year’s estimate is unavailable here.';
  }
  return html.replace(prefix, () => '<p id="wc-first-comparison">' + summary + '</p>' + prefix);
}

function handler(read, history, targetDate, fetcher = fetch, clock = Date.now) {
  return async (req,res) => {
    if (!['GET','HEAD'].includes(req.method)) {
      res.setHeader('Allow','GET, HEAD');
      return res.status(405).end();
    }
    const html = read();
    let body = html;
    try {
      const signal = AbortSignal.timeout(1000);
      const results = await Promise.all(points.map(p => readPoint(p, fetcher, signal).catch(() => null)));
      const now = clock();
      body = compose(html, results, now, targetDate(new Date(now)).toISOString().slice(0,10), history);
    } catch { /* Keep the working calculator and all city links. */ }
    res.setHeader('Content-Type','text/html; charset=utf-8');
    res.setHeader('Cache-Control','public, max-age=0, s-maxage=' + ttl + ', must-revalidate');
    return res.status(200).send(req.method === 'HEAD' ? '' : body);
  };
}
module.exports = { handler, compose, points };
