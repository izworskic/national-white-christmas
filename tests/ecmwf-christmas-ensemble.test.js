const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const zlib=require("node:zlib");
const ens=require("../lib/ecmwf-christmas-ensemble");
const T=require("../api/national-white-christmas")._test;

const ALPHABET=Array.from({length:92},(_,i)=>String.fromCharCode(35+i)).filter(c=>c!=="\\").join("");
const NULL=ALPHABET[ALPHABET.length-1];
const enc=values=>values.map(v=>v==null?NULL:ALPHABET[v]).join("");
const target=new Date(Date.UTC(2026,11,25,12));
const runAt=new Date(Date.UTC(2026,11,10,12));

// 3x3 grid, 45..44.5 N, -94..-93.5 W. Top-left is "lake" (null).
function payload(over={}){
  const white=[null,40,10, 30,25,0, 50,5,0];
  const p10=white.map(v=>v==null?null:0),p50=white.map(v=>v==null?null:Math.round((v||0)/10)),p90=white.map(v=>v==null?null:Math.round((v||0)/5));
  return {schema:ens.SCHEMA,status:"ok",run:runAt.toISOString(),valid:target.toISOString(),members:50,threshold_inches:1,model:"ECMWF IFS ensemble (ENS), 0.25 degree, perturbed members 1-50",
    attribution:"Contains modified ECMWF open data (IFS ensemble forecast). © European Centre for Medium-Range Weather Forecasts (ECMWF), 2026. Licensed under CC BY 4.0.",license:"CC-BY-4.0",license_url:"https://creativecommons.org/licenses/by/4.0/",
    encoding:{alphabet:ALPHABET,null:NULL,max:ALPHABET.length-2},
    grids:[{name:"test",north:45,south:44.5,west:-94,east:-93.5,dlat:.25,dlon:.25,nlat:3,nlon:3,white:enc(white),p10:enc(p10),p50:enc(p50),p90:enc(p90)}],...over};
}
const gz=p=>zlib.gzipSync(Buffer.from(JSON.stringify(p)));

test("ECMWF ensemble file decodes and answers the nearest land grid point",()=>{
  const p=ens.parsePayload(gz(payload()));
  const f=ens.pointForecast(p,44.75,-93.75,target,new Date(Date.UTC(2026,11,11)));
  assert.equal(f.available,true);
  assert.equal(f.white_members,25);
  assert.equal(f.members,50);
  assert.equal(f.white_fraction,.5);
  assert.equal(f.lead_days,15);
  assert.equal(f.grid_point.latitude,44.75);
  assert.match(f.attribution,/ECMWF/);
  assert.equal(f.license,"CC-BY-4.0");
});

test("ECMWF ensemble lookup skips water points and refuses points outside the grid",()=>{
  const p=ens.parsePayload(gz(payload()));
  const f=ens.pointForecast(p,45,-94,target,runAt);
  assert.equal(f.available,true);
  assert.notDeepEqual([f.grid_point.latitude,f.grid_point.longitude],[45,-94]);
  assert.equal(ens.pointForecast(p,30,-80,target,runAt).reason,"outside_grid");
});

test("ECMWF ensemble is not used when stale, for another date, or missing",()=>{
  const p=ens.parsePayload(gz(payload()));
  assert.equal(ens.pointForecast(p,44.75,-93.75,target,new Date(Date.UTC(2026,11,12,7))).reason,"stale_run");
  assert.equal(ens.pointForecast(p,44.75,-93.75,new Date(Date.UTC(2027,11,25,12)),runAt).reason,"different_target");
  assert.equal(ens.pointForecast(null,44.75,-93.75,target,runAt).reason,"not_published");
  assert.throws(()=>ens.parsePayload(gz(payload({schema:"other"}))),/schema/);
  const bad=payload();bad.grids[0].white="##";
  assert.throws(()=>ens.parsePayload(gz(bad)),/wrong size/);
});

