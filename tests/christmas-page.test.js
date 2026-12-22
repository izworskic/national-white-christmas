'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {compose,points,handler}=require('../lib/christmas-page');
const html=fs.readFileSync('public/national-tools/white-christmas/index.html','utf8');
const now=Date.parse('2026-12-22T14:00:00Z');
const target='2026-12-25';
const history=()=>({history:{probability:33.3}});
const packet=()=>points.map(([,a,b,s],i)=>({retrieved_at:new Date(now-900000).toISOString(),
  target_date:target,location:{latitude:+a,longitude:+b,stateCode:s},estimate:{probability:[70,0][i]}}));
test('national examples match map coordinates, never a presumed local result',()=>{
  for(const [,a,b,s] of points) assert.ok(html.includes('data-lat="'+a+'" data-lon="'+b+'" data-state="'+s+'"'));
  const out=compose(html,packet(),now,target,history);
  assert.match(out,/Grand Rapids 70% · Chicago 0%/);
  assert.match(out,/Dec 22.*EST/);
  assert.equal(out.replace(/<p id="wc-first-comparison">.*?<\/p>/,''),html);
  assert.equal(compose(html,packet(),now,'2027-12-25',history),html);
});
test('late, mismatched, null or unsafe inputs never mix a forecast with a normal',()=>{
  for (const bad of [{estimate:{probability:null}},{estimate:{probability:'<img>'}},{location:{}},
    {target_date:'2025-12-25'}, {retrieved_at:new Date(now+1).toISOString()},{retrieved_at:new Date(now-3600000).toISOString()}]){
    const data=packet();Object.assign(data[0],bad);
    const out=compose(html,data,now,target,history);
    assert.match(out,/Christmas snow cover, 1991–2020/);
    assert.ok(!out.includes('Grand Rapids 70%'));
  }
  assert.equal(compose(html,[null,null],now,target,()=>null),html);
});
test('only map endpoints, graceful source failure, preserved shell and cache',async()=>{
  const urls=[];
  const run=handler(()=>html,history,()=>new Date(target),async(u,o)=>{
    assert.ok(o.signal);urls.push(u);throw Error('offline');
  },()=>now);
  const res={setHeader(k,v){this[k]=v},status(n){this.code=n;return this},send(s){this.body=s}};
  await run({method:'GET',query:{lat:'1',state:'ME'}},res);
  assert.equal(res.code,200);
  assert.match(res.body,/Grand Rapids 33%/);
  assert.ok(res.body.includes('rel="canonical"'));
  assert.match(res['Cache-Control'],/s-maxage=300/);
  assert.equal(urls.length,2);
  assert.ok(urls.every(u=>u.startsWith('https://chrisizworski.com/api/national-white-christmas?lat=4')));
});
test('production station lookup supplies real fallback figures and the season rolls in UTC',()=>{
  const {pageSources:s}=require('../api/national-white-christmas');
  for(const [,lat,lon] of points) assert.ok(Number.isFinite(s.storedClimatology(+lat,+lon)?.history?.probability));
  assert.equal(s.christmasTarget(new Date('2026-12-26T00:00:00Z')).getUTCFullYear(),2027);
  assert.ok(require('../vercel.json').functions['api/christmas-page.js'].includeFiles.endsWith('/white-christmas/index.html'));
});
