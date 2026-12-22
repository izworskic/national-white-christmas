const { finite, sourceMeta } = require("@izworskic/national-outdoor-core");
const snow = require("@izworskic/national-snowpack-melt/contract");
const ecmwf = require("../lib/ecmwf-christmas-ensemble");

const ACIS_MULTI = "https://data.rcc-acis.org/MultiStnData";
const HISTORY_SEARCH_RADII_MILES = [50, 100, 175];
const HISTORY_RADIUS_MILES = HISTORY_SEARCH_RADII_MILES[HISTORY_SEARCH_RADII_MILES.length - 1];
const HISTORY_SINGLE_STRONG_YEARS = 25;
const HISTORY_SINGLE_MODERATE_YEARS = 20;
const HISTORY_MIN_USABLE_YEARS = 15;
const HISTORY_BLEND_MAX_STATIONS = 4;
const HISTORY_BLEND_MIN_STATIONS = 2;
const HISTORY_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
// Last Christmas whose snow depth reports are reliably in ACIS. Christmas Y counts from February 1
// of Y+1, after cooperative observers' December forms have arrived. The 1991-2020 baseline that
// drives the estimate never moves; only the "recent 10 years" side figure rolls forward.
function historyEndYear(now=new Date()){const y=now.getUTCFullYear();return now.getUTCMonth()>=1?y-1:y-2;}
const CPC_SEASON_TEMP = "https://mapservices.weather.noaa.gov/vector/rest/services/outlooks/cpc_sea_temp_outlk/MapServer";
const CPC_SEASON_PRECIP = "https://mapservices.weather.noaa.gov/vector/rest/services/outlooks/cpc_sea_precip_outlk/MapServer";
const CPC_MONTH_TEMP = "https://mapservices.weather.noaa.gov/vector/rest/services/outlooks/cpc_mthly_temp_outlk/MapServer";
const CPC_MONTH_PRECIP = "https://mapservices.weather.noaa.gov/vector/rest/services/outlooks/cpc_mthly_precip_outlk/MapServer";
const NWS_POINTS = "https://api.weather.gov/points";
const UA = "ChrisIzworskiWhiteChristmas/1.1 (+https://chrisizworski.com/national-tools/white-christmas/)";
const historyCache = new Map();

