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
| `p.h_B1_in` / `out` | Input/Output | Sediment thermal boundary layer ($H_{B1}$, m) |
| `p.depth_w` | Configuration | Mean lake depth ($D$, m) |
| `p.fetch` | Configuration | Wind fetch distance ($L_x$, m) |
| `p.extin_coef_opt` | Configuration | Light extinction coefficient ($\gamma$, $\text{m}^{-1}$) |
| `p.par_Coriolis` | Configuration | Coriolis parameter ($f = 2\Omega\sin\phi$, $\text{s}^{-1}$) |
| `p.del_time` | Timestep | Integration timestep ($\Delta t$, s) |
| `p.I_atm` | Forcing | Downward solar radiation ($I_{atm}$, $\text{W/m}^2$) |
| `p.Q_atm` | Forcing | Downward longwave radiation ($Q_{atm}$, $\text{W/m}^2$) |
| `p.u_star` | Forcing | Friction velocity in air ($u_*$, m/s) |
| `p.del_T` | Forcing | Air-water temperature difference ($\Delta T$, K) |
| `p.del_q` | Forcing | Air-water specific humidity difference ($\Delta q$, kg/kg) |

---

## 2. Fortran / C ABI Interoperability

The entry point into the Fortran thermodynamic ODE stepping is exported via C-calling convention in `flake_driver.f90`:

```fortran
subroutine flake_radflux_driver( ... ) bind(C, name="flake_radflux_driver")
subroutine flake_interface_step( ... ) bind(C, name="flake_interface_step")
```

When called from JavaScript in `FLakeEngine.step()`:
1. JavaScript populates input pointers in `memView` (`Float64Array`).
2. Invokes WebAssembly export `this.instance.exports.flake_interface_step(...)`.
3. Reads output pointers from `memView` and updates internal engine state.
4. Computes self-similarity thermocline profiles using universal polynomial $\Phi_T(\zeta)$.
