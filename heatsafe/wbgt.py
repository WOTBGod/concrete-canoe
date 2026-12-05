"""Estimate outdoor WBGT from forecast conditions using Liljegren's balances."""

from math import exp, isfinite, pi, sqrt

KELVIN_OFFSET = 273.15
STEFAN_BOLTZMANN = 5.6696e-8  # W/(m² K⁴)
AIR_MOLAR_MASS = 28.97  # g/mol
WATER_MOLAR_MASS = 18.015  # g/mol
AIR_GAS_CONSTANT = 8314.34 / AIR_MOLAR_MASS  # J/(kg K)
AIR_HEAT_CAPACITY = 1003.5  # J/(kg K)
PRANDTL = AIR_HEAT_CAPACITY / (AIR_HEAT_CAPACITY + 1.25 * AIR_GAS_CONSTANT)
WICK_DIAMETER_m = 0.007
WICK_LENGTH_m = 0.0254
GLOBE_DIAMETER_m = 0.0508
SENSOR_EMISSIVITY = 0.95
GROUND_ALBEDO = 0.45
GROUND_EMISSIVITY = 0.999


def _is_finite_number(value):
    return type(value) in (int, float) and isfinite(value)


def outdoor_wbgt_C(natural_wet_bulb_C, globe_temp_C, air_temp_C):
    """Combine outdoor component temperatures for conditions with solar load.

    Example: (0.7 × 25 °C) + (0.2 × 40 °C) + (0.1 × 30 °C) = 28.5 °C.
    See Liljegren et al. (2008), doi:10.1080/15459620802310770.
    """
    if not all(map(_is_finite_number, (natural_wet_bulb_C, globe_temp_C, air_temp_C))):
        return None
    return 0.7 * natural_wet_bulb_C + 0.2 * globe_temp_C + 0.1 * air_temp_C


def _saturation_pressure_hPa(temp_K):
    return 1.004 * 6.1121 * exp(17.502 * (temp_K - KELVIN_OFFSET) / (temp_K - 32.18))


def _air_viscosity_kg_m_s(temp_K):
    collision_integral = 1.048 - 0.034 * (temp_K / 97 - 2.9) / 0.4
    return 2.6693e-6 * sqrt(AIR_MOLAR_MASS * temp_K) / (3.617 ** 2 * collision_integral)


def _vapor_diffusivity_m2_s(temp_K, pressure_hPa):
    critical_temp_product_K2 = 132 * 647.3
    return (
        3.640e-8 * (temp_K / sqrt(critical_temp_product_K2)) ** 2.334
        * (36.4 * 218) ** (1 / 3) * critical_temp_product_K2 ** (5 / 12)
        * sqrt(1 / AIR_MOLAR_MASS + 1 / WATER_MOLAR_MASS) / (pressure_hPa / 1013.25)
    )


def _solve_temperature_K(heat_balance, air_temp_K):
    low_K, high_K = air_temp_K - 60, air_temp_K + 60
    if not (heat_balance(low_K) >= 0 and heat_balance(high_K) <= 0):
        return None
    while high_K - low_K > 0.002:
        midpoint_K = (low_K + high_K) / 2
        if heat_balance(midpoint_K) > 0:
            low_K = midpoint_K
        else:
            high_K = midpoint_K
    return (low_K + high_K) / 2