test("ensemble weight grows from 35% at 15 days to 60% at 6 days and is zero beyond range",()=>{
  assert.equal(ens.ensembleWeight(15),.35);
  assert.equal(ens.ensembleWeight(6),.6);
  assert.equal(ens.ensembleWeight(2),.6);
  assert.ok(ens.ensembleWeight(10.5)>.35&&ens.ensembleWeight(10.5)<.6);
  assert.equal(ens.ensembleWeight(16),0);
  assert.equal(ens.ensembleWeight(null),0);
});

test("loadEnsemble treats a missing release file as not yet published and caches the answer",async()=>{
  ens._resetCache();
  let calls=0;
  const p=await ens.loadEnsemble({fetchImpl:async()=>{calls++;return new Response("Not Found",{status:404})},now:1000});
  assert.equal(p,null);
  await ens.loadEnsemble({fetchImpl:async()=>{calls++;throw new Error("should be cached")},now:2000});
  assert.equal(calls,1);
  ens._resetCache();
  const ok=await ens.loadEnsemble({fetchImpl:async()=>new Response(gz(payload()),{status:200}),now:1000});
  assert.equal(ok.members,50);
  // A failed refresh keeps serving the last good file for a few hours.
  const again=await ens.loadEnsemble({fetchImpl:async()=>{throw new Error("network")},now:1000+21*60000});
  assert.equal(again.members,50);
  ens._resetCache();
});

test("medium-range ensemble moves the estimate toward the share of white runs, history still counts",()=>{
  const now=new Date(Date.UTC(2026,11,11,6));
  const base=T.probabilityModel({history:{probability:40},cpc:{},pack:null,forecast:null,target,now,historyConfidence:{level:"low",reason:"t"}});
  const snowy=T.probabilityModel({history:{probability:40},cpc:{},pack:null,forecast:null,ensemble:{available:true,lead_days:15,white_fraction:1,white_members:50,members:50,run:runAt.toISOString()},target,now,historyConfidence:{level:"low",reason:"t"}});
  const bare=T.probabilityModel({history:{probability:40},cpc:{},pack:null,forecast:null,ensemble:{available:true,lead_days:15,white_fraction:0,white_members:0,members:50,run:runAt.toISOString()},target,now,historyConfidence:{level:"low",reason:"t"}});
  assert.equal(base.stage,"snowpack-plus-outlook");
  assert.equal(snowy.stage,"ensemble-forecast-led");
  assert.equal(snowy.confidence,"moderate");
  assert.equal(snowy.raw_probability,61); // 40 * 0.65 + 100 * 0.35
  assert.equal(bare.raw_probability,26); // 40 * 0.65
  const f=snowy.factors.find(x=>x.id==="ecmwf-ens");
  assert.equal(f.effect_points,21);
  assert.equal(f.white_members,50);
  assert.match(f.label,/ECMWF 15-day ensemble \(50 runs\)/);
});

test("unavailable ensemble leaves the estimate unchanged",()=>{
  const now=new Date(Date.UTC(2026,11,11,6));
  const a=T.probabilityModel({history:{probability:40},cpc:{},pack:null,forecast:null,target,now});
  const b=T.probabilityModel({history:{probability:40},cpc:{},pack:null,forecast:null,ensemble:{available:false,reason:"not_published"},target,now});
  assert.deepEqual(a,b);
});

test("inside 8 days the NWS forecast still leads the stage when both are present",()=>{
  const now=new Date(Date.UTC(2026,11,19,12));
  const m=T.probabilityModel({history:{probability:40},cpc:{},pack:null,forecast:{available:true,snow_signal:true,rain_signal:false,max_temperature_f:28,min_temperature_f:15},ensemble:{available:true,lead_days:6,white_fraction:.8,white_members:40,members:50,run:"2026-12-19T00:00:00Z"},target,now,historyConfidence:{level:"high",reason:"t"}});
  assert.equal(m.stage,"short-range-forecast-led");
  assert.ok(m.factors.some(x=>x.id==="nws"));
  assert.ok(m.factors.some(x=>x.id==="ecmwf-ens"));
});

