"""Screen hourly estimated WBGT against OSHA's workload thresholds."""

from math import isfinite

# OSHA Heat Hazard Recognition, Table 2:
# https://www.osha.gov/heat-exposure/hazards
SCREENING_LIMITS_C = {
    "unacclimatised": {"light": 28, "moderate": 25, "heavy": 23},
    "acclimatised": {"light": 30, "moderate": 28, "heavy": 26},
}

CLOTHING_ASSUMPTION = (
    "Screening assumes baseline work clothing (0 °C clothing adjustment). "
    "Heat-trapping clothing or protective equipment may require a higher effective WBGT."
)


def classify_heat_risk(estimated_wbgt_C, workload, acclimatisation):
    """Return green below the screening limit, red at or above it, or gray.

    Under the baseline clothing assumption, effective WBGT equals estimated
    environmental WBGT plus 0 °C. For example, 24 °C is red for heavy work
    with a mixed crew (23 °C limit) and green for an acclimatised crew (26 °C).
    """
    if acclimatisation == "mixed":
        acclimatisation = "unacclimatised"
    if acclimatisation not in SCREENING_LIMITS_C:
        raise ValueError(f"Unknown acclimatisation setting: {acclimatisation!r}")
    limits_C = SCREENING_LIMITS_C[acclimatisation]
    if workload not in limits_C:
        raise ValueError(f"Unknown workload: {workload!r}")

    if type(estimated_wbgt_C) not in (int, float) or not isfinite(estimated_wbgt_C):
        return "gray"
    return "red" if estimated_wbgt_C >= limits_C[workload] else "green"


if __name__ == "__main__":
    print(CLOTHING_ASSUMPTION)
    print(f"24 °C, heavy work, mixed crew: {classify_heat_risk(24, 'heavy', 'mixed')}")