function clamp(v,min,max){ return Math.min(max,Math.max(min,v)); }
function round5(v){ return Math.round(v/5)*5; }
function rad(v){ return Number(v)*Math.PI/180; }
function miles(a,b,c,d){
  const lat1=finite(a,-90,90),lon1=finite(b,-180,180),lat2=finite(c,-90,90),lon2=finite(d,-180,180);
  if([lat1,lon1,lat2,lon2].some(v=>v==null))return Infinity;
  const dl=rad(lat2-lat1),dn=rad(lon2-lon1);
  const x=Math.sin(dl/2)**2+Math.cos(rad(lat1))*Math.cos(rad(lat2))*Math.sin(dn/2)**2;
  return 3958.7613*2*Math.atan2(Math.sqrt(x),Math.sqrt(1-x));
}
async function fetchJson(url,options={},timeout=5000){
  const response=await fetch(url,{
    ...options,
    headers:{accept:"application/json", "user-agent":UA, ...(options.headers||{})},
    signal:AbortSignal.timeout(timeout)
  });
  const body=await response.text();
  if(!response.ok)throw new Error(new URL(url).hostname+" returned "+response.status);
  try{return JSON.parse(body)}catch{throw new Error(new URL(url).hostname+" returned non-JSON")}
}
async function postAcis(url,body,timeout=7000){
  const params=new URLSearchParams({params:JSON.stringify(body)});
  return fetchJson(url,{method:"POST",headers:{"content-type":"application/x-www-form-urlencoded"},body:params.toString()},timeout);
}
function bbox(lat,lon,milesRadius=140){
  const dy=milesRadius/69, dx=milesRadius/(69*Math.max(.25,Math.cos(rad(lat))));
  return [lon-dx,lat-dy,lon+dx,lat+dy].map(v=>Math.round(v*10000)/10000);
}
function sidFor(meta){
  const sids=Array.isArray(meta&&meta.sids)?meta.sids:[];
  return sids.find(x=>/\s6$/.test(String(x)))||sids.find(Boolean)||meta&&meta.uid||null;
}
function stationRows(payload){
  const list=Array.isArray(payload&&payload.meta)?payload.meta:[];
  return list.map(row=>{
    const ll=Array.isArray(row.ll)?row.ll:[null,null];
    return {name:row.name||"Climate station",state:row.state||null,longitude:finite(ll[0],-180,180),latitude:finite(ll[1],-90,90),elevation_ft:finite(row.elev),sid:sidFor(row),valid_daterange:row.valid_daterange||null};
  }).filter(row=>row.sid&&row.latitude!=null&&row.longitude!=null);
}
// Positional records are meaningful only for the complete requested interval.
function snowDepth(raw){
  if(raw==="T")return 0;
  if(typeof raw!=="number"&&typeof raw!=="string")return null;
  if(typeof raw==="string"&&!/^\d+(?:\.\d+)?$/.test(raw.trim()))return null;
  const v=Number(raw);
  return Number.isFinite(v)&&v>=0?v:null;
}
function annualSnowRows(payload,startYear=1991,endYear=historyEndYear()){
  const data=Array.isArray(payload&&payload.data)?payload.data:[];
  const looksDated=row=>Array.isArray(row)&&typeof row[0]==="string"&&/^\d{4}-/.test(row[0]);
  const dated=data.some(looksDated);
  if(!dated&&data.length!==endYear-startYear+1)return [];
  return data.flatMap((row,index)=>{
    if(!Array.isArray(row))return [];
    if(dated){
      if(!looksDated(row)||!/^\d{4}-12-25$/.test(row[0]))return [];
      const year=Number(row[0].slice(0,4));
      if(year<startYear||year>endYear)return [];
      return [{year,value:snowDepth(row[1])}];
    }
    return [{year:startYear+index,value:snowDepth(row[0])}];
  });
}
function uniqueChristmasYears(rows,endYear=historyEndYear()){
  const byYear=new Map();
  for(const row of rows){
    if(!row||!Number.isInteger(row.year)||row.year<1991||row.year>endYear)continue;
    const value=snowDepth(row.value);
    if(!byYear.has(row.year))byYear.set(row.year,new Set());
    byYear.get(row.year).add(value);
  }
  // Repeated identical reports count once; conflicting reports are ambiguous.
  return [...byYear].filter(([,values])=>values.size===1&&!values.has(null)).map(([year,values])=>({year,value:[...values][0]}));
}
function historicalSummary(rows,minYears=HISTORY_MIN_USABLE_YEARS,endYear=historyEndYear()){
  const unique=uniqueChristmasYears(rows,endYear);
  const baseline=unique.filter(r=>r.year>=1991&&r.year<=2020);
  const recent=unique.filter(r=>r.year>=endYear-9&&r.year<=endYear);
  const white=baseline.filter(r=>r.value>=1).length;
  const recentWhite=recent.filter(r=>r.value>=1).length;
  if(baseline.length<minYears)return null;
  return {probability:Math.round(white/baseline.length*1000)/10,valid_years:baseline.length,white_years:white,coverage_ratio:Math.round(baseline.length/30*1000)/1000,recent_probability:recent.length>=7?Math.round(recentWhite/recent.length*1000)/10:null,recent_valid_years:recent.length,recent_white_years:recentWhite,recent_window:`${endYear-9}-${endYear}`,definition:"At least 1 inch of snow depth on December 25",normal_period:"1991-2020"};
}
function stationQuality(candidate){
  const years=candidate.history.valid_years;
  const distance=candidate.station.distance_miles;
  const coverage=clamp(years/30,0,1);
  const distanceScore=1-clamp(distance/HISTORY_RADIUS_MILES,0,1);
  return Math.round((coverage*.7+distanceScore*.3)*1000)/1000;
}
function candidateFromRecord(record,lat,lon,radius){
  const meta=record&&record.meta||{};
  const ll=Array.isArray(meta.ll)?meta.ll:[null,null];
  const latitude=finite(ll[1],-90,90),longitude=finite(ll[0],-180,180);
  if(latitude==null||longitude==null)return null;
  const distance=miles(lat,lon,latitude,longitude);
  if(!Number.isFinite(distance)||distance>radius)return null;
  const history=historicalSummary(annualSnowRows({data:record.data},1991));
  if(!history)return null;
  const candidate={station:{name:meta.name||"Climate station",state:meta.state||null,latitude,longitude,elevation_ft:finite(meta.elev),sid:sidFor(meta),distance_miles:Math.round(distance*10)/10},history};
  candidate.quality_score=stationQuality(candidate);
  return candidate;
}
function chooseSingleStation(candidates){
  const strong=candidates.filter(c=>c.history.valid_years>=HISTORY_SINGLE_STRONG_YEARS);
  if(strong.length)return strong.sort((a,b)=>b.quality_score-a.quality_score||a.station.distance_miles-b.station.distance_miles)[0];
  const moderate=candidates.filter(c=>c.history.valid_years>=HISTORY_SINGLE_MODERATE_YEARS);
  if(moderate.length)return moderate.sort((a,b)=>b.quality_score-a.quality_score||a.station.distance_miles-b.station.distance_miles)[0];
  return null;
}
function weightedBlend(candidates){
  const selected=[...candidates].sort((a,b)=>b.quality_score-a.quality_score||a.station.distance_miles-b.station.distance_miles).slice(0,HISTORY_BLEND_MAX_STATIONS);
  if(selected.length<HISTORY_BLEND_MIN_STATIONS)return null;
  let weightTotal=0,probabilityTotal=0,recentTotal=0,recentWeight=0;
  for(const c of selected){
    const distanceWeight=1/(1+Math.pow(c.station.distance_miles/55,1.35));
    const yearsWeight=clamp(c.history.valid_years/30,.5,1);
    const w=distanceWeight*yearsWeight;
    weightTotal+=w; probabilityTotal+=c.history.probability*w;
    if(c.history.recent_probability!=null){recentWeight+=w;recentTotal+=c.history.recent_probability*w;}
  }
  if(!weightTotal)return null;
  const probs=selected.map(c=>c.history.probability);
  const spread=Math.max(...probs)-Math.min(...probs);
  const effectiveYears=Math.round(selected.reduce((n,c)=>n+c.history.valid_years,0)/selected.length);
  return {station:null,stations:selected.map(c=>({...c.station,valid_years:c.history.valid_years,probability:c.history.probability,quality_score:c.quality_score})),baseline_type:"regional_blend",history:{probability:Math.round(probabilityTotal/weightTotal*10)/10,valid_years:effectiveYears,white_years:null,coverage_ratio:Math.round(clamp(effectiveYears/30,0,1)*1000)/1000,recent_probability:recentWeight?Math.round(recentTotal/recentWeight*10)/10:null,recent_valid_years:null,recent_white_years:null,definition:"At least 1 inch of snow depth on December 25",normal_period:"1991-2020",station_probability_spread:Math.round(spread*10)/10}};
}
function historicalConfidence(climatology){
  if(!climatology||!climatology.history)return {level:"unavailable",score:0,reason:"no_usable_history"};
  const h=climatology.history;
  if(climatology.baseline_type==="single_station"){
    const d=climatology.station&&climatology.station.distance_miles;
    if(h.valid_years>=25&&d<=60)return {level:"high",score:.9,reason:"strong_nearby_station"};
    if(h.valid_years>=20&&d<=100)return {level:"moderate",score:.72,reason:"good_single_station"};
    return {level:"low",score:.55,reason:"sparse_or_distant_station"};
  }
  const spread=finite(h.station_probability_spread,0,100);
  if(h.valid_years>=22&&spread!=null&&spread<=20)return {level:"moderate",score:.68,reason:"regional_station_agreement"};
  return {level:"low",score:.48,reason:"regional_blend_uncertainty"};
}
function historyCacheKey(lat,lon){ return `${Math.round(lat*4)/4},${Math.round(lon*4)/4}`; }
function getCachedHistory(lat,lon){
  const key=historyCacheKey(lat,lon),hit=historyCache.get(key);
  if(!hit||Date.now()-hit.saved_at>HISTORY_CACHE_TTL_MS){if(hit)historyCache.delete(key);return null;}
  return {...hit.value,cache_status:"last-known-good"};
}
function putCachedHistory(lat,lon,value){if(value&&value.history)historyCache.set(historyCacheKey(lat,lon),{saved_at:Date.now(),value});}
async function queryAcisRadius(lat,lon,radius,timeout=7500){
  const box=bbox(lat,lon,radius).join(",");
  try{
    const metaPayload=await postAcis("https://data.rcc-acis.org/StnMeta",{bbox:box,sdate:"1991-12-25",edate:"2020-12-25",meta:["name","state","sids","ll","elev","uid"]},Math.min(3500,timeout));
    const scored=(Array.isArray(metaPayload&&metaPayload.meta)?metaPayload.meta:[]).map(m=>{
      const sids=Array.isArray(m&&m.sids)?m.sids:[];
      const ghcn=sids.find(s=>/^US[WC][0-9A-Z]+\s+6$/.test(String(s)))||sids.find(s=>!/^US1/.test(String(s))&&/\s(2|6|9)$/.test(String(s)));
      if(!ghcn)return null;
      const ll=Array.isArray(m.ll)?m.ll:[null,null];
      const d=miles(lat,lon,ll[1],ll[0]);
      if(!Number.isFinite(d)||d>radius)return null;
      return {sid:ghcn,score:(/^USW/.test(ghcn)?0:4)+d};
    }).filter(Boolean).sort((a,b)=>a.score-b.score).slice(0,16);
    if(scored.length){
      return await postAcis(ACIS_MULTI,{sids:scored.map(x=>x.sid).join(","),sdate:"1991-12-25",edate:`${historyEndYear()}-12-25`,meta:["name","state","sids","ll","elev","uid"],elems:[{name:"snwd",interval:[1,0,0],duration:1}]},timeout);
    }
  }catch(_metaErr){/* fall back to bbox MultiStnData */}
  return postAcis(ACIS_MULTI,{bbox:box,sdate:"1991-12-25",edate:`${historyEndYear()}-12-25`,meta:["name","state","sids","ll","elev","uid"],elems:[{name:"snwd",interval:[1,0,0],duration:1}]},timeout);
}
// Stored 1991-2020 Christmas snow-depth history for U.S. stations, built from RCC-ACIS by
// scripts/build-christmas-station-baselines.cjs. The record never changes, so reading it from disk
// removes the live search's timeouts and partial answers. Same radii, selection and blend as the
// live path; live ACIS remains the fallback when no stored station qualifies.
let storedStations,storedRecentWindow=null;
function loadStoredStations(){
  if(storedStations!==undefined)return storedStations;
  try{
    const file=require("../data/christmas-station-baselines.json");
    storedStations=Array.isArray(file&&file.stations)?file.stations:[];
    storedRecentWindow=file&&typeof file.recent_window==="string"?file.recent_window:null;
  }catch(_err){storedStations=[];}
  return storedStations;
}
function storedCandidate(row,lat,lon,radius){
  const [sid,name,state,latitude,longitude,elev,probability,valid,white,recentProbability,recentValid,recentWhite]=row;
  if(Math.abs(latitude-lat)>radius/60)return null;
  const distance=miles(lat,lon,latitude,longitude);
  if(!Number.isFinite(distance)||distance>radius)return null;
  const candidate={station:{name,state,latitude,longitude,elevation_ft:elev,sid,distance_miles:Math.round(distance*10)/10},history:{probability,valid_years:valid,white_years:white,coverage_ratio:Math.round(valid/30*1000)/1000,recent_probability:recentProbability,recent_valid_years:recentValid,recent_white_years:recentWhite,recent_window:storedRecentWindow,definition:"At least 1 inch of snow depth on December 25",normal_period:"1991-2020"}};
  candidate.quality_score=stationQuality(candidate);
  return candidate;
}
function storedClimatology(lat,lon,stations=loadStoredStations()){
  if(!stations.length)return null;
  const all=stations.map(row=>storedCandidate(row,lat,lon,HISTORY_RADIUS_MILES)).filter(Boolean);
  if(!all.length)return null;
  for(const radius of HISTORY_SEARCH_RADII_MILES){
    const within=all.filter(c=>c.station.distance_miles<=radius);
    const strong=within.filter(c=>c.history.valid_years>=HISTORY_SINGLE_STRONG_YEARS).sort((a,b)=>b.quality_score-a.quality_score||a.station.distance_miles-b.station.distance_miles)[0]||null;
    if(strong){const result={...strong,baseline_type:"single_station",search_radius_miles:radius,candidate_count:within.length,cache_status:"stored"};result.confidence=historicalConfidence(result);return result;}
  }
  const single=chooseSingleStation(all);
  if(single){const result={...single,baseline_type:"single_station",search_radius_miles:HISTORY_RADIUS_MILES,candidate_count:all.length,cache_status:"stored"};result.confidence=historicalConfidence(result);return result;}
  const blend=weightedBlend(all);
  if(blend){const result={...blend,search_radius_miles:HISTORY_RADIUS_MILES,candidate_count:all.length,cache_status:"stored"};result.confidence=historicalConfidence(result);return result;}
  return null;
}
async function historicalClimatology(lat,lon){
  const stored=storedClimatology(lat,lon);
  if(stored)return stored;
  let lastError=null;
  const allCandidates=new Map();
  let searchedRadius=0;
  for(const radius of HISTORY_SEARCH_RADII_MILES){
    searchedRadius=radius;
    try{
      const payload=await queryAcisRadius(lat,lon,radius,7500);
      const candidates=(Array.isArray(payload&&payload.data)?payload.data:[]).map(record=>candidateFromRecord(record,lat,lon,radius)).filter(Boolean);
      for(const candidate of candidates){
        const key=candidate.station.sid||`${candidate.station.name}|${candidate.station.latitude}|${candidate.station.longitude}`;
        const prior=allCandidates.get(key);
        if(!prior||candidate.quality_score>prior.quality_score)allCandidates.set(key,candidate);
      }
      const combined=[...allCandidates.values()];
      const strong=combined.filter(c=>c.history.valid_years>=HISTORY_SINGLE_STRONG_YEARS).sort((a,b)=>b.quality_score-a.quality_score||a.station.distance_miles-b.station.distance_miles)[0]||null;
      if(strong){
        const result={...strong,baseline_type:"single_station",search_radius_miles:radius,candidate_count:combined.length,cache_status:"fresh"};
        result.confidence=historicalConfidence(result);putCachedHistory(lat,lon,result);return result;
      }
    }catch(err){lastError=err;}
  }
  const combined=[...allCandidates.values()];
  const single=chooseSingleStation(combined);
  if(single){const result={...single,baseline_type:"single_station",search_radius_miles:searchedRadius,candidate_count:combined.length,cache_status:"fresh"};result.confidence=historicalConfidence(result);putCachedHistory(lat,lon,result);return result;}
  const blend=weightedBlend(combined);
  if(blend){const result={...blend,search_radius_miles:searchedRadius,candidate_count:combined.length,cache_status:"fresh"};result.confidence=historicalConfidence(result);putCachedHistory(lat,lon,result);return result;}
  // Retry a transient upstream outage once with a short deadline before giving up.
  // Keep total request time bounded by the 30-second serverless function limit.
  if(lastError&&allCandidates.size===0){
    try{
      const payload=await postAcis(ACIS_MULTI,{bbox:bbox(lat,lon,100).join(","),sdate:"1991-12-25",edate:`${historyEndYear()}-12-25`,meta:["name","state","sids","ll","elev","uid"],elems:[{name:"snwd",interval:[1,0,0],duration:1}]},2500);
      const retryCandidates=(Array.isArray(payload&&payload.data)?payload.data:[]).map(record=>candidateFromRecord(record,lat,lon,100)).filter(Boolean);
      const retrySingle=chooseSingleStation(retryCandidates);
      if(retrySingle){const result={...retrySingle,baseline_type:"single_station",search_radius_miles:100,candidate_count:retryCandidates.length,cache_status:"fresh-retry"};result.confidence=historicalConfidence(result);putCachedHistory(lat,lon,result);return result;}
      const retryBlend=weightedBlend(retryCandidates);
      if(retryBlend){const result={...retryBlend,search_radius_miles:100,candidate_count:retryCandidates.length,cache_status:"fresh-retry"};result.confidence=historicalConfidence(result);putCachedHistory(lat,lon,result);return result;}
    }catch(_retryError){/* preserve original source error and honest unavailable state */}
  }
  const cached=getCachedHistory(lat,lon);
  if(cached){cached.confidence={...historicalConfidence(cached),reason:"last_known_good_after_source_failure"};return cached;}
  if(lastError)throw lastError;
  return null;
}
function identifyUrl(base,lat,lon,layers="all"){
  const extent=[lon-.15,lat-.15,lon+.15,lat+.15].join(",");
  const params=new URLSearchParams({geometry:lon+","+lat,geometryType:"esriGeometryPoint",sr:"4326",tolerance:"1",mapExtent:extent,imageDisplay:"400,400,96",returnGeometry:"false",layers,f:"json"});
  return base+"/identify?"+params.toString();
}
function normalizeOutlookResult(result){const a=result&&result.attributes||{};const cat=String(a.cat||a.CAT||a.category||"").trim();const prob=finite(a.prob||a.PROB||a.probability,0,100);const valid=String(a.valid_seas||a.VALID_SEAS||a.valid||"").trim();const fcst=a.fcst_date||a.FCST_DATE||null;if(!cat||prob==null)return null;return {category:cat,probability:prob,valid_period:valid,forecast_date:fcst||null,layer_id:result.layerId};}
function containsDecember(valid){const s=String(valid||"").toUpperCase().trim();return /\bDEC\b/.test(s)||/^(OND|NDJ|DJF)\b/.test(s)||/\b12\b/.test(s);}
function decemberPriority(valid){const s=String(valid||"").toUpperCase().trim();if(/\bDEC\b/.test(s))return 0;if(/^NDJ\b/.test(s))return 1;if(/^OND\b/.test(s))return 2;if(/^DJF\b/.test(s))return 3;return 9;}
function chooseDecemberOutlook(payload){return (Array.isArray(payload&&payload.results)?payload.results:[]).map(normalizeOutlookResult).filter(x=>x&&containsDecember(x.valid_period)).sort((a,b)=>decemberPriority(a.valid_period)-decemberPriority(b.valid_period))[0]||null;}
async function cpcPair(lat,lon){
  const [st,sp,mt,mp]=await Promise.allSettled([fetchJson(identifyUrl(CPC_SEASON_TEMP,lat,lon),{},3500),fetchJson(identifyUrl(CPC_SEASON_PRECIP,lat,lon),{},3500),fetchJson(identifyUrl(CPC_MONTH_TEMP,lat,lon),{},3500),fetchJson(identifyUrl(CPC_MONTH_PRECIP,lat,lon),{},3500)]);
  const monthlyTemp=mt.status==="fulfilled"?chooseDecemberOutlook(mt.value):null,monthlyPrecip=mp.status==="fulfilled"?chooseDecemberOutlook(mp.value):null,seasonalTemp=st.status==="fulfilled"?chooseDecemberOutlook(st.value):null,seasonalPrecip=sp.status==="fulfilled"?chooseDecemberOutlook(sp.value):null;
  return {temperature:monthlyTemp||seasonalTemp,precipitation:monthlyPrecip||seasonalPrecip,mode:(monthlyTemp||monthlyPrecip)?"monthly":"seasonal",degraded:[st,sp,mt,mp].some(x=>x.status==="rejected")};
}
function christmasTarget(now=new Date()){const y=now.getUTCFullYear(),thisYear=new Date(Date.UTC(y,11,25,12));return now>new Date(Date.UTC(y,11,25,23,59,59))?new Date(Date.UTC(y+1,11,25,12)):thisYear;}
function daysUntil(target,now=new Date()){return Math.ceil((target-now)/86400000);}
async function nwsChristmasForecast(lat,lon,target){
  const pointsUrl=NWS_POINTS+"/"+Number(lat).toFixed(3)+","+Number(lon).toFixed(3),points=await fetchJson(pointsUrl,{},3000),forecastUrl=points&&points.properties&&points.properties.forecast;
  if(!forecastUrl)throw new Error("NWS forecast link unavailable");
  const data=await fetchJson(forecastUrl,{},3500),periods=Array.isArray(data&&data.properties&&data.properties.periods)?data.properties.periods:[],day=target.toISOString().slice(0,10),eve=new Date(target);eve.setUTCDate(eve.getUTCDate()-1);
  const eveDay=eve.toISOString().slice(0,10),selected=periods.filter(p=>String(p.startTime||"").startsWith(day)||String(p.startTime||"").startsWith(eveDay));
  if(!selected.length)return {available:false,forecast_url:forecastUrl,updated_at:data&&data.properties&&data.properties.updated||null};
  const temps=selected.map(p=>finite(p.temperature)).filter(v=>v!=null),text=selected.map(p=>p.shortForecast||"").join(" · ");
  return {available:true,forecast_url:forecastUrl,updated_at:data&&data.properties&&data.properties.updated||null,periods:selected.map(p=>({name:p.name,startTime:p.startTime,temperature:p.temperature,temperatureUnit:p.temperatureUnit,shortForecast:p.shortForecast,precip_probability:p.probabilityOfPrecipitation&&p.probabilityOfPrecipitation.value})),max_temperature_f:temps.length?Math.max(...temps):null,min_temperature_f:temps.length?Math.min(...temps):null,snow_signal:/snow|flurr/i.test(text),rain_signal:/rain|shower|drizzle/i.test(text)&&!/snow/i.test(text),text};
}
// Editorial guardrails for a town estimate, not physical limits on snowfall.
// A nearby bare station is evidence too. Never substitute water equivalent.
function assessSnowpack(nohrsc,snotel,climatology,now){
  const ref=climatology?.station;
  const localRef=Number.isFinite(ref?.distance_miles)&&ref.distance_miles<=15&&Number.isFinite(ref.elevation_ft);
  const records=[
    {station:nohrsc?.depth,obs:nohrsc?.depth,source:"NOAA/NOHRSC"},
    {station:snotel?.station,obs:snotel?.snow_depth,source:"NRCS SNOTEL"}
  ].filter(r=>r.obs&&r.station&&r.obs.unit==="in"&&Number.isFinite(r.obs.value)&&r.obs.value>=0&&
    Number.isFinite(r.station.distance_miles)&&r.station.distance_miles>=0)
    .sort((a,b)=>a.station.distance_miles-b.station.distance_miles);
  const exclusions=[];
  for(const {station,obs,source} of records){
    const age=now.getTime()-Date.parse(obs.observed_at);
    const comparable=localRef&&Number.isFinite(station.elevation_ft);
    let reason;
    if(!Number.isFinite(age)||age<0||age>48*3600000)reason="time";
    else if(station.distance_miles>60)reason="distance";
    else if(comparable&&Math.abs(ref.elevation_ft-station.elevation_ft)>1000)reason="terrain";
    else if(obs.value>=36&&(!comparable||station.distance_miles>2))reason="deep";
    if(reason){exclusions.push(reason);continue}
    return {basis:{source,kind:"depth",value:obs.value,unit:"in",station:station.name,
      change:obs.change_24h??obs.change_3d??null,observed_at:obs.observed_at,
      distance_miles:Math.round(station.distance_miles*10)/10},exclusions};
  }
  return {basis:null,exclusions};
}

