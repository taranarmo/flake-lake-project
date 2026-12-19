{
  description = "Meta-workspace for FLake (Freshwater Lake Model) and its WebAssembly Runtime";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";
    flake-lake-model = {
      url = "github:taranarmo/flake-lake-model";
      inputs.nixpkgs.follows = "nixpkgs";
    };
    flake-lake-model-wasm = {
      url = "github:taranarmo/flake-lake-model-wasm";
      inputs.nixpkgs.follows = "nixpkgs";
      inputs.flake-lake-model.follows = "flake-lake-model";
    };
  };

  outputs = { self, nixpkgs, flake-lake-model, flake-lake-model-wasm }:
    let
      supportedSystems = [ "x86_64-linux" "aarch64-linux" "x86_64-darwin" "aarch64-darwin" ];
      eachSystem = nixpkgs.lib.genAttrs supportedSystems;
    in {
      packages = eachSystem (system: {
        default = flake-lake-model-wasm.packages.${system}.site;
        site = flake-lake-model-wasm.packages.${system}.site;
        wasm = flake-lake-model-wasm.packages.${system}.wasm;
        model = flake-lake-model.packages.${system}.default;
        docker = flake-lake-model.packages.${system}.docker;
      });

      # `nix flake check`: native ctest (Release + Debug with runtime checks), the site build
      # (which runs the WASM engine, app and site test suites) and native-vs-WASM parity.
      checks = eachSystem (system:
        let
          pkgs = import nixpkgs { inherit system; };
        in {
          model = flake-lake-model.checks.${system}.default;
          model-debug = flake-lake-model.checks.${system}.debug;
          site = flake-lake-model-wasm.packages.${system}.site;

          # The freshly built flake.wasm (LFortran) must reproduce the freshly built native CLI
          # (gfortran) on every example, up to the CLI's 5-significant-digit output rounding.
          parity = pkgs.runCommand "flake-native-wasm-parity" { nativeBuildInputs = [ pkgs.nodejs ]; } ''
            for ex in Heiligensee80-96 Mueggelsee80-96 Stechlin94-98; do
              node ${./tests/parity/parity.js} \
                --cli ${flake-lake-model.packages.${system}.default}/bin/flake \
                --wasm ${flake-lake-model-wasm.packages.${system}.wasm}/flake.wasm \
                --engine ${flake-lake-model-wasm}/model/flake-engine.js \
                --nml ${flake-lake-model}/examples/$ex/$ex.nml \
                --out "$TMPDIR"
            done
            touch $out
          '';
        });

      apps = eachSystem (system:
        let
          pkgs = import nixpkgs { inherit system; };
        in {
          default = flake-lake-model-wasm.apps.${system}.default;
          site = flake-lake-model-wasm.apps.${system}.default;
          jupyterlite = flake-lake-model-wasm.apps.${system}.jupyterlite;
          cli = flake-lake-model.apps.${system}.default;
          dockerStream = flake-lake-model.apps.${system}.dockerStream;
          validate = {
            type = "app";
            program = toString (pkgs.writeShellScript "flake-validate" ''
              if [ ! -f ./validation/validate.js ]; then
                echo "Run from the flake-lake-project root (missing ./validation/validate.js)" >&2
                exit 1
              fi
              export FLAKE_WASM_MODEL_DIR="${flake-lake-model-wasm}/model"
              exec ${pkgs.nodejs}/bin/node ./validation/validate.js "$@"
            '');
          };
        });

      devShells = eachSystem (system:
        let
          pkgs = import nixpkgs { inherit system; };
        in {
          default = pkgs.mkShell {
            name = "flake-lake-meta-shell";

            packages = [
              pkgs.gfortran
              pkgs.cmake
              # WASM toolchain for `make build-wasm` (same as flake-lake-model-wasm's shell)
              pkgs.lfortran
              pkgs.llvmPackages.llvm
              pkgs.llvmPackages.lld
              pkgs.nodejs
              pkgs.python3
              pkgs.python3Packages.uv
              pkgs.micromamba
              pkgs.git
              pkgs.gh
            ];

            shellHook = ''
              # lfortran's setup hook exports FC=lfortran; the native build needs gfortran.
              export FC=gfortran
              export FLAKE_WASM_MODEL_DIR="${flake-lake-model-wasm}/model"
              echo "=========================================================="
              echo " FLake Lake Model & WebAssembly Meta Workspace"
              echo "=========================================================="
              echo " Pinned Flake Inputs (flake.lock):"
              echo "   - flake-lake-model:      Fortran core physics & CLI"
              echo "   - flake-lake-model-wasm: WebAssembly runtime & web app"
              echo ""
              echo " Quick Commands:"
              echo "   make test         - Run all checks (Fortran CTest, site tests, parity)"
              echo "   make build        - Build Fortran CLI and WebAssembly site"
              echo "   make test-parity  - Run native-vs-WASM parity test"
              echo "   make validate     - Run observational validation suite"
              echo "   make serve        - Serve WebAssembly application (port 8000)"
              echo "   make update       - Update pinned flake inputs in flake.lock"
              echo "=========================================================="
            '';
          };
        }
      );
    };
}
