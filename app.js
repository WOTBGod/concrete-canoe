import {searchLocations,getForecast,buildPlan,DEMO_LOCATION} from "./planner.js";
const $=id=>document.getElementById(id);
const state={location:DEMO_LOCATION,forecast:null,selectedShift:"baseline",plan:null};
let locationRequestId=0;
const baselineShift={startLocal:"11:00",endLocal:"16:00"},earlierShift={startLocal:"06:00",endLocal:"11:00"};

async function loadLocation(location){
  const requestId=++locationRequestId;
  state.location=location;$('location-results').replaceChildren();banner(`Loading forecast for ${location.label}…`);
  try{const forecast=await getForecast(location);if(requestId!==locationRequestId)return;state.forecast=forecast;populateDates();render();$('state-banner').classList.add('hidden');}
  catch(error){
    if(requestId!==locationRequestId)return;
    // For a live place, try a previously saved matching forecast before showing unavailable.
    const key=`heatsafe-forecast:${location.latitude_deg.toFixed(2)}:${location.longitude_deg.toFixed(2)}`;
    let cached=null;try{cached=JSON.parse(localStorage.getItem(key));}catch{}
    if(cached){cached.source="demo";state.forecast=cached;populateDates();render();banner("Showing a saved forecast because a live update is unavailable.");}
    else{state.forecast=null;render();banner(`${error.message||"Forecast unavailable."} Try again later or load the offline Dhaka demo.`);}
  }
}
function banner(text){$('state-banner').textContent=text;$('state-banner').classList.remove('hidden')}
function populateDates(){
  const select=$('date-select'),old=select.value,dates=[...new Set(state.forecast.hours.map(h=>h.timeLocal.slice(0,10)))];
  select.replaceChildren(...dates.map((d,i)=>{const o=document.createElement('option');o.value=d;o.textContent=new Intl.DateTimeFormat('en',{weekday:'short',month:'short',day:'numeric',timeZone:'UTC'}).format(new Date(`${d}T12:00:00Z`));return o}));
  select.value=dates.includes(old)?old:dates[0];
}
function settings(){return {dateLocal:$('date-select').value,workload:$('workload').value,acclimatisation:$('acclimatisation').value,selectedShift:state.selectedShift,baselineShift,earlierShift}}
function render(){
  if(!state.forecast){$('location-title').textContent=state.location.label;$('location-meta').textContent='Forecast unavailable';$('source-label').textContent='Unavailable';$('timeline').replaceChildren();$('day-labels').replaceChildren();$('alert-card').classList.add('hidden');$('high-risk-count').textContent='—';$('baseline-count').textContent='—';$('earlier-count').textContent='—';$('guidance').textContent='A forecast is not available for this location.';$('incomplete').classList.add('hidden');return}
  const plan=buildPlan(state.forecast,settings());state.plan=plan;
  const lat=plan.location.latitude_deg,lon=plan.location.longitude_deg;
  $('location-title').textContent=plan.location.label;$('location-meta').textContent=`${Math.abs(lat).toFixed(2)}°${lat<0?'S':'N'}, ${Math.abs(lon).toFixed(2)}°${lon<0?'W':'E'} · Planning date ${plan.dateLocal} · Local time · ${plan.location.timeZone}`;
  $('source-label').textContent=plan.source==='demo'?'Demo data':'Live forecast';$('source-note').textContent=plan.source==='demo'?'Demo data · fictional Dhaka forecast for product demonstration.':'Live forecast · Open-Meteo hourly weather.';
  drawTimeline(plan.hours);drawAlert(plan.alert);
  const summary=plan.shifts[state.selectedShift];$('selected-shift-label').textContent=state.selectedShift.toUpperCase();$('high-risk-count').textContent=summary.highRiskHours===null?'—':summary.highRiskHours;
  $('guidance').textContent=summary.guidance||'';$('incomplete').classList.toggle('hidden',summary.highRiskHours!==null);
  $('baseline-count').textContent=formatCount(plan.shifts.baseline.highRiskHours);$('earlier-count').textContent=formatCount(plan.shifts.earlier.highRiskHours);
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
$('dhaka-demo').addEventListener('click',()=>loadLocation(DEMO_LOCATION));
$('search-form').addEventListener('submit',async e=>{
  e.preventDefault();const query=$('location-search').value.trim(),status=$('search-status');$('location-results').replaceChildren();if(!query){status.textContent='Enter a city name to search.';return}
  status.textContent='Searching locations…';try{const results=await searchLocations(query);if(!results.length){status.textContent='No matching locations. Dhaka demo remains available offline.';return}status.textContent='Choose a location:';for(const location of results){const b=document.createElement('button');b.textContent=location.label;b.type='button';b.addEventListener('click',()=>loadLocation(location));$('location-results').append(b)}}catch{status.textContent='Location search needs an internet connection. Use the offline Dhaka demo.'}
});
$('date-select').addEventListener('change',render);$('workload').addEventListener('change',render);$('acclimatisation').addEventListener('change',render);
document.querySelectorAll('[data-shift]').forEach(button=>button.addEventListener('click',()=>{state.selectedShift=button.dataset.shift;document.querySelectorAll('[data-shift]').forEach(b=>b.classList.toggle('active',b===button));render()}));
$('print-button').addEventListener('click',()=>window.print());
loadLocation(DEMO_LOCATION);
