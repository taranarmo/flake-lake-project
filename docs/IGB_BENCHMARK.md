# IGB Berlin Online FLake: Benchmark, Provenance and Known Defects

The legacy FLake web service at IGB Berlin is our only "ground truth" for the online model. This
document records what that setup actually did, how far its outputs can be trusted, and how our
code compares. _Last revised: 2026-12-18._

## 1. Provenance

The setup archive was shared privately by IGB for verifying these results and is not
redistributed here. A local copy, if you have one, goes in `flake-lake-model-wasm/igb-flake-setup/`
(gitignored). It is a Windows Apache + Perl CGI installation:

| Component | What it is |
|---|---|
| `flake/cgi-bin/flakeOnline.pl` | Perl CGI: builds the namelist, runs the model once, plots with Gnuplot |
| `flake/cgi-bin/getmeteo.exe` | Extracts 3-hourly GDAS1 forcing for a grid cell: SW (W/m²), T (°C), e (hPa), U (m/s), cloud (0–1). No snow, no step index |
| `flake/cgi-bin/FLAKEweb.exe` (2007), `flake/test_run/FLAKE.exe` (2006) | Model binaries, **Intel Fortran 9.0** (RTL "V9.0-101 11-Apr-2005"), not Compaq |
| `flake/cgi-lin/flake` | NetBSD g95 build (driver `flake1d.f90`). Do not use: apparently single precision; row 0 of `00140140.rslt` has Qw = +751 W/m² in November |
| `flake/source/src_flake_sfcflx.tar.gz` (2005-12-17) | Physics source only, no driver. After stripping CR line endings, all 22 files are byte-identical to our import `71a3b20` |

**There is no source code for the driver that produced the outputs.** `sourcecodes.shtml` says the
"main program was slightly changed". Everything below about the driver is inferred from the Perl
script, `strings` on the binaries, and by matching outputs.

## 2. What the IGB pipeline did

- Forcing: `getmeteo LON LAT` → 2920 steps of 3 h (`flakeOnline.pl:55`, `:118`, `:122`). Negative
  GDAS shortwave (321 of 3408 records) is clipped to 0.
- Fixed constants (`template.nml:10–20` and the binary): fetch 2000 m, sediment depth 3 m,
  `T_bs` 4 °C, wind at 10 m, T/q at 2 m, **surface pressure 1000 hPa** (the double `1.0E5` is in
  both binaries; 101325 is not).
- Initial state: `T_wML = T_bot = T0` = mean air temperature of the year (`:79–83`, `:96–103`),
  `h_ML = 0` (`:106`). `T_bot` effectively starts at 3.98 °C when the namelist says 4 °C.
- Snow: always zero (`H_snow` is 0 in every output).
- Longwave: total cloud is also passed as low-level cloud to `SfcFlx_lwradatm`.
- The model is run **once** (`:147`), from the cold start above.

## 3. Known defects of the IGB setup

| Impact | Defect |
|---|---|
| **High** | **The binaries contain unpublished thermocline physics.** `C_T` never exceeds e−2 ≈ 0.718 (published `C_T_max` = 0.8), matching the exponential profile in the Perl `gammact` (`:754`, `:831`). Setting `C_T_max = e−2` alone halves the error but does not remove it, so the shape function itself differs. The IGB outputs therefore cannot validate published FLake in stratified periods. |
| **High** | `OnlineVersionDescr.html` promises a converged perpetual year (≤ 5 iterations), but the script runs a single cold-start year. Sakhalin starts at 3.18 °C and ends at 7.32 °C, so the result is not cyclic. |
| **High (cold cells)** | `T0` is the mean air temperature and can be below 0 °C. The lake then starts as liquid water below freezing, with no ice. |
| Medium | Fetch, sediment depth, `T_bs` and pressure are fixed for every location; pressure ignores elevation. No snowfall. |
| Low | `Q_lwa` column is always written as 0 (the physics does use longwave). The year rotation (`:156–158`) glues the spin-up Nov–Dec onto the end of the plot. Off-by-one in the profile loop (`@res[1..2920]`, `:812–813`). Bareword `delta` in `gammact` (`:753`). `SERVNAME '127.0.01'` (`:69`). Shell injection via LON/LAT (`:55`). The Heiligensee namelist is labelled "Mueggelsee", and latitudes are rounded (51/52). |

