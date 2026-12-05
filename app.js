import {getForecast, buildPlan, DEMO_LOCATION} from "./planner.js";
import {getRegionalForecasts, HeatMapView} from "./map.js";
import {getBackendPlan, searchBackendLocations} from "./backend-client.js";

const $ = id => document.getElementById(id);
const state = {
  location: DEMO_LOCATION,
  plan: null,
  fallbackForecast: null,
  regionalForecasts: [],
  selectedShift: "baseline",
  selectedMapPoint: null,
};
let locationRequestId = 0;
const baselineShift = {startLocal: "11:00", endLocal: "16:00"};
const earlierShift = {startLocal: "06:00", endLocal: "11:00"};
const mapView = new HeatMapView($("heat-map"), selectMapPoint);

async function loadLocation(location, preserveDate = false) {
  const requestId = ++locationRequestId;
  state.location = location;
  $("location-results").replaceChildren();
  banner(`Connecting to the HeatSafe API for ${location.label}…`);
  setMapLoading(true);

  const currentSettings = settings();
  if (!preserveDate) currentSettings.dateLocal = "";
  try {
    // The Python API is the primary source of plans and city search results.
    const plan = await getBackendPlan(location, currentSettings);
    if (requestId !== locationRequestId) return;
    state.plan = plan;
    state.fallbackForecast = null;
    state.regionalForecasts = [];
    state.selectedMapPoint = null;
    mapView.setPoints([]);
    mapView.setLocation(plan.location);
    setMapLoading(plan.source === "live");
    if (plan.source === "live") {
      clearMapMessage();
      $("map-layer-badge").textContent = "LIVE · LOADING";
      $("map-data-source").textContent = "Loading nearby model points…";
    } else {
      setMapMessage("The backend returned a demo plan; regional points are not available.");
      $("map-layer-badge").textContent = "DEMO FORECAST";
    }
    populateDates(plan.hours, plan.dateLocal);
    render();
    $("state-banner").classList.add("hidden");
    if (plan.source === "live") loadRegionalForecasts(plan.location, requestId);
  } catch (apiError) {
    if (requestId !== locationRequestId) return;
    // Keep the bundled Dhaka demo usable if the local Python service is stopped.
    try {
      const cacheKey = `heatsafe-forecast:${location.latitude_deg.toFixed(2)}:${location.longitude_deg.toFixed(2)}`;
      let forecast = null;
      try { forecast = JSON.parse(localStorage.getItem(cacheKey)); } catch { /* Storage can be disabled. */ }
      if (forecast) forecast.source = "demo";
      else forecast = await getForecast(location);
      if (requestId !== locationRequestId) return;
      state.fallbackForecast = forecast;
      const fallbackSettings = settings();
      if (!fallbackSettings.dateLocal || !forecast.hours.some(h => h.timeLocal.slice(0, 10) === fallbackSettings.dateLocal)) {
        fallbackSettings.dateLocal = forecast.hours[0]?.timeLocal.slice(0, 10) || "";
      }
      state.plan = buildPlan(forecast, fallbackSettings);
      state.regionalForecasts = forecast.source === "demo" ? [forecast] : [];
      state.selectedMapPoint = null;
      mapView.setPoints([]);
      mapView.setLocation(forecast.location);
      setMapLoading(forecast.source === "live");
      if (forecast.source === "demo") {
        setMapMessage("Dhaka demo includes one forecast location; neighborhood forecast points are not bundled.");
        $("map-layer-badge").textContent = "DEMO FORECAST";
      } else {
        clearMapMessage();
        $("map-layer-badge").textContent = "LIVE · LOADING";
      }
      populateDates(forecast.hours, state.plan.dateLocal);
      render();
      banner(`Python API unavailable; showing ${forecast.source === "demo" ? "the offline Dhaka demo" : "a browser-fetched forecast"}.`);
      if (forecast.source === "live") loadRegionalForecasts(forecast.location, requestId);
    } catch (fallbackError) {
      if (requestId !== locationRequestId) return;
      state.plan = null;
      state.fallbackForecast = null;
      state.regionalForecasts = [];
      mapView.setLocation(location);
      mapView.setPoints([]);
      setMapLoading(false);
      $("map-layer-badge").textContent = "NO FORECAST";
      setMapMessage("Choose a location with an available forecast to view heat-risk points.");
      render();
      banner(`${apiError.message || fallbackError.message || "Forecast unavailable."} Load the backend or choose the offline Dhaka demo.`);
    }
  }
}

