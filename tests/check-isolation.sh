#!/bin/sh
# Simulate a runner swallowing failed launches. The outer test must still fail.
set -eu
cd "$(dirname "$0")/.."
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cat > "$work/nsh" <<'RUNNER'
#!/bin/sh
set -eu
test "$HOME" != "$ORIGINAL_HOME"
test "$CODEX_HOME" = "$HOME/.codex"
test "$XDG_DATA_HOME" = "$HOME/.local/share"
test -z "${KAVO_DATA_DIR:-}"
case "$2" in
  default) codex || true; opencode || true; claude || true ;;
  fallback) "$HOME/.local/bin/codex" || true; "$HOME/.opencode/bin/opencode" || true; "$HOME/.local/bin/claude" || true ;;
esac
RUNNER
chmod +x "$work/nsh"
for probe in default fallback; do
  if PATH="$work:/usr/bin:/bin" HOME="$work" ORIGINAL_HOME="$work" KAVO_DATA_DIR="$work/real" \
    sh tests/test.sh "$probe" > "$work/result" 2>&1; then
    echo "Test runner ignored $probe launches" >&2
    exit 1
  fi
  grep -qx 'Unexpected CLI launches: 3' "$work/result"
done
echo 'Test runner rejected default and fallback CLI launches'
