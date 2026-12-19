# FLake Lake Model & WebAssembly Suite

A unified meta-workspace containing the complete development context, source repositories, documentation, and tooling for the **FLake (Freshwater Lake Model)** and its modern **WebAssembly client-side runtime**.

---

## Repository Topology

This meta-project pins the two core repositories via [`flake.lock`](./flake.lock) (no git submodules):

```
flake-lake-project/ (Meta-Workspace)
├── flake.nix                [Hermetic Nix flake pulling taranarmo/flake-lake-model & taranarmo/flake-lake-model-wasm]
├── flake.lock               [Single source of truth pinning both upstream repository commits and nixpkgs]
├── docs/                    [Comprehensive Context & Specifications]
│   ├── CONTEXT.md           - Physical parameterization, equations, history, forcing modes.
│   ├── ARCHITECTURE.md      - WebAssembly linear memory layout, pointers, data flows.
│   ├── DEVELOPMENT.md       - Development workflows, compiling WASM, running tests.
│   ├── CLIMATOLOGY.md       - Global Fourier harmonic climatology & AR(1) synoptic formulation.
│   ├── IGB_BENCHMARK.md     - IGB Berlin online FLake: provenance, known defects, benchmark results.
│   ├── VALIDATION.md        - Model vs satellite lake temperature and ice observations (generated).
│   └── PERPETUAL_ICE_ROOT_CAUSE.md - Perpetual-year ice overestimation report (with fix status).
├── validation/              [Observation subsets + scripts behind docs/VALIDATION.md]
├── tests/parity/            [Native-vs-WASM parity test]
├── .github/                 [CI, weekly flake update, issue forms, and PR template]
├── flake-lake.code-workspace [Multi-root IDE workspace expecting sibling checkouts]
└── Makefile                 [Convenient Nix shortcuts]
```

---

## Quickstart

### 1. Clone the Meta-Repository
```bash
git clone https://github.com/taranarmo/flake-lake-project.git
cd flake-lake-project
```

### 2. Hermetic Environment via Nix
```bash
nix develop
```

### 3. Common Development Commands
```bash
# Build both the Fortran CLI model and WebAssembly static site (from flake.lock)
make build

# Build the in-browser JupyterLite Lab (Fortran + Python kernels from emscripten-forge-4x)
make jupyterlite

# Run all checks (Fortran CTest incl. reference comparison, WASM + site tests, native-vs-WASM parity)
make test

# Run the observational validation suite against cached/fetched ERA5 forcing
make validate

# Build and test reproducible Docker container runtime via Nix
make docker
make docker-test

# Launch local development web server (http://localhost:8000)
make serve

# Update pinned flake inputs to latest remote master (then run `make test` and commit flake.lock)
make update
```

For local cross-repo development against sibling checkouts (`../flake-lake-model`, `../flake-lake-model-wasm`), pass Nix overrides:
```bash
nix flake check --override-input flake-lake-model path:../flake-lake-model \
                --override-input flake-lake-model-wasm path:../flake-lake-model-wasm
```

---

## Component Matrix

| Component | Repository | Language / Target | Key Responsibilities |
| :--- | :--- | :--- | :--- |
| **FLake Core** | [`flake-lake-model`](https://github.com/taranarmo/flake-lake-model) | Fortran 90, C ABI | 1D bulk thermodynamics, self-similarity profiles, ice/snow physics. |
| **OCI Container**| [`flake-lake-model`](https://github.com/taranarmo/flake-lake-model) | Nix / Docker, OCI | Reproducible hermetic CLI container runtime with bundled verification datasets. |
| **WASM Engine** | [`flake-lake-model-wasm`](https://github.com/taranarmo/flake-lake-model-wasm) | LFortran, WASM32, JS | WebAssembly byte-code wrapper (`flake-engine.js`), memory views, cyclic ODE equilibrium solver. |
| **JupyterLite Lab** | [`flake-lake-model-wasm/jupyter`](https://github.com/taranarmo/flake-lake-model-wasm/tree/master/jupyter) | `xeus-lfortran`, `xeus-python` | Client-side Fortran & Python notebooks with FLake physics, forcing generator, and Matplotlib/SVG plots. |
| **Web Dashboard** | [`flake-lake-model-wasm`](https://github.com/taranarmo/flake-lake-model-wasm) | HTML5, CSS3, Canvas | Zero-backend client-side web application on GitHub Pages, 5 forcing modes, interactive map picker. |
| **Planetary Grid**| [`flake-lake-model-wasm`](https://github.com/taranarmo/flake-lake-model-wasm) | Python, JSON (84 KB) | Global terrestrial Fourier harmonic climatology derived from NOAA GDAS1. |

---

## Deep-Dive Documentation

For detailed technical references, consult the [docs/](./docs/) directory:
- [Domain & Physics Context](./docs/CONTEXT.md)
- [System Architecture & Memory Layout](./docs/ARCHITECTURE.md)
- [Development Workflows & WASM Compilation](./docs/DEVELOPMENT.md)
- [Planetary Harmonic Climatology Formulation](./docs/CLIMATOLOGY.md)
- [Perpetual Ice Root Cause Report](./docs/PERPETUAL_ICE_ROOT_CAUSE.md)
- [IGB Berlin Online FLake: Benchmark & Known Defects](./docs/IGB_BENCHMARK.md)
- [Validation Against Lake Observations](./docs/VALIDATION.md) (ESA Lakes_cci surface temperature, NSIDC ice dates; `make validate`)
- Drift from the original FLake code and known core-model issues:
  [`flake-lake-model/UPSTREAM_CHANGES.md`](https://github.com/taranarmo/flake-lake-model/blob/master/UPSTREAM_CHANGES.md)

---

## Issues & Contributions

All bug reports, feature requests, documentation updates, and usage questions for `flake-lake-project`, `flake-lake-model`, and `flake-lake-model-wasm` are tracked centrally in [GitHub Issues](https://github.com/taranarmo/flake-lake-project/issues/new/choose).

Pull requests should target the repository containing the code being changed and reference central issues with `Fixes taranarmo/flake-lake-project#<id>` (or `Refs taranarmo/flake-lake-project#<id>` when follow-up PRs are needed in another repository).

---

## License

MIT, see [LICENSE](./LICENSE). The pinned repositories carry their own licenses, and the observation
subsets in `validation/data/` remain under their providers' terms (attribution in
[docs/VALIDATION.md](./docs/VALIDATION.md)).
