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
1. `scripts/check-pins.sh`: `flake.lock` and the submodule pointers (including the WASM repo's
   nested `flake-lake-model`) must name the same commits.
2. `make -C flake-lake-model test` (CTest): the three example runs, a comparison of each against
   the IGB reference output `examples/*/*.test` (`test/compare_reference.py`; see
   [IGB_BENCHMARK.md](IGB_BENCHMARK.md) for what the tolerances mean), and two tests that the CLI
   rejects a misspelled or invalid namelist. Outputs go to the build directory, not `examples/`.
   `make test-model-debug` runs the same with `-fcheck=all` and floating-point traps.
3. `make -C flake-lake-model-wasm test`: `node --test tests/*.test.js` (engine, app helpers, data
   integrity, IGB run `01460140` from the committed fixture) and the Python site-build tests.

`nix flake check` runs the same suites hermetically, and is what CI runs
(`.github/workflows/ci.yml`). It also runs the **native-vs-WASM parity test**
(`make test-parity`, `tests/parity/parity.js`): every example goes through the gfortran CLI and
through `flake.wasm` built by LFortran from the same sources, driven with the CLI's exact time
loop. The two must agree up to the CLI's 5-significant-digit output rounding (they currently
agree to the last printed digit over all 6,210 steps). A failure points at a compiler or binding
problem, e.g. after an LFortran upgrade, not at the physics.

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
2. Run the build script. From the meta-project root, `make build-wasm` compiles this checkout's
   `flake-lake-model/src`; inside the WASM repo, `./build.sh` compiles its nested submodule
   (override with `FLAKE_SRC_DIR=...`). Intermediates go to a temporary directory, so nothing is
   written into the submodule:
   ```bash
   make build-wasm
   ```
   Under the hood, this pipeline executes:
   - Module pre-compilation (`lfortran -c` on `data_parameters.f90`, `flake_derivedtypes.f90`, `flake_parameters.f90`, `flake_configure.f90`, `flake_albedo_ref.f90`, `flake_paramoptic_ref.f90`, `flake.f90`, `SfcFlx.f90`)
   - LLVM IR generation: `lfortran --show-llvm -c src_flake_interface_1D.f90 > flake.ll`
   - WASM object compilation: `llc -march=wasm32 -filetype=obj flake.ll -o flake.o`
   - WebAssembly linking: `wasm-ld --no-entry --export-all --import-undefined flake.o -o flake.wasm`
   - Embedded Base64 generation into `wasm-base64.js` (`(typeof window !== "undefined" ? window : globalThis).FLAKE_WASM_BASE64 = ...`)
   - Writes `flake.wasm` and `wasm-base64.js` into `model/` (the only copy; the web simulator's
     sources all live in `flake-lake-model-wasm/model/`)
3. Run tests to confirm zero regressions:
   ```bash
   make test-wasm
   ```
4. Record any change to `flake-lake-model/src/` in `flake-lake-model/UPSTREAM_CHANGES.md` (the
   log of drift from the original FLake code), then commit `model/flake.wasm` and
   `model/wasm-base64.js` together with the new submodule pointer.

---

## 4. Git Submodule Synchronization

To update both submodules to their latest remote HEAD:
```bash
make sync
git add flake-lake-model flake-lake-model-wasm
make lock        # re-locks the flake inputs to those commits and runs check-pins
```
The Fortran sources are pinned in four places, and `make check-pins` (also part of `make test`
and CI) fails if any disagree:

| Pin | Used by |
|---|---|
| `flake-lake-model` submodule here | `make build-model`, `make build-wasm` |
| `flake.lock` → `flake-lake-model` | `nix build` / `nix flake check` here |
| `flake-lake-model-wasm/flake-lake-model` submodule | the WASM repo's `build.sh`, `src` symlink |
| `flake-lake-model-wasm/flake.lock` → `flake-lake-model` | the WASM repo's own `nix build` (checked by its `scripts/check_model_pin.sh`) |

After changing `flake-lake-model`, also move the nested pin
(`git -C flake-lake-model-wasm/flake-lake-model checkout <rev>`, then
`nix flake update flake-lake-model` inside `flake-lake-model-wasm`).