test("the ensemble adds no Vercel function and publishes outside main",()=>{
  const root=path.join(__dirname,"..");
  const vercel=JSON.parse(fs.readFileSync(path.join(root,"vercel.json"),"utf8"));
  assert.deepEqual(Object.keys(vercel.functions).sort(),["api/christmas-page.js","api/national-white-christmas.js"]);
  assert.ok(!fs.existsSync(path.join(root,"api/ecmwf-christmas-ensemble.js")),"helper must stay out of api/, where every file becomes a function");
  const wf=fs.readFileSync(path.join(root,".github/workflows/ecmwf-christmas-forecast.yml"),"utf8");
  assert.match(wf,/cron: "23 \*\/3 1-25 12 \*"/); // every 3 h in Dec 1-25: GitHub skipped or delayed many twice-daily runs
  assert.match(wf,/gh release upload/);
  assert.doesNotMatch(wf,/git push/);
  assert.match(fs.readFileSync(path.join(root,"lib/ecmwf-christmas-ensemble.js"),"utf8"),/releases\/download\/ecmwf-christmas-forecast\/christmas-snow-ensemble\.json\.gz/);
});

test("the estimator page shows the ensemble with ECMWF credit",()=>{
  const html=fs.readFileSync(path.join(__dirname,"../public/national-tools/white-christmas/index.html"),"utf8");
  assert.match(html,/id="ensemble-summary"/);
  assert.match(html,/id="ensemble-attribution"/);
  assert.match(html,/creativecommons\.org\/licenses\/by\/4\.0/);
  assert.match(html,/Contains modified ECMWF open data/);
});

test("estimate endpoint adds the ensemble, its factor and an ECMWF source from December 10",async(t)=>{
  ens._resetCache();
  t.mock.timers.enable({apis:["Date"],now:Date.UTC(2026,11,11,6)});
  const file=gz(payload({grids:[{...payload().grids[0]}]}));
  const realFetch=global.fetch;let ensembleCalls=0;
  global.fetch=async(url)=>{if(String(url)===ens.DEFAULT_URL){ensembleCalls++;return new Response(file,{status:200})}throw new Error("offline test")};
  t.after(()=>{global.fetch=realFetch;ens._resetCache()});
  const handler=require("../api/national-white-christmas");
  let body=null;const res={setHeader(){},status(){return this},json(b){body=b;return this}};
  await handler({method:"GET",query:{lat:"44.75",lon:"-93.75",state:"MN"}},res);
  assert.equal(ensembleCalls,1);
  assert.equal(body.ensemble_forecast.available,true);
  assert.equal(body.ensemble_forecast.white_members,25);
  const src=body.sources.find(s=>/ECMWF/.test(s.source_name));
  assert.equal(src.available,true);
  assert.equal(src.source_status,"ensemble-forecast");
  assert.ok(body.limitations.some(x=>/ECMWF/.test(x)&&/CC BY 4\.0/.test(x)));
});

test("estimate endpoint does not fetch the ensemble more than 16 days out",async(t)=>{
  ens._resetCache();
  t.mock.timers.enable({apis:["Date"],now:Date.UTC(2026,11,6,13)});
  const realFetch=global.fetch;let ensembleCalls=0;
  global.fetch=async(url)=>{if(String(url)===ens.DEFAULT_URL)ensembleCalls++;throw new Error("offline test")};
  t.after(()=>{global.fetch=realFetch;ens._resetCache()});
  const handler=require("../api/national-white-christmas");
  let body=null;const res={setHeader(){},status(){return this},json(b){body=b;return this}};
  await handler({method:"GET",query:{lat:"44.75",lon:"-93.75"}},res);
  assert.equal(ensembleCalls,0);
  assert.equal(body.ensemble_forecast,null);
  assert.equal(body.sources.find(s=>/ECMWF/.test(s.source_name)).source_status,"unavailable");
});

