const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const data=require('../data/white-christmas-cities.json');
test('only the five pilot guides link to their matching My Winter town after the Christmas answer',()=>{
  const towns=new Set(['traverse-city-mi','south-lake-tahoe-ca','boise-id','lake-placid-ny','spokane-wa']);
  for(const c of data.cities){
    const file='public/national-tools/white-christmas/cities/'+c.slug+'/index.html';
    const html=fs.readFileSync(file,'utf8');
    const refs=Array.from(html.matchAll(/href="(\/my-winter\/[^"]*)"/g),m=>m[1]);
    assert.ok(html.includes('rel="canonical" href="https://chrisizworski.com/national-tools/white-christmas/cities/'+c.slug+'/"'));
    if(!towns.delete(c.slug)){assert.deepEqual(refs,[]);continue;}
    assert.deepEqual(refs,['/my-winter/#place='+c.slug]);
    const at=html.indexOf('data-winter-report');
    assert.ok(at>html.indexOf('wc-support-cta')&&at>html.indexOf('data-wc-city-live'));
    assert.ok(html.slice(at).includes('See '+c.city+'’s report'));
  }
  assert.equal(towns.size,0);
});
