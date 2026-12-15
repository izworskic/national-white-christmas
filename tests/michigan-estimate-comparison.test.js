const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const html = fs.readFileSync("public/white-christmas-michigan/index.html", "utf8");
const script = html.split("<script>").at(-1).split("</script>")[0];

async function compare(data, stations=null) {
  const elements = {};
  const node = (map, key) => map[key] ||= {style:{setProperty(){}},setAttribute(){}};
  const cards = data.map((d,i) => {
    const fields = {"[data-town]":{textContent:"City "+i}};
    return {dataset:{lat:42+i,lon:-83}, querySelector:key=>node(fields,key)};
  });
  elements["[data-wc-mi-live]"] = {querySelectorAll:()=>cards};
  const find = key=>node(elements,key);
  vm.runInNewContext(script, {
    document:{querySelector:find,getElementById:find},window:{fetch:true},
    fetch:async url=>({ok:true,json:()=>url==="/api/michigan-snow-depth"?stations:data[Number(new URL(url,"https://example.org").searchParams.get("lat"))-42]}),
    URLSearchParams,AbortController,setTimeout,clearTimeout,Date:class extends Date {
      static now(){return Date.parse("2026-12-15T18:00:00Z")}
    }
  });
  await new Promise(resolve=>setImmediate(resolve));
  return {summary:find("mi-summary").textContent, get:(i,k)=>cards[i].querySelector("[data-"+k+"]").textContent};
}

const base={target_date:"2026-12-25",retrieved_at:"2026-12-15T17:00:00Z",estimate:{probability:0},
  current_snowpack:{basis:{kind:"depth",value:0},nohrsc:{depth:{value:0,unit:"in",distance_miles:2,observed_at:"2026-12-14T15:00:00Z"}}}};

test("Michigan rows preserve genuine zeroes and exclude unavailable or wrong-year estimates from the range", async ()=>{
  const {summary,get}=await compare([base,{...base,estimate:{probability:85}},{...base,estimate:{probability:null}},
    {...base,target_date:"2025-12-25"},{...base,retrieved_at:"2026-12-13T05:00:00Z"},null]);
  assert.match(summary,/0% in City 0 to 85% in City 1/);
  assert.equal(get(0,"depth"),"0 in");
  for(let i=2;i<6;i++)assert.equal(get(i,"wc-mi-pct"),"—");
});
test("station evidence must be recent, nearby, numeric and corroborated by the depth basis", async ()=>{
  const withDepth=props=>({...base,current_snowpack:{...base.current_snowpack,nohrsc:{depth:{...base.current_snowpack.nohrsc.depth,...props}}}});
  const {summary,get}=await compare([withDepth({distance_miles:26}),withDepth({observed_at:"2026-12-09T05:00:00Z"}),withDepth({value:null}),
    {...base,current_snowpack:{...base.current_snowpack,basis:{kind:"swe",value:0}}}]);
  assert.match(summary,/All 4 reporting cities/);
  for(let i=0;i<4;i++)assert.equal(get(i,"observed"),"No reading");
  assert.match((await compare([null,{}])).summary,/unavailable/);
});

test("Michigan station map updates only the context column, without changing Christmas probability", async ()=>{
  const feed={checked:"2026-12-15T17:30Z",dates:["2026-12-14","2026-12-15"],rows:[
    {name:"Missing",lat:42,lon:-83,days:[[0,0],[null,7]]},
    {name:"Nearby",lat:42.1,lon:-83,days:[[0,0],[4,3.8]]},
    {name:"Farther",lat:42.2,lon:-83,days:[[0,0],[6,3]]},
    {name:"Trace",lat:43,lon:-83,days:[[0,0],["T",0]]}
  ]};
  const {get}=await compare([base,null,base],feed);
  assert.equal(get(0,"depth"),"4 in");
  assert.equal(get(0,"wc-mi-pct"),"0%");
  assert.equal(get(0,"observed"),"Dec 15");
  assert.equal(get(1,"depth"),"Trace");
  assert.equal(get(1,"wc-mi-pct"),"—");
  assert.equal(get(2,"observed"),"Dec 14");
  for(const bad of [{checked:"2026-12-14T14:00Z"},{dates:["2026-12-13","2026-12-14"]}]){
    assert.equal((await compare([base],{...feed,...bad})).get(0,"observed"),"Dec 14");
  }
});
