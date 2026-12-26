#!/bin/sh
# Local synthetic app-server. No commands, credentials, or project files.
set -eu
if [ -n "${KAVO_LAUNCH_LOG:-}" ]; then echo peer >> "$KAVO_LAUNCH_LOG"; fi
IFS= read -r init
case "$init" in *'"method":"initialize"'*) ;; *) exit 1 ;; esac
echo '{"id":1,"result":{"userAgent":"local-test"}}'
IFS= read -r ready
case "$ready" in *'"method":"initialized"'*) ;; *) exit 1 ;; esac
IFS= read -r request
case "$request" in
  *'"model/list"'*)
    if [ "${PWD##*/}" = tests ]; then
      sleep 0.15
      echo '{"id":2,"result":{"data":[{"model":"only-here"}]}}'
    else
      echo '{"id":2,"result":{"data":[{"model":"other-folder"}]}}'
    fi
    exit 0 ;;
  *'"thread/start"'*|*'"thread/resume"'*) ;;
  *) exit 1 ;;
esac
case "$request" in
  *'"thread/resume"'*) case "$request" in *'"threadId":"a"'*) ;; *) exit 2 ;; esac ;;
esac
if [ "${PWD##*/}" = ext ]; then exit 0; fi
policy=never
case "$request" in *'"approvalPolicy":"untrusted"'*) policy=untrusted ;; esac
printf '{"id":2,"result":{"thread":{"id":"a"},"model":"local","cwd":"%s","sandbox":{"type":"readOnly","networkAccess":false},"approvalPolicy":"%s"}}\n' "$(pwd -P)" "$policy"
id=3
while IFS= read -r msg; do
  case "$msg" in *'"turn/start"'*) ;; *) exit 3 ;; esac
  case "$msg" in
    *reject-turn*) echo '{"id":3,"error":{"code":-32602,"message":"rejected turn"}}'; exit 0 ;;
    *drop-before-id*) exit 0 ;;
  esac
  printf '{"id":%d,"result":{"turn":{"id":"t%d"}}}\n' "$id" "$id"
  case "$msg" in
    *ask-before-completing*)
      echo '{"id":42,"method":"item/commandExecution/requestApproval","params":{"threadId":"a","turnId":"t3","itemId":"c","command":"example"}}'
      IFS= read -r answer
      test "$answer" = '{"id":42,"result":{"decision":"decline"}}' || exit 4 ;;
    *output-flood*)
      echo '{"method":"item/started","params":{"threadId":"a","turnId":"t3","item":{"type":"commandExecution","id":"c","command":"test"}}}'
      awk 'BEGIN { d=sprintf("%070000d",0); print "{\"method\":\"item/commandExecution/outputDelta\",\"params\":{\"threadId\":\"a\",\"turnId\":\"t3\",\"itemId\":\"c\",\"delta\":\"" d "\"}}"}'
      echo '{"method":"item/completed","params":{"threadId":"a","turnId":"t3","item":{"type":"commandExecution","command":"test","id":"c","status":"failed","exitCode":1}}}' ;;
    *drop-after-id*) exit 0 ;;
    *fail-turn*) printf '{"method":"turn/completed","params":{"threadId":"a","turn":{"id":"t%d","status":"failed","error":{"message":"failed normally"}}}}\n' "$id"; exit 0 ;;
  esac
  printf '{"method":"item/completed","params":{"threadId":"a","turnId":"t%d","item":{"type":"agentMessage","id":"m","text":"final%d"}}}\n' "$id" "$id"
  printf '{"method":"item/agentMessage/delta","params":{"threadId":"a","turnId":"t%d","itemId":"m","delta":"tail"}}\n' "$id"
  printf '{"method":"turn/completed","params":{"threadId":"a","turn":{"id":"t%d","status":"completed"}}}\n' "$id"
  id=$((id+1))
done
