{
  description = "Meta-workspace for FLake (Freshwater Lake Model) and its WebAssembly Runtime";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";
    flake-lake-model = {
      url = "git+file:./flake-lake-model";
      inputs.nixpkgs.follows = "nixpkgs";
    };
    flake-lake-model-wasm = {
      url = "git+file:./flake-lake-model-wasm";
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

      apps = eachSystem (system: {
        default = flake-lake-model-wasm.apps.${system}.default;
        site = flake-lake-model-wasm.apps.${system}.default;
        jupyterlite = flake-lake-model-wasm.apps.${system}.jupyterlite;
        cli = flake-lake-model.apps.${system}.default;
        dockerStream = flake-lake-model.apps.${system}.dockerStream;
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
              pkgs.nodejs
              pkgs.python3
              pkgs.python3Packages.uv
              pkgs.micromamba
              pkgs.git
              pkgs.gh
            ];

            shellHook = ''
              echo "=========================================================="
              echo " FLake Lake Model & WebAssembly Meta Workspace"
              echo "=========================================================="
              echo " Submodules:"
              echo "   - flake-lake-model:      Fortran core physics & CLI"
              echo "   - flake-lake-model-wasm: WebAssembly runtime & web app"
              echo ""
              echo " Quick Commands:"
              echo "   make test         - Run all Fortran and WASM test suites"
              echo "   make build        - Build Fortran CLI and WebAssembly site"
              echo "   make jupyterlite  - Build JupyterLite (Fortran & Python) lab"
              echo "   make serve        - Serve WebAssembly application (port 8000)"
              echo "   make sync         - Update submodules to remote HEAD"
              echo "=========================================================="
            '';
          };
        }
      );
    };
}
