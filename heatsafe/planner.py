"""Assemble a HeatSafe plan from normalized hourly weather and crew settings."""

import json
from datetime import datetime, timedelta
from itertools import groupby

from .heat_screening import classify_heat_risk
from .shift_risk import count_shift_risk
from .wbgt import estimate_outdoor_wbgt_C


def _peak_alert(hours, date_local):
    # A missing row or a non-red hour breaks a streak. Select the streak
    # containing the hottest red hour, with the earliest streak winning ties.
    red_hours = [
        hour for hour in hours
        if hour["timeLocal"].startswith(date_local + "T") and hour["riskBand"] == "red"
    ]

    def streak_key(index_and_hour):
        index, hour = index_and_hour
        return datetime.fromisoformat(hour["timeLocal"]) - timedelta(hours=index)

    alert = None
    for _, streak in groupby(enumerate(red_hours), key=streak_key):
        block = [hour for _, hour in streak]
        peak_C = max(hour["estimatedWbgt_C"] for hour in block)
        if alert is not None and peak_C <= alert["peakEstimatedWbgt_C"]:
            continue
        start_local = block[0]["timeLocal"]
        end_local = (datetime.fromisoformat(block[-1]["timeLocal"]) + timedelta(hours=1)).isoformat(
            timespec="minutes"
        )
        interval = f"{start_local[11:]}–{end_local[11:]}" if end_local[:10] == date_local else (
            f"{start_local[11:]}–midnight"
        )
        alert = {
            "startLocal": start_local,
            "endLocal": end_local,
            "peakEstimatedWbgt_C": peak_C,
            "message": (
                f"Estimated WBGT reaches {peak_C:.1f} °C during {interval} local time. "
                "Review planned work during these hours."
            ),
        }
    return alert


def build_plan(forecast, settings):
    """Return the frontend plan JSON shape using a live or cached forecast."""
    date_local = settings["dateLocal"]
    workload = settings["workload"]
    acclimatisation = settings["acclimatisation"]
    hours = []
    for forecast_hour in forecast["hours"]:
        estimated_wbgt_C = estimate_outdoor_wbgt_C(forecast_hour)
        hours.append({
            "timeLocal": forecast_hour["timeLocal"],
            "estimatedWbgt_C": estimated_wbgt_C,
            "riskBand": classify_heat_risk(estimated_wbgt_C, workload, acclimatisation),
        })

    shifts = {}
    for name, field in (("baseline", "baselineShift"), ("earlier", "earlierShift")):
        shift = settings[field]
        shifts[name] = {
            "startLocal": shift["startLocal"],
            "endLocal": shift["endLocal"],
            **count_shift_risk(hours, date_local, shift),
            "guidance": None,
        }

    return {
        "location": forecast["location"],
        "source": forecast["source"],
        "dateLocal": date_local,
        "workload": workload,
        "acclimatisation": acclimatisation,
        "selectedShift": settings["selectedShift"],
        "hours": hours,
        "shifts": shifts,
        "alert": _peak_alert(hours, date_local),
    }


if __name__ == "__main__":
    from .forecast import get_forecast

    location = {
        "label": "Dhaka, Bangladesh", "latitude_deg": 23.81,
        "longitude_deg": 90.41, "timeZone": "Asia/Dhaka",
    }
    forecast = get_forecast(location)
    settings = {
        "dateLocal": forecast["hours"][0]["timeLocal"][:10],
        "workload": "heavy", "acclimatisation": "mixed", "selectedShift": "baseline",
        "baselineShift": {"startLocal": "11:00", "endLocal": "16:00"},
        "earlierShift": {"startLocal": "06:00", "endLocal": "11:00"},
    }
    print(json.dumps(build_plan(forecast, settings), indent=2, ensure_ascii=False))
