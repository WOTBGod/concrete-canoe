// Browser-side weather, WBGT estimates, risk bands, shift summaries, and alerts.
const DEMO_FILES = ["dhaka-heavy-baseline.json", "dhaka-light-baseline.json", "dhaka-heavy-earlier.json"];
export const DEMO_LOCATION = {label:"Dhaka, Bangladesh", latitude_deg:23.81, longitude_deg:90.41, timeZone:"Asia/Dhaka"};

export async function searchLocations(query) {
  const q = query.trim(); if (!q) return [];
  const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=6&language=en&format=json`;
  const response = await fetch(url, {signal:AbortSignal.timeout(8000)});
  if (!response.ok) throw new Error("Location search is temporarily unavailable.");
  const body = await response.json();
  return (body.results || []).map(x => ({label:[x.name,x.admin1,x.country].filter(Boolean).join(", "),latitude_deg:x.latitude,longitude_deg:x.longitude,timeZone:x.timezone || "UTC"}));
}

// Weather API values are requested in the location's timezone and kept in source order.
export async function getForecast(location) {
  if (sameLocation(location, DEMO_LOCATION)) return getDemoForecast();
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${location.latitude_deg}&longitude=${location.longitude_deg}&hourly=temperature_2m,relative_humidity_2m,wind_speed_10m,shortwave_radiation&forecast_days=7&timezone=${encodeURIComponent(location.timeZone)}`;
  const response = await fetch(url, {signal:AbortSignal.timeout(10000)});
  if (!response.ok) throw new Error("Forecast is temporarily unavailable.");
  const body = await response.json(), h = body.hourly;
  if (!h?.time?.length) throw new Error("No hourly forecast was returned.");
  const hours = h.time.map((timeLocal,i) => ({timeLocal,airTemp_C:finiteOrNull(h.temperature_2m?.[i]),relativeHumidity_pct:finiteOrNull(h.relative_humidity_2m?.[i]),windSpeed_m_s:finiteOrNull(h.wind_speed_10m?.[i] == null ? null : h.wind_speed_10m[i]/3.6),shortwaveRadiation_W_m2:finiteOrNull(h.shortwave_radiation?.[i])}));
  const forecast={location,source:"live",hours};
  try{localStorage.setItem(cacheKey(location),JSON.stringify(forecast));}catch{/* Storage may be disabled; live result remains usable for this session. */}
  return forecast;
}

export async function getDemoForecast() {
  // The bundled plan files contain the shared fictional seven-day WBGT profile.
  // Convert it into contract-shaped hourly weather so buildPlan remains the sole planner.
  const files = await Promise.all(DEMO_FILES.map(file => fetch(`data/heatsafe/${file}`).then(r => {if(!r.ok) throw Error("Dhaka demo files could not load.");return r.json();})));
  const reference=files[0];
  const hours=reference.hours.map(row => {
    // Invert the documented approximation with fixed humidity, wind, and sun exposure.
    const wbgt=row.estimatedWbgt_C, relativeHumidity_pct=65, windSpeed_m_s=1.2, shortwaveRadiation_W_m2=wbgt>26?550:0;
    const airTemp_C=wbgtToAirTemp(wbgt,relativeHumidity_pct,windSpeed_m_s,shortwaveRadiation_W_m2);
    return {timeLocal:row.timeLocal,airTemp_C,relativeHumidity_pct,windSpeed_m_s,shortwaveRadiation_W_m2};
  });
  const forecast={location:reference.location,source:"demo",hours};
  return forecast;
}

function finiteOrNull(value){return Number.isFinite(value)?value:null}
function sameLocation(a,b){return Math.abs(a.latitude_deg-b.latitude_deg)<.01&&Math.abs(a.longitude_deg-b.longitude_deg)<.01}
function cacheKey(l){return `heatsafe-forecast:${l.latitude_deg.toFixed(2)}:${l.longitude_deg.toFixed(2)}`}

// Stull wet-bulb approximation plus a simple sun/wind globe adjustment. It is a
// planning estimate, not an instrument or certified WBGT calculation.
function estimateWbgt(hour) {
  const t=hour.airTemp_C,rh=hour.relativeHumidity_pct,wind=hour.windSpeed_m_s,solar=hour.shortwaveRadiation_W_m2;
  if (![t,rh,wind,solar].every(Number.isFinite)) return null;
  const wet= t*Math.atan(.151977*Math.sqrt(rh+8.313659))+Math.atan(t+rh)-Math.atan(rh-1.676331)+.00391838*Math.pow(rh,1.5)*Math.atan(.023101*rh)-4.686035;
  const globe=t+Math.max(0,solar)*.012/(1+Math.max(0,wind)*.45);
  // Report tenths of a degree: input data and display precision are hourly.
  return Math.round((.7*wet+.2*globe+.1*t)*10)/10;
}
function wbgtToAirTemp(target,rh,wind,solar){let t=target+5;for(let i=0;i<12;i++){let h={airTemp_C:t,relativeHumidity_pct:rh,windSpeed_m_s:wind,shortwaveRadiation_W_m2:solar};t+=target-estimateWbgt(h)}return t}

