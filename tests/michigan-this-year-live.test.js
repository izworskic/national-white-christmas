const test=require("node:test");const assert=require("node:assert/strict");const fs=require("node:fs");const path=require("node:path");
const mi=fs.readFileSync(path.join(__dirname,"../public/white-christmas-michigan/index.html"),"utf8");

test("Michigan page answers the this-year question with live city estimates from the existing API",()=>{
  assert.match(mi,/<h2 id="wc-mi-live-title">Will Michigan have a White Christmas this year\?<\/h2>/);
  const cards=mi.match(/class="wc-card wc-mi-live-city" data-lat="[-0-9.]+" data-lon="[-0-9.]+"/g)||[];
  assert.equal(cards.length,6,"six Michigan city cards with coordinates");
  for(const c of cards){const lat=Number(c.match(/data-lat="([-0-9.]+)"/)[1]),lon=Number(c.match(/data-lon="([-0-9.]+)"/)[1]);assert.ok(lat>41.6&&lat<48.3&&lon>-90.5&&lon<-82.1,"card coordinates are inside Michigan");}
  assert.match(mi,/fetch\("\/api\/national-white-christmas\?"/);
  assert.match(mi,/state:"MI"/);
  assert.doesNotMatch(mi,/gtag\([^)]*(lat|lon)/,"no coordinates sent to analytics");
});

test("live block degrades honestly and stays labeled as an estimate",()=>{
  assert.match(mi,/Estimate unavailable right now/);
  assert.match(mi,/An estimate is not a forecast/);
  assert.match(mi,/e\.probability==null/);
  assert.ok(mi.indexOf('id="michigan-this-year"')<mi.indexOf("34.7% historical probability"),"this-year answer comes before historical cards");
});

test("Michigan description targets the this-year question within search length",()=>{
  const d=mi.match(/<meta name="description" content="([^"]+)"/)[1];
  assert.match(d,/^Will Michigan have a white Christmas this year\?/);
  assert.ok(d.length<=155);
});
