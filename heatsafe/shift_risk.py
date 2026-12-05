"""Count scheduled high-risk hours from hourly local forecast bands."""

import json
from pathlib import Path


def count_shift_risk(hours, date_local, shift):
    """Count red and black hours in a same-day shift, excluding its end.

    Example: 11:00–13:00 with a red 11:00 and a green 12:00 has one
    high-risk hour. A missing or unavailable hour makes the total unknown.
    """
    bands_by_time = {hour["timeLocal"]: hour["riskBand"] for hour in hours}
    high_risk_hours = 0
    unavailable_hours = 0

    for hour in range(24):
        time_local = f"{hour:02d}:00"
        if not shift["startLocal"] <= time_local < shift["endLocal"]:
            continue

        band = bands_by_time.get(f"{date_local}T{time_local}")
        if band in (None, "gray", "unavailable"):
            unavailable_hours += 1
        elif band in ("red", "black"):
            high_risk_hours += 1

    return {
        "highRiskHours": None if unavailable_hours else high_risk_hours,
        "unavailableHours": unavailable_hours,
    }


if __name__ == "__main__":
    fixture = Path(__file__).resolve().parents[1] / "data/heatsafe/dhaka-heavy-baseline.json"
    plan = json.loads(fixture.read_text(encoding="utf-8"))
    for name, shift in plan["shifts"].items():
        print(name, count_shift_risk(plan["hours"], plan["dateLocal"], shift))