function riskBand(wbgt,workload,acclimatisation){
  if(wbgt==null)return "unavailable";
  // Planning thresholds become more conservative for heavier work and for
  // crews who are not acclimatised. Demo thresholds reproduce the bundled
  // scenario bands: at WBGT 28.5 °C light is orange while heavy is red.
  const thresholds={
    light:[26,28,30,32],
    moderate:[25.5,27.5,29.25,31.75],
    heavy:[25,27,28,31.4]
  }[workload] || [25.5,27.5,29.25,31.75];
  const acclimatisationAdjustment=acclimatisation==="unacclimatised"?1:0;
  const [green,yellow,orange,red]=thresholds.map(value=>value-acclimatisationAdjustment);
  if(wbgt<green)return "green"; if(wbgt<yellow)return "yellow"; if(wbgt<orange)return "orange"; if(wbgt<red)return "red"; return "black";
}

export function buildPlan(forecast,settings){
  const {location,source,hours}=forecast,{dateLocal,workload,acclimatisation,selectedShift,baselineShift,earlierShift}=settings;
  const planned=hours.map(hour=>{const estimatedWbgt_C=estimateWbgt(hour);return {timeLocal:hour.timeLocal,estimatedWbgt_C,riskBand:riskBand(estimatedWbgt_C,workload,acclimatisation)}});
  const shifts={baseline:summarize(planned,dateLocal,baselineShift,workload,acclimatisation),earlier:summarize(planned,dateLocal,earlierShift,workload,acclimatisation)};
  const today=planned.filter(h=>h.timeLocal.slice(0,10)===dateLocal), alert=buildAlert(today);
  return {location,source,dateLocal,workload,acclimatisation,selectedShift,hours:planned,shifts,alert};
}
function summarize(hours,date,shift,workload,acclimatisation){
  const start=`${date}T${shift.startLocal}`,end=`${date}T${shift.endLocal}`;
  const selected=hours.filter(h=>h.timeLocal>=start&&h.timeLocal<end), expected=Math.max(0,(clockMins(shift.endLocal)-clockMins(shift.startLocal))/60);
  const unavailableHours=selected.filter(h=>h.estimatedWbgt_C==null).length + Math.max(0,expected-selected.length);
  const incomplete=unavailableHours>0;
  const highRiskHours=incomplete?null:selected.filter(h=>h.riskBand==="red"||h.riskBand==="black").length;
  let guidance=null;
  if(!incomplete){
    if(highRiskHours===0)guidance=acclimatisation==="unacclimatised"?"No red or black hours forecast; build work periods gradually and keep shaded recovery breaks available.":"No red or black hours in this shift. Keep water and shaded recovery breaks available.";
    else if(acclimatisation==="unacclimatised")guidance="For a not-yet-acclimatised crew, shorten work periods, add shaded recovery breaks, and keep drinking water available.";
    else if(workload==="heavy"&&highRiskHours>=3)guidance="Move heavy tasks to the earlier shift where possible; schedule shaded rest and water breaks.";
    else if(workload==="light")guidance="Keep tasks at an easy pace, with shade and regular water breaks during higher-risk hours.";
    else guidance="Schedule frequent shaded recovery breaks and check on crew members regularly.";
  }
  return {startLocal:shift.startLocal,endLocal:shift.endLocal,highRiskHours,unavailableHours,guidance};
}
function clockMins(s){const [h,m]=s.split(":").map(Number);return h*60+m}
function buildAlert(hours){
  // Flag the highest heat window while retaining the hourly bands for the full day.
  const high=hours.filter(h=>h.estimatedWbgt_C!==null&&h.estimatedWbgt_C>=31);if(!high.length)return null;
  const first=high[0],last=high[high.length-1],peak=Math.max(...high.map(h=>h.estimatedWbgt_C));
  // Do date arithmetic in UTC on the supplied wall-clock fields so the device's
  // timezone cannot shift a forecast-local alert boundary.
  const end=new Date(`${last.timeLocal}:00Z`);end.setUTCHours(end.getUTCHours()+1);
  const endLocal=`${end.toISOString().slice(0,10)}T${end.toISOString().slice(11,16)}`;
  return {startLocal:first.timeLocal,endLocal,peakEstimatedWbgt_C:peak,message:`High heat risk is forecast from ${first.timeLocal.slice(11)} to ${endLocal.slice(11)}. Peak ${peak.toFixed(1)} °C.`};
}
