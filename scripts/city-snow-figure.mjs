// Use only the archived normal-period counts. Forecast and operational data stay separate.
import {readFileSync} from 'node:fs';
const {fields,normal_period,stations}=JSON.parse(readFileSync(new URL('../data/christmas-station-baselines.json',import.meta.url)));
if(normal_period!=='1991-2020'||fields.slice(0,9).join()!=='sid,name,state,lat,lon,elev_ft,probability,valid_years,white_years') throw Error('Check station source');
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const rad=d=>d*Math.PI/180;
function miles(c,lat,lon){
 const x=Math.sin(rad(lat-c.lat)/2)**2+Math.cos(rad(c.lat))*Math.cos(rad(lat))*Math.sin(rad(lon-c.lon)/2)**2;
 return 7917.6*Math.asin(Math.sqrt(x));
}
export function localRecords(c){
 const rows=[];
 for(const [sid,name,state,lat,lon,,rate,n,white] of stations){
  if(![lat,lon,rate,n,white,c.lat,c.lon].every(Number.isFinite)||!Number.isInteger(n)||!Number.isInteger(white)||n<20||n>30||white<0||white>n||Math.abs(100*white/n-rate)>.051)continue;
  const distance=miles(c,lat,lon);
  if(distance>40)continue;
  rows.push({sid,name,state,white,n,distance});
 }
 const used=new Set();
 const selected=rows.sort((a,b)=>a.distance-b.distance).filter(r=>{
  const key=r.state+' '+r.name;
  if(used.has(key))return false;
  used.add(key);return true;
 }).slice(0,2);
 if(selected.length!==2)throw Error('Review local station coverage for '+c.slug);
 return selected;
}
export function snowFigure(c,canonical){
 const rows=localRecords(c);
 const station=r=>r.name.replace(/INTERNATIONAL AIRPOR(T)?$/,'INTL AP').replace('FREDERICK DOUGLASS GREATER ROCHESTER INTL AP','GREATER ROCHESTER INTL AP');
 const alt='December 25, 1991–2020. At least one inch of snow on the ground near '+c.city+'. '+rows.map(v=>station(v)+', '+v.state+' recorded '+v.white+' of '+v.n+' observed Christmases.').join(' ');
 const url=canonical+'december-25-snow-cover.svg';
 const caption='Compare the fractions. Each denominator counts only years the station reported snow depth. A missing reading says nothing about the snow.';
 const image={'@type':'ImageObject','@id':url,contentUrl:url,width:1440,height:810,encodingFormat:'image/svg+xml',name:alt,caption,creditText:'RCC-ACIS station records, 1991–2020'};
 const html='<figure data-snow-figure style="margin:1.4rem 0;max-width:48rem"><a href="'+url+'"><img style="width:100%;height:auto;display:block" width="1440" height="810" src="'+url+'" alt="'+esc(alt)+'" loading="lazy" decoding="async"></a><figcaption style="font-size:1rem;line-height:1.5;margin-top:.65rem">'+caption+' <small>RCC-ACIS station records, 1991–2020. The two nearest stations in the archive with at least 20 observations within 40 miles of the city point.</small></figcaption></figure>';
 const label=(x,y,s,size,more='')=>'<text x="'+x+'" y="'+y+'" font-size="'+size+'" '+more+'>'+esc(s)+'</text>';
 const bars=rows.map(({name,state,n,white},i)=>{
  const y=320+i*243,t=station({name})+', '+state;
  const fit=t.length>30?'textLength="915" lengthAdjust="spacingAndGlyphs"':'';
  return label(77,y,t,42,fit)+label(1360,y,white+' / '+n,61,'text-anchor="end" font-weight="bold"')+
    '<rect x="78" y="'+(y+48)+'" width="1284" height="83" rx="5" fill="#cedfe6"/><rect x="78" y="'+(y+48)+'" width="'+(1284*white/n).toFixed(2)+'" height="83" rx="5" fill="'+(i?'#12655c':'#174c77')+'"/>';
 }).join('');
 const svg='<svg xmlns="http://www.w3.org/2000/svg" width="1440" height="810" viewBox="0 0 1440 810" role="img"><title>'+esc(alt)+'</title><rect width="1440" height="810" fill="#f1f7fa"/><g font-family="DejaVu Sans,Arial,sans-serif" fill="#183248">'+
 label(75,113,c.city+' · December 25',65,'font-weight="bold"')+label(79,193,'At least 1 inch on the ground  /  1991–2020',47)+bars+
 label(79,767,'Christmases with snow cover / observed years',39)+'</g></svg>'+String.fromCharCode(10);
 return {svg,image,html,rows};
}
