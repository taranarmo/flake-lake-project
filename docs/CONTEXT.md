# FLake Lake Model & WebAssembly Runtime — Comprehensive Context

## 1. Domain Background & Physical Foundations

### What is FLake?
**FLake (Freshwater Lake model)** is a 1D thermodynamic bulk lake model developed by **Dr. Dmitrii Mironov** at the German Weather Service (Deutscher Wetterdienst, DWD) and the Leibniz Institute of Freshwater Ecology and Inland Fisheries (IGB Berlin). FLake is widely adopted in numerical weather prediction (NWP) models (e.g., COSMO, ECMWF IFS, ICON), regional climate models (e.g., REMO, CCLM), and limnological research to compute surface energy fluxes, vertical thermal profiles, mixed layer depth, and seasonal ice/snow cover over inland water bodies.

### Core Parameterization: Two-Layer Concept
Unlike multi-layer finite-difference diffusive models that require tens to hundreds of vertical layers, FLake employs the concept of **self-similarity** (universal temperature profiles):
1. **Upper Mixed Layer (Epilimnion)**: Uniform temperature $T_{wML}$ extending down to depth $h_{ML}$.
2. **Thermocline / Hypolimnion**: Extending from $z = h_{ML}$ to the lake bottom $z = D$, parameterized by a universal polynomial function $\Phi_T(\zeta)$:
   $$\frac{T(z) - T_{bot}}{T_{wML} - T_{bot}} = 1 - \Phi_T(\zeta), \quad \zeta = \frac{z - h_{ML}}{D - h_{ML}}$$
   where $\Phi_T(0) = 0$ and $\Phi_T(1) = 1$. The shape of the thermocline is dynamically governed by the shape factor $C_T$:
   $$C_T = \int_0^1 [1 - \Phi_T(\zeta)] \, d\zeta$$
   with physical bounds $0.5 \le C_T \le 0.8$.
3. **Bottom Sediments**: Self-similar thermal boundary layer in lakebed sediment of depth $H_{sed}$ and temperature $T_{B1}$.
4. **Ice and Snow Layers**:
   - Ice layer of thickness $h_{ice}$ with surface temperature $T_{ice}$ and bottom freezing point $T_f = 273.15\text{ K}$.
   - Snow layer of thickness $h_{snow}$ with surface temperature $T_{snow}$.

### FLake State Vector
The thermodynamic state of a lake at time step $n$ is completely defined by 10 prognostic variables:
| Variable | Symbol | Description | Units / Bounds |
| :--- | :--- | :--- | :--- |
| **Surface Temperature** | $T_{sfc}$ | Temperature at air-water/ice/snow interface | ${}^\circ\text{C}$ or $\text{K}$ |
| **Mixed Layer Temperature** | $T_{wML}$ | Epilimnetic water temperature | $\ge 0^\circ\text{C}$ |
| **Bottom Water Temperature** | $T_{bot}$ | Temperature at water-sediment interface | $\ge 0^\circ\text{C}$ |
| **Mean Water Column Temp** | $T_{mnw}$ | Volumetric average water column temp | $\ge 0^\circ\text{C}$ |
| **Mixed Layer Depth** | $h_{ML}$ | Depth of turbulent mixing layer | $0 \le h_{ML} \le D$ |
| **Thermocline Shape Factor** | $C_T$ | Integral curvature of vertical thermocline | $0.5 \le C_T \le 0.8$ |
| **Ice Thickness** | $h_{ice}$ | Depth of lake surface ice | $h_{ice} \ge 0\text{ m}$ |
| **Ice Surface Temperature** | $T_{ice}$ | Temperature at ice top boundary | $\le 0^\circ\text{C}$ |
| **Snow Thickness** | $h_{snow}$ | Depth of snow on ice | $h_{snow} \ge 0\text{ m}$ |
| **Snow Surface Temperature**| $T_{snow}$ | Temperature at snow top boundary | $\le 0^\circ\text{C}$ |

---

## 2. Project Evolution & Modernization

### Phase 1: Modern Fortran Library & CLI (`flake-lake-model`)
- **Modern Build System**: Replaced legacy unstructured Fortran 77/90 scripts with standard CMake 3.20+ and ISO C interoperability (`bind(C)`).
- **Core Library & CLI**: Encapsulated physical subroutines into modules:
  - `flake_derivedtypes.f90`: Model parameters, constants, and data structures.
  - `flake_driver.f90`: C-ABI entry points and memory synchronization.
  - `flake_interface.f90`: Direct step calculations and ODE stepping.
  - `flake_paramoptic.f90`: Water optics and light attenuation.
  - `flake_radflux.f90`: Solar radiation and longwave fluxes.
  - `sfcflx.f90`: Monin-Obukhov atmospheric surface exchange.
- **Hermetic Nix Flake**: Provides isolated builds under GCC/GFortran without host pollution.