async function loadRegionalForecasts(location, requestId) {
  try {
    const forecasts = await getRegionalForecasts(location);
    if (requestId !== locationRequestId) return;
    state.regionalForecasts = forecasts;
    setMapLoading(false);
    clearMapMessage();
    $("map-layer-badge").textContent = "LIVE FORECAST";
    renderMap(state.plan);
  } catch {
    if (requestId !== locationRequestId) return;
    state.regionalForecasts = state.fallbackForecast ? [state.fallbackForecast] : [];
    setMapLoading(false);
    setMapMessage("Regional model unavailable. Showing the selected plan location only.");
    $("map-layer-badge").textContent = "LIVE · SINGLE POINT";
    renderMap(state.plan);
  }
}

function setMapLoading(loading) {
  $("map-loading").classList.toggle("hidden", !loading);
  $("map-point-count").textContent = loading ? "Loading area" : "Forecast locations";
}
function setMapMessage(message) { $("map-message").textContent = message; $("map-message").classList.remove("hidden"); }
function clearMapMessage() { $("map-message").textContent = ""; $("map-message").classList.add("hidden"); }
function banner(text) { $("state-banner").textContent = text; $("state-banner").classList.remove("hidden"); }

function populateDates(hours, selectedDate) {
  const select = $("date-select");
  const dates = [...new Set(hours.map(h => h.timeLocal.slice(0, 10)))];
  select.replaceChildren(...dates.map(date => {
    const option = document.createElement("option");
    option.value = date;
    option.textContent = new Intl.DateTimeFormat("en", {weekday:"short", month:"short", day:"numeric", timeZone:"UTC"})
      .format(new Date(`${date}T12:00:00Z`));
    return option;
  }));
  select.value = dates.includes(selectedDate) ? selectedDate : dates[0] || "";
}

function settings() {
  return {
    dateLocal: $("date-select").value,
    workload: $("workload").value,
    acclimatisation: $("acclimatisation").value,
    selectedShift: state.selectedShift,
    baselineShift,
    earlierShift,
  };
}

function render() {
  const plan = state.plan;
  if (!plan) {
    $("location-title").textContent = state.location.label;
    $("location-meta").textContent = "Forecast unavailable";
    $("source-label").textContent = "Unavailable";
    $("timeline").replaceChildren(); $("day-labels").replaceChildren(); $("week-strip").replaceChildren();
    $("alert-card").classList.add("hidden");
    $("high-risk-count").textContent = "—"; $("baseline-count").textContent = "—"; $("earlier-count").textContent = "—";
    $("guidance").textContent = "A forecast is not available for this location.";
    $("incomplete").classList.add("hidden"); $("map-points").replaceChildren();
    $("map-point-count").textContent = "No forecast";
    $("map-detail-text").textContent = "A location forecast is needed to display a heat-risk point.";
    return;
  }

  const lat = plan.location.latitude_deg, lon = plan.location.longitude_deg;
  $("location-title").textContent = plan.location.label;
  $("location-meta").textContent = `${Math.abs(lat).toFixed(2)}°${lat < 0 ? "S" : "N"}, ${Math.abs(lon).toFixed(2)}°${lon < 0 ? "W" : "E"} · Planning date ${plan.dateLocal} · Local time · ${plan.location.timeZone}`;
  $("source-label").textContent = plan.source === "demo" ? "Demo data" : "Live forecast";
  $("source-note").textContent = plan.source === "demo" ? "Demo data · fictional Dhaka forecast for product demonstration." : "Live forecast · HeatSafe Python API.";
  renderRiskLegend(plan);
  drawWeekStrip(plan); drawTimeline(plan.hours); drawAlert(plan.alert); renderMap(plan);
  const summary = plan.shifts[state.selectedShift];
  $("selected-shift-label").textContent = state.selectedShift.toUpperCase();
  $("high-risk-count").textContent = summary.highRiskHours === null ? "—" : summary.highRiskHours;
  $("guidance").textContent = summary.guidance || "Work/rest guidance is outside this backend plan.";
  $("incomplete").classList.toggle("hidden", summary.highRiskHours !== null);
  $("baseline-count").textContent = formatCount(plan.shifts.baseline.highRiskHours);
  $("earlier-count").textContent = formatCount(plan.shifts.earlier.highRiskHours);
}

