# Perpetual-Year (Planetary Harmonic Climatology) Ice Overestimation — Root Cause Report

_Date: 2026-11-11_

## Status (2026-12-18)

| Item | Status | Where |
|---|---|---|
| 1. Chart dates 61 days late | **Fixed.** Both the grid fit and the perpetual datasets use `lines[488:3408]` (Jan 1 – Dec 31 2006), and `runPerpetualYear` keeps the input's `dayOfYear`/`hourOfDay`/`timeStr` | `scripts/build_global_harmonic_grid.py:82`, `scripts/generate_perpetual_datasets.py:196`, `model/flake-engine.js` |
| 2. No snow | **Mitigated.** The harmonic generator now estimates snowfall from cloud cover and air temperature. This is a heuristic, not observed precipitation. The IGB reference itself ran without snow (confirmed, see `IGB_BENCHMARK.md`) | `model/lib/climate.js` (`generateHarmonicPerpetualSeries`) |
| 3. One cold year, coarse 5° grid, no land/sea or elevation handling | **Open.** Needs a multi-year climatology (e.g. ERA5 1991–2020) or at least a lapse-rate correction | — |
| Unseeded noise | **Fixed.** Seeded `mulberry32` RNG | `model/lib/climate.js` |
| Offline climatology phase hard-coded at day 105 | **Fixed.** Uses the fitted grid harmonics when available; the fallback peaks on day 205 (N) / 23 (S) | `model/lib/climate.js` (`generateSynopticClimateSeries`) |
| Latitude ignored outside perpetual mode | **Fixed** (found in the 2026-12 review). All run modes set the Coriolis parameter from the lake latitude | `model/flake-engine.js` (`setLatitude`) |

Line references below are from the original report and predate the split of `app.js` into
`model/lib/*.js`.

## Symptom

Custom-coordinate perpetual runs (Onego / Karelia, Kilpisjärvi, Berlin) all show an ice cap from roughly
December to June with ~75 cm thickness. The thickness is too high (except Kilpisjärvi), the ice season is
too long everywhere, and the locations are too similar to each other.

## Reproduction

Harmonic generator + `runPerpetualYear` run in Node (depth 12 m, 5 cycles).

| Location | Real ice dates (from forcing) | Dates shown on the chart | Max ice |
|---|---|---|---|
| Onego | ~Nov 25 → May 15 | ~Jan 25 → Jul 15 | 106–110 cm |
| Kilpisjärvi | ~Nov 20 → May 5 | ~Jan 20 → Jul 5 | 66–72 cm |
| Berlin | ~Jan 5 → Mar 28 | ~Mar 8 → Jun 1 | 30–34 cm |

The exact ~75 cm for all three was not reproduced, but the pattern is the same: ice runs too late, it is too
thick, and Kilpisjärvi is not much colder than the others.

## 1. Chart dates are 61 days late (main cause of "ice until June")

- The global grid is fitted on the first 2920 steps of the weather file, which start on **Nov 1 2005**
  (`flake-lake-model-wasm/scripts/build_global_harmonic_grid.py:81`, `lines[:2920]`).
- The generator knows this and labels the first step as day 305
  (`flake-lake-model-wasm/model/app.js:1349`, `generateHarmonicPerpetualSeries`).
- But `runPerpetualYear` (`flake-lake-model-wasm/model/flake-engine.js:783-796`) throws those dates away and
  renumbers every step as day 1, 2, 3… from the start of the series.
- `renderHistoryChart` (`model/app.js:3468-3475`) then treats day 1 as Jan 1. So Nov 1 is drawn as Jan 1,
  and every event lands 61 days late. The time pill (`res.timeStr`) shows the same wrong numbering.
- The built-in benchmark lakes look fine because their datasets skip the first 488 steps (Nov–Dec 2005) and
  start on Jan 1 2006 (`scripts/generate_perpetual_datasets.py:196`, `lines[488:3408]`). So the two scripts
  use different years.

**Fix**
- In `runPerpetualYear`, keep the input's `dayOfYear`, `hourOfDay` and `timeStr` when they are present.
- Also make both scripts use the same year: fit the grid on `lines[488:3408]`, then use
  `dayOfYear = floor(tDays) + 1` in the generator.
- If the grid can't be regenerated (it needs wine, getmeteo and the BIN files), shift the fitted coefficients
  by 61 days in JS instead.

## 2. No snow, so ice grows too thick

Neither the grid generator nor the perpetual path ever sets `snowRate`, so FLake always runs with zero
snowfall (`dMsnowdt = 0`). Bare ice grows at its maximum possible rate; snow cover normally cuts this by
roughly 30–50%. This mostly explains Onego reaching ~1.1 m.

