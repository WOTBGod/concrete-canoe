# HeatSafe Planner data contract

Both teammates work from this agreement. The frontend owns the controls, timeline,
alert, and print layout. The planning module runs in the browser and owns weather
requests, estimated WBGT, risk bands, and work/rest guidance. Agree together before
changing field names, units, or allowed values.

## Functions

| Function | Input | Return value |
| --- | --- | --- |
| `searchLocations(query)` | A city name string | A Promise resolving to an array of location objects. An empty array means no matches. |
| `getForecast(location)` | A location object | A Promise resolving to a forecast with the location, source, and hourly weather. |
| `buildPlan(forecast, settings)` | The forecast and the current crew settings | A plan object. This function works synchronously and needs no network. |

A location has `label`, `latitude_deg`, `longitude_deg`, and `timeZone` (an IANA
time zone such as `Asia/Dhaka`). A forecast has `location`, `source` (`live`
or `demo`), and `hours`. Each forecast hour has these fields:

| Field | Type and meaning |
| --- | --- |
| `timeLocal` | String in `YYYY-MM-DDTHH:mm` format, in the forecast location's time zone |
| `airTemp_C` | Number or null, air temperature in °C |
| `relativeHumidity_pct` | Number or null, relative humidity from 0 to 100 |
| `windSpeed_m_s` | Number or null, wind speed in metres per second |
| `shortwaveRadiation_W_m2` | Number or null, shortwave radiation in watts per square metre |

Keep hours in chronological source order. Use the supplied local date and time for
display and shift matching, including when the device is in another time zone.
Keep missing hourly values as null.

## Settings the frontend passes in

| Field | Allowed values |
| --- | --- |
| `dateLocal` | A date in `YYYY-MM-DD` format from the forecast |
| `workload` | `light`, `moderate`, or `heavy` |
| `acclimatisation` | `acclimatised` or `unacclimatised` |
| `selectedShift` | `baseline` or `earlier` |
| `baselineShift`, `earlierShift` | Objects with `startLocal` and `endLocal` in 24-hour `HH:mm` format. For the demo, use 11:00–16:00 and 06:00–11:00. |

Both shifts are on the selected date and have the same duration. Include the
start hour and exclude the end hour.

## What the plan returns

| Field | Shape |
| --- | --- |
| `location`, `source`, `dateLocal`, `workload`, `acclimatisation`, `selectedShift` | Echo the corresponding forecast or settings fields. |
| `hours` | One entry per forecast hour across seven local dates. Each has `timeLocal`, `estimatedWbgt_C` (number or null), and `riskBand` (`green`, `yellow`, `orange`, `red`, `black`, or `unavailable`). |
| `shifts` | An object with `baseline` and `earlier` shift summaries. |
| `alert` | Null when there is no alert. Otherwise, an object with `startLocal` and `endLocal` (full local timestamps, end exclusive), `peakEstimatedWbgt_C`, and `message`. |

Each shift summary has `startLocal`, `endLocal`, `highRiskHours` (number or
null), `unavailableHours` (number), and `guidance` (string or null). Count red
and black hours as high risk. If any required shift hour is missing or unavailable,
report `highRiskHours` and `guidance` as null and show that the shift estimate
is incomplete. Preserve zero as a valid count.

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