function renderRiskLegend(plan) {
  const legend = $("timeline-legend");
  const bands = plan.source === "live"
    ? [["green", "Below threshold"], ["red", "At/above threshold"], ["gray", "Unavailable"]]
    : [["green", "Green"], ["yellow", "Yellow"], ["orange", "Orange"], ["red", "Red"], ["black", "Black"]];
  legend.replaceChildren(...bands.map(([band, label]) => {
    const item = document.createElement("span"), swatch = document.createElement("i");
    swatch.className = band; item.append(swatch, document.createTextNode(label)); return item;
  }));
  $("screening-assumption").textContent = plan.source === "live"
    ? "Green is below the workload screening threshold; red is at or above it. Screening assumes baseline work clothing (0 °C clothing adjustment). Heat-trapping clothing or protective equipment may require a higher effective WBGT."
    : "Estimated WBGT, not a calibrated instrument reading — for planning, not live safety-critical decisions.";
}

function drawWeekStrip(plan) {
  const strip = $("week-strip"), dates = [...new Set(plan.hours.map(h => h.timeLocal.slice(0, 10)))];
  strip.replaceChildren();
  for (const date of dates) {
    const dayHours = plan.hours.filter(h => h.timeLocal.slice(0, 10) === date);
    const peak = dayHours.filter(h => h.estimatedWbgt_C !== null).reduce((best, hour) => !best || hour.estimatedWbgt_C > best.estimatedWbgt_C ? hour : best, null);
    const button = document.createElement("button");
    button.type = "button"; button.className = `week-day${date === plan.dateLocal ? " selected" : ""}`;
    button.setAttribute("aria-pressed", String(date === plan.dateLocal));
    const name = document.createElement("span"); name.className = "day-name";
    name.textContent = new Intl.DateTimeFormat("en", {weekday:"short", timeZone:"UTC"}).format(new Date(`${date}T12:00:00Z`));
    const number = document.createElement("span"); number.className = "day-number"; number.textContent = date.slice(8);
    const risk = document.createElement("span"); risk.className = "day-risk";
    const dot = document.createElement("i"); dot.className = peak?.riskBand || "gray";
    risk.append(dot, document.createTextNode(peak ? `${peak.estimatedWbgt_C.toFixed(1)}°` : "No data"));
    button.append(name, number, risk);
    button.title = peak ? `${date}: peak Estimated WBGT ${peak.estimatedWbgt_C.toFixed(1)} °C, ${peak.riskBand} risk` : `${date}: forecast unavailable`;
    button.addEventListener("click", () => { $("date-select").value = date; refreshPlan(); });
    strip.append(button);
  }
}

