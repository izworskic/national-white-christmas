// Fixed points from the Census 2025 national places Gazetteer, rounded to
// 0.001 degree like the city guides. These are place representatives, not
// stations or routing waypoints. Tahoe City uses Sunnyside-Tahoe City CDP.
// https://www.census.gov/geographies/reference-files/time-series/geo/gazetteer-files.2025.html
const places = new Map([
  ['Kalkaska, MI', [44.732, -85.184]], ['Gaylord, MI', [45.019, -84.681]],
  ['Petoskey, MI', [45.365, -85.011]], ['McCall, ID', [44.908, -116.112]],
  ['Idaho City, ID', [43.828, -115.830]], ['Sun Valley, ID', [43.684, -114.334]],
  ['Truckee, CA', [39.351, -120.194]], ['Tahoe City, CA', [39.148, -120.171]],
  ['Kirkwood, CA', [38.689, -120.055]]
]);

// Embedded by the generator. All probabilities and weather inputs belong to
// the existing estimator. This comparison never adjusts or averages its odds.
export function readTown(data, town, now) {
  const ageOK = (date, hours) => {
    const age = now - Date.parse(date);
    return typeof date === 'string' && age >= 0 && age <= hours * 3600000;
  };
  const percent = n => Number.isFinite(n) && n >= 0 && n <= 100;
  const today = new Date(now).toISOString().slice(0,10);
  const target = (Number(today.slice(0,4)) + (today.slice(5) > '12-25' ? 1 : 0)) + '-12-25';
  const loc = data?.location;
  const valid = data?.target_date === target && ageOK(data.retrieved_at, 1) &&
    loc?.latitude === town.lat && loc.longitude === town.lon && loc.stateCode === town.state;
  if (!valid) return {name:town.name};
  const p = data.estimate?.probability;
  const hist = data.climatology?.history;
  const pack = data.current_snowpack?.basis;
  const ens = data.ensemble_forecast;
  const depth = ens?.depth_inches;
  const local = pack?.kind === 'depth' && pack.unit === 'in' && Number.isFinite(pack.value) &&
    pack.value >= 0 && Number.isFinite(pack.distance_miles) && pack.distance_miles >= 0 &&
    pack.distance_miles <= 25 && ageOK(pack.observed_at, 48);
  const model = ens?.available && ageOK(ens.run, 42) && typeof ens.valid === 'string' && ens.valid.slice(0,10) === target &&
    Number.isFinite(depth?.p10) && Number.isFinite(depth.p90) && depth.p10 >= 0 && depth.p10 <= depth.p90;
  const nws = data.christmas_forecast;
  const forecast = nws?.available && ageOK(nws.updated_at, 24) ? nws : null;
  return {
    name:town.name, p:percent(p) ? p : null, year:target.slice(0,4), date:data.retrieved_at,
    history:percent(hist?.probability) ? Math.round(hist.probability) : null,
    station:data.climatology?.station?.name, years:hist?.valid_years,
    pack:local ? pack : null, range:model ? depth : null, run:model ? ens.run : null,
    forecast, partial:data.degraded === true, staleForecast:nws?.available && !forecast,
    near:today >= target.slice(0,4)+'-12-19', ended:today === target,
    confident:['moderate','moderate-high','high'].includes(data.estimate?.confidence)
  };
}

