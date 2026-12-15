#!/usr/bin/env node
// Real Chromium checks of the generated White Christmas pages.
// Serve ./public with python3 -m http.server 4173 --directory public before running.
// This exercises the actual HTML/CSS/JS rather than asserting source text alone.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = 'http://127.0.0.1:4173';
const viewports = [360, 390, 768, 1280, 1440];
const routes = [
  ['/national-tools/white-christmas/', 'calculator', 'White Christmas Calculator'],
  ['/national-tools/white-christmas/forecast/', 'forecast', 'Will it snow on Christmas'],
  ['/white-christmas-probability-map/', 'atlas', 'White Christmas probability map'],
  ['/white-christmas-michigan/', 'michigan', 'Will Michigan have a White Christmas'],
  ['/national-tools/white-christmas/cities/buffalo-ny/', 'buffalo', 'Will Buffalo have a White Christmas'],
  ['/national-tools/white-christmas/cities/marquette-mi/', 'marquette', 'Will Marquette have a White Christmas'],
  ['/national-tools/white-christmas/regions/great-lakes-ohio-valley/', 'great-lakes', 'White Christmas around the Great Lakes'],
  ['/national-tools/white-christmas/cities/', 'city-directory', 'White Christmas city guides']
];
const out = path.resolve('browser-qa-artifacts');
fs.mkdirSync(out, { recursive: true });

