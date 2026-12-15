const test = require('node:test');
const assert = require('node:assert/strict');
const {assessSnowpack} = require('../api/national-white-christmas')._test;
const now = new Date('2026-12-15T14:00Z');
const reading = {value:0,unit:'in',observed_at:'2026-12-14T12:00Z',distance_miles:1.5,elevation_ft:4200,name:'Valley'};
const check = (changes={},other=null,ref=reading)=>assessSnowpack({depth:{...reading,...changes}},other,{station:ref},now);
test('use the nearest depth including measured zero, never water equivalent',()=>{
  const other={station:{...reading,distance_miles:3},snow_depth:{...reading,value:19}};
  assert.equal(check({},other).basis.value,0);
  assert.equal(check({unit:'mm'},other).basis.value,19);
  assert.equal(assessSnowpack({swe:reading},null,null,now).basis,null);
  assert.equal(check({value:null}).basis,null);
});
test('skip stale, future, high terrain, distant and unrepresentative deep observations',()=>{
  for(const [changes,why] of [
    [{observed_at:'2026-12-13T13:59Z'},'time'],[{observed_at:'invalid'},'time'],
    [{observed_at:'2026-12-16T12:00Z'},'time'],[{distance_miles:60.1},'distance'],
    [{elevation_ft:6740,value:19},'terrain'],[{distance_miles:3,value:58.3},'deep']
  ])assert.deepEqual(check(changes),{basis:null,exclusions:[why]});
  assert.equal(check({value:58.3},null,null).basis,null);
  assert.equal(check({value:58.3}).basis.value,58.3);
  assert.equal(check({value:2}).basis.observed_at,reading.observed_at);
});
