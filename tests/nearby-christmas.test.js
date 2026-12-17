const test = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {cities} = require('../data/white-christmas-cities.json');
let readTown,compareTowns,nearbyGuide;
test.before(async()=>{({readTown,compareTowns,nearbyGuide} = await import('../scripts/nearby-christmas.mjs'));});
const now=Date.parse('2026-12-17T15:00:00Z');
const iso = h=>new Date(now-h*3600000).toISOString();
const place = {name:'Boise',lat:43.617,lon:-116.201,state:'ID'};
function sample(){
  return {target_date:'2026-12-25',retrieved_at:iso(.3),degraded:false,
    location:{latitude:place.lat,longitude:place.lon,stateCode:place.state},
    estimate:{probability:25,confidence:'moderate'},climatology:{history:{probability:27}},
    current_snowpack:{basis:{kind:'depth',unit:'in',value:0,distance_miles:2,observed_at:iso(8)}},
    ensemble_forecast:{available:true,run:iso(12),valid:'2026-12-25T12:00:00Z',depth_inches:{p10:0,p90:2}}};
}
test('only three published guides include the paired experience and original calculator routes',()=>{
  const seen=[];
  for(const c of cities){
    const html=readFileSync('public/national-tools/white-christmas/cities/'+c.slug+'/index.html','utf8');
    assert.equal(html.includes('data-pair'),!!nearbyGuide(c));
    if (!nearbyGuide(c)) continue;
    seen.push(c.slug);
    assert.match(html,/data-wc-city-live/);
    assert.ok(html.includes('?q='+encodeURIComponent(c.city+', '+c.state)));
    assert.ok(c.nearby.every(([,name])=>html.includes('?q='+encodeURIComponent(name))));
    assert.equal(html.match(/fetch\("\/api\/national-white-christmas/g).length,1);
  }
  assert.deepEqual(seen.sort(),['boise-id','south-lake-tahoe-ca','traverse-city-mi']);
});
test('target, location, age and precision checks preserve a real zero',()=>{
  const view=z=>readTown(z,place,now);
  assert.equal(view(sample()).pack.value,0);
  for(const f of [z=>z.location.stateCode='MI',z=>z.location.latitude++,z=>z.retrieved_at=iso(-1),z=>z.retrieved_at=iso(2),
    z=>z.target_date='2025-12-25',z=>z.estimate.probability=null,z=>z.estimate.probability=101]){
    const d=sample();f(d);assert.ok(view(d).p==null);
  }
  for(const patch of [{unit:'cm'},{value:null},{observed_at:iso(49)},{distance_miles:26},{observed_at:iso(-1)}]){
    const d=sample();Object.assign(d.current_snowpack.basis,patch);assert.equal(view(d).pack,null);
  }
  for(const patch of [{valid:'2025-12-25'},{run:iso(44)},{depth_inches:{p10:8,p90:5}}]){
    const d=sample();Object.assign(d.ensemble_forecast,patch);assert.equal(view(d).range,null);
  }
});
test('change travel, local odds or forecast alone and check the choice or refusal to rank',()=>{
  const a=readTown(sample(),place,now);
  const b={...a,name:'McCall',p:85,range:{p10:4,p90:8}};
  const visit=(patch={},travel='fits')=>compareTowns(a,{...b,...patch},travel).join(' ');
  assert.match(visit(),/within your limit/);
  assert.match(visit({},'unknown'),/travel time/);
  assert.match(visit({},'far'),/Outside/);
  assert.match(visit({range:{p10:2,p90:8}}),/overlap/);
  assert.match(visit({p:35}),/Too close/);
  assert.match(visit({p:25}),/tied/);
  assert.match(visit({p:null}),/Wait for both/);
  assert.match(visit({forecast:{rain_signal:true}}),/thaw/);
  assert.match(visit({run:iso(4)}),/same model/);
  assert.match(visit({partial:true}),/missing or dated/);
  assert.match(visit({pack:null}),/thin/);
  assert.match(compareTowns(b,a,'fits').join(' '),/lower odds/);
  assert.match(compareTowns({...a,ended:true},b,'fits').join(' '),/observations/);
});
