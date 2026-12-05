# CanoeLoop — project instructions for every agent

Hackathon build (4 hours, demo at 4:30pm). A low-carbon concrete canoe mix optimiser,
closed in a loop with a <$50 external curing sensor, plus a "material passport" per batch.
Speed matters, but correctness of the constraints below matters more.

## Repo layout (each area has ONE owner agent — do not edit outside your area)
- `canoeloop/carbon.py`, `canoeloop/optimiser.py`  → owner: `mix_optimiser`
- `canoeloop/maturity.py`, `canoeloop/passport.py` → owner: `maturity_passport`
- `firmware/esp32_logger/`                          → owner: `firmware`
- `data/` — sample CSVs, calibration curves, preset mixes (shared, read by everyone)
- `tests/` — each owner adds tests for their own modules
- `.codex/agents/` — agent definitions (humans edit these, agents don't)

## Environment
- Python 3.12 in `./.venv`. Install with `pip install -r requirements.txt`.
- Prefer the standard library. If you add a package, name it, say why, and update
  `requirements.txt` with `pip freeze > requirements.txt`.
- Run tests with `python -m pytest tests/` before saying a task is done.

## Shared interfaces (the contract between agents — do NOT change without asking the human)
1. Curing CSV (firmware writes it, maturity.py reads it):
   `timestamp,temp_C,rh_pct` — ISO 8601 timestamps, one row every 15 min, header row included.
   A sample lives in `data/sample_cure.csv`.
2. Mix dict (carbon.py / optimiser.py / passport.py):
   `{"mix_id": str, "ingredients_kg_per_m3": {name: float}, "w_b_ratio": float}`
3. Calibration curve (maturity.py / passport.py):
   list of `{"maturity_C_h": float, "strength_psi": float}` for ONE specific mix.

## Hard constraints — never violate in code, UI text, or suggestions
- Density must be < 62.4 lb/ft³ (water). It is a hard FILTER, not a soft score.
- Thin-shell hull: tensile/flexural behaviour matters more than compressive strength.
  Don't optimise compressive strength alone.
- Allowed cementitious materials (per the WPI 2025–26 manual excerpt): hydraulic cement,
  silica fume, fly ash (C/F), slag, volcanic ash, hydrated lime, ground glass pozzolan.
  Fly ash and slag are the default low-carbon levers. Calcined clay / LC3 is NOT confirmed —
  always label it "verify against current ASCE RFP".
- The sensor is NEVER embedded in the hull — formwork or companion prism only.
- Maturity alone does not give strength (ASTM C1074). Without a mix-specific calibration curve,
  show "UNCALIBRATED" — never invent a strength number.
- Keep units explicit in every variable name and label (kg/m³ vs lb/ft³, per m³ vs per yd³).
- Vendor numbers (Giatec, Converge, CarbonCure, etc.) are claims, not facts. Label them as
  vendor-reported or leave them out.

## Carbon anchors (cite in comments)
NRMCA industry-average EPD v4, 4,000 psi: no SCM = 330, 30% fly ash = 264, 50% slag = 216
kg CO2e/m³. Emission factors live in ONE editable table at the top of `carbon.py`.

## How to work
- Small, complete, runnable files. A `__main__` demo in each Python module.
- For any new formula, put a worked example with round numbers in the docstring.
- Hardware can't be tested by agents. After firmware changes, list exactly what the human
  must check on the real board (wiring, serial output, CSV format).
- Commit-sized changes. Don't touch files owned by another agent; if you need an interface
  change, stop and tell the human.

## Delegation
When the human asks to "build in parallel", spawn `mix_optimiser`, `maturity_passport`, and
`firmware` on their own areas, then have `reviewer` check the combined result against the
hard constraints and shared interfaces above. Wait for all, then summarise.
