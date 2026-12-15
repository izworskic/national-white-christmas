const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');

const html=fs.readFileSync('public/national-tools/white-christmas/index.html','utf8');
const section=(start,end)=>html.slice(html.indexOf(start),html.indexOf(end,html.indexOf(start)));
const model=section('const TREND_PREFIX=','function renderHeroCountdown(')+
  section('function trendKey(','function renderTrend(');
function openHistory(initial=[],blocked=false){
  let stored=JSON.stringify(initial);
  const localStorage={
    getItem(){if(blocked)throw Error('disabled');return stored},
    setItem(key,value){
      assert.equal(key,'ci-white-christmas-trend-v1|bay city|mi');
      if(blocked)throw Error('disabled');
      stored=value;
    }
  };
  const context={localStorage,N:{locationKey:()=> 'bay city|mi'}};
  vm.runInNewContext(model,context);
  return {
    save:(at,probability)=>context.saveTrend({},{retrieved_at:at,estimate:{probability}}),
    points:()=>JSON.parse(stored),
    change:context.trendChange
  };
}
const at=(day)=>'2026-12-'+String(day).padStart(2,'0')+'T16:00:00Z';

test('legacy dates retain true elapsed time across a gap and daylight saving time',()=>{
  const {save,change}=openHistory([{at:'2026-10-01T15:00:00Z',day:'2026-10-01',probability:60}]);
  const {rows}=save(at(10),40);
  assert.equal(rows.length,2);
  assert.equal(change(...rows).days,70);
  assert.equal(change(...rows).summary,'Down 20 points');
});

test('a missing probability cannot become zero, overwrite history or display an old comparison',()=>{
  const {save,points}=openHistory();
  save(at(1),0);save(at(2),100);
  for(const p of [null,'',undefined,-1,101,NaN]){
    assert.equal(save(at(3),p).rows.length,0);
  }
  assert.equal(save('invalid date',50).rows.length,0);
  assert.deepEqual(points().map(p=>p.probability),[0,100]);
});

test('one local reading per day, last 12 days only, with no rollback on stale data',()=>{
  const {save,points,change}=openHistory([null,{at:at(1),probability:null}]);
  for(let n=1;n<=15;n++)save(at(n),30);
  save(at(15),31);
  assert.equal(points().length,12);
  assert.equal(points()[0].day,'2026-12-04');
  assert.equal(change(...points().slice(-2)).summary,'Up 1 point');
  assert.equal(save(at(8),65).rows.length,0);
  assert.equal(points().at(-1).probability,31);
});

test('Christmas seasons are separate and storage denial does not break lookup',()=>{
  const {save}=openHistory();
  save(at(25),50);
  assert.equal(save(at(26),45).rows.length,1);
  const denied=openHistory([],true).save(at(15),65);
  assert.equal(denied.saved,false);
  assert.equal(denied.rows.length,1);
});