export function compareTowns(a,b,drive) {
  if (drive === 'far') return ['Outside your drive limit.', 'Pick a closer town or keep your plans in '+a.name+'.'];
  if (a.p == null || b.p == null) return ['Wait for both estimates.', 'Refresh the readings or check a town in the full calculator.'];
  const gap = b.p-a.p;
  const lead = gap ? (gap>0 ? b : a).name+' leads by '+Math.abs(gap)+' percentage points.' : 'The estimates are tied.';
  if (a.ended) return [lead, 'It’s Christmas Day. Check local observations for snow on the ground.'];
  if (!a.pack || !b.pack || a.history == null || b.history == null || !a.confident || !b.confident)
    return [lead,'Local evidence is thin. Keep your plans flexible until both places have reliable history and recent snow readings.'];
  if (!a.range || !b.range || a.run !== b.run)
    return [lead,'Wait for a Christmas snow forecast from the same model run for both towns before changing plans.'];
  const overlap = a.range.p90 >= b.range.p10 && b.range.p90 >= a.range.p10;
  if (overlap) return [lead,'The forecast snow ranges overlap. There’s no clear reason to travel farther for snow.'];
  if (Math.abs(gap) < 15) return [lead,'Too close to change plans for snow alone. Check again after the next forecast.'];
  if (a.range.p10 >= 1 && b.range.p10 >= 1)
    return [lead,'Both forecast ranges start at an inch or more. You may get a white Christmas without the extra drive.'];
  if (gap < 0 && b.range.p10 > a.range.p90)
    return [lead,'The forecast depths point the other way. Check the next model run before changing plans.'];
  if (gap < 0) return [lead,'The farther town has lower odds. Keep your local plans if snow is the deciding factor.'];
  if (b.range.p10 < 1 || b.range.p10 <= a.range.p90)
    return [lead,'The forecast does not clearly support an inch on the ground at the other end. Check again before switching.'];
  if (a.staleForecast || b.staleForecast || (a.near && (!a.forecast || !b.forecast)) ||
      b.forecast?.rain_signal || b.forecast?.max_temperature_f >= 36 || a.partial || b.partial)
    return [lead,'The model favors '+b.name+', but '+(b.forecast?.rain_signal || b.forecast?.max_temperature_f >= 36 ?
      'rain or a thaw could shrink its snowpack.' : 'some local evidence is missing or dated.')+' Recheck the local forecast before changing plans.'];
  return [lead, drive === 'fits' ? b.name+' is the stronger snow choice within your limit. Recheck the forecast and roads before leaving.' :
    'Check the travel time first. If the drive fits, '+b.name+' has the stronger snow outlook.'];
}

