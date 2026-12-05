"""Resolve city names to HeatSafe locations with Open-Meteo Geocoding."""

import json
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import urlopen

from .tls import weather_tls_context

GEOCODING_URL = "https://geocoding-api.open-meteo.com/v1"


def _geocode(path, params):
    with urlopen(
        f"{GEOCODING_URL}/{path}?{urlencode(params)}", timeout=15, context=weather_tls_context()
    ) as response:
        return json.load(response)


def _location(record):
    parts = dict.fromkeys(record[key] for key in ("name", "admin1", "country") if record.get(key))
    return {
        "label": ", ".join(parts),
        "latitude_deg": record["latitude"],
        "longitude_deg": record["longitude"],
        "timeZone": record["timezone"],
    }


def search_locations(query):
    """Return up to ten matches with IDs for subsequent plan requests."""
    query = query.strip()
    if len(query) < 2:
        return []
    records = _geocode("search", {"name": query, "count": 10, "language": "en"}).get("results", [])
    return [
        {"locationId": record["id"], **_location(record)}
        for record in records
        if record.get("name") and record.get("timezone")
        and {"id", "latitude", "longitude"} <= record.keys()
    ]


def get_location(location_id):
    """Return the plan-contract location for an Open-Meteo ID, or None."""
    try:
        record = _geocode("get", {"id": location_id, "language": "en"})
    except HTTPError as error:
        if error.code == 404:
            return None
        raise
    if not record or not record.get("timezone"):
        return None
    return _location(record)


if __name__ == "__main__":
    print(json.dumps(search_locations("Berlin"), ensure_ascii=False, indent=2))
