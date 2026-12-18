#!/usr/bin/env bash
# Checks that every copy of a pin agrees, so `nix build` here, `make` here, and the submodules'
# own builds all use the same sources:
#   1. flake.lock's flake-lake-model / flake-lake-model-wasm revs == the submodule commits
#      recorded in this repo (and neither lock entry is a dirty working tree);
#   2. flake-lake-model-wasm's nested flake-lake-model submodule == this repo's flake-lake-model.
# Fix with:  make lock   (after committing inside the submodules and `git add`-ing them here)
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

root_model="$(gitlink flake-lake-model)"
nested_model="$(git -C flake-lake-model-wasm ls-files -s flake-lake-model | awk '{print $2}')"
if [ -n "${nested_model}" ] && [ "${nested_model}" != "${root_model}" ]; then
  echo "MISMATCH flake-lake-model-wasm/flake-lake-model=${nested_model} vs flake-lake-model=${root_model}" >&2
  echo "  update it: git -C flake-lake-model-wasm/flake-lake-model checkout ${root_model} && git -C flake-lake-model-wasm add flake-lake-model" >&2
  status=1
else
  echo "ok nested flake-lake-model-wasm/flake-lake-model @ ${nested_model}"
fi
exit "${status}"