function start(home, others, readTown, compareTowns) {
  const root = document.querySelector('[data-wc-city-live]');
  const get = key => root.querySelector('[data-'+key+']');
  const put = (key,text) => { get(key).textContent = text; };
  const choose = get('town'), travel = get('drive');
  const format = iso => new Date(iso).toLocaleString('en-US',{month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'});
  const cache = new Map();
  let other, version = 0, controller;
  function column(key,x,loading) {
    const na = loading ? 'Checking…' : 'Unavailable';
    put(key+'-name',x.name);
    put(key+'-odds',x.p == null ? na : x.p+'%');
    put(key+'-usual',x.history == null ? '—' : x.history+'%');
    put(key+'-pack',x.pack ? x.pack.value+' in' : '—');
    put(key+'-day',x.pack ? new Date(x.pack.observed_at).toLocaleDateString('en-US',{month:'short',day:'numeric',timeZone:home.zone})+' · '+x.pack.distance_miles+' mi' : '');
    put(key+'-range',x.range ? x.range.p10+'–'+x.range.p90+' in' : '—');
    const f = x.forecast;
    const weather = f ? [f.snow_signal?'Snow possible':'',f.rain_signal?'Rain possible':'',
      Number.isFinite(f.max_temperature_f)?'High '+f.max_temperature_f+'°F':''].filter(Boolean).join(' · ') : '';
    put(key+'-weather',weather || '—');
    put(key+'-sources',x.name+' · '+(!x.date ? 'No current reading' : [
      x.date && 'Estimate checked '+format(x.date)+(x.partial?' (some inputs unavailable)':''),
      x.station && 'History at '+x.station+(x.years?' over '+x.years+' years':''),
      x.pack && x.pack.source+' '+x.pack.station+' on '+format(x.pack.observed_at),
      x.run && 'Model run '+format(x.run), f && 'NWS updated '+format(f.updated_at)
    ].filter(Boolean).join('. ')));
  }
  function paint() {
    const now = Date.now();
    const a = readTown(cache.get(home),home,now), b = readTown(cache.get(other),other,now);
    const pending = !cache.has(home) || !cache.has(other);
    column('a',a,!cache.has(home)); column('b',b,!cache.has(other));
    put('wc-city-pct',a.p != null ? a.year+' · '+a.p+'% chance in '+home.name :
      cache.has(home) ? 'The live estimate is unavailable right now' : 'Checking '+home.name+'…');
    put('wc-city-detail',a.p == null ? 'Check the local calculator for more detail.' :
      'A white Christmas means at least an inch on the ground on Dec 25. Odds are rounded, even at 100%.');
    put('wc-city-updated',a.date ? 'Checked '+format(a.date)+(a.partial?' · Some inputs unavailable':'') : '');
    const answer = pending ? ['Comparing Christmas snow…','You can check the drive while the estimates load.'] : compareTowns(a,b,travel.value);
    put('lead',answer[0]); put('reason',answer[1]);
    get('again').disabled = pending;
    const focus = b.p == null || (a.p != null && b.p > a.p && travel.value !== 'far') ? other : home;
    get('nws').href = 'https://forecast.weather.gov/MapClick.php?'+new URLSearchParams({lat:focus.lat,lon:focus.lon});
    put('nws',focus.name+' weather from NWS');
  }
  async function load(place,id,signal) {
    if (cache.has(place)) return;
    const q = new URLSearchParams({lat:place.lat,lon:place.lon,state:place.state});
    let data = null;
    try {
      const r = await fetch("/api/national-white-christmas?"+q,{signal});
      if (r.ok) data = await r.json();
    } catch { /* The remaining town and manual links still work. */ }
    if (id !== version) return;
    cache.set(place,data);
    paint();
  }
  function update(refresh) {
    const id = ++version;
    if (refresh) cache.clear();
    controller?.abort();
    controller = new AbortController();
    const active = controller;
    const timer = setTimeout(()=>active.abort(),31000);
    other = others[Number(choose.value)] || others[0];
    const pair = [home,other];
    for (const x of pair) if (!readTown(cache.get(x),x,Date.now()).date) cache.delete(x);
    get('map').href = 'https://www.google.com/maps/dir/?'+new URLSearchParams({api:'1',origin:home.name+', '+home.state,destination:other.name+', '+other.state,travelmode:'driving'});
    get('more').href = '/national-tools/white-christmas/?q='+encodeURIComponent(other.name+', '+other.state);
    put('more','Check '+other.name+' in the calculator');
    paint();
    Promise.all(pair.map(x=>load(x,id,active.signal))).finally(()=>clearTimeout(timer));
  }
  choose.addEventListener('change',()=>{travel.value='unknown';update(false);});
  travel.addEventListener('change',paint);
  get('again').addEventListener('click',()=>update(true));
  get('pair').hidden = false;
  update(false);
  // A long-open tab must age out without another automatic API call.
  setInterval(()=>{if (!document.hidden) paint();},60000);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)paint();});
  window.addEventListener('pageshow',paint);
}

const styles = `<style>
.wc-pair{border-top:1px solid #d4dfd8;margin-top:1rem;padding-top:1rem;color:#193d35}
.wc-pair[hidden]{display:none}
.wc-pair .pair-row{display:flex;flex-wrap:wrap;gap:.65rem 1rem;align-items:center;justify-content:space-between}
.wc-pair label{font-size:1rem;font-weight:700;color:#193d35}
.wc-pair select,.wc-pair button{font:inherit;color:#174739;background:white;min-height:44px;padding:.5rem .65rem;border-radius:7px;border:1px solid #648477;max-width:100%}
.wc-pair .pair-answer{background:#edf5ed;margin:1rem 0;padding:.85rem 1rem;border-left:4px solid #24614d}
.wc-pair .pair-answer strong{display:block;font:700 1.17rem/1.3 Georgia,serif;color:#174739;margin-bottom:.3rem}
.wc-pair table{table-layout:fixed;border-collapse:collapse;width:100%;font-size:.96rem;color:#193d35;margin-bottom:1rem}
.wc-pair th,.wc-pair td{width:33.33%;padding:.56rem .2rem;border-bottom:1px solid #d9e3dc;text-align:right;vertical-align:middle;overflow-wrap:anywhere;line-height:1.25}
.wc-pair th:first-child{text-align:left;font-weight:500}
.wc-pair td small{display:block;font-size:.8rem;margin-top:.15rem;color:#445d56}
.wc-pair tr:first-child td{font-size:1.4rem;font-weight:750;color:#942b32}
.wc-pair summary,.wc-pair button{cursor:pointer}
.wc-pair details{margin-top:.9rem;font-size:.9rem}
.wc-pair summary{font-weight:700;padding:.5rem 0}
.wc-pair a{color:#155140;text-decoration:underline;text-underline-offset:3px}
.wc-pair .pair-links{margin-top:1rem;font-size:.92rem}
.wc-pair :focus-visible{outline:3px solid #a13929;outline-offset:3px}
@media(max-width:530px){.wc-pair select{width:100%}.wc-pair table{font-size:.88rem}.wc-pair .pair-answer{padding:.7rem}}
</style>`;

