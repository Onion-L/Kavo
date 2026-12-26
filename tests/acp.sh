#!/bin/sh
# Offline OpenCode peer. Local test invocations never call a model.
set -eu
if [ -n "${KAVO_LAUNCH_LOG:-}" ]; then echo acp >> "$KAVO_LAUNCH_LOG"; fi
case "$1" in
 --version) echo 1.19.6; exit ;;
 acp) ;;
 *) exit 1 ;;
esac
while IFS= read -r frame; do
  id=$(printf '%s' "$frame" | sed -n 's/.*"id":\([0-9]*\),.*/\1/p')
  case "$frame" in
    *'"method":"initialize"'*) if [ -f "$HOME/slow-init" ]; then echo $$ > "$HOME/pid"; continue; fi ;;
  esac
  case "$frame" in
    *'"sessionId":"invalid-id"'*) result='{"sessionId":null}' ;;
    *'"method":"permission-test"'*)
      echo '{"jsonrpc":"2.0","method":"session/request_permission","id":208,"params":{}}'
      read -r reply
      case "$reply" in *'"id":208,'*'"outcome":"cancelled"'*) result='{}' ;; *) exit 1 ;; esac ;;
    *'"method":"initialize"'*'"protocolVersion":1'*) result='{"protocolVersion":1,"agentCapabilities":{"loadSession":true,"sessionCapabilities":{"resume":{}}}}' ;;
    *'"method":"session/new"'*|*'"method":"session/resume"'*) result='{"sessionId":"a"}' ;;
    *'"method":"timeout"'*) continue ;;
    *'"method":"invalid"'*) echo '{'; continue ;;
    *'"method":"mismatch"'*) id=99; result='{}' ;;
    *) exit 1 ;;
  esac
  printf '{"jsonrpc":"2.0","id":%s,"result":%s}\n' "$id" "$result"
done
