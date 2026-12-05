/**
 * Count risk bands for one same-day shift using the forecast's local timestamps.
 * The start is inclusive and the end is exclusive. For example, 11:00–13:00
 * with a red 11:00 and an orange 12:00 gives one high-risk hour.
 * A missing or unavailable hour makes the high-risk total unknown.
 */
export function countShiftRisk(hours, dateLocal, { startLocal, endLocal }) {
  const bandsByTime = new Map(hours.map(({ timeLocal, riskBand }) => [timeLocal, riskBand]));
  let highRiskHours = 0;
  let unavailableHours = 0;

  for (let hour = 0; hour < 24; hour += 1) {
    const localTime = String(hour).padStart(2, '0') + ':00';
    if (localTime < startLocal || localTime >= endLocal) {
      continue;
    }

    const band = bandsByTime.get(dateLocal + 'T' + localTime);
    if (band === undefined || band === 'unavailable') {
      unavailableHours += 1;
    } else if (band === 'red' || band === 'black') {
      highRiskHours += 1;
    }
  }

  return {
    highRiskHours: unavailableHours > 0 ? null : highRiskHours,
    unavailableHours,
  };
}
