"""Fetch Open-Meteo forecasts in the HeatSafe data-contract format."""

import json
from math import isfinite
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import urlopen

from .tls import weather_tls_context

FORECAST_URL = "https://api.open-meteo.com/v1/forecast"
HOURLY_FIELDS = {
    "temperature_2m": "airTemp_C",
    "relative_humidity_2m": "relativeHumidity_pct",
    "wind_speed_10m": "windSpeed_m_s",
    "shortwave_radiation": "shortwaveRadiation_W_m2",
    "surface_pressure": "surfacePressure_hPa",
    "direct_radiation": "directRadiation_W_m2",
    "direct_normal_irradiance": "directNormalIrradiance_W_m2",
}


def _hourly_value(values, index):
    if isinstance(values, list) and index < len(values):
        value = values[index]
        if type(value) in (int, float) and isfinite(value):
            return value
    return None


def get_forecast(location):
    """Return seven days of hourly weather in the location's local time."""
    query = urlencode({
        "latitude": location["latitude_deg"],
        "longitude": location["longitude_deg"],
        "timezone": location["timeZone"],
        "forecast_days": 7,
        "temperature_unit": "celsius",
        "wind_speed_unit": "ms",
        "hourly": ",".join(HOURLY_FIELDS),
    })
    try:
        with urlopen(
            f"{FORECAST_URL}?{query}", timeout=15, context=weather_tls_context()
        ) as response:
            hourly = json.load(response).get("hourly")
    except HTTPError as error:
        raise RuntimeError(f"Open-Meteo forecast request failed (HTTP {error.code}).") from error

    times_local = hourly.get("time") if isinstance(hourly, dict) else None
    if not isinstance(times_local, list) or not times_local:
        raise ValueError("Open-Meteo returned no hourly forecast timestamps.")

    hours = [
        {
            "timeLocal": time_local,
            **{
                field: _hourly_value(hourly.get(api_field), index)
                for api_field, field in HOURLY_FIELDS.items()
            },
        }
        for index, time_local in enumerate(times_local)
    ]
    return {"location": location, "source": "live", "hours": hours}


if __name__ == "__main__":
    dhaka = {
        "label": "Dhaka, Bangladesh",
        "latitude_deg": 23.81,
        "longitude_deg": 90.41,
        "timeZone": "Asia/Dhaka",
    }
    forecast = get_forecast(dhaka)
    print(f"Fetched {len(forecast['hours'])} hours for {dhaka['label']}.")
    print(json.dumps(forecast["hours"][0], indent=2))