### Phase 2: WebAssembly Compilation via LFortran
- **Compiler**: Compiled directly from Fortran into WebAssembly byte-code using **LFortran 0.68.0** (`--target wasm32 -O3 --static -Wno-error=unused-variable`).
- **Memory Layout**: Linear WASM memory (`WebAssembly.Memory`) with structured 64-bit float pointers initialized at heap offset `__heap_base + 128`.
- **Zero Server Compute**: The entire physics engine runs purely client-side inside the user's browser, eliminating hosting infrastructure costs and server dependencies.

### Phase 3: Static Web Application (`flake-lake-model-wasm`)
- Interactive real-time dashboard hosted on GitHub Pages.
- Two primary operational panels:
  1. **Continuous Simulation & Interactive Timeline**: Full temporal playback, vertical profile animation, time-series plotting, and thermal regime diagnostics.
  2. **Direct Thermodynamic Calculator**: Isolated single/multi-step ODE solver with user-configured initial state and meteorological forcing vectors.

---

## 3. Atmospheric Forcing Modes

The WebAssembly runtime supports 5 distinct meteorological driving engines:

```
+-----------------------------------------------------------------------------------------+
|                                ATMOSPHERIC FORCING ENGINES                              |
+---------------------+-------------------+-------------------+-------------+-------------+
| 1. Weather API      | 2. Perpetual Year | 3. Curated Lakes  | 4. Custom   | 5. Synthetic|
| Real/Forecast       | Equilibrium       | Historical        | File        | Diurnal     |
| (Open-Meteo REST)   | (Harmonic Grid)   | (Müggelsee/Heilig)| (CSV / DAT) | (Sinusoidal)|
+---------------------+-------------------+-------------------+-------------+-------------+
```

1. **Weather API (Open-Meteo REST)**:
   - Queries real-time or historical 8,760-hour hydrological year meteorological records from Open-Meteo API.
   - Fallback engine: Offline synoptic climate generator when disconnected.
2. **Perpetual Year Equilibrium**:
   - Simulates multi-year cyclic thermal equilibrium repeating a single year's weather until inter-annual thermal drift converges:
     $$|T_{wML}^{end} - T_{wML}^{start}| < \epsilon \quad \text{and} \quad |T_{bot}^{end} - T_{bot}^{start}| < \epsilon \quad (\epsilon = 0.05^\circ\text{C})$$
   - Computes Hutchinson & Löffler limnological thermal regime (Polymictic, Dimictic, Warm Monomictic, Cold Monomictic).
3. **Curated Historical Lakes**:
   - Pre-calibrated high-resolution observational datasets from classical European lakes (Lake Müggelsee, Lake Heiligensee, Lake Stechlin).
4. **Custom Tabular Driver**:
   - Drag-and-drop parser for user CSV / whitespace-delimited meteorological time series.
5. **Synthetic Diurnal Forcing**:
   - Real-time sliders for base air temperature, solar radiation, wind speed, and snowfall rate with diurnal cyclic oscillations.

---

## 4. Planetary Harmonic Climatology

To achieve **global perpetual year simulations for any arbitrary coordinates on Earth** without requiring gigabytes of raw GDAS1 binary data:
1. **Terrestrial Harmonic Grid**:
   - 1,156 land points at $5^\circ \times 5^\circ$ resolution extracted from NOAA GDAS1 3-hourly archives (`0511.BIN` to `0612.BIN`).
   - 12 parameters per cell: annual ($a_1, b_1$), semi-annual ($a_2, b_2$), diurnal ($a_d, b_d$) temperature harmonics, annual solar mean, wind mean, vapor pressure $e_a$, cloud cover $cl$, and synoptic standard deviation $\sigma_{syn}$.
   - Total file size: **83.9 KB** JSON (~20 KB gzipped).
2. **Spatial Interpolation**:
   - 4-point inverse-distance weighting (IDW):
     $$w_i = \frac{1}{\max(0.1, d_i)^2}, \quad P(lat, lon) = \frac{\sum w_i P_i}{\sum w_i}$$
3. **Synoptic Autoregressive Model**:
   - High-order synoptic weather fronts simulated via Markov $\text{AR}(1)$ process:
     $$\xi_{syn}(t) = \rho \, \xi_{syn}(t - \Delta t) + \sigma_{noise} \, \mathcal{N}(0, 1), \quad \rho = 0.95$$

---

## 5. Verification Against Historical Ground Truth

The WebAssembly engine was formally verified against the legacy **IGB Berlin CGI web deployment** (`FLAKEweb.exe`, `getmeteo.exe`):
- Tested on Sakhalin Reference Lake (`01460140`, $49.0^\circ\text{N}, 145.0^\circ\text{E}$):
  - Mean Surface Temperature Error: $\mathbf{1.25^\circ\text{C}}$ across all 2,919 steps of the full annual cycle.
  - Maximum Ice Thickness Error: $\mathbf{0.118\text{ m}}$ ($11.8\text{ cm}$).
  - Harmonic Climatology Equilibrium: Mean $T_{sfc} = 5.6^\circ\text{C}$ vs legacy ground truth $5.41^\circ\text{C}$ ($\Delta = 0.19^\circ\text{C}$).
