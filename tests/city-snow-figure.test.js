const {test}=require('node:test'),assert=require('node:assert/strict');
test('52 city figures preserve station denominators, dates and source counts',async()=>{
 const {snowFigure}=await import('../scripts/city-snow-figure.mjs');
 const data=require('../data/white-christmas-cities.json'),src=require('../data/christmas-station-baselines.json');
 assert.equal(data.cities.length,52);
 for(const c of data.cities){
  const url='https://chrisizworski.com/national-tools/white-christmas/cities/'+c.slug+'/';
  const {rows,svg,image,html}=snowFigure(c,url);
  assert.ok(rows[0].distance<=rows[1].distance&&rows[1].distance<=40);
  for(const r of rows){
   assert.ok(src.stations.some(s=>s[0]===r.sid&&s[7]===r.n&&s[8]===r.white));
   assert.ok(svg.includes(r.white+' / '+r.n));
  }
  assert.ok(image.contentUrl.startsWith(url)&&html.includes(image.contentUrl));
  assert.ok(svg.includes('1991–2020')&&!svg.includes('<script'));
  if(c.slug==='buffalo-ny')assert.deepEqual(rows.map(x=>[x.white,x.n]),[[20,30],[18,30]]);
 }
});
