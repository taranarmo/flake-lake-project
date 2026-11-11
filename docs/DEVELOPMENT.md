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

1. Build the new WebAssembly binary using LFortran:
   ```bash
   cd flake-lake-model-wasm
   lfortran --target wasm32 -O3 --static -Wno-error=unused-variable \
     ../flake-lake-model/src/flake_derivedtypes.f90 \
     ../flake-lake-model/src/flake_paramoptic.f90 \
     ../flake-lake-model/src/flake_radflux.f90 \
     ../flake-lake-model/src/sfcflx.f90 \
     ../flake-lake-model/src/flake_interface.f90 \
     ../flake-lake-model/src/flake_driver.f90 \
     -o flake.wasm
   ```
2. Regenerate the embedded Base64 fallback file:
   ```bash
   node -e "
   const fs = require('fs');
   const wasm = fs.readFileSync('flake.wasm');
   fs.writeFileSync('wasm-base64.js', 'module.exports = \"' + wasm.toString('base64') + '\";\n');
   "
   ```
3. Copy both `flake.wasm` and `wasm-base64.js` to `model/` directory:
   ```bash
   cp flake.wasm wasm-base64.js model/
   ```
4. Run tests to confirm zero regressions:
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
