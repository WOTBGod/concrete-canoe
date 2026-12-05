import pytest

from heatsafe.heat_screening import classify_heat_risk
from heatsafe.shift_risk import count_shift_risk


@pytest.mark.parametrize(("crew", "workload", "threshold_C"), [
    ("acclimatised", "light", 30),
    ("acclimatised", "moderate", 28),
    ("acclimatised", "heavy", 26),
    ("unacclimatised", "light", 28),
    ("unacclimatised", "moderate", 25),
    ("unacclimatised", "heavy", 23),
    ("mixed", "light", 28),
    ("mixed", "moderate", 25),
    ("mixed", "heavy", 23),
])
def test_crew_and_workload_thresholds(crew, workload, threshold_C):
    assert classify_heat_risk(threshold_C - 0.01, workload, crew) == "green"
    assert classify_heat_risk(threshold_C, workload, crew) == "red"
    assert classify_heat_risk(threshold_C + 0.01, workload, crew) == "red"


@pytest.mark.parametrize("estimate_C", [None, float("nan"), float("inf")])
def test_missing_estimates_are_gray(estimate_C):
    color = classify_heat_risk(estimate_C, "heavy", "mixed")
    assert color == "gray"
    assert count_shift_risk(
        [{"timeLocal": "2026-07-14T11:00", "riskBand": color}],
        "2026-07-14",
        {"startLocal": "11:00", "endLocal": "12:00"},
    ) == {"highRiskHours": None, "unavailableHours": 1}
