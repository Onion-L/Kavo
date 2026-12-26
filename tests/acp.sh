#!/bin/sh
# Minimal local ACP peer. Accept only the synthetic initialization exchange.
set -eu
if [ -n "${KAVO_LAUNCH_LOG:-}" ]; then echo acp >> "$KAVO_LAUNCH_LOG"; fi
test "$#" = 1 && test "$1" = acp || exit 1
IFS= read -r request
case "$request" in
  *'"id":1'*'"method":"initialize"'*'"protocolVersion":1'*) ;;
  *) exit 1 ;;
esac
echo '{"jsonrpc":"2.0","id":1,"result":{"protocolVersion":1,"agentCapabilities":{}}}'
