# HeatSafe Planner data contract

Both teammates work from this agreement. The frontend owns the controls, timeline,
alert, and print layout. The Python 3.12 planning modules own weather
requests, estimated WBGT, risk bands, and work/rest guidance. Agree together before
changing field names, units, or allowed values. A browser frontend can consume
the JSON fixtures directly. Connecting the browser to the Python planning
modules requires a separate integration layer.

## Functions

The modules implement forecast fetching, WBGT estimation, heat screening, shift counting, plan assembly, and location search.

| Function | Input | Return value |
| --- | --- | --- |
| `search_locations(query)` | A city name string | An array of location objects with a numeric `locationId` for each result. An empty array means no matches. |
| `get_forecast(location)` | A location object | A forecast with the location, source, and hourly weather. |
| `build_plan(forecast, settings)` | The forecast and the current crew settings | A plan object. This function works synchronously and needs no network. |

A location has `label`, `latitude_deg`, `longitude_deg`, and `timeZone` (an IANA
time zone such as `Asia/Dhaka`). A forecast has `location`, `source` (`live`
or `demo`), and `hours`. Each forecast hour has these fields:

| Field | Type and meaning |
| --- | --- |
| `timeLocal` | String in `YYYY-MM-DDTHH:mm` format, in the forecast location's time zone |
| `airTemp_C` | Number or null, air temperature in °C |
| `relativeHumidity_pct` | Number or null, relative humidity from 0 to 100 |
| `windSpeed_m_s` | Number or null, wind speed at 10 m in metres per second |
| `shortwaveRadiation_W_m2` | Number or null, global horizontal shortwave radiation, preceding-hour mean in W/m² |
| `surfacePressure_hPa` | Number or null, surface air pressure in hPa |
| `directRadiation_W_m2` | Number or null, direct beam radiation on a horizontal surface, preceding-hour mean in W/m² |
| `directNormalIrradiance_W_m2` | Number or null, direct beam radiation on a surface perpendicular to the beam, preceding-hour mean in W/m² |

Keep hours in chronological source order. Use the supplied local date and time for
display and shift matching, including when the device is in another time zone.
Keep missing hourly values as null.

`estimate_outdoor_wbgt_C(hour)` returns an estimated WBGT in °C or null when
inputs are missing or outside the supported range, or a component balance
cannot be solved. It uses Liljegren's wick and globe energy balances. It uses
the forecast radiation means as representative conditions for the hour and their
direct horizontal-to-normal ratio as an effective solar zenith cosine. It
approximates 2 m wind using a fixed 1/7 power law from the 10 m forecast, with
a minimum of 0.13 m/s, and assumes an exposed site with ground temperature
equal to air temperature and ground albedo of 0.45.

## Settings the frontend passes in

| Field | Allowed values |
| --- | --- |
| `dateLocal` | A date in `YYYY-MM-DD` format from the forecast |
| `workload` | `light`, `moderate`, or `heavy` |
| `acclimatisation` | `acclimatised`, `unacclimatised`, or `mixed`. Mixed crews use the unacclimatised thresholds. |
| `selectedShift` | `baseline` or `earlier` |
| `baselineShift`, `earlierShift` | Objects with `startLocal` and `endLocal` in 24-hour `HH:mm` format. For the demo, use 11:00–16:00 and 06:00–11:00. |

Both shifts are on the selected date and have the same duration. Include the
start hour and exclude the end hour.

## Timeline screening

`classify_heat_risk(estimated_wbgt_C, workload, acclimatisation)` returns
`green` below the workload threshold, `red` at or above it, or `gray` when
the estimate is unavailable. Mixed crews use the unacclimatised column.

| Workload | Unacclimatised or mixed, °C WBGT | Acclimatised, °C WBGT |
| --- | --- | --- |
| Light | 28 | 30 |
| Moderate | 25 | 28 |
| Heavy | 23 | 26 |

