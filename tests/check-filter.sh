#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
mkdir -p target
work=$(mktemp -d target/filter.XXXXXXXX)
trap 'rm -rf "$work"' EXIT
probe="$work/probe.test.ts"
cat > "$probe" <<'TS'
import { test } from "nsh/test";
test("selected", () => {});
test.skip("pending skip", () => {});
test.todo("pending todo");
TS

expect_empty_selection() {
  if sh tests/test.sh "$probe" "$@" > "$work/result" 2>&1; then
    cat "$work/result" >&2
    echo "Test runner accepted an empty selection: $*" >&2
    exit 1
  fi
  grep -q 'No tests ran for --filter' "$work/result" || { cat "$work/result" >&2; exit 1; }
}

expect_empty_selection --filter missing
expect_empty_selection --filter=pending --junit "$work/empty.xml"
sh tests/test.sh "$probe" --filter selected --filter pending --junit="$work/mixed.xml"
test -s "$work/mixed.xml"