function formatCount(count) { return count === null ? "Incomplete" : `${count} h`; }
function addDays(date, amount) { const d = new Date(`${date}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + amount); return d.toISOString().slice(0, 10); }

function drawTimeline(hours) {
  const grid = $("timeline"), labels = $("day-labels"); grid.replaceChildren(); labels.replaceChildren();
  const firstDate = hours[0]?.timeLocal.slice(0, 10) || $("date-select").value;
  for (let i = 0; i < 7; i++) {
    const date = addDays(firstDate, i), label = document.createElement("span");
    label.textContent = new Intl.DateTimeFormat("en", {weekday:"short", day:"numeric", timeZone:"UTC"}).format(new Date(`${date}T12:00:00Z`));
    labels.append(label);
  }
  for (const hour of hours) {
    const cell = document.createElement("div"); cell.className = `hour ${hour.riskBand}`; cell.tabIndex = 0;
    cell.setAttribute("aria-label", `${hour.timeLocal.replace("T", " ")} local, Estimated WBGT ${hour.estimatedWbgt_C === null ? "unavailable" : `${hour.estimatedWbgt_C.toFixed(1)} °C`}, ${hour.riskBand} risk`);
    cell.title = cell.getAttribute("aria-label"); grid.append(cell);
  }
}

function drawAlert(alert) {
  const card = $("alert-card"); card.classList.toggle("hidden", !alert);
  if (alert) $("alert-text").textContent = `${alert.message} Estimated WBGT (°C): ${alert.peakEstimatedWbgt_C.toFixed(1)}.`;
}

function renderMap(plan) {
  if (!plan) return;
  const points = [];
  for (const forecast of state.regionalForecasts) {
    const location = forecast.location;
    const isCenter = Math.abs(location.latitude_deg - plan.location.latitude_deg) < .001 && Math.abs(location.longitude_deg - plan.location.longitude_deg) < .001;
    const localPlan = isCenter ? plan : buildPlan(forecast, settings());
    const dayHours = localPlan.hours.filter(hour => hour.timeLocal.slice(0, 10) === plan.dateLocal && hour.estimatedWbgt_C !== null);
    const peak = dayHours.reduce((best, hour) => !best || hour.estimatedWbgt_C > best.estimatedWbgt_C ? hour : best, null);
    const key = `${location.latitude_deg.toFixed(3)},${location.longitude_deg.toFixed(3)}`;
    points.push({latitude_deg:location.latitude_deg, longitude_deg:location.longitude_deg, riskBand:peak?.riskBand || "gray", estimatedWbgt_C:peak?.estimatedWbgt_C ?? null, timeLocal:peak?.timeLocal || null, label:isCenter ? "Selected location" : `Forecast point · ${location.latitude_deg.toFixed(2)}°, ${location.longitude_deg.toFixed(2)}°`, isCenter, selected:key === state.selectedMapPoint, key});
  }
  // A live plan still has one honest map marker when the regional overlay fails.
  if (!points.some(point => point.isCenter)) {
    const selectedHours = plan.hours.filter(hour => hour.timeLocal.slice(0, 10) === plan.dateLocal && hour.estimatedWbgt_C !== null);
    const peak = selectedHours.reduce((best, hour) => !best || hour.estimatedWbgt_C > best.estimatedWbgt_C ? hour : best, null);
    const key = `${plan.location.latitude_deg.toFixed(3)},${plan.location.longitude_deg.toFixed(3)}`;
    points.push({latitude_deg:plan.location.latitude_deg, longitude_deg:plan.location.longitude_deg, riskBand:peak?.riskBand || "gray", estimatedWbgt_C:peak?.estimatedWbgt_C ?? null, timeLocal:peak?.timeLocal || null, label:"Selected location", isCenter:true, selected:key === state.selectedMapPoint, key});
  }
  mapView.setPoints(points);
  $("map-point-count").textContent = `${points.length} forecast ${points.length === 1 ? "location" : "locations"}`;
  $("map-data-source").textContent = plan.source === "demo" ? "Demo forecast · selected point only" : points.length > 1 ? "Live regional model · 9 locations" : "Backend plan · selected point";
  $("map-caption").textContent = `Daily peak · ${plan.dateLocal} · ${state.location.timeZone}`;
  const lat = state.location.latitude_deg, lon = state.location.longitude_deg;
  $("map-center-coordinate").textContent = `${Math.abs(lat).toFixed(2)}°${lat < 0 ? "S" : "N"} · ${Math.abs(lon).toFixed(2)}°${lon < 0 ? "W" : "E"}`;
  if (points.length && !state.selectedMapPoint) selectMapPoint(points.find(point => point.isCenter) || points[0]);
  else if (points.length) { const active = points.find(point => point.key === state.selectedMapPoint); if (active) updateMapDetail(active); }
}

function selectMapPoint(point) {
  state.selectedMapPoint = point.key;
  document.querySelectorAll(".map-point.selected").forEach(marker => marker.classList.remove("selected"));
  const marker = [...document.querySelectorAll(".map-point")].find(node => node.dataset.pointKey === point.key);
  if (marker) marker.classList.add("selected");
  updateMapDetail(point);
}

function updateMapDetail(point) {
  const estimate = point.estimatedWbgt_C === null ? "Estimated WBGT unavailable" : `Estimated WBGT ${point.estimatedWbgt_C.toFixed(1)} °C`;
  const text = $("map-detail-text"); text.replaceChildren();
  const label = document.createElement("strong"); label.textContent = point.label;
  text.append(label, document.createTextNode(`  ${estimate} · ${point.riskBand} risk${point.timeLocal ? ` · peak near ${point.timeLocal.slice(11)}` : ""}`));
}

async function refreshPlan() {
  if (!state.location) return;
  const requestId = ++locationRequestId;
  banner("Updating plan from the HeatSafe API…");
  try {
    const plan = await getBackendPlan(state.location, settings());
    if (requestId !== locationRequestId) return;
    state.plan = plan; state.fallbackForecast = null;
    populateDates(plan.hours, plan.dateLocal); render(); $("state-banner").classList.add("hidden");
  } catch (error) {
    if (requestId !== locationRequestId) return;
    // Keep controls responsive with the current fallback forecast when the API is down.
    if (state.fallbackForecast) {
      const next = buildPlan(state.fallbackForecast, settings());
      state.plan = next; render(); banner(`Python API unavailable: ${error.message}`);
    } else banner(`Could not update the plan: ${error.message}`);
  }
}

$("dhaka-demo").addEventListener("click", () => loadLocation(DEMO_LOCATION));
$("map-zoom-in").addEventListener("click", () => mapView.zoomBy(1));
$("map-zoom-out").addEventListener("click", () => mapView.zoomBy(-1));
$("map-reset").addEventListener("click", () => mapView.reset());

$("search-form").addEventListener("submit", async event => {
  event.preventDefault();
  const query = $("location-search").value.trim(), status = $("search-status");
  $("location-results").replaceChildren();
  if (!query) { status.textContent = "Enter a city name to search."; return; }
  const submit = event.currentTarget.querySelector("button");
  status.textContent = "Searching locations…"; status.classList.add("is-loading"); submit.disabled = true;
  try {
    const results = await searchBackendLocations(query);
    if (!results.length) { status.textContent = "No matching locations. Dhaka demo remains available offline."; return; }
    status.textContent = "Choose a location:";
    for (const location of results) {
      const button = document.createElement("button"); button.textContent = location.label; button.type = "button";
      button.addEventListener("click", () => loadLocation(location)); $("location-results").append(button);
    }
  } catch (error) {
    status.textContent = `City search unavailable: ${error.message}. Load the offline Dhaka demo instead.`;
  } finally { status.classList.remove("is-loading"); submit.disabled = false; }
});

$("date-select").addEventListener("change", refreshPlan);
$("workload").addEventListener("change", refreshPlan);
$("acclimatisation").addEventListener("change", refreshPlan);
document.querySelectorAll("[data-shift]").forEach(button => button.addEventListener("click", () => {
  state.selectedShift = button.dataset.shift;
  document.querySelectorAll("[data-shift]").forEach(item => item.classList.toggle("active", item === button));
  refreshPlan();
}));
$("print-button").addEventListener("click", () => window.print());

loadLocation(DEMO_LOCATION);
