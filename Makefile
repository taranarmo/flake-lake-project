.PHONY: all build build-model build-wasm build-site build-jupyterlite jupyterlite test test-model test-model-debug test-wasm test-parity validate validate-fetch docker docker-stream docker-test serve update sync clean

all: build test

build: build-model build-site

build-model:
	@echo "=== Building FLake Fortran Model (via Nix) ==="
	@nix build .#model

build-wasm:
	@echo "=== Building flake.wasm (via Nix) ==="
	@nix build .#wasm

build-site:
	@echo "=== Building FLake WebAssembly Site (via Nix) ==="
	@nix build .#site

build-jupyterlite jupyterlite:
	@echo "=== Building FLake JupyterLite Lab (Fortran & Python) ==="
	@nix run .#jupyterlite

# Runs all checks hermetically from flake.lock: native ctest (Release + Debug with runtime
# checks), the WASM site build + tests, and native-vs-WASM parity.
test:
	@echo "=== Running All Checks (nix flake check) ==="
	@nix flake check -L

test-model:
	@nix build --no-link -L .#checks.$$(nix eval --impure --raw --expr builtins.currentSystem).model

test-model-debug:
	@nix build --no-link -L .#checks.$$(nix eval --impure --raw --expr builtins.currentSystem).model-debug

test-wasm:
	@nix build --no-link -L .#checks.$$(nix eval --impure --raw --expr builtins.currentSystem).site

test-parity:
	@nix build --no-link -L .#checks.$$(nix eval --impure --raw --expr builtins.currentSystem).parity

# Validation against lake observations (needs network for ERA5; cached in validation/.cache).
# Regenerates docs/VALIDATION.md and validation/results/summary.json. See docs/VALIDATION.md.
validate:
	@if [ -n "$$FLAKE_WASM_MODEL_DIR" ]; then \
		node validation/validate.js; \
	else \
		nix run .#validate; \
	fi

# Re-download the observation subsets in validation/data/ (ESA Lakes_cci, NSIDC LIAG).
validate-fetch:
	@python3 -I validation/fetch_observations.py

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
	@nix run

# Updates the pinned flake-lake-model and flake-lake-model-wasm inputs in flake.lock.
# Then review, test (`make test`), and commit flake.lock.
update sync:
	@echo "=== Updating Flake Inputs in flake.lock ==="
	@nix flake update flake-lake-model flake-lake-model-wasm
	@git status --short flake.lock

clean:
	@echo "=== Cleaning Build Artifacts ==="
	@rm -rf result result-*
