.PHONY: all build build-model build-wasm build-site build-jupyterlite jupyterlite test test-model test-wasm docker docker-stream docker-test serve sync clean

all: build test

build: build-model build-site

build-model:
	@echo "=== Building FLake Fortran Model ==="
	@cmake -S flake-lake-model -B flake-lake-model/build
	@cmake --build flake-lake-model/build -j

build-site:
	@echo "=== Building FLake WebAssembly Site ==="
	@cd flake-lake-model-wasm && uv run build_site.py

build-jupyterlite jupyterlite:
	@echo "=== Building FLake JupyterLite Lab (Fortran & Python) ==="
	@cd flake-lake-model-wasm && bash ./scripts/build_jupyterlite.sh

test: test-model test-wasm

test-model: build-model
	@echo "=== Testing FLake Fortran Model (CTest) ==="
	@ctest --test-dir flake-lake-model/build --output-on-failure

test-wasm:
	@echo "=== Testing FLake WebAssembly Runtime (Node.js) ==="
	@cd flake-lake-model-wasm && node test_flake_wasm.js

docker:
	@echo "=== Building FLake Docker Container via Nix ==="
	@nix build .#docker
	@docker load < result && rm -f result

docker-stream:
	@echo "=== Streaming FLake Docker Container directly into Docker daemon ==="
	@nix run .#dockerStream | docker load

docker-test: docker
	@echo "=== Testing FLake Docker Container ==="
	@docker run --rm flake:latest /opt/flake/examples/Heiligensee80-96/Heiligensee80-96.nml

serve:
	@echo "=== Serving FLake Web Application on http://localhost:8000 ==="
	@cd flake-lake-model-wasm && uv run build_site.py && uv run python scripts/serve.py _site 8000

sync:
	@echo "=== Updating Submodules to Remote HEAD ==="
	@git submodule update --remote --merge
	@git status

clean:
	@echo "=== Cleaning Build Artifacts ==="
	@rm -rf flake-lake-model/build
	@rm -rf flake-lake-model-wasm/_site flake-lake-model-wasm/_jupyterlite
	@rm -rf result result-*