The original IGB program also ran without snow. That's why the Sakhalin benchmark (76.7 cm) matches, so do
not tune against that benchmark to fix this.

**Fix:** add a snowfall estimate, e.g. a mean precipitation value per grid cell that falls as snow when the
air is below ~0.5 °C.

## 3. The input climate squashes differences between places ("too similar")

- **One cold year:** the whole grid comes from Nov 2005–Oct 2006. That winter was unusually cold in northern
  and eastern Europe (Onego cells average about −13 °C in Jan–Feb), so Onego and Berlin come out too cold.
- **Coarse grid:** cells are 5° apart, and each point is a distance-weighted mix of the 4 nearest cells.
  There is no land/sea filter and no elevation correction. Kilpisjärvi (inland, 480 m) gets half its weight
  from the Norwegian-coast cell at 70°N 20°E, where January is about −2 °C (real Kilpisjärvi ≈ −13 °C), so it
  comes out too warm.
- Together, these pull all three locations toward similar results.

Monthly air temperature of the 4 nearest cells, from the fitted harmonics without noise (months Nov → Oct):

| Cell | Nov | Dec | Jan | Feb | Mar | Apr | May | Jun | Jul | Aug | Sep | Oct |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Kilpis [70,20] | 1.6 | −0.4 | −1.6 | −2.0 | −1.2 | 1.3 | 5.2 | 9.0 | 11.1 | 10.6 | 7.9 | 4.5 |
| Kilpis [65,20] | −2.5 | −6.2 | −8.7 | −9.4 | −7.1 | −1.2 | 6.9 | 14.1 | 17.0 | 14.9 | 9.2 | 2.8 |
| Kilpis [70,25] | −4.0 | −6.3 | −7.6 | −7.9 | −6.5 | −2.6 | 3.1 | 8.4 | 10.8 | 9.2 | 4.8 | −0.2 |
| Kilpis [65,25] | 1.8 | −2.8 | −6.1 | −7.3 | −5.6 | −0.8 | 6.0 | 12.3 | 15.9 | 15.7 | 12.3 | 7.2 |
| Onego [60,35] | 0.1 | −7.2 | −12.9 | −13.7 | −8.3 | 1.3 | 10.7 | 16.2 | 17.0 | 14.6 | 11.0 | 6.4 |
| Onego [65,35] | 1.2 | −3.6 | −8.0 | −9.7 | −7.1 | −0.4 | 7.6 | 13.3 | 14.9 | 13.0 | 9.5 | 5.6 |
| Onego [60,40] | −0.1 | −7.4 | −13.3 | −14.1 | −8.3 | 2.0 | 12.0 | 17.6 | 17.8 | 14.8 | 10.7 | 6.1 |
| Onego [60,30] | 2.2 | −4.2 | −9.1 | −9.9 | −5.4 | 2.9 | 11.5 | 17.0 | 18.3 | 16.4 | 12.8 | 8.1 |
| Berlin [50,15] | 4.0 | −2.2 | −5.6 | −4.5 | 0.6 | 7.7 | 14.1 | 18.2 | 19.7 | 18.9 | 15.9 | 10.7 |
| Berlin [55,15] | 8.5 | 4.0 | 0.9 | −0.2 | 0.9 | 4.4 | 9.6 | 15.2 | 19.2 | 20.3 | 18.2 | 13.7 |
| Berlin [50,10] | 4.9 | −0.3 | −3.0 | −2.1 | 2.1 | 7.9 | 13.6 | 17.6 | 19.4 | 18.8 | 15.8 | 10.9 |
| Berlin [55,10] | 7.6 | 2.9 | −0.2 | −0.7 | 1.6 | 6.1 | 11.4 | 15.9 | 18.6 | 18.7 | 16.6 | 12.5 |

**Fix:** use a finer grid, skip sea-influenced cells, add a lapse-rate correction for elevation, or ideally
fit on a multi-year average (e.g. ERA5 1991–2020) rather than one year.

## Smaller issues

- Weather noise uses an unseeded `Math.random()`, so results change between runs (Onego came out at 106 and
  110 cm). A seeded generator would make runs repeatable.
- The other offline mode in the Weather tab ("Offline Earth Climatology", `generateSynopticClimateSeries`,
  `model/app.js:2657`) hard-codes the warmest point at day 105 (mid-April). When run, the coldest months came
  out as Sep–Nov and the warmest as April; it should use the phase from the fitted grid.

## Expected effect of the fixes

Fixing #1 alone should bring ice-off back to April–May. #2 and #3 are what make the ice too thick and the
three lakes too alike.