function outlookAdjustment(item,type){if(!item)return 0;const strength=clamp((Number(item.probability)-33)/57,0,1),cat=String(item.category||"").toLowerCase();if(type==="temperature"){if(cat==="below")return 7*strength;if(cat==="above")return -7*strength;}else{if(cat==="above")return 4*strength;if(cat==="below")return -4*strength;}return 0;}
function probabilityModel({history,cpc,pack,forecast,ensemble=null,target,now=new Date(),historyConfidence=null}){
  const baseline=history&&finite(history.probability,0,100);
  if(baseline==null)return {probability:null,confidence:"unavailable",confidence_reason:"no_usable_history",stage:"climatology-unavailable",factors:[]};
  const d=daysUntil(target,now);let value=baseline;const factors=[{id:"history",label:"1991-2020 Christmas snow-depth history",effect_points:0,value:baseline}];
  const tAdj=outlookAdjustment(cpc&&cpc.temperature,"temperature"),pAdj=outlookAdjustment(cpc&&cpc.precipitation,"precipitation"),cpcWeight=d>60?.55:d>30?.8:1;value+=tAdj*cpcWeight+pAdj*cpcWeight;
  if(tAdj)factors.push({id:"cpc-temp",label:"CPC December temperature outlook",effect_points:Math.round(tAdj*cpcWeight*10)/10,source:cpc.temperature});if(pAdj)factors.push({id:"cpc-precip",label:"CPC December precipitation outlook",effect_points:Math.round(pAdj*cpcWeight*10)/10,source:cpc.precipitation});
  if(d<=45&&pack&&pack.distance_miles<=60){const depth=pack.kind==="depth"?finite(pack.value):null;let effect=0;if(depth!=null&&depth>=1)effect=d<=7?18:d<=14?11:d<=30?6:3;else if(depth!=null&&depth<1&&d<=14)effect=-8;value+=effect;if(effect)factors.push({id:"pack",label:"Current measured snowpack",effect_points:effect,value:pack.value,unit:pack.unit,distance_miles:pack.distance_miles});}
  if(d<=8&&forecast&&forecast.available){let effect=0;if(forecast.snow_signal)effect+=18;if(forecast.rain_signal)effect-=15;if(forecast.max_temperature_f!=null&&forecast.max_temperature_f<=32)effect+=12;else if(forecast.max_temperature_f!=null&&forecast.max_temperature_f>=42)effect-=18;else if(forecast.max_temperature_f!=null&&forecast.max_temperature_f>=36)effect-=8;if(forecast.min_temperature_f!=null&&forecast.min_temperature_f<=24)effect+=5;value+=effect;factors.push({id:"nws",label:"NWS Christmas-period forecast",effect_points:effect,max_temperature_f:forecast.max_temperature_f,min_temperature_f:forecast.min_temperature_f,snow_signal:forecast.snow_signal,rain_signal:forecast.rain_signal});}
  // ECMWF 15-day ensemble: blend toward the share of its 50 runs with 1"+ on the ground Christmas morning.
  // Weight grows from 35% at 15 days to 60% at 6 days, so history and snowpack still count at long range.
  const ensWeight=ensemble&&ensemble.available?ecmwf.ensembleWeight(ensemble.lead_days):0,ensFraction=ensemble&&finite(ensemble.white_fraction,0,1);
  if(ensWeight>0&&ensFraction!=null){const before=clamp(value,1,99);value=before*(1-ensWeight)+ensFraction*100*ensWeight;factors.push({id:"ecmwf-ens",label:"ECMWF 15-day ensemble ("+ensemble.members+" runs)",effect_points:Math.round((value-before)*10)/10,white_members:ensemble.white_members,members:ensemble.members,weight:ensWeight,lead_days:ensemble.lead_days,run:ensemble.run});}
  value=clamp(value,1,99);const baseLevel=historyConfidence&&historyConfidence.level||"low",rank={unavailable:0,low:1,moderate:2,high:3};let confidence=baseLevel,stage="climatology-led";
  if(d<=60){stage="outlook-led";if(rank[confidence]<2&&cpc&&(cpc.temperature||cpc.precipitation))confidence="moderate";}if(d<=30){stage="snowpack-plus-outlook";if(rank[confidence]<2&&(pack||cpc&&(cpc.temperature||cpc.precipitation)))confidence="moderate";}if(ensWeight>0&&ensFraction!=null){stage="ensemble-forecast-led";if(rank[confidence]<2)confidence="moderate";}if(d<=8&&forecast&&forecast.available){stage="short-range-forecast-led";confidence=rank[confidence]>=2?"moderate-high":"moderate";}if(d<=2&&forecast&&forecast.available&&pack&&pack.distance_miles<=60){stage="near-event";confidence="high";}
  return {probability:round5(value),raw_probability:Math.round(value*10)/10,confidence,confidence_reason:historyConfidence&&historyConfidence.reason||"history_quality",stage,days_until:d,factors};
}
function verdict(model){if(model.probability==null)return {headline:"Not enough reliable Christmas snow history was found for this location",tone:"neutral"};const p=model.probability;if(p>=85)return {headline:"A white Christmas is strongly favored",tone:"snowy"};if(p>=65)return {headline:"The odds lean toward a white Christmas",tone:"snowy"};if(p>=45)return {headline:"A white Christmas is genuinely in play",tone:"mixed"};if(p>=25)return {headline:"A white Christmas is possible, but not favored",tone:"mixed"};return {headline:"A white Christmas would be a long shot",tone:"brown"};}
function historyReason(climatology){if(!climatology)return {code:"no_usable_history",message:"No sufficiently reliable Christmas snow-depth history was found after local and regional searches."};if(climatology.cache_status==="last-known-good")return {code:"last_known_good",message:"Historical baseline is from a recently cached successful climate lookup while the live climate source is degraded."};if(climatology.baseline_type==="regional_blend")return {code:"regional_blend",message:`Historical baseline blends ${climatology.stations.length} compatible nearby climate stations because no single station had a strong enough record.`};if(climatology.history.valid_years>=HISTORY_SINGLE_STRONG_YEARS)return {code:"single_station_strong",message:"Historical baseline uses a nearby station with strong 1991-2020 Christmas snow-depth coverage."};return {code:"single_station_moderate",message:"Historical baseline uses a nearby station with usable but incomplete 1991-2020 Christmas snow-depth coverage."};}