export function nearbyGuide(c) {
  const zones = {'traverse-city-mi':'America/Detroit','south-lake-tahoe-ca':'America/Los_Angeles','boise-id':'America/Boise'};
  if (!Object.hasOwn(zones,c.slug)) return null;
  const home = {name:c.city,state:c.state,lat:c.lat,lon:c.lon,zone:zones[c.slug]};
  const others = c.nearby.map(([,query])=>{
    const [lat,lon] = places.get(query);
    const [name,state] = query.split(', ');
    if (state !== c.state || !/^[a-z ]+$/i.test(name)) throw Error('Check city identity');
    return {name,state,lat,lon};
  });
  const field = (label,id) => `<tr><th scope="row">${label}</th><td data-a-${id}></td><td data-b-${id}></td></tr>`;
  const html = `<div class="wc-pair" hidden data-pair>
<div class="pair-row"><label for="nearby-town">Is it worth going farther for snow?</label>
<select data-town id="nearby-town" aria-label="Compare Christmas snow with">${others.map((x,i)=>`<option value="${i}">${x.name}</option>`).join('')}</select></div>
<div class="pair-answer" role="status" aria-atomic="true"><strong data-lead></strong><span data-reason></span></div>
<table aria-label="Chance of at least one inch on the ground on Christmas Day">
<thead><tr><th scope="col">Snow on the ground</th><th scope="col" data-a-name></th><th scope="col" data-b-name></th></tr></thead>
<tbody>${field('Dec 25 odds','odds')}${field('1991–2020','usual')}
<tr><th scope="row">Recent depth</th><td><span data-a-pack></span><small data-a-day></small></td><td><span data-b-pack></span><small data-b-day></small></td></tr>
${field('Dec 25 range','range')}${field('Dec 24–25 forecast','weather')}</tbody></table>
<div class="pair-row"><label for="drive-check">Does the drive fit your plans?</label>
<select id="drive-check" data-drive><option value="unknown">Haven’t checked yet</option><option value="fits">Yes, within my limit</option><option value="far">Too far</option></select></div>
<div class="pair-row pair-links"><a data-map target="_blank" rel="noopener noreferrer">Check drive time in Google Maps</a><a data-more></a><a data-nws target="_blank" rel="noopener noreferrer"></a><button type="button" data-again>Refresh readings</button></div>
<details><summary>How to read the comparison</summary>
<p>A white Christmas means at least one inch on the ground on Dec 25. The estimates round to five points, so even 100% is no guarantee. A dash means no usable reading. Nearby stations can differ from town, especially in the mountains.</p>
<p>The range covers the middle 80% of modeled snow depths for Christmas morning. It cannot tell us how precise the percentage is. We look for a lead of at least 15 points, separate ranges and a drive that fits. That cutoff is a planning rule.</p>
<p data-a-sources></p><p data-b-sources></p><p>Contains modified ECMWF open data (IFS ensemble snow depth). © ECMWF, licensed under <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>. Forecast summaries use the National Weather Service.</p>
</details></div>`;
  const literal = x=>JSON.stringify(x).replaceAll('<','\\u003c');
  return {styles,html,script:`<script>(${start})(${literal(home)},${literal(others)},${readTown},${compareTowns})</script>`};
}
