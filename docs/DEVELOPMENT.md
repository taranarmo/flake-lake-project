# Development Workflows & Testing Guide

## 1. Quickstart & Environment

This meta-repository pins `taranarmo/flake-lake-model` and `taranarmo/flake-lake-model-wasm`
solely in [`flake.lock`](../flake.lock) (no git submodules). Enter the hermetic Nix development
shell from the root of `flake-lake-project`:

```bash
nix develop
```

This provides all required toolchains and sets `FLAKE_WASM_MODEL_DIR` to the pinned
`flake-lake-model-wasm/model` directory in the Nix store:
- **GFortran & CMake**: For native Fortran compilation and CTest.
- **LFortran, LLVM, & LLD**: For compiling `flake.wasm`.
- **Node.js**: For running WASM test suites, parity checks, and validation.
- **Python 3 & UV**: For running static site generator and data synthesis scripts.
- **Git & GitHub CLI (gh)**: For multi-repo version control.

---

## 2. Common Development Tasks

### Building the Suite
```bash
make build          # builds .#model and .#site from flake.lock
make build-wasm     # builds .#wasm (flake.wasm + wasm-base64.js)
make jupyterlite    # runs .#jupyterlite
```

### Running Full Test Suites
```bash
make test
```
Runs `nix flake check -L`, which executes hermetically against the commits pinned in `flake.lock`
(and is what CI runs in `.github/workflows/ci.yml`):
1. `model` / `model-debug` (CTest, Release and Debug with `-fcheck=all` and floating-point traps):
   the three example runs, reference comparison against `examples/*/*.test`
   (`test/compare_reference.py`; see [IGB_BENCHMARK.md](IGB_BENCHMARK.md)), C API smoke test, Python
   binding tests, and CLI input-rejection checks.
2. `site`: builds the static website while running `node --test tests/*.test.js` (engine, app
   helpers, data integrity, IGB run `01460140` fixture) and the Python site-build tests.
3. `parity` (`make test-parity`, `tests/parity/parity.js`): every example goes through the gfortran
   CLI and through `flake.wasm` built by LFortran from the same sources, driven with the CLI's
   exact time loop. The two must agree up to the CLI's 5-significant-digit output rounding (they
   currently agree to the last printed digit over all 6,210 steps). A failure points at a compiler
   or binding problem, e.g. after an LFortran upgrade, not at the physics.

Individual check targets are also available: `make test-model`, `make test-model-debug`,
`make test-wasm`, and `make test-parity`.

### Running Observational Validation
```bash
make validate         # runs validation/validate.js using flake.lock's model/ (or $FLAKE_WASM_MODEL_DIR)
make validate-fetch   # re-downloads ESA Lakes_cci and NSIDC LIAG subsets into validation/data/
```
`validation/validate.js` resolves `model/` in this order:
1. `--model-dir <path>` CLI flag
2. `FLAKE_WASM_MODEL_DIR` environment variable (set automatically by `nix run .#validate` and `nix develop`)
3. Sibling checkout `../flake-lake-model-wasm/model`
4. Local `flake-lake-model-wasm/model`

### Serving the Local Web Application
```bash
make serve
```
Serves the pinned site build locally at `http://localhost:8000`.

---

## 3. Local Cross-Repo Development (Sibling Checkouts)

To edit and test uncommitted changes in `flake-lake-model` and `flake-lake-model-wasm`, clone them
as sibling directories next to `flake-lake-project` (which matches `flake-lake.code-workspace`):

```bash
cd ..
git clone git@github.com:taranarmo/flake-lake-model.git
git clone git@github.com:taranarmo/flake-lake-model-wasm.git
```

### Recompiling WebAssembly from Local Fortran Sources
From the sibling `flake-lake-model-wasm/` directory:
```bash
nix develop
FLAKE_SRC_DIR=../flake-lake-model/src bash ./build.sh
```
Under the hood, this pipeline executes:
- Module pre-compilation (`lfortran -c` on `data_parameters.f90`, `flake_derivedtypes.f90`, `flake_parameters.f90`, `flake_configure.f90`, `flake_albedo_ref.f90`, `flake_paramoptic_ref.f90`, `flake.f90`, `SfcFlx.f90`)
- LLVM IR generation: `lfortran --show-llvm -c src_flake_interface_1D.f90 > flake.ll`
- WASM object compilation: `llc -march=wasm32 -filetype=obj flake.ll -o flake.o`
- WebAssembly linking: `wasm-ld --no-entry --export-all --import-undefined flake.o -o flake.wasm`
- Embedded Base64 generation into `wasm-base64.js` (`(typeof window !== "undefined" ? window : globalThis).FLAKE_WASM_BASE64 = ...`)
- Writes `flake.wasm` and `wasm-base64.js` into `model/`

Record any change to `flake-lake-model/src/` in `flake-lake-model/UPSTREAM_CHANGES.md` (the log of
drift from the original FLake code), then commit `model/flake.wasm` and `model/wasm-base64.js` in
`flake-lake-model-wasm`.

### Running Meta-Repo Checks Against Local Checkouts
From `flake-lake-project/`:
```bash
nix flake check -L \
  --override-input flake-lake-model path:../flake-lake-model \
  --override-input flake-lake-model-wasm path:../flake-lake-model-wasm

node validation/validate.js --model-dir ../flake-lake-model-wasm/model
```

---

## 4. Flake Input Synchronization

To move both pinned repository inputs in `flake.lock` to their latest remote `master`:
```bash
make update      # runs: nix flake update flake-lake-model flake-lake-model-wasm
make test        # verify via nix flake check
git commit -m "chore(nix): update flake inputs" flake.lock
```

The weekly *Weekly Nix input update* workflow (`.github/workflows/flake-update.yml`) updates
`nixpkgs`, `flake-lake-model`, and `flake-lake-model-wasm`, runs `nix flake check -L`, and pushes
`flake.lock` to `master` only when everything passes. Trigger it immediately with:
```bash
gh workflow run flake-update.yml -R taranarmo/flake-lake-project
```

Because `flake.nix` sets `flake-lake-model-wasm.inputs.flake-lake-model.follows = "flake-lake-model"`,
the WASM repo's own `flake.lock` pin of the model only matters when building that repository on its
own.
