// Thin client for the local Python API. Keep plan calculations in the backend.
const API_ROOT = `${window.location.protocol}//${window.location.hostname}:8000`;

export async function searchBackendLocations(query) {
  const url = new URL("/api/locations", API_ROOT);
  url.searchParams.set("q", query.trim());
  return requestJson(url);
}

export async function getBackendPlan(location, settings) {
  const url = new URL("/api/plan", API_ROOT);
  if (location.locationId) url.searchParams.set("locationId", location.locationId);
  for (const key of ["workload", "acclimatisation", "selectedShift", "dateLocal"]) {
    if (settings[key]) url.searchParams.set(key, settings[key]);
  }
  return requestJson(url);
}

async function requestJson(url) {
  const response = await fetch(url, {signal: AbortSignal.timeout(20000)});
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || `Planner API returned HTTP ${response.status}.`);
  return payload;
}
