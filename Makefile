.PHONY: all build build-model build-wasm build-site build-jupyterlite jupyterlite test test-model test-model-debug test-wasm test-parity check-pins lock validate validate-fetch docker docker-stream docker-test serve sync clean

all: build test

build: build-model build-site

# Delegates to flake-lake-model's CMake wrapper (build dir: flake-lake-model/build).
build-model:
	@echo "=== Building FLake Fortran Model ==="
	@$(MAKE) --no-print-directory -C flake-lake-model build

# Recompiles model/flake.wasm from *this* checkout of flake-lake-model/src (not the WASM repo's
# nested submodule), so physics edits can be tried in the web app before committing them.
build-wasm:
	@echo "=== Building flake.wasm from flake-lake-model/src ==="
	@cd flake-lake-model-wasm && FLAKE_SRC_DIR="$(CURDIR)/flake-lake-model/src" bash ./build.sh

build-site:
	@echo "=== Building FLake WebAssembly Site ==="
	@cd flake-lake-model-wasm && uv run build_site.py

build-jupyterlite jupyterlite:
	@echo "=== Building FLake JupyterLite Lab (Fortran & Python) ==="
	@cd flake-lake-model-wasm && bash ./scripts/build_jupyterlite.sh

test: check-pins test-model test-wasm

# CTest: example runs, reference comparison against examples/*/*.test, CLI input rejection.
test-model:
	@echo "=== Testing FLake Fortran Model (CTest) ==="
	@$(MAKE) --no-print-directory -C flake-lake-model test

# Same tests with -fcheck=all and FP traps.
test-model-debug:
	@$(MAKE) --no-print-directory -C flake-lake-model test-debug

# Engine, app helpers, data integrity (node --test) and site build (Python unittest).
test-wasm:
	@echo "=== Testing FLake WebAssembly Runtime & Site ==="
	@$(MAKE) --no-print-directory -C flake-lake-model-wasm test

# Native CLI vs flake.wasm on every example, both built by Nix from the pinned sources
# (tests/parity/parity.js). Part of `nix flake check`.
test-parity:
	@nix build --no-link -L .#checks.$$(nix eval --impure --raw --expr builtins.currentSystem).parity

# Validation against lake observations (needs network for ERA5; cached in validation/.cache).
# Regenerates docs/VALIDATION.md and validation/results/summary.json. See docs/VALIDATION.md.
validate:
	@node validation/validate.js

# Re-download the observation subsets in validation/data/ (ESA Lakes_cci, NSIDC LIAG).
validate-fetch:
	@python3 -I validation/fetch_observations.py

# flake.lock and both levels of submodule pins must agree (see scripts/check-pins.sh).
check-pins:
	@bash ./scripts/check-pins.sh

# Re-lock the submodule flake inputs to the commits currently checked out.
# Commit inside the submodules first: a dirty submodule is locked as "-dirty" and fails check-pins.
lock:
	@git add flake-lake-model flake-lake-model-wasm
	@nix flake update flake-lake-model flake-lake-model-wasm
	@bash ./scripts/check-pins.sh

docker:
	@echo "=== Building FLake Docker Container via Nix ==="
	@nix build .#docker
	@docker load < result && rm -f result

docker-stream:
	@echo "=== Streaming FLake Docker Container directly into Docker daemon ==="
	@nix run .#dockerStream | docker load

docker-test: docker
	@echo "=== Testing FLake Docker Container ==="
	@docker run --rm flake:latest /opt/flake/examples/Heiligensee80-96/Heiligensee80-96.nml /workspace/

serve:
	@echo "=== Serving FLake Web Application on http://localhost:8000 ==="
	@cd flake-lake-model-wasm && uv run build_site.py && uv run python scripts/serve.py _site 8000

# Moves both submodules to their remote master, re-locks flake.lock to them and checks the pins.
# Then review and commit: git commit -m "chore: update submodules" flake-lake-model flake-lake-model-wasm flake.lock
sync:
	@echo "=== Updating Submodules to Remote HEAD ==="
	@git submodule update --init --remote
	@$(MAKE) --no-print-directory lock
	@git status --short flake-lake-model flake-lake-model-wasm flake.lock

clean:
	@echo "=== Cleaning Build Artifacts ==="
	@$(MAKE) --no-print-directory -C flake-lake-model clean
	@rm -rf flake-lake-model-wasm/_site flake-lake-model-wasm/_jupyterlite
	@rm -rf result result-*