Source: [OSHA Heat Hazard Recognition, Table 2](https://www.osha.gov/heat-exposure/hazards).

Display `CLOTHING_ASSUMPTION` from the heat screening module with the timeline
legend. The comparison assumes baseline work clothing, with a 0 °C clothing
adjustment. Heat-trapping clothing or protective equipment may require a higher
effective WBGT. Green means below the screening threshold. Work/rest guidance
uses a separate decision and is pending.

## What the plan returns

| Field | Shape |
| --- | --- |
| `location`, `source`, `dateLocal`, `workload`, `acclimatisation`, `selectedShift` | Echo the corresponding forecast or settings fields. |
| `hours` | One entry per forecast hour across seven local dates. Each has `timeLocal`, `estimatedWbgt_C` (number or null), and `riskBand` (`green`, `red`, or `gray` for live screening). |
| `shifts` | An object with `baseline` and `earlier` shift summaries. |
| `alert` | Null when there is no alert. Otherwise, an object with `startLocal` and `endLocal` (full local timestamps, end exclusive), `peakEstimatedWbgt_C`, and `message`. |

Each shift summary has `startLocal`, `endLocal`, `highRiskHours` (number or
null), `unavailableHours` (number), and `guidance` (string or null). Count red hours as high risk in live plans. Legacy demo fixtures also count
black hours as high risk and use `unavailable` for missing estimates. If any required shift hour is missing or unavailable,
report `highRiskHours` and `guidance` as null and show that the shift estimate
is incomplete. Preserve zero as a valid count. While work/rest scheduling is pending, both
shift summaries return null for `guidance`.

The alert covers the contiguous red hours around the highest estimated WBGT on
the selected local date. If multiple streaks share the highest value, use the
earliest one. A skipped forecast hour or a non-red hour ends a streak.

Changing crew settings can change bands and guidance while estimated WBGT stays
the same. Changing the shift selection changes which summary the frontend shows.
Use the plan for both the screen and the printed briefing. Label values as
**Estimated WBGT (°C)**, including in the alert and printout, and show
“Estimated WBGT, not a calibrated instrument reading — for planning, not live
safety-critical decisions.”

## Mock data and offline handoff

Start with three mock plans for one fictional Dhaka forecast. Keep the hourly
weather and estimated WBGT values consistent across all three.

1. Light work with the baseline shift selected.
2. Heavy work with the baseline shift selected. Change the bands and guidance
   where applicable.
3. Heavy work with the earlier shift selected. Show the earlier shift summary
   from the same heavy-work comparison.

Set `source` to `demo` for mock and cached forecasts. The frontend shows
**Demo data** for that source and **Live forecast** for `live`. Bundle the Dhaka
preset so it can load with the app already open and the network disconnected.
If live search fails, keep the preset reachable. If a forecast fails and there
is no matching cached preset, show an unavailable state.

## Local React integration

Run `./.venv/bin/python -m heatsafe.api` from the repository root. React can
request `GET http://127.0.0.1:8000/api/plan` from Vite on port 5173 using
either `localhost` or `127.0.0.1`.

Search with `GET http://127.0.0.1:8000/api/locations?q=Berlin`. The response
is an array of results with `locationId`, `label`, `latitude_deg`,
`longitude_deg`, and `timeZone`. Use the label for display and pass the
selected result's ID to `GET /api/plan?locationId=2950159`. Search inputs
shorter than two characters and searches without matches return an empty
array. Location data comes from [Open-Meteo Geocoding (GeoNames)](https://open-meteo.com/en/docs/geocoding-api).

The plan endpoint defaults to Dhaka when `locationId` is omitted. It also
accepts optional query parameters `workload`,
`acclimatisation`, `selectedShift`, and `dateLocal`. It defaults to heavy
work, a mixed crew, the baseline shift, and the first local forecast date. It
compares 11:00–16:00 with 06:00–11:00. For example,
`/api/plan?workload=light&selectedShift=earlier` returns the full plan object.

A successful response uses the plan shape above. An invalid query returns
HTTP 400, an unknown location ID returns HTTP 404, and an upstream outage
returns HTTP 502. All have a JSON `error`
string. The frontend can use its bundled demo fixture during an outage.
