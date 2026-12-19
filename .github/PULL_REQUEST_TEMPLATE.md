## Summary

<!-- Briefly describe what this PR changes and why. -->

## Related Issues

<!-- Link related issues using GitHub keywords, e.g. Fixes #123, Refs #45 -->

## Type of Change

- [ ] Documentation or analysis report (`docs/`, `README.md`)
- [ ] Observational validation or parity tests (`validation/`, `tests/parity/`)
- [ ] Flake input (`flake.lock`) update
- [ ] Unified Nix flake, Makefile, scripts, or CI workflow (`.github/`)
- [ ] Issue or PR templates (`.github/`)

## Affected Areas

- [ ] Technical docs (`docs/*.md`)
- [ ] Validation suite (`validation/`)
- [ ] Native-vs-WASM parity tests (`tests/parity/`)
- [ ] Workspace build & flake pins (`flake.nix`, `flake.lock`, `Makefile`)
- [ ] GitHub workflows or templates (`.github/`)

## Verification & Testing

<!-- Check all verification steps you ran after your final edit. -->

- [ ] `make test` passes (or `nix flake check`, incl. native-vs-WASM `parity` test)
- [ ] `make validate` passes (if `validation/` or model/WASM behavior affecting validation changed)

## Checklist

- [ ] Updated `flake.lock` pins reference commits already pushed to `taranarmo/flake-lake-model` / `taranarmo/flake-lake-model-wasm`
- [ ] Generated/cached outputs (`validation/.cache/`, `result`, `result-*`) are not committed
- [ ] No emojis in documentation, site content, or templates
- [ ] Commits are clean and scoped to this change