def estimate_outdoor_wbgt_C(hour):
    """Return estimated WBGT in °C, or None for unsupported or missing inputs.

    Uses the wick and globe balances of Liljegren et al. (2008). For example,
    a 300 W/m² horizontal beam and 600 W/m² normal beam imply an effective
    zenith cosine of 0.5 and a vertical beam projection of about 520 W/m².
    The 1/7 power law converts a 10 m wind of 2 m/s to about 1.59 m/s at 2 m.
    """
    air_temp_C = hour.get("airTemp_C")
    relative_humidity_pct = hour.get("relativeHumidity_pct")
    wind_speed_m_s = hour.get("windSpeed_m_s")
    global_solar_W_m2 = hour.get("shortwaveRadiation_W_m2")
    pressure_hPa = hour.get("surfacePressure_hPa")
    direct_horizontal_W_m2 = hour.get("directRadiation_W_m2")
    normal_beam_W_m2 = hour.get("directNormalIrradiance_W_m2")

    if not all(map(_is_finite_number, (
        air_temp_C, relative_humidity_pct, wind_speed_m_s, global_solar_W_m2,
        pressure_hPa, direct_horizontal_W_m2, normal_beam_W_m2,
    ))):
        return None
    if (
        not -50 <= air_temp_C <= 60 or not 0 <= relative_humidity_pct <= 100
        or wind_speed_m_s < 0 or pressure_hPa < 300
        or min(global_solar_W_m2, direct_horizontal_W_m2, normal_beam_W_m2) < 0
    ):
        return None

    air_temp_K = air_temp_C + KELVIN_OFFSET
    wind_at_sensor_m_s = max(0.13, wind_speed_m_s * (2 / 10) ** (1 / 7))
    air_vapor_pressure_hPa = relative_humidity_pct / 100 * _saturation_pressure_hPa(air_temp_K)
    sky_emissivity = 0.575 * air_vapor_pressure_hPa ** 0.143
    incoming_longwave_W_m2 = (
        STEFAN_BOLTZMANN * (sky_emissivity + GROUND_EMISSIVITY) / 2 * air_temp_K ** 4
    )

    # Allow for rounding in separately reported radiation fields.
    horizontal_beam_W_m2 = min(direct_horizontal_W_m2, global_solar_W_m2)
    vertical_beam_W_m2 = sqrt(max(0, normal_beam_W_m2 ** 2 - horizontal_beam_W_m2 ** 2))
    diffuse_W_m2 = global_solar_W_m2 - horizontal_beam_W_m2
    reflected_W_m2 = GROUND_ALBEDO * global_solar_W_m2
    wick_end_ratio = WICK_DIAMETER_m / (4 * WICK_LENGTH_m)
    wick_solar_W_m2 = 0.6 * (
        diffuse_W_m2 + vertical_beam_W_m2 / pi + wick_end_ratio * global_solar_W_m2 + reflected_W_m2
    )
    globe_solar_W_m2 = 0.95 / 2 * (diffuse_W_m2 + normal_beam_W_m2 / 2 + reflected_W_m2)

    def convection_at(sensor_temp_K, diameter_m):
        film_temp_K = (sensor_temp_K + air_temp_K) / 2
        density_kg_m3 = pressure_hPa * 100 / (AIR_GAS_CONSTANT * film_temp_K)
        viscosity_kg_m_s = _air_viscosity_kg_m_s(film_temp_K)
        reynolds = wind_at_sensor_m_s * density_kg_m3 * diameter_m / viscosity_kg_m_s
        conductivity_W_m_K = (AIR_HEAT_CAPACITY + 1.25 * AIR_GAS_CONSTANT) * viscosity_kg_m_s
        return film_temp_K, density_kg_m3, viscosity_kg_m_s, reynolds, conductivity_W_m_K

    def net_longwave_W_m2(sensor_temp_K):
        return SENSOR_EMISSIVITY * (incoming_longwave_W_m2 - STEFAN_BOLTZMANN * sensor_temp_K ** 4)

    def globe_heat_balance_W_m2(sensor_temp_K):
        _, _, _, reynolds, conductivity_W_m_K = convection_at(sensor_temp_K, GLOBE_DIAMETER_m)
        nusselt = 2 + 0.6 * sqrt(reynolds) * PRANDTL ** (1 / 3)
        heat_transfer_W_m2_K = nusselt * conductivity_W_m_K / GLOBE_DIAMETER_m
        return (
            net_longwave_W_m2(sensor_temp_K) + globe_solar_W_m2
            + heat_transfer_W_m2_K * (air_temp_K - sensor_temp_K)
        )

    def wick_heat_balance_W_m2(sensor_temp_K):
        wick_pressure_hPa = _saturation_pressure_hPa(sensor_temp_K)
        if wick_pressure_hPa >= pressure_hPa:
            return float("-inf")  # Balance is invalid above the boiling point.
        film_temp_K, density_kg_m3, viscosity_kg_m_s, reynolds, conductivity_W_m_K = (
            convection_at(sensor_temp_K, WICK_DIAMETER_m)
        )
        nusselt = 0.281 * reynolds ** 0.6 * PRANDTL ** 0.44
        heat_transfer_W_m2_K = nusselt * conductivity_W_m_K / WICK_DIAMETER_m
        schmidt = viscosity_kg_m_s / (density_kg_m3 * _vapor_diffusivity_m2_s(film_temp_K, pressure_hPa))
        latent_heat_J_kg = 2.4073e6 - (313.15 - film_temp_K) * 71100 / 30
        evaporative_cooling_K = (
            latent_heat_J_kg * WATER_MOLAR_MASS / (AIR_HEAT_CAPACITY * AIR_MOLAR_MASS)
            * (wick_pressure_hPa - air_vapor_pressure_hPa) / (pressure_hPa - wick_pressure_hPa)
            * (PRANDTL / schmidt) ** 0.56
        )
        return (
            net_longwave_W_m2(sensor_temp_K) + wick_solar_W_m2
            + heat_transfer_W_m2_K * (air_temp_K - sensor_temp_K - evaporative_cooling_K)
        )

    globe_temp_K = _solve_temperature_K(globe_heat_balance_W_m2, air_temp_K)
    wet_bulb_K = _solve_temperature_K(wick_heat_balance_W_m2, air_temp_K)
    if globe_temp_K is None or wet_bulb_K is None:
        return None
    return outdoor_wbgt_C(wet_bulb_K - KELVIN_OFFSET, globe_temp_K - KELVIN_OFFSET, air_temp_C)


if __name__ == "__main__":
    example_hour = {
        "airTemp_C": 30, "relativeHumidity_pct": 60, "windSpeed_m_s": 2,
        "surfacePressure_hPa": 1000, "shortwaveRadiation_W_m2": 700,
        "directRadiation_W_m2": 400, "directNormalIrradiance_W_m2": 800,
    }
    print(f"Estimated WBGT: {estimate_outdoor_wbgt_C(example_hour):.1f} °C")
