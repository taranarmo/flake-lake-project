# System Architecture & Technical Specifications

```mermaid
flowchart TD
    subgraph Core ["Fortran Core Physics (flake-lake-model)"]
        A["flake_driver.f90"] --> B["flake_interface.f90"]
        B --> C["flake_paramoptic.f90"]
        B --> D["sfcflx.f90"]
        B --> E["flake_radflux.f90"]
    end

    subgraph Compiler ["Compilation Toolchain"]
        Core -->|"LFortran 0.68.0 --target wasm32"| F["flake.wasm (26 KB)"]
        F --> G["wasm-base64.js (Embedded Fallback)"]
    end

    subgraph Runtime ["Browser WebAssembly Runtime (flake-lake-model-wasm)"]
        F & G --> H["FLakeEngine (flake-engine.js)"]
        H -->|"Linear Memory View (__heap_base)"| I["Double-Precision Float64 Pointers"]
        I --> J["Prognostic State Vector"]
    end

    subgraph UI ["Client-Side Web Application"]
        K["Atmospheric Driving Engine"] --> H
        H --> L["Simulation Animation Loop"]
        H --> M["Direct Thermodynamic Calculator"]
        L --> N["Canvas Lake Column"]
        L --> O["Vertical Thermal Profile Plot"]
        L --> P["Time-Series Telemetry Charts"]
    end
```

---

## 1. WebAssembly Linear Memory Layout

The FLake WebAssembly module compiled via LFortran uses a linear memory buffer (`WebAssembly.Memory`) with structured 64-bit float pointers allocated contiguously starting from heap offset:

$$\text{heapStart} = \lceil \frac{\text{\_\_heap\_base}}{8} \rceil \times 8 + 128$$

### Memory Offset Table
| Pointer Name | Parameter Type | Description |
| :--- | :--- | :--- |
| `p.T_sfc_p` | Input/Output | Surface temperature ($T_{sfc}$, K) |
| `p.T_wML_in` / `out` | Input/Output | Mixed-layer temperature ($T_{wML}$, K) |
| `p.T_bot_in` / `out` | Input/Output | Bottom water temperature ($T_{bot}$, K) |
| `p.T_mnw_in` / `out` | Input/Output | Mean water column temperature ($T_{mnw}$, K) |
| `p.h_ML_in` / `out` | Input/Output | Mixed layer depth ($h_{ML}$, m) |
| `p.C_T_in` / `out` | Input/Output | Thermocline shape factor ($C_T$) |
| `p.h_ice_in` / `out` | Input/Output | Ice thickness ($h_{ice}$, m) |
| `p.T_ice_in` / `out` | Input/Output | Ice surface temperature ($T_{ice}$, K) |
| `p.h_snow_in` / `out` | Input/Output | Snow thickness ($h_{snow}$, m) |
| `p.T_snow_in` / `out` | Input/Output | Snow surface temperature ($T_{snow}$, K) |
| `p.T_B1_in` / `out` | Input/Output | Sediment layer top temperature ($T_{B1}$, K) |
| `p.H_B1_in` / `out` | Input/Output | Sediment thermal boundary layer ($H_{B1}$, m) |
| `p.depth_w` | Configuration | Mean lake depth ($D$, m) |
| `p.fetch` | Configuration | Wind fetch distance ($L_x$, m) |
| `p.depth_bs` | Configuration | Thermally active sediment layer depth ($D_{bs}$, m) |
| `p.T_bs` | Configuration | Outer sediment boundary temperature ($T_{bs}$, K) |
| `p.opticpar_water_extincoef` | Configuration | Light extinction coefficient ($\gamma$, $\text{m}^{-1}$) |
| `p.par_Coriolis` | Configuration | Coriolis parameter ($f = 2\Omega\sin\phi$, $\text{s}^{-1}$) |
| `p.del_time` | Timestep | Integration timestep ($\Delta t$, s) |
| `p.I_atm_in` | Forcing | Downward solar radiation ($I_{atm}$, $\text{W/m}^2$) |
| `p.Q_atm_lw_in` | Forcing | Downward atmospheric longwave radiation ($Q_{lw}$, $\text{W/m}^2$) |
| `p.U_a_in` | Forcing | Wind speed ($U_a$, m/s) |
| `p.T_a_in` | Forcing | Air temperature ($T_a$, K) |
| `p.q_a_in` | Forcing | Air specific humidity ($q_a$, kg/kg) |
| `p.P_a_in` | Forcing | Surface atmospheric pressure ($P_a$, Pa) |
| `p.dMsnowdt_in` | Forcing | Snow accumulation rate ($\dot{M}_{snow}$, kg/(m²·s)) |

---

## 2. WebAssembly Entry Point & Memory Interface

The main entry point into the Fortran thermodynamic ODE stepping is exported directly as `flake_interface` from `src_flake_interface_1D.f90`:

```fortran
subroutine flake_interface ( dMsnowdt_in, I_atm_in, Q_atm_lw_in, height_u_in, height_tq_in, &
                             U_a_in, T_a_in, q_a_in, P_a_in, &
                             depth_w, fetch, depth_bs, T_bs, par_Coriolis, del_time, &
                             ... )
```

When called from JavaScript in `FLakeEngine.step()`:
1. JavaScript populates input pointers in `memView` (`DataView` over linear `WebAssembly.Memory`).
2. Invokes WebAssembly export `this.instance.exports.flake_interface(...)` passing linear memory pointer offsets.
3. Reads updated output pointers from `memView` and synchronizes internal engine state.
4. Computes self-similarity thermocline profiles using universal polynomial $\Phi_T(\zeta)$.
