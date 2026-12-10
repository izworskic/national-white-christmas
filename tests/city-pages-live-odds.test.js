const test=require("node:test");const assert=require("node:assert/strict");const fs=require("node:fs");const path=require("node:path");
const root=path.join(__dirname,"..");
const data=JSON.parse(fs.readFileSync(path.join(root,"data/white-christmas-cities.json"),"utf8"));
test("every city guide answers this year's question with a live estimate from the existing API",()=>{
  for(const c of data.cities){
    assert.ok(Number.isFinite(c.lat)&&Number.isFinite(c.lon),"coordinates for "+c.slug);
    assert.ok(c.lat>17&&c.lat<72&&c.lon<-64&&c.lon>-180,"U.S. coordinates for "+c.slug);
    const html=fs.readFileSync(path.join(root,"public/national-tools/white-christmas/cities",c.slug,"index.html"),"utf8");
    assert.match(html,new RegExp('data-wc-city-live data-lat="'+c.lat+'" data-lon="'+c.lon+'"'));
    assert.match(html,/Will .+ have a White Christmas this year\?<\/h2>/);
    assert.match(html,/fetch\("\/api\/national-white-christmas\?"/);
    assert.match(html,/An estimate is not a forecast/);
    assert.match(html,/The live estimate is unavailable right now/);
    const d=html.match(/<meta name="description" content="([^"]+)"/)[1];
    assert.ok(d.length<=155,c.slug+" description "+d.length);
    assert.ok(html.indexOf('id="this-year"')<html.indexOf("wc-support-cta"),"answer before the calculator prompt");
  }
});
test("live block never sends place data to analytics",()=>{
  const gen=fs.readFileSync(path.join(root,"scripts/generate-white-christmas-city-pages.mjs"),"utf8");
  assert.doesNotMatch(gen,/gtag\(/);
});
test("calculator hub answers the national this-year question and links into city guides",()=>{
  const hub=fs.readFileSync(path.join(root,"public/national-tools/white-christmas/index.html"),"utf8");
  assert.match(hub,/<h2 id="wc-nat-live-title">What are the chances of a White Christmas this year\?<\/h2>/);
  const cards=hub.match(/class="wc-card wc-nat-city" href="\/national-tools\/white-christmas\/cities\/[a-z-]+\/"/g)||[];
  assert.equal(cards.length,12);
  for(const c of cards){const slug=c.match(/cities\/([a-z-]+)\//)[1];assert.ok(fs.existsSync(path.join(root,"public/national-tools/white-christmas/cities",slug,"index.html")),slug);}
  assert.match(hub,/Estimate unavailable/);
});
