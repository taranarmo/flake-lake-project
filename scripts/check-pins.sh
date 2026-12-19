#!/usr/bin/env bash
# Checks that flake.lock's flake-lake-model / flake-lake-model-wasm revs equal the submodule
# commits recorded in this repo (and that neither lock entry is a dirty working tree), so
# `nix build` / `nix flake check` here build exactly what `make` builds from the checkouts.
# flake.nix makes flake-lake-model-wasm use *this* flake-lake-model, so the WASM repo's own pin
# of the model does not matter here.
# Fix with:  make sync   (or `make lock` after `git add`-ing submodule changes yourself)
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

status=0
gitlink() { git ls-files -s "$1" | awk '$1 == "160000" {print $2}'; }

for input in flake-lake-model flake-lake-model-wasm; do
  pinned="$(gitlink "${input}")"
  locked="$(python3 - "${input}" <<'PY'
import json, sys
node = json.load(open("flake.lock"))["nodes"][sys.argv[1]]["locked"]
print(node.get("rev") or ("DIRTY:" + node.get("dirtyRev", "?")))
PY
)"
  if [ "${pinned}" != "${locked}" ]; then
    echo "MISMATCH ${input}: submodule=${pinned} flake.lock=${locked}" >&2
    status=1
  else
    echo "ok ${input} @ ${pinned}"
  fi
done

exit "${status}"
