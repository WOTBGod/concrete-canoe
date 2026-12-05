import {searchLocations,getForecast,buildPlan,DEMO_LOCATION} from "./planner.js";
import {getRegionalForecasts,HeatMapView} from "./map.js";
const $=id=>document.getElementById(id);
const state={location:DEMO_LOCATION,forecast:null,regionalForecasts:[],selectedShift:"baseline",selectedMapPoint:null,plan:null};
let locationRequestId=0;
const baselineShift={startLocal:"11:00",endLocal:"16:00"},earlierShift={startLocal:"06:00",endLocal:"11:00"};
const mapView=new HeatMapView($('heat-map'),selectMapPoint);

async function loadLocation(location){
  const requestId=++locationRequestId;
  state.location=location;$('location-results').replaceChildren();banner(`Loading forecast for ${location.label}…`);
  try{
    const forecast=await getForecast(location);if(requestId!==locationRequestId)return;
    state.forecast=forecast;state.regionalForecasts=forecast.source==="demo"?[forecast]:[];state.selectedMapPoint=null;mapView.setPoints([]);
    mapView.setLocation(location);setMapLoading(forecast.source!=="demo");
    if(forecast.source==="demo"){setMapMessage("Dhaka demo includes one forecast location; neighborhood forecast points are not bundled.");$('map-layer-badge').textContent="DEMO FORECAST";}
    else{clearMapMessage();$('map-layer-badge').textContent="LIVE · LOADING";$('map-data-source').textContent="Loading nearby model points…";}
    populateDates();render();$('state-banner').classList.add('hidden');
    if(forecast.source==="live")loadRegionalForecasts(location,forecast,requestId);
  }
  catch(error){
    if(requestId!==locationRequestId)return;
    // For a live place, try a previously saved matching forecast before showing unavailable.
    const key=`heatsafe-forecast:${location.latitude_deg.toFixed(2)}:${location.longitude_deg.toFixed(2)}`;
    let cached=null;try{cached=JSON.parse(localStorage.getItem(key));}catch{}
    if(cached){cached.source="demo";state.forecast=cached;state.regionalForecasts=[cached];mapView.setPoints([]);mapView.setLocation(location);setMapLoading(false);$('map-layer-badge').textContent="SAVED FORECAST";setMapMessage("Showing one saved forecast location; regional forecast points are unavailable offline.");populateDates();render();banner("Showing a saved forecast because a live update is unavailable.");}
    else{state.forecast=null;state.regionalForecasts=[];mapView.setLocation(location);mapView.setPoints([]);setMapLoading(false);$('map-layer-badge').textContent="NO FORECAST";setMapMessage("Choose a location with an available forecast to view heat-risk points.");render();banner(`${error.message||"Forecast unavailable."} Try again later or load the offline Dhaka demo.`);}
  }
}
async function loadRegionalForecasts(location,forecast,requestId){
  try{
    const forecasts=await getRegionalForecasts(location);
    if(requestId!==locationRequestId)return;
    state.regionalForecasts=forecasts;setMapLoading(false);clearMapMessage();$('map-layer-badge').textContent="LIVE FORECAST";$('map-data-source').textContent="Live regional model · 9 locations";renderMap(state.plan);
  }catch{
    if(requestId!==locationRequestId)return;
    state.regionalForecasts=[forecast];setMapLoading(false);setMapMessage("Regional model unavailable. Showing the selected location forecast only.");$('map-layer-badge').textContent="LIVE · SINGLE POINT";$('map-data-source').textContent="Selected location · live model";renderMap(state.plan);
  }
}
function setMapLoading(loading){$('map-loading').classList.toggle('hidden',!loading);$('map-point-count').textContent=loading?'Loading area':'Forecast locations';}
function setMapMessage(message){$('map-message').textContent=message;$('map-message').classList.remove('hidden');}
function clearMapMessage(){$('map-message').textContent='';$('map-message').classList.add('hidden');}
function banner(text){$('state-banner').textContent=text;$('state-banner').classList.remove('hidden')}
function populateDates(){
  const select=$('date-select'),old=select.value,dates=[...new Set(state.forecast.hours.map(h=>h.timeLocal.slice(0,10)))];
  select.replaceChildren(...dates.map((d,i)=>{const o=document.createElement('option');o.value=d;o.textContent=new Intl.DateTimeFormat('en',{weekday:'short',month:'short',day:'numeric',timeZone:'UTC'}).format(new Date(`${d}T12:00:00Z`));return o}));
  select.value=dates.includes(old)?old:dates[0];
}
function settings(){return {dateLocal:$('date-select').value,workload:$('workload').value,acclimatisation:$('acclimatisation').value,selectedShift:state.selectedShift,baselineShift,earlierShift}}
function render(){
  if(!state.forecast){$('location-title').textContent=state.location.label;$('location-meta').textContent='Forecast unavailable';$('source-label').textContent='Unavailable';$('timeline').replaceChildren();$('day-labels').replaceChildren();$('week-strip').replaceChildren();$('alert-card').classList.add('hidden');$('high-risk-count').textContent='—';$('baseline-count').textContent='—';$('earlier-count').textContent='—';$('guidance').textContent='A forecast is not available for this location.';$('incomplete').classList.add('hidden');$('map-points').replaceChildren();$('map-point-count').textContent='No forecast';$('map-detail-text').textContent='A location forecast is needed to display a heat-risk point.';return}
  const plan=buildPlan(state.forecast,settings());state.plan=plan;
  const lat=plan.location.latitude_deg,lon=plan.location.longitude_deg;
  $('location-title').textContent=plan.location.label;$('location-meta').textContent=`${Math.abs(lat).toFixed(2)}°${lat<0?'S':'N'}, ${Math.abs(lon).toFixed(2)}°${lon<0?'W':'E'} · Planning date ${plan.dateLocal} · Local time · ${plan.location.timeZone}`;
  $('source-label').textContent=plan.source==='demo'?'Demo data':'Live forecast';$('source-note').textContent=plan.source==='demo'?'Demo data · fictional Dhaka forecast for product demonstration.':'Live forecast · Open-Meteo hourly weather.';
  drawWeekStrip(plan);drawTimeline(plan.hours);drawAlert(plan.alert);renderMap(plan);
  const summary=plan.shifts[state.selectedShift];$('selected-shift-label').textContent=state.selectedShift.toUpperCase();$('high-risk-count').textContent=summary.highRiskHours===null?'—':summary.highRiskHours;
  $('guidance').textContent=summary.guidance||'';$('incomplete').classList.toggle('hidden',summary.highRiskHours!==null);
  $('baseline-count').textContent=formatCount(plan.shifts.baseline.highRiskHours);$('earlier-count').textContent=formatCount(plan.shifts.earlier.highRiskHours);
}
function drawWeekStrip(plan){
  const strip=$('week-strip'),dates=[...new Set(plan.hours.map(h=>h.timeLocal.slice(0,10)))];strip.replaceChildren();
  for(const date of dates){
    const dayHours=plan.hours.filter(h=>h.timeLocal.slice(0,10)===date),peak=dayHours.filter(h=>h.estimatedWbgt_C!==null).reduce((best,h)=>!best||h.estimatedWbgt_C>best.estimatedWbgt_C?h:best,null);
    const button=document.createElement('button');button.type='button';button.className=`week-day${date===plan.dateLocal?' selected':''}`;button.setAttribute('aria-pressed',String(date===plan.dateLocal));
    const dayName=new Intl.DateTimeFormat('en',{weekday:'short',timeZone:'UTC'}).format(new Date(`${date}T12:00:00Z`));
    const name=document.createElement('span');name.className='day-name';name.textContent=dayName;
    const number=document.createElement('span');number.className='day-number';number.textContent=date.slice(8);
    const risk=document.createElement('span');risk.className='day-risk';const dot=document.createElement('i');dot.className=peak?.riskBand||'unavailable';risk.append(dot,document.createTextNode(peak?`${peak.estimatedWbgt_C.toFixed(1)}°`:'No data'));
    button.append(name,number,risk);
    button.title=peak?`${date}: peak Estimated WBGT ${peak.estimatedWbgt_C.toFixed(1)} °C, ${peak.riskBand} risk`:`${date}: forecast unavailable`;
    button.addEventListener('click',()=>{$('date-select').value=date;render();});strip.append(button);
  }
}
function formatCount(n){return n===null?'Incomplete':`${n} h`}
function addDays(date,n){const d=new Date(`${date}T12:00:00Z`);d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)}
function drawTimeline(hours){
  const grid=$('timeline');grid.replaceChildren();const labels=$('day-labels');labels.replaceChildren();
  const firstDate=hours[0]?.timeLocal.slice(0,10)||$('date-select').value;
  for(let d=0;d<7;d++){const date=addDays(firstDate,d),label=document.createElement('span');label.textContent=new Intl.DateTimeFormat('en',{weekday:'short',day:'numeric',timeZone:'UTC'}).format(new Date(`${date}T12:00:00Z`));labels.append(label)}
  // 168 hourly cells preserve local chronological order and naturally form seven day columns.
  for(const h of hours){const cell=document.createElement('div');cell.className=`hour ${h.riskBand}`;cell.tabIndex=0;cell.setAttribute('aria-label',`${h.timeLocal.replace('T',' ')} local, Estimated WBGT ${h.estimatedWbgt_C===null?'unavailable':`${h.estimatedWbgt_C.toFixed(1)} °C`}, ${h.riskBand} risk`);cell.title=cell.getAttribute('aria-label');grid.append(cell)}
}
function drawAlert(alert){
  const card=$('alert-card');card.classList.toggle('hidden',!alert);if(alert)$('alert-text').textContent=`${alert.message} Estimated WBGT (°C): ${alert.peakEstimatedWbgt_C.toFixed(1)}.`;
}
function renderMap(plan){
  if(!plan)return;
  const points=[];
  for(const forecast of state.regionalForecasts){
    const localPlan=forecast===state.forecast?plan:buildPlan(forecast,settings());
    const dayHours=localPlan.hours.filter(h=>h.timeLocal.slice(0,10)===plan.dateLocal&&h.estimatedWbgt_C!==null);
    const peak=dayHours.reduce((best,h)=>!best||h.estimatedWbgt_C>best.estimatedWbgt_C?h:best,null);
    const location=forecast.location, isCenter=Math.abs(location.latitude_deg-state.location.latitude_deg)<.001&&Math.abs(location.longitude_deg-state.location.longitude_deg)<.001;
    const key=`${location.latitude_deg.toFixed(3)},${location.longitude_deg.toFixed(3)}`;
    points.push({latitude_deg:location.latitude_deg,longitude_deg:location.longitude_deg,riskBand:peak?.riskBand||'unavailable',estimatedWbgt_C:peak?.estimatedWbgt_C??null,timeLocal:peak?.timeLocal||null,label:isCenter?'Selected location':`Forecast point · ${location.latitude_deg.toFixed(2)}°, ${location.longitude_deg.toFixed(2)}°`,isCenter,selected:key===state.selectedMapPoint,key});
  }
  mapView.setPoints(points);
  if(points.length||$('map-loading').classList.contains('hidden'))$('map-point-count').textContent=`${points.length} forecast ${points.length===1?'location':'locations'}`;
  const mapLoading=!$('map-loading').classList.contains('hidden');
  $('map-data-source').textContent=state.forecast.source==='demo'?'Demo forecast · selected point only':mapLoading?'Loading nearby model points…':points.length>1?'Live regional model · 9 locations':'Selected location · live model';
  $('map-caption').textContent=`Daily peak · ${plan.dateLocal} · ${state.location.timeZone}`;
  const lat=state.location.latitude_deg,lon=state.location.longitude_deg;
  $('map-center-coordinate').textContent=`${Math.abs(lat).toFixed(2)}°${lat<0?'S':'N'} · ${Math.abs(lon).toFixed(2)}°${lon<0?'W':'E'}`;
  if(points.length&&!state.selectedMapPoint)selectMapPoint(points.find(p=>p.isCenter)||points[0]);
  else if(points.length){const active=points.find(p=>p.key===state.selectedMapPoint);if(active)updateMapDetail(active);}
}
function selectMapPoint(point){
  state.selectedMapPoint=point.key;
  document.querySelectorAll('.map-point.selected').forEach(marker=>marker.classList.remove('selected'));
  const marker=[...document.querySelectorAll('.map-point')].find(node=>node.dataset.pointKey===point.key);
  if(marker)marker.classList.add('selected');
  updateMapDetail(point);
}
function updateMapDetail(point){
  const estimate=point.estimatedWbgt_C===null?'Estimated WBGT unavailable':`Estimated WBGT ${point.estimatedWbgt_C.toFixed(1)} °C`;
  const text=$('map-detail-text');text.replaceChildren();
  const label=document.createElement('strong');label.textContent=point.label;
  text.append(label,document.createTextNode(`  ${estimate} · ${point.riskBand} risk${point.timeLocal?` · peak near ${point.timeLocal.slice(11)}`:''}`));
}
$('dhaka-demo').addEventListener('click',()=>loadLocation(DEMO_LOCATION));
$('map-zoom-in').addEventListener('click',()=>mapView.zoomBy(1));$('map-zoom-out').addEventListener('click',()=>mapView.zoomBy(-1));$('map-reset').addEventListener('click',()=>mapView.reset());
$('search-form').addEventListener('submit',async e=>{
  e.preventDefault();const query=$('location-search').value.trim(),status=$('search-status');$('location-results').replaceChildren();if(!query){status.textContent='Enter a city name to search.';return}
  const submit=e.currentTarget.querySelector('button');status.textContent='Searching locations…';status.classList.add('is-loading');submit.disabled=true;
  try{const results=await searchLocations(query);if(!results.length){status.textContent='No matching locations. Dhaka demo remains available offline.';return}status.textContent='Choose a location:';for(const location of results){const b=document.createElement('button');b.textContent=location.label;b.type='button';b.addEventListener('click',()=>loadLocation(location));$('location-results').append(b)}}catch{status.textContent='Location search needs an internet connection. Use the offline Dhaka demo.'}
  finally{status.classList.remove('is-loading');submit.disabled=false;}
});
$('date-select').addEventListener('change',render);$('workload').addEventListener('change',render);$('acclimatisation').addEventListener('change',render);
document.querySelectorAll('[data-shift]').forEach(button=>button.addEventListener('click',()=>{state.selectedShift=button.dataset.shift;document.querySelectorAll('[data-shift]').forEach(b=>b.classList.toggle('active',b===button));render()}));
$('print-button').addEventListener('click',()=>window.print());
loadLocation(DEMO_LOCATION);