## 4. Output conventions (IGB vs our CLI)

| Column | IGB | `flake-lake-model` CLI |
|---|---|---|
| `Ts` | Mixed-layer temperature (0 °C under ice) | Surface temperature (ice surface under ice) |
| Row `k` | State after `k` steps + fluxes of step `k+1`; N rows | State after `k` steps + fluxes of step `k`; N+1 rows |
| `Q_se`, `Q_la` | Positive into the lake (`Qw = Q_lwa + Q_lww + Q_se + Q_la`) | Same since 2026-12 (earlier CLI versions were upward-positive) |
| `Q_lwa` | Always 0 (bug) | Incoming longwave |
| Pressure | 1000 hPa | Namelist `p_a_pa` (default 101325; the examples set 1.0E5) |

## 5. Our results against the IGB references

### Sakhalin cell, run `01460140` (WASM engine, `tests/engine.test.js`)

49°N 145°E, depth 7.5 m, fetch 2000 m, extinction 1.0 m⁻¹, 3-hour steps, 2919 output rows. The
fixture is committed at `flake-lake-model-wasm/tests/fixtures/igb_01460140/`. The test replicates
the IGB driver: forcing line `k−1` → output row `k`, 1000 hPa, total cloud used as low cloud.

| Metric | IGB `FLAKEweb.exe` | WASM `flake.wasm` |
|---|---|---|
| Max ice thickness | 0.743981 m | 0.743981 m |
| Ice-covered days | 135.25 | 135.25 |
| Max \|Δh_ice\| over the year | — | 0.0000 m |
| Mean mixed-layer T (IGB `Ts` column) | 7.217 °C | 7.233 °C |
| Open-water \|ΔT_wML\| median / p95 | — | 0.14 / 1.26 °C |

Ice is reproduced exactly. The remaining water-temperature difference is in stratified periods
and comes from the IGB shape function (section 3), not from rounding. (An earlier version of this
document blamed 32/64-bit rounding and reported a 3.8 cm ice gap. Both were artefacts of the old
test, which fed forcing one step early, used 101325 Pa and passed "unknown" low cloud.)

### Example lakes (native CLI, `flake-lake-model/test/compare_reference.py`)

`.test` files are from the same `FLAKE.exe` family as the online service. |ΔT| median / p95 in °C,
with `p_a_pa = 1.0E5`:

| Example | Tm | Tb | Mixed rows only (C_T = 0.5), Tm median |
|---|---|---|---|
| Heiligensee | 0.168 / 1.170 | 0.161 / 1.512 | 0.042 |
| Mueggelsee | 0.0007 / 0.115 | 0.0009 / 0.316 | 0.0006 |
| Stechlin | 0.113 / 0.819 | 0.132 / 3.276 | 0.084 |

The ctest tolerances sit just above these numbers, so they catch real regressions (changing the
extinction coefficient from 1.2 to 2.0 fails all four Heiligensee checks) while accepting the
IGB shape-function gap.

## 6. How far to trust IGB outputs

- **Good:** ice thickness and duration, fully mixed periods, polymictic shallow lakes (Müggelsee).
- **Weak:** temperatures, mixed-layer depth and `C_T` during stratification.
- **Fluxes:** comparable only after correcting sign, the one-row lag and pressure.
- **Not at all:** `Ts`/`T_ice` under ice (IGB writes T_wML), and anything from `cgi-lin/`.
- Do not tune our physics towards the IGB outputs. Upstream FLake (`flake-lake-model/src`, see
  `UPSTREAM_CHANGES.md`) is the reference; the IGB binaries are the deviation.