test("an NWS outage inside 8 days returns a degraded estimate instead of failing the whole request",async(t)=>{
  ens._resetCache();
  t.mock.timers.enable({apis:["Date"],now:Date.UTC(2026,11,19,15)});
  const realFetch=global.fetch;
  global.fetch=async()=>{throw new Error("offline test")};
  t.after(()=>{global.fetch=realFetch;ens._resetCache()});
  const handler=require("../api/national-white-christmas");
  let body=null;const res={setHeader(){},status(){return this},json(b){body=b;return this}};
  await handler({method:"GET",query:{lat:"44.75",lon:"-93.75"}},res);
  assert.ok(body&&body.estimate);
  assert.equal(body.degraded,true);
  assert.equal(body.christmas_forecast.available,false);
});

test("ECMWF ensemble lookup picks the nearest land point in miles, not the first ring with land",()=>{
  // 3 x 5 grid; only a one-cell diagonal (40 white) and a two-cell east point (20 white) are land.
  const cells=Array(15).fill(null);cells[1]=40;cells[9]=20;
  const z=cells.map(v=>v==null?null:0);
  const p=ens.parsePayload(gz(payload({grids:[{name:"rings",north:45,south:44.5,west:-94,east:-93,dlat:.25,dlon:.25,nlat:3,nlon:5,white:enc(cells),p10:enc(z),p50:enc(z),p90:enc(z)}]})));
  const f=ens.pointForecast(p,44.75,-93.38,target,new Date(Date.UTC(2026,11,11)));
  assert.equal(f.available,true);
  assert.equal(f.white_members,20);
  assert.deepEqual([f.grid_point.latitude,f.grid_point.longitude],[44.75,-93]);
});

test("ECMWF ensemble refuses a run dated in the future but tolerates a little clock skew",()=>{
  const p=ens.parsePayload(gz(payload()));
  const f=ens.pointForecast(p,44.75,-93.75,target,new Date(runAt.getTime()-2*3600000));
  assert.equal(f.available,false);
  assert.equal(f.reason,"future_run");
  assert.equal(ens.pointForecast(p,44.75,-93.75,target,new Date(runAt.getTime()-10*60000)).available,true);
});

test("the publish check judges the file against the real clock",()=>{
  const {spawnSync}=require("node:child_process");
  const os=require("node:os");
  // 1-degree all-land grid over the five sample cities.
  const nlat=30,nlon=80,n=nlat*nlon,cells=Array(n).fill(25),z=Array(n).fill(0);
  const file=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"wc-check-")),"ens.json.gz");
  fs.writeFileSync(file,gz(payload({grids:[{name:"us",north:62,south:33,west:-150,east:-71,dlat:1,dlon:1,nlat,nlon,white:enc(cells),p10:enc(z),p50:enc(z),p90:enc(z)}]})));
  const run=now=>spawnSync(process.execPath,[path.join(__dirname,"../scripts/check-ecmwf-christmas-file.cjs"),file],{env:{...process.env,WC_ECMWF_CHECK_NOW:now.toISOString()},encoding:"utf8"});
  assert.equal(run(new Date(runAt.getTime()+3600000)).status,0);
  const future=run(new Date(runAt.getTime()-2*3600000));
  assert.notEqual(future.status,0);assert.match(future.stderr,/future_run/);
  const stale=run(new Date(runAt.getTime()+43*3600000));
  assert.notEqual(stale.status,0);assert.match(stale.stderr,/stale_run/);
});

test("the forecast build step fails the job when the builder crashes",()=>{
  const wf=fs.readFileSync(path.join(__dirname,"../.github/workflows/ecmwf-christmas-forecast.yml"),"utf8");
  assert.match(wf,/id: build\n(?:.*\n)*?\s+shell: bash\n/);
});