module.exports=async function handler(req,res){
  res.setHeader("Access-Control-Allow-Origin","*");res.setHeader("X-Robots-Tag","noindex, nofollow");res.setHeader("Cache-Control","public, s-maxage=900, stale-while-revalidate=3600");
  if(req.method!=="GET"&&req.method!=="HEAD"){res.setHeader("Allow","GET, HEAD");return res.status(405).json({error:"Method not allowed"});}
  const lat=finite(req.query&&req.query.lat,-90,90),lon=finite(req.query&&req.query.lon,-180,180);if(lat==null||lon==null)return res.status(400).json({error:"Valid latitude and longitude are required"});
  const state=String(req.query&&req.query.state||"").toUpperCase(),now=new Date(),target=christmasTarget(now),d=daysUntil(target,now);
  const baseTasks=[historicalClimatology(lat,lon),cpcPair(lat,lon)],seasonalPack=d<=45?Promise.allSettled([snow.nohrscContext(lat,lon),snow.snotelContext(lat,lon,state)]):Promise.resolve([]),shortForecast=d<=8?nwsChristmasForecast(lat,lon,target):Promise.resolve(null),ensembleTask=d<=16?ecmwf.christmasEnsemble(lat,lon,target,{now}):Promise.resolve(null);
  const [base,packSettled,forecastSettled,ensembleSettled]=await Promise.all([Promise.allSettled(baseTasks),seasonalPack,Promise.allSettled([shortForecast]),Promise.allSettled([ensembleTask])]);
  const ensemble=ensembleSettled[0].status==="fulfilled"?ensembleSettled[0].value:(d<=16?{available:false,reason:"source_error"}:null);
  const climatology=base[0].status==="fulfilled"?base[0].value:null,cpc=base[1].status==="fulfilled"?base[1].value:{temperature:null,precipitation:null,mode:null,degraded:true},nohrsc=packSettled[0]&&packSettled[0].status==="fulfilled"?packSettled[0].value:null,snotel=packSettled[1]&&packSettled[1].status==="fulfilled"?packSettled[1].value:null,checkedPack=assessSnowpack(nohrsc,snotel,climatology,now),pack=checkedPack.basis,forecast=forecastSettled[0]&&forecastSettled[0].status==="fulfilled"?forecastSettled[0].value:(d<=8?{available:false,reason:"source_error"}:null);
  const historyConfidence=historicalConfidence(climatology),model=probabilityModel({history:climatology&&climatology.history,cpc,pack,forecast,ensemble,target,now,historyConfidence}),resultVerdict=verdict(model),degraded=base.some(x=>x.status==="rejected")||Boolean(cpc.degraded)||packSettled.some&&packSettled.some(x=>x.status==="rejected")||(d<=8&&forecastSettled[0]&&forecastSettled[0].status==="rejected")||ensembleSettled[0].status==="rejected",reason=historyReason(climatology);
  const sources=[sourceMeta({name:"RCC-ACIS / NCEI-NWS station history",url:"https://www.rcc-acis.org/",updatedAt:null,staleAfterMinutes:null,available:Boolean(climatology),status:climatology?(climatology.cache_status==="last-known-good"?"cached-historical":"historical"):"unavailable"}),sourceMeta({name:"NOAA/NWS Climate Prediction Center outlooks",url:"https://www.cpc.ncep.noaa.gov/",updatedAt:null,staleAfterMinutes:43200,available:Boolean(cpc.temperature||cpc.precipitation),status:cpc.temperature||cpc.precipitation?"outlook":"unavailable"}),sourceMeta({name:"NOAA/NOHRSC + USDA NRCS current snowpack",url:"https://www.nohrsc.noaa.gov/nsa/",updatedAt:nohrsc&&[nohrsc.depth&&nohrsc.depth.observed_at,nohrsc.swe&&nohrsc.swe.observed_at].filter(Boolean).sort().at(-1)||null,staleAfterMinutes:1440,available:Boolean(pack),status:d<=45?(pack?"provisional-observation":"unavailable"):"not-yet-seasonally-weighted"}),sourceMeta({name:"NOAA/NWS short-range forecast",url:forecast&&forecast.forecast_url||"https://api.weather.gov/",updatedAt:forecast&&forecast.updated_at||null,staleAfterMinutes:360,available:Boolean(forecast&&forecast.available),status:d<=8?(forecast&&forecast.available?"forecast":"unavailable"):"outside-short-range-window"}),sourceMeta({name:"ECMWF open data: IFS 15-day ensemble (CC BY 4.0)",url:"https://www.ecmwf.int/en/forecasts/datasets/open-data",updatedAt:ensemble&&ensemble.run||null,staleAfterMinutes:2520,available:Boolean(ensemble&&ensemble.available),status:d<=16?(ensemble&&ensemble.available?"ensemble-forecast":(ensemble&&ensemble.reason==="not_published"?"not-yet-in-range":"unavailable")):"outside-ensemble-window"})];
  return res.status(200).json({retrieved_at:now.toISOString(),target_date:target.toISOString().slice(0,10),location:{latitude:lat,longitude:lon,stateCode:/^[A-Z]{2}$/.test(state)?state:null},degraded:Boolean(degraded),definition:"At least 1 inch of snow on the ground on December 25.",estimate:model,verdict:resultVerdict,climatology,confidence_basis:{historical:historyConfidence,reason_code:reason.code,reason_message:reason.message,search_radii_miles:HISTORY_SEARCH_RADII_MILES},cpc,current_snowpack:{...checkedPack,nohrsc,snotel,weighted:d<=45},christmas_forecast:forecast,ensemble_forecast:ensemble,imagery:{historical_probability_map:"https://www.arcgis.com/apps/mapviewer/index.html?webmap=f0ad5d4bb3fa4176ad2134cafbbf8cfd",current_snow_analysis:"https://www.nohrsc.noaa.gov/nsa/?region=National&units=e&var=snowdepth"},sources,limitations:["The displayed percentage is a ChrisIzworski.com blended estimate, not an official NOAA probability forecast for this year's Christmas. The adjustments and evidence-confidence categories are not calibrated forecast probabilities.","Historical climatology searches outward in stages and prefers a strong nearby single-station record; when needed, it can use a transparent weighted blend of nearby stations instead of declaring the location unavailable.","A single-station baseline may use 20-24 valid normal-period years at moderate confidence; regional blending may use stations with at least 15 valid years and reports lower confidence when records disagree.","NOAA's historical White Christmas definition is at least 1 inch of snow depth on December 25.","From about December 10, the ECMWF 15-day ensemble (50 model runs on grid boxes about 15 miles across) counts toward the estimate, at 35% weight 15 days out rising to 60% about 6 days out. Grid boxes smooth out hills, valleys and lake-effect bands, and 10-15 day forecasts often change a lot. Contains modified ECMWF open data, CC BY 4.0.","CPC monthly or seasonal outlooks describe broad temperature and precipitation categories, not Christmas Day weather, so their influence is deliberately capped.","Current NOHRSC/SNOTEL snowpack begins influencing the estimate only inside 45 days and only within the Snowpack tool's 60-mile local decision boundary. We use the closest qualifying depth from the last 48 hours. We skip elevation gaps over 1,000 ft versus a history station within 15 miles. Depths of 36 inches or more require comparable elevation and a reading within two miles.","NWS short-range forecast becomes a major factor only when Christmas enters the normal forecast window.","No source can guarantee snow at a house, neighborhood or exact Christmas-morning observation time."]});
};

module.exports._test={assessSnowpack,historyEndYear,storedClimatology,ensembleWeight:ecmwf.ensembleWeight,annualSnowRows,bbox,chooseDecemberOutlook,christmasTarget,containsDecember,cpcPair,decemberPriority,historicalClimatology,historicalSummary,historicalConfidence,historyReason,HISTORY_RADIUS_MILES,HISTORY_SEARCH_RADII_MILES,identifyUrl,normalizeOutlookResult,nwsChristmasForecast,outlookAdjustment,probabilityModel,stationRows,stationQuality,chooseSingleStation,weightedBlend,verdict};

// Read-only history and calendar shared by the national HTML response.
module.exports.pageSources = {storedClimatology, christmasTarget};
