#!/bin/bash
set -euo pipefail

tools="${RUNNER_TEMP:?}/dmg-tools"
PATH="/opt/homebrew/bin:$PATH" python3 -I -m venv "$tools"
"$tools/bin/python" -I -m pip --isolated install --disable-pip-version-check \
  --only-binary=:all: --require-hashes -r "$(dirname "$0")/requirements.txt"
