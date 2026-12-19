## Summary

<!-- Briefly describe what this PR changes and why. -->

## Related Issues

<!-- Link related issues using GitHub keywords, e.g. Fixes #123, Refs #45 -->

## Type of Change

- [ ] Documentation or analysis report (`docs/`, `README.md`)
- [ ] Observational validation or parity tests (`validation/`, `tests/parity/`)
- [ ] Submodule pointer & `flake.lock` synchronization
- [ ] Unified Nix flake, Makefile, scripts, or CI workflow (`.github/`)
- [ ] Issue or PR templates (`.github/`)

## Affected Areas

- [ ] Technical docs (`docs/*.md`)
- [ ] Validation suite (`validation/`)
- [ ] Native-vs-WASM parity tests (`tests/parity/`)
- [ ] Workspace build & pins (`flake.nix`, `flake.lock`, `Makefile`, `scripts/`)
- [ ] Submodule pins (`flake-lake-model`, `flake-lake-model-wasm`)
- [ ] GitHub workflows or templates (`.github/`)

## Verification & Testing

<!-- Check all verification steps you ran after your final edit. -->

- [ ] `make check-pins` passes (submodule pointers and `flake.lock` agree, no `DIRTY:` entries)
- [ ] `make test` passes (pin check, Fortran CTest, WASM & site tests)
- [ ] `nix flake check` passes (includes native-vs-WASM `parity` test)
- [ ] `make validate` passes (if `validation/` or model/WASM behavior affecting validation changed)

## Checklist

- [ ] Any updated submodule commits are committed cleanly on `master` and pushed before pushing `flake-lake-project` (with `make lock` run so `flake.lock` matches submodule gitlinks)
- [ ] Generated/cached outputs (`validation/.cache/`, `result`, `result-*`) are not committed
- [ ] No emojis in documentation, site content, or templates
- [ ] Commits are clean and scoped to this change
