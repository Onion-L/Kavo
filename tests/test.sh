#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
unset KAVO_DATA_DIR
export KAVO_LAUNCH_LOG="$work/starts"
touch "$KAVO_LAUNCH_LOG"
cp tests/no-launch.sh "$work/codex"
PATH="$work:$PATH" nsh test "$@"
if [ "$#" -eq 0 ] && ! grep -q '^peer$' "$KAVO_LAUNCH_LOG"; then
  echo 'Expected the local app-server fixture to start' >&2
  exit 1
fi
unexpected=$(grep -c '^unexpected$' "$KAVO_LAUNCH_LOG" || true)
echo "Unexpected CLI launches: $unexpected"
test "$unexpected" = 0
