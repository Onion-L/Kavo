#!/bin/sh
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
  default) codex || true; opencode || true; claude || true; glm-acp-agent || true; kimi || true; agy || true; grok || true; pi || true ;;
  fallback) "$HOME/.local/bin/codex" || true; "$HOME/.opencode/bin/opencode" || true; "$HOME/.local/bin/claude" || true
    for provider in glm-acp-agent kimi agy grok pi; do "$HOME/.local/bin/$provider" || true; done ;;
esac
RUNNER
chmod +x "$work/nsh"
for probe in default fallback; do
  if PATH="$work:/usr/bin:/bin" HOME="$work" ORIGINAL_HOME="$work" KAVO_DATA_DIR="$work/real" \
    sh tests/test.sh "$probe" > "$work/result" 2>&1; then
    echo "Test runner ignored $probe launches" >&2
    exit 1
  fi
  grep -qx 'Unexpected CLI launches: 8' "$work/result"
done
echo 'Test runner rejected default and fallback CLI launches'

HOME="$work" OPENCODE_PERMISSION='{}' OPENCODE_SERVER_PASSWORD='isolated-fixture-password' python3 -I -B - <<'PY'
import sys
from unittest.mock import patch

sys.path.insert(0, 'tests')
from opencode_server import serve

sys.argv = ['acp.py', 'serve', '--pure', '--hostname', '127.0.0.1', '--port', '0']
with patch('socket.getfqdn', side_effect=AssertionError('OpenCode fixture must not resolve host names')), \
     patch('socketserver.BaseServer.serve_forever') as run:
    serve()
    run.assert_called_once()
PY
