const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';

const hourlyFields = {
  temperature_2m: 'airTemp_C',
  relative_humidity_2m: 'relativeHumidity_pct',
  wind_speed_10m: 'windSpeed_m_s',
  shortwave_radiation: 'shortwaveRadiation_W_m2',
};

export async function getForecast(location) {
  const url = new URL(FORECAST_URL);
  url.search = new URLSearchParams({
    latitude: location.latitude_deg,
    longitude: location.longitude_deg,
    timezone: location.timeZone,
    forecast_days: '7',
    temperature_unit: 'celsius',
    wind_speed_unit: 'ms',
    hourly: Object.keys(hourlyFields).join(','),
  });

  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Open-Meteo forecast request failed (HTTP ${response.status}).`);
  }

  const { hourly } = await response.json();
  if (!Array.isArray(hourly?.time) || hourly.time.length === 0) {
    throw new Error('Open-Meteo returned no hourly forecast timestamps.');
  }

  const hours = hourly.time.map((timeLocal, index) => {
    const hour = { timeLocal };
    for (const [apiField, contractField] of Object.entries(hourlyFields)) {
      const value = hourly[apiField]?.[index];
      hour[contractField] = Number.isFinite(value) ? value : null;
    }
    return hour;
  });

  return { location, source: 'live', hours };
}
