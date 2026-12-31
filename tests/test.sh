#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
if [ "$#" -eq 0 ]; then
  sh tests/check-isolation.sh
  sh tests/check-filter.sh
fi
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
export CARGO_HOME="${CARGO_HOME:-$HOME/.cargo}" RUSTUP_HOME="${RUSTUP_HOME:-$HOME/.rustup}"
export NSH_HOME="${NSH_HOME:-$HOME/.nsh}"
export HOME="$work/home" KAVO_LAUNCH_LOG="$work/starts"
export XDG_CONFIG_HOME="$HOME/.config" XDG_DATA_HOME="$HOME/.local/share"
export XDG_CACHE_HOME="$HOME/.cache" XDG_STATE_HOME="$HOME/.local/state"
export CODEX_HOME="$HOME/.codex" OPENCODE_CONFIG_DIR="$HOME/.config/opencode"
unset ANTHROPIC_API_KEY ANTHROPIC_AUTH_TOKEN CLAUDE_CODE_OAUTH_TOKEN ANTHROPIC_BASE_URL
unset ANTHROPIC_MODEL ANTHROPIC_DEFAULT_OPUS_MODEL ANTHROPIC_DEFAULT_SONNET_MODEL ANTHROPIC_DEFAULT_HAIKU_MODEL ANTHROPIC_DEFAULT_FABLE_MODEL
export CLAUDE_CONFIG_DIR="$HOME/.claude"
unset Z_AI_API_KEY Z_AI_ORGANIZATION_ID Z_AI_PROJECT_ID ACP_GLM_BASE_URL ACP_GLM_MODEL ACP_GLM_AVAILABLE_MODELS KIMI_API_KEY KIMI_CODE_API_KEY
unset GEMINI_API_KEY GOOGLE_CLOUD_PROJECT GOOGLE_CLOUD_LOCATION XAI_API_KEY GROK_API_KEY OPENAI_API_KEY
unset GROK_BUILD_API_KEY CURSOR_API_KEY
unset ZAI_API_KEY OPENROUTER_API_KEY DEEPSEEK_API_KEY MOONSHOT_API_KEY
unset KAVO_DATA_DIR OPENCODE_CONFIG OPENCODE_CONFIG_CONTENT OPENCODE_AUTH_CONTENT
mkdir -p "$work/bin" "$HOME/.local/bin" "$HOME/.cargo/bin" "$HOME/.opencode/bin" "$CODEX_HOME" "$OPENCODE_CONFIG_DIR"
mkdir -p "$HOME/aa"
env -i PATH="$PATH" HOME="$HOME" sh tests/diff-fixture.sh "$HOME/.kavo-diff"
for provider in opencode claude; do
  skill="$HOME/skills-$provider/.agents/skills/inline-check"
  mkdir -p "$skill"
  printf '%s\n' '---' 'name: inline-check' 'description: Verify inline skills' '---' 'fixture-body-only' >"$skill/SKILL.md"
done
mkdir -p "$CLAUDE_CONFIG_DIR" "$HOME/skills-claude/.claude"
cat >"$CLAUDE_CONFIG_DIR/settings.json" <<'SETTINGS'
{"env":{"ANTHROPIC_BASE_URL":"https://fixture.invalid","ANTHROPIC_AUTH_TOKEN":"test-only","ANTHROPIC_MODEL":"local/basic","ANTHROPIC_DEFAULT_SONNET_MODEL":"claude-sonnet-5-6","KAVO_UNRELATED":"ignored"}}
SETTINGS
echo '{"env":{"ANTHROPIC_BASE_URL":"https://project.invalid","ANTHROPIC_AUTH_TOKEN":"project"}}' >"$HOME/skills-claude/.claude/settings.json"
touch "$KAVO_LAUNCH_LOG"
for dir in "$work/bin" "$HOME/.local/bin" "$HOME/.cargo/bin" "$HOME/.opencode/bin"; do
  for name in codex opencode claude glm-acp-agent kimi agy grok pi; do
    cp tests/no-launch.sh "$dir/$name"
  done
done
status=0
if [ "${KAVO_PERF_DESKTOP:-}" = 1 ]; then
  cargo test --locked --release --manifest-path ext/kavo-native/Cargo.toml perf_desktop -- --ignored
  test -s "$work/kavo-test/daily.sqlite3"
  export NSH_FPS=hidden
fi
if [ "${KAVO_PERF_DESKTOP:-}" = 1 ] || [ "${KAVO_PERF_SEND:-}" = 1 ]; then
  export CARGO_PROFILE_RELEASE_STRIP=none
fi
if [ "${KAVO_PERF_DESKTOP:-}" != 1 ]; then export KAVO_TEST_PER_PROCESS=1; fi
filtered=0
report=
previous=
for arg in "$@"; do
  case "$arg" in
    --filter|--filter=*) filtered=1 ;;
    --junit=*) report=${arg#--junit=} ;;
    -h|--help) filtered=0; break ;;
    --) break ;;
  esac
  if [ "$previous" = --junit ]; then report=$arg; fi
  previous=$arg
done
if [ "$filtered" = 1 ] && [ -z "$report" ]; then
  report="$work/selected.xml"
  set -- --junit "$report" "$@"
fi
PATH="$work/bin:$PATH" nsh test "$@" || status=$?
grep -E '^KAVO_PEER (new|next|first|end) [0-9]+ [0-9]+$' "$KAVO_LAUNCH_LOG" || true
codex=$(grep -c '^peer$' "$KAVO_LAUNCH_LOG" || true)
opencode=$(grep -c '^opencode$' "$KAVO_LAUNCH_LOG" || true)
claude=$(grep -c '^claude$' "$KAVO_LAUNCH_LOG" || true)
agent=$(grep -c '^agent$' "$KAVO_LAUNCH_LOG" || true)
unexpected=$(grep -c '^unexpected$' "$KAVO_LAUNCH_LOG" || true)
echo "Local CLI starts: Codex $codex, OpenCode $opencode, Claude $claude, agents $agent"
echo "Unexpected CLI launches: $unexpected"
test "$unexpected" = 0
test "$status" = 0 || exit "$status"
if [ "$filtered" = 1 ]; then
  python3 -I - "$report" <<'PY'
import sys
import xml.etree.ElementTree as ET

cases = ET.parse(sys.argv[1]).iter("testcase")
if not any(case.find("skipped") is None for case in cases):
    sys.exit("No tests ran for --filter. Check the test name and skip/todo markers.")
PY
fi
if [ "$#" -eq 0 ]; then
  test "$codex" -gt 0 && test "$opencode" -gt 0 && test "$claude" -gt 0 && test "$agent" -gt 0 || { echo 'Expected all local CLI fixtures to start' >&2; exit 1; }
fi
