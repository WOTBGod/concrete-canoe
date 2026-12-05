import io
import json
import ssl
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import parse_qs, urlsplit

import pytest

from heatsafe import forecast, tls
from heatsafe.shift_risk import count_shift_risk
from heatsafe.wbgt import estimate_outdoor_wbgt_C, outdoor_wbgt_C


def test_forecast_maps_open_meteo_fields(monkeypatch):
    location = {"label": "Dhaka", "latitude_deg": 23.81, "longitude_deg": 90.41, "timeZone": "Asia/Dhaka"}

    def open_forecast(url, *, timeout, context):
        assert context.check_hostname
        assert context.verify_mode == ssl.CERT_REQUIRED
        query = parse_qs(urlsplit(url).query)
        assert query["wind_speed_unit"] == ["ms"]
        assert query["timezone"] == ["Asia/Dhaka"]
        assert query["forecast_days"] == ["7"]
        assert set(query["hourly"][0].split(",")) == set(forecast.HOURLY_FIELDS)
        return io.BytesIO(json.dumps({"hourly": {
            "time": ["2026-12-06T00:00"],
            "temperature_2m": [19.1],
            "shortwave_radiation": [0],
            "surface_pressure": [1010],
            "direct_radiation": [0],
            "direct_normal_irradiance": [0],
        }}).encode())

    monkeypatch.setattr(forecast, "urlopen", open_forecast)
    assert forecast.get_forecast(location) == {"location": location, "source": "live", "hours": [{
        "timeLocal": "2026-12-06T00:00",
        "airTemp_C": 19.1,
        "relativeHumidity_pct": None,
        "windSpeed_m_s": None,
        "shortwaveRadiation_W_m2": 0,
        "surfacePressure_hPa": 1010,
        "directRadiation_W_m2": 0,
        "directNormalIrradiance_W_m2": 0,
    }]}


def test_forecast_reports_http_errors(monkeypatch):
    def fail(url, *, timeout, context):
        raise HTTPError(url, 503, "Unavailable", None, None)

    monkeypatch.setattr(forecast, "urlopen", fail)
    with pytest.raises(RuntimeError, match="HTTP 503"):
        forecast.get_forecast({"latitude_deg": 23.81, "longitude_deg": 90.41, "timeZone": "Asia/Dhaka"})


def test_shift_risk_matches_dhaka_fixture():
    fixture = Path(__file__).resolve().parents[1] / "data/heatsafe/dhaka-heavy-baseline.json"
    plan = json.loads(fixture.read_text())
    day = plan["dateLocal"]
    hours = plan["hours"]
    for shift_name, expected_hours in (("baseline", 5), ("earlier", 0)):
        result = count_shift_risk(hours, day, plan["shifts"][shift_name])
        assert result == {"highRiskHours": expected_hours, "unavailableHours": 0}
    missing_hour = [hour for hour in hours if hour["timeLocal"] != f"{day}T11:00"]
    assert count_shift_risk(missing_hour, day, plan["shifts"]["baseline"]) == {
        "highRiskHours": None, "unavailableHours": 1,
    }


def test_outdoor_wbgt_component_formula():
    assert outdoor_wbgt_C(25, 40, 30) == 28.5
    assert outdoor_wbgt_C(0, 0, 0) == 0
    assert outdoor_wbgt_C(None, 40, 30) is None


@pytest.mark.parametrize(("temp_C", "rh_pct", "pressure_hPa", "wind_m_s", "solar", "direct", "dni", "reference_C"), [
    (30, 60, 1000, 2, 700, 400, 800, 30.96713095),
    (28, 75, 990, 1, 500, 100, 400, 31.45806454),
    (19, 77, 1010, 2.13, 0, 0, 0, 16.85636983),
])
def test_wbgt_estimator_matches_liljegren_reference(
    temp_C, rh_pct, pressure_hPa, wind_m_s, solar, direct, dni, reference_C,
):
    # Original Argonne C wick/globe outputs with the same beam geometry and 2 m wind.
    hour = {
        "airTemp_C": temp_C, "relativeHumidity_pct": rh_pct, "surfacePressure_hPa": pressure_hPa,
        "windSpeed_m_s": wind_m_s, "shortwaveRadiation_W_m2": solar,
        "directRadiation_W_m2": direct, "directNormalIrradiance_W_m2": dni,
    }
    assert estimate_outdoor_wbgt_C(hour) == pytest.approx(reference_C, abs=0.03)
    assert estimate_outdoor_wbgt_C({**hour, "surfacePressure_hPa": None}) is None


def test_macos_tls_loads_system_bundle_and_respects_override(monkeypatch, tmp_path):
    bundle = tmp_path / "cert.pem"
    bundle.touch()
    loaded = []

    class Context:
        def load_verify_locations(self, *, cafile):
            loaded.append(cafile)

    monkeypatch.setattr(tls.sys, "platform", "darwin")
    monkeypatch.setattr(tls, "MACOS_CA_BUNDLE", bundle)
    monkeypatch.setattr(tls.ssl, "create_default_context", Context)
    monkeypatch.delenv("SSL_CERT_FILE", raising=False)
    monkeypatch.delenv("SSL_CERT_DIR", raising=False)

    tls.weather_tls_context()
    assert loaded == [str(bundle)]

    monkeypatch.setenv("SSL_CERT_FILE", "/custom/cert.pem")
    tls.weather_tls_context()
    assert loaded == [str(bundle)]