(async()=>{
const browser = await chromium.launch({ headless: true, ...(process.env.WC_USE_SYSTEM_CHROME ? {channel:'chrome'} : {}), args: ['--no-sandbox'] });
let passed = 0;
const failures = [];
async function check(label, fn) {
  try { await fn(); passed++; process.stdout.write('PASS ' + label + '\n'); }
  catch (e) { failures.push({label, error:e.stack||String(e)}); process.stderr.write('FAIL ' + label + ': ' + e.message + '\n'); }
}
try {
  for (const width of viewports) {
    const context = await browser.newContext({ viewport: {width, height: 900}, reducedMotion:'reduce' });
    const page = await context.newPage();
    for (const [url, id, heading] of routes) {
      await check(width+'px '+id+' structure + overflow', async () => {
        const response = await page.goto(root+url, {waitUntil:'domcontentloaded', timeout:30000});
        assert.equal(response.status(),200,'local generated page HTTP status');
        await page.locator('h1').first().waitFor({ timeout:10000 });
        const h1 = await page.locator('h1').first().innerText();
        assert.ok(h1.toLowerCase().includes(heading.toLowerCase()), 'Unexpected heading: '+h1);
        const metrics= await page.evaluate(() => ({
          width:document.documentElement.clientWidth,
          scrollWidth:document.documentElement.scrollWidth,
          bodyScrollWidth:document.body.scrollWidth
        }));
        assert.ok(metrics.scrollWidth <= width+3, 'Horizontal overflow: '+JSON.stringify(metrics));
        assert.ok(metrics.bodyScrollWidth <= width+3, 'Body overflow: '+JSON.stringify(metrics));
        assert.ok(await page.locator('link[rel="canonical"]').count(), 'Missing canonical');
        assert.ok(await page.locator('script[type="application/ld+json"]').count(), 'Missing Person/article structured metadata');
        if (id==='calculator') {
          const input=page.locator('#wc-location');
          assert.equal(await input.count(),1);
          const box=await input.boundingBox();
          assert.ok(box&&box.width>130&&box.y<400,'Location field is not discoverable in first phone screen: '+JSON.stringify(box));
          const headline=await page.locator('h1').evaluate(el=>el.offsetHeight / parseFloat(getComputedStyle(el).lineHeight));
          assert.ok(headline<=2.1, 'Calculator headline wrapped past two lines');
          assert.ok((await page.locator('#wc-odds-map').boundingBox()).y<540,'Excess space above the comparison');
          assert.ok(await page.locator('#probability').count(),'Estimator result absent');
        }
        if (id==='atlas') {
          const map=page.locator('#noaa-map iframe');
          const m=await map.boundingBox();
          assert.ok(m && m.height>=300 && m.width>=260,'Historical map too small');
          assert.ok(await page.locator('.wc-map-exit a[href*="noaa.maps.arcgis.com"]').count(),'NOAA fallback absent');
          assert.ok(await page.locator('.wc-map-exit a[href*="ncei.noaa.gov"]').count(),'NOAA source absent');
        }
        if (id==='buffalo'||id==='marquette') {
          assert.ok(await page.locator('.wc-city-lens p').isVisible(),'City-specific snow lens hidden');
          assert.ok(await page.locator('[data-wc-season-copy]').count(),'Seasonal state absent');
          assert.equal(await page.locator('#city-drivers').count(),1);
        }
        if (id==='michigan') {
          assert.equal(await page.locator('.wc-mi-decision').count(),2);
          assert.ok(await page.locator('.wc-mi-decision').first().isVisible());
        }
      });
      if (width===390||width===1280) {
        await check(width+'px '+id+' screenshot', async () => {
          if(id==='atlas') await page.waitForTimeout(4500);
          await page.screenshot({path:path.join(out,id+'-'+width+'.png'),animations:'disabled',timeout:30000});
        });
      }
    }
    if (width===390||width===1280) {
      await check(width+'px snowfall-versus-cover A-B-A', async () => {
        await page.goto(root+'/national-tools/white-christmas/forecast/', {waitUntil:'domcontentloaded'});
        const a=page.locator('[data-snow-question="falling"]'),b=page.locator('[data-snow-question="cover"]');
        assert.equal(await a.getAttribute('aria-pressed'),'true');
        await b.click();
        await page.screenshot({path:path.join(out,'forecast-cover-'+width+'.png'),animations:'disabled'});
        assert.equal(await b.getAttribute('aria-pressed'),'true');
        assert.equal(await a.getAttribute('aria-pressed'),'false');
        assert.match(await page.locator('#wc-question-answer-heading').innerText(),/White Christmas/);
        await a.click();
        assert.equal(await a.getAttribute('aria-pressed'),'true');
        assert.equal(await b.getAttribute('aria-pressed'),'false');
        assert.match(await page.locator('#wc-question-answer-heading').innerText(),/snowfall/i);
      });
    }
    await check(width+'px local snowfall keeps Dec 24, stale data and cover estimates separate',async()=>{
      const forecast=await context.newPage();
      try{
        await forecast.clock.setFixedTime(new Date('2026-12-22T14:00:00Z'));
        await forecast.route('**/api/national-geocode?*',r=>r.fulfill({json:{latitude:43.59,longitude:-83.89,place:'Bay City',stateCode:'MI'}}));
        const eve={startTime:'2026-12-24T18:00:00-05:00',shortForecast:'Rain on the eve'};
        const day={startTime:'2026-12-25T06:00:00-05:00',shortForecast:'Chance of snow',precip_probability:60};
        let periods=[eve], updated_at='2026-12-22T13:45:00Z';
        await forecast.route('**/api/national-white-christmas?*',r=>r.fulfill({json:{
          target_date:'2026-12-25',estimate:{probability:91},christmas_forecast:{available:true,periods,updated_at}
        }}));
        await forecast.goto(root+'/national-tools/white-christmas/forecast/',{waitUntil:'domcontentloaded'});
        const field=forecast.locator('#forecast-location'), submit=forecast.locator('.wc-locator button[type=submit]');
        const first=await forecast.locator('[data-snow-question=cover]').boundingBox();
        assert.ok(first.y<(await field.boundingBox()).y && (await submit.boundingBox()).y<730);
        await field.fill('48706');
        async function checkDate(expected){
          await submit.click();
          await forecast.locator('#snow-local a').first().waitFor({timeout:5000});
          const text=await forecast.locator('#snow-local').innerText();
          assert.match(text,expected);
          assert.doesNotMatch(text,/Rain on the eve|%/);
          assert.match(text,/Bay City/);
        }
        await checkDate(/unavailable/);
        periods=[eve,day];
        await checkDate(/6:00 AM local · Chance of snow/);
        updated_at='2026-12-21T13:45:00Z';
        await checkDate(/unavailable/);
        await forecast.locator('[data-snow-question=cover]').click();
        assert.equal(await field.inputValue(),'48706');
        assert.equal(await forecast.locator('#snow-local').innerText(),'');
        assert.match(await submit.innerText(),/cover odds/i);
      }finally{await forecast.close();}
    });
    await check(width+'px current odds map, zero, missing data and ZIP round trip', async()=>{
      let count=0;
      const season=Number(fs.readFileSync(path.join(__dirname,'../public/national-tools/white-christmas/index.html'),'utf8').match(/<h1>White Christmas Calculator (\d{4})/)[1]);
      const place={latitude:43.59,longitude:-83.89,stateCode:"MI",place:"Bay City",query:"48706"};
      await page.route('**/api/national-geocode?*',r=>r.fulfill({json:place}));
      await page.route('**/api/national-white-christmas?*',r=>{
        count++;
        const lat=new URL(r.request().url()).searchParams.get("lat");
        if(lat==="42.332")return r.abort();
        return r.fulfill({json:{target_date:season+"-12-25",retrieved_at:season+"-12-15T17:00:00Z",
          estimate:{probability:lat==="43.59"?45:0,days_until:10,factors:[]},
          climatology:{history:{probability:33}},sources:[]}});
      });
      await page.goto(root+'/national-tools/white-christmas/');
      const buttons=page.locator('.wc-nat-grid button');
      assert.equal(await buttons.count(),12);
      await page.locator('#wc-plot button[aria-label*="unavailable"]').waitFor({timeout:4000});
      assert.equal(count,12);
      assert.equal(await page.locator('#wc-sites circle').count(),12);
      assert.equal(await page.locator('#wc-geography text, #wc-geography line').count(),0);
      assert.equal(await page.locator('#wc-pin-label:visible').count(),1);
      assert.equal(await page.locator('.wc-nat-grid a').count(),12);
      const boxes=await buttons.evaluateAll(all=>all.map(b=>b.getBoundingClientRect().toJSON()));
      for(const [i,a] of boxes.entries()){
        assert.ok(a.width>=44&&a.height>=44);
        for(const b of boxes.slice(i+1))assert.ok(a.right<=b.left||a.left>=b.right||a.bottom<=b.top||a.top>=b.bottom);
      }
      // On a phone an imprecise tap in the Northeast can hit more than one city.
      await page.locator('#wc-sites circle').first().scrollIntoViewIfNeeded();
      const point=await page.locator('#wc-sites circle').first().boundingBox();
      await page.mouse.click(point.x+point.width/2,point.y+point.height/2);
      if(width<=390){
        await page.locator('#wc-neighbors button').filter({hasText:'New York'}).click({timeout:2000});
        assert.match(await page.locator('#wc-picked').innerText(),/New York.*0%/);
      }
      await buttons.nth(1).click();
      assert.match(await page.locator('#wc-picked').innerText(),/Boston.*unavailable/);
      await page.fill('#wc-location','48706');
      await page.press('#wc-location','Enter');
      await page.locator('#wc-my-point[data-local=true][visibility=visible]').waitFor({state:'attached',timeout:4000});
      assert.match(await page.locator('#wc-picked').innerText(),/Bay City.*45%/);
      assert.equal(await page.locator('#probability').textContent(),'45%');
      assert.equal(await page.locator('.wc-trend-standalone').isVisible(),false,'An empty chart should take no space');
      assert.ok((await page.locator('.wc-result-card').boundingBox()).height<650,'Excess space in local result');
      assert.equal(await page.locator('.wc-deep-dive').getAttribute('open'),null);
      await page.locator('.wc-deep-dive > summary').click();
      assert.ok(await page.locator('#driver-grid').isVisible(),'Evidence panel must open');
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Expanded details overflow');
      await page.locator('.wc-deep-dive > summary').click();
      await buttons.first().press('Enter');
      assert.match(await page.locator('#wc-picked').innerText(),/New York.*0%/);
      await page.locator('#wc-map-return').click();
      assert.match(await page.locator('#wc-picked').innerText(),/Bay City.*45%/);
      assert.equal(count,13);
      // Compare real saved dates, including long gaps and same-day replacements.
      const key=await page.evaluate(()=>Object.keys(localStorage).find(k=>k.startsWith('ci-white-christmas-trend-v1|')));
      const visit=(day,probability)=>({day:season+'-'+day,at:season+'-'+day+'T15:00:00Z',probability});
      const history=async rows=>{
        await page.evaluate(([key,rows])=>localStorage.setItem(key,JSON.stringify(rows)),[key,rows]);
        await page.press('#wc-location','Enter');
        await page.locator('#trend-chart-wrap').waitFor({state:'visible',timeout:4000});
      };
      await history([visit('10-01',60)]);
      assert.match(await page.locator('#trend-summary').innerText(),/Down 15 points since Oct 1/);
      assert.equal(await page.locator('#odds-then').textContent(),'60%');
      assert.equal(await page.locator('#odds-now').textContent(),'45%');
      assert.equal(await page.locator('#odds-gap').textContent(),'75 days apart');
      assert.equal(await page.locator('#odds-history-choices').isVisible(),false);
      const panel=page.locator('#odds-history');
      assert.ok(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'Ornaments overflow');
      const dateSize=await panel.locator('#odds-from').evaluate(el=>parseFloat(getComputedStyle(el).fontSize));
      assert.ok(dateSize>=(width>=768?18:12),'The saved date must stay legible inside the ornament');
      await panel.screenshot({path:path.join(out,'ornaments-'+width+'.png'),animations:'disabled'});
      await history([visit('10-01',0),visit('12-09',45),visit('12-10',40),visit('12-15',15)]);
      await page.locator('#trend-list button').first().waitFor({state:'visible',timeout:4000});
      assert.equal(await page.locator('#trend-list time').count(),4,'One entry per saved day');
      assert.match(await page.locator('#trend-summary').innerText(),/Up 5 points/);
      await page.locator('#trend-list button').first().press('Enter');
      assert.equal(await page.locator('#odds-then').textContent(),'0%');
      assert.equal(await page.locator('#odds-amount').textContent(),'45');
      assert.equal(await page.locator('#trend-list [aria-pressed=true]').count(),1);
      await page.locator('#trend-list button').nth(1).click();
      assert.equal(await page.locator('#odds-direction').textContent(),'No change');
      assert.equal(await page.locator('#odds-now').textContent(),'45%');
      assert.equal(count,15,'Date selection must not fetch another forecast');
    });
    await context.close();
  }
  await check('map embed network failure leaves official links',async()=>{
    const context = await browser.newContext({viewport:{width:390,height:850}});
    await context.route('**/noaa.maps.arcgis.com/**',route=>route.abort('failed'));
    const page=await context.newPage();
    await page.goto(root+'/white-christmas-probability-map/',{waitUntil:'domcontentloaded'});
    assert.ok(await page.locator('.wc-map-exit').isVisible());
    assert.ok(await page.locator('.wc-map-exit a').count()>=3);
    await context.close();
  });
  await check('no-JavaScript city/atlas/forecast content and fallback',async()=>{
    const context=await browser.newContext({javaScriptEnabled:false,viewport:{width:390,height:850}});
    const page=await context.newPage();
    for(const route of ['/national-tools/white-christmas/','/white-christmas-probability-map/','/national-tools/white-christmas/cities/buffalo-ny/','/national-tools/white-christmas/forecast/']) {
      await page.goto(root+route,{waitUntil:'domcontentloaded'});
      assert.ok(await page.locator('h1').isVisible(),route+' heading missing');
      assert.ok(await page.locator('main a[href^="/national-tools/white-christmas/"]').count(),route+' has no navigable path');
    }
    await context.close();
  });
} finally {
  await browser.close();
}
fs.writeFileSync(path.join(out,'summary.json'),JSON.stringify({passed,failed:failures.length,failures},null,2)+'\n');
process.stdout.write('\nBrowser QA: '+passed+' passed, '+failures.length+' failed\n');
if(failures.length){for(const f of failures)process.stderr.write(f.label+'\n'+f.error+'\n');process.exitCode=1;}

})().catch(e=>{console.error(e);process.exitCode=1;});
