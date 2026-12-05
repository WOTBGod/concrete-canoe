import json

from heatsafe.planner import build_plan

DATE_LOCAL = "2026-07-14"
SETTINGS = {
    "dateLocal": DATE_LOCAL,
    "workload": "heavy",
    "acclimatisation": "mixed",
    "selectedShift": "baseline",
    "baselineShift": {"startLocal": "11:00", "endLocal": "16:00"},
    "earlierShift": {"startLocal": "06:00", "endLocal": "11:00"},
}


def dhaka_forecast():
    """Cold morning and sunny afternoon with forecast-shaped hourly data."""
    return {
        "location": {"label": "Dhaka", "latitude_deg": 23.81, "longitude_deg": 90.41, "timeZone": "Asia/Dhaka"},
        "source": "demo",
        "hours": [
            {
                "timeLocal": f"{DATE_LOCAL}T{hour:02d}:00",
                "airTemp_C": 30 if 11 <= hour < 16 else 19,
                "relativeHumidity_pct": 60,
                "windSpeed_m_s": 2,
                "surfacePressure_hPa": 1000,
                "shortwaveRadiation_W_m2": 700 if 11 <= hour < 16 else 0,
                "directRadiation_W_m2": 400 if 11 <= hour < 16 else 0,
                "directNormalIrradiance_W_m2": 800 if 11 <= hour < 16 else 0,
            }
            for hour in range(24)
        ],
    }


def test_build_plan_estimates_and_compares_shifts():
    forecast = dhaka_forecast()
    plan = build_plan(forecast, SETTINGS)
    assert set(plan) == {
        "location", "source", "dateLocal", "workload", "acclimatisation",
        "selectedShift", "hours", "shifts", "alert",
    }
    assert plan["location"] == forecast["location"]
    assert plan["source"] == "demo"
    assert plan["hours"][11] == {
        "timeLocal": f"{DATE_LOCAL}T11:00",
        "estimatedWbgt_C": plan["alert"]["peakEstimatedWbgt_C"],
        "riskBand": "red",
    }
    assert plan["hours"][6]["riskBand"] == "green"
    assert plan["shifts"]["baseline"] == {
        "startLocal": "11:00", "endLocal": "16:00",
        "highRiskHours": 5, "unavailableHours": 0, "guidance": None,
    }
    assert plan["shifts"]["earlier"] == {
        "startLocal": "06:00", "endLocal": "11:00",
        "highRiskHours": 0, "unavailableHours": 0, "guidance": None,
    }
    assert plan["alert"]["startLocal"] == f"{DATE_LOCAL}T11:00"
    assert plan["alert"]["endLocal"] == f"{DATE_LOCAL}T16:00"
    assert "Estimated WBGT" in plan["alert"]["message"]
    assert json.loads(json.dumps(plan, allow_nan=False)) == plan
    earlier = build_plan(forecast, {**SETTINGS, "selectedShift": "earlier"})
    assert earlier == {**plan, "selectedShift": "earlier"}


def test_gray_or_missing_hour_makes_shift_count_unavailable():
    forecast = dhaka_forecast()
    forecast["hours"][12]["surfacePressure_hPa"] = None
    del forecast["hours"][14]
    plan = build_plan(forecast, SETTINGS)
    assert plan["hours"][12]["riskBand"] == "gray"
    assert plan["hours"][12]["estimatedWbgt_C"] is None
    assert plan["shifts"]["baseline"]["highRiskHours"] is None
    assert plan["shifts"]["baseline"]["unavailableHours"] == 2
    assert plan["shifts"]["earlier"]["highRiskHours"] == 0
    assert plan["alert"]["startLocal"] == f"{DATE_LOCAL}T11:00"
    assert plan["alert"]["endLocal"] == f"{DATE_LOCAL}T12:00"


def test_no_alert_below_screening_threshold():
    forecast = dhaka_forecast()
    for hour in forecast["hours"]:
        hour.update(airTemp_C=19, shortwaveRadiation_W_m2=0,
                    directRadiation_W_m2=0, directNormalIrradiance_W_m2=0)
    assert build_plan(forecast, SETTINGS)["alert"] is None
