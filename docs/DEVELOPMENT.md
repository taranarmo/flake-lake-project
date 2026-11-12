# Development Workflows & Testing Guide

## 1. Quickstart & Environment

Enter the hermetic Nix development shell from the root of `flake-lake-project`:

```bash
nix develop
```

This ensures all required toolchains are available:
- **GFortran & CMake**: For native Fortran compilation and CTest.
- **Node.js**: For running WASM test suites and JavaScript engine verification.
- **Python 3 & UV**: For running static site generator and data synthesis scripts.
- **Git & GitHub CLI (gh)**: For multi-repo version control.

---

## 2. Common Development Tasks

### Building the Entire Suite
```bash
make build
```
Builds the Fortran CLI model (`flake-lake-model/build`) and compiles the static website (`flake-lake-model-wasm/_site`).

### Running Full Test Suites
```bash
make test
```
Executes:
1. Native Fortran unit and integration tests via `ctest`.
2. Node.js WebAssembly verification test suite (`test_flake_wasm.js`) containing 7 test benchmarks:
   - Base64 fallback initialization.
   - Direct `flake.wasm` buffer instantiation.
   - 72-hour continuous thermodynamic summer simulation.
   - Vertical profile calculation.
   - Ice thermodynamics subzero forcing.
   - Historical IGB Berlin CGI ground truth verification (`01460140`).
   - Perpetual Year equilibrium solver convergence (Lake Müggelsee).

### Serving the Local Web Application
```bash
make serve
```
Serves the application locally at `http://localhost:8000`.

---

## 3. Recompiling WebAssembly from Fortran Sources

When modifying physics in `flake-lake-model/src/`:

1. Enter the WebAssembly Nix development shell (contains `lfortran`, `llc`, and `wasm-ld`):
   ```bash
   nix develop ./flake-lake-model-wasm
   ```
2. Run the automated build script:
   ```bash
   cd flake-lake-model-wasm
   ./build.sh
   ```
   Under the hood, this pipeline executes:
   - Module pre-compilation (`lfortran -c` on `data_parameters.f90`, `flake_derivedtypes.f90`, `flake_parameters.f90`, `flake_configure.f90`, `flake_albedo_ref.f90`, `flake_paramoptic_ref.f90`, `flake.f90`, `SfcFlx.f90`)
   - LLVM IR generation: `lfortran --show-llvm -c src_flake_interface_1D.f90 > flake.ll`
   - WASM object compilation: `llc -march=wasm32 -filetype=obj flake.ll -o flake.o`
   - WebAssembly linking: `wasm-ld --no-entry --export-all --import-undefined flake.o -o flake.wasm`
   - Embedded Base64 generation into `wasm-base64.js` (`(typeof window !== "undefined" ? window : globalThis).FLAKE_WASM_BASE64 = ...`)
   - Syncs `flake.wasm` and `wasm-base64.js` to `model/`
3. Run tests to confirm zero regressions:
   ```bash
   node test_flake_wasm.js
   ```

---

## 4. Git Submodule Synchronization

To update both submodules to their latest remote HEAD:
```bash
make sync
```
Or manually:
```bash
git submodule update --remote --merge
```
