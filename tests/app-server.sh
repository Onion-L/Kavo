#!/bin/sh
set -eu
if [ -n "${KAVO_LAUNCH_LOG:-}" ]; then echo peer >> "$KAVO_LAUNCH_LOG"; fi
IFS= read -r init
case "$init" in *'"method":"initialize"'*) ;; *) exit 1 ;; esac
echo '{"id":1,"result":{"userAgent":"kavo/0.180.0 (fixture) local-test"}}'
IFS= read -r ready
case "$ready" in *'"method":"initialized"'*) ;; *) exit 1 ;; esac
id=2
primary=other-folder
if [ "${PWD##*/}" = tests ]; then primary=only-here; fi
catalog() {
  case "$1" in *'"cursor":null'*'"includeHidden":false'*) ;; *) exit 11 ;; esac
  case "${PWD##*/}" in
    no-login) printf '{"id":%d,"error":{"code":401,"message":"sign in required"}}\n' "$id"; exit 0 ;;
    no-models) printf '{"id":%d,"result":{"data":[]}}\n' "$id"; exit 0 ;;
  esac
  if [ "$primary" = only-here ] && [ "$id" -eq 2 ]; then sleep 0.15; fi
  printf '{"id":%d,"result":{"data":[{"model":"hidden-model","hidden":true},{"model":"%s","displayName":"%s","isDefault":true,"inputModalities":["text","image"],"supportedReasoningEfforts":[{"reasoningEffort":"low","description":"Quick"},{"reasoningEffort":"high","description":"Thorough"}],"defaultReasoningEffort":"low"}],"nextCursor":"second"}}\n' "$id" "$primary" "$primary"
  id=$((id+1))
  IFS= read -r page
  case "$page" in *'"method":"model/list"'*'"cursor":"second"'*'"includeHidden":false'*) ;; *) exit 12 ;; esac
  extra=
  case "$PWD" in
    */Workspaces/*) extra=',{"model":"local/basic","displayName":"local / basic","supportedReasoningEfforts":[]}' ;;
  esac
  printf '{"id":%d,"result":{"data":[{"model":"no-effort","displayName":"No effort","supportedReasoningEfforts":[],"defaultReasoningEffort":"low"}%s],"nextCursor":null}}\n' "$id" "$extra"
  id=$((id+1))
}
IFS= read -r request
case "$request" in
  *'"model/list"'*) catalog "$request"; exit 0 ;;
  *'"thread/start"'*|*'"thread/resume"'*|*'"thread/fork"'*) ;;
  *) exit 1 ;;
esac
if [ "${PWD##*/}" = ext ]; then exit 0; fi
policy=never
case "$request" in *'"approvalPolicy":"untrusted"'*) policy=untrusted ;; esac
model=local
case "$request" in
  *'"model":"no-effort"'*) model=no-effort ;;
  *'"model":"local/basic"'*) model=local/basic ;;
  *'"model":"'"$primary"'"'*) model=$primary ;;
esac
resume_error() {
  printf '{"id":2,"error":{"code":-32000,"message":"%s"}}\n' "$1"
  exit 0
}
resume_fixture() {
  umask 077
  if [ -n "${KAVO_DATA_DIR:-}" ]; then
    probe="$KAVO_DATA_DIR/resume-probe"
  else
    probe="${KAVO_LAUNCH_LOG:?missing temporary test directory}.resume-probe"
  fi
  case "$probe" in /*) ;; *) exit 18 ;; esac
  calls="$probe/calls"
  [ ! -L "$probe" ] && [ ! -L "$calls" ] || exit 18
  mkdir -p "$probe"
  thread=orig
  directory=$(pwd -P)
  history='[]'
  mode=normal
  case "$request" in
    *'"thread/start"'*)
      echo thread/start >> "$calls"
      mkdir "$probe/started" 2>/dev/null || resume_error 'unexpected replacement thread'
      reply=original-reply ;;
    *'"thread/resume"'*)
      echo thread/resume >> "$calls"
      [ -d "$probe/started" ] || resume_error 'original thread not found'
      case "$request" in *'"threadId":"orig"'*) ;; *) resume_error 'wrong requested thread' ;; esac
      mode=${KAVO_RESUME_CASE:-normal}
      case "$mode" in
        missing) resume_error 'original thread not found' ;;
        expired) resume_error 'sign in required' ;;
        active-writer) resume_error 'thread orig already has an active writer' ;;
        wrong-id) thread=replacement ;;
        wrong-cwd) directory="$directory/previous" ;;
        wrong-model) model=replacement ;;
        wrong-policy) policy=untrusted ;;
        normal|duplicate|reuse-turn|conflict-id|conflict-text|paged|paged-conflict|paged-loop) ;;
        *) resume_error 'unknown recovery fixture' ;;
      esac
      if [ "${mode#paged}" != "$mode" ]; then
        case "$request" in *'"excludeTurns":true'*) history='[]' ;; *) exit 29 ;; esac
      elif grep -q '^turn/start$' "$calls"; then
        item=m
        text=original-reply
        case "$mode" in
          conflict-id) item=changed ;;
          conflict-text) text=changed ;;
        esac
        history=$(printf '[{"id":"turn1","status":"completed","itemsView":"full","items":[{"type":"agentMessage","id":"%s","text":"%s"}]}]' "$item" "$text")
      fi
      reply=resumed-reply ;;
  esac
  printf '{"id":2,"result":{"thread":{"id":"%s","turns":%s},"model":"%s","cwd":"%s","sandbox":{"type":"readOnly","networkAccess":false},"approvalPolicy":"%s"}}\n' "$thread" "$history" "$model" "$directory" "$policy"
  id=3
  while IFS= read -r msg; do
    case "$msg" in
      *'"thread/turns/list"'*)
        case "$msg" in *'"itemsView":"full"'*'"threadId":"orig"'*) ;; *) exit 28 ;; esac
        if [ "$id" = 3 ]; then
          printf '{"id":3,"result":{"data":[{"id":"previous","items":[{"type":"commandExecution","output":"'
          head -c 1081344 /dev/zero | tr '\000' 'x'
          printf '"}]}],"nextCursor":"page2"}}\n'
        else
          case "$msg" in *'"cursor":"page2"'*) ;; *) exit 27 ;; esac
          cursor=null
          text=original-reply
          if [ "$mode" = paged-conflict ]; then text=conflict; fi
          if [ "$mode" = paged-loop ]; then cursor='"page2"'; fi
          printf '{"id":4,"result":{"data":[{"id":"turn1","status":"completed","itemsView":"full","items":[{"type":"agentMessage","id":"m","text":"%s"}]}],"nextCursor":%s}}\n' "$text" "$cursor"
        fi
        id=$((id+1))
        continue ;;
      *'"method":"model/list"'*) catalog "$msg"; continue ;;
      *'"method":"turn/start"'*) echo turn/start >> "$calls" ;;
      *) exit 19 ;;
    esac
    [ "$thread" = orig ] || exit 20
    case "$msg" in *'"threadId":"orig"'*) ;; *) exit 21 ;; esac
    turn="turn$(grep -c '^turn/start$' "$calls")"
    if [ "$mode" = reuse-turn ]; then turn=turn1; fi
    printf '{"id":%d,"result":{"turn":{"id":"%s"}}}\n' "$id" "$turn"
    if [ "$mode" = duplicate ]; then
      echo '{"method":"item/completed","params":{"threadId":"orig","turnId":"turn1","item":{"type":"agentMessage","id":"m","text":"original-reply"}}}'
    fi
    final=$(printf '{"method":"item/completed","params":{"threadId":"orig","turnId":"%s","item":{"type":"agentMessage","id":"m","text":"%s"}}}' "$turn" "$reply")
    echo "$final"
    if [ "$mode" = duplicate ]; then echo "$final"; fi
    printf '{"method":"turn/completed","params":{"threadId":"orig","turn":{"id":"%s","status":"completed"}}}\n' "$turn"
    id=$((id+1))
  done
}
if [ "${PWD##*/}" = resume-case ]; then
  resume_fixture
  exit 0
fi
case "$request" in
  *'"thread/resume"'*) case "$request" in *'"threadId":"a"'*) ;; *) exit 2 ;; esac ;;
  *'"thread/fork"'*)
    case "$request" in *'"threadId":"a"'*) ;; *) exit 38 ;; esac
    last=$(printf '%s' "$request" | sed -n 's/.*"lastTurnId":"\(t[0-9]*-3\)".*/\1/p')
    [ -n "$last" ] || exit 39
    printf '{"id":2,"result":{"thread":{"id":"child","forkedFromId":"a"},"model":"%s","cwd":"%s","sandbox":{"type":"readOnly","networkAccess":false},"approvalPolicy":"%s"}}\n' "$model" "$(pwd -P)" "$policy"
    IFS= read -r page
    case "$page" in *'"thread/turns/list"'*'"threadId":"child"'*) ;; *) exit 40 ;; esac
    printf '{"id":3,"result":{"data":[{"id":"%s","status":"completed"}]}}\n' "$last"
    IFS= read -r goal
    case "$goal" in *'"thread/goal/get"'*'"threadId":"child"'*) ;; *) exit 41 ;; esac
    echo '{"id":4,"result":{"goal":null}}'
    IFS= read -r msg
    reply=child-reply
    case "$msg" in
      *'"turn/start"'*side-parent-next*B-start*live-branch*'"threadId":"child"'*)
        case "$request" in *'"approvalPolicy":"never"'*'"sandbox":"read-only"'*) ;; *) exit 47 ;; esac
        case "$msg" in *context-probe-live*|*final3*) exit 47 ;; esac
        reply=side-only
        : > "$KAVO_LAUNCH_LOG.side-next" ;;
      *'"turn/start"'*'"text":"> final3\nfork-probe"'*'"threadId":"child"'*) ;;
      *'"turn/start"'*'"text":"side-question"'*'"threadId":"child"'*) ;;
      *) exit 42 ;;
    esac
    echo '{"id":5,"result":{"turn":{"id":"next"}}}'
    printf '{"method":"item/completed","params":{"threadId":"child","turnId":"next","item":{"type":"agentMessage","id":"m","text":"%s"}}}\n' "$reply"
    echo '{"method":"turn/completed","params":{"threadId":"child","turn":{"id":"next","status":"completed"}}}'
    exit 0 ;;
esac
printf '{"id":2,"result":{"thread":{"id":"a"},"model":"%s","cwd":"%s","sandbox":{"type":"readOnly","networkAccess":false},"approvalPolicy":"%s"}}\n' "$model" "$(pwd -P)" "$policy"
if [ "${KAVO_PERF_SEND:-}" = 1 ]; then exec python3 -I "$(dirname "$0")/perf/peer.py"; fi
interrupt() {
  case "$1" in
    *'"method":"turn/interrupt"'*'"threadId":"a","turnId":"t'"$turn"'"'*) ;;
    *) exit 17 ;;
  esac
  printf '{"id":%d,"result":{}}\n' "$((id+1))"
  printf '{"method":"turn/completed","params":{"threadId":"a","turn":{"id":"t%s","status":"interrupted"}}}\n' "$turn"
  id=$((id+2))
}
id=3
goal_rpcs=0
kavo_goal=null
kavo_goal_objective=
kavo_goal_status=paused
kavo_goal_tokens=0
kavo_goal_time=0
goal_json() {
  printf '{\"threadId\":\"a\",\"objective\":\"%s\",\"status\":\"%s\",\"createdAt\":1,\"updatedAt\":2,\"tokensUsed\":%s,\"tokenBudget\":null,\"timeUsedSeconds\":%s}' "$kavo_goal_objective" "$kavo_goal_status" "$kavo_goal_tokens" "$kavo_goal_time"
}
while IFS= read -r msg; do
  case "$msg" in
    *'"model/list"'*) catalog "$msg"; continue ;;
    *'"thread/turns/list"'*)
      printf '{"id":%d,"result":{"data":[],"nextCursor":null}}\n' "$id"
      id=$((id+1))
      continue ;;
    *'"thread/goal/get"'*)
      goal_rpcs=$((goal_rpcs+1))
      printf '{"id":%d,"result":{"goal":%s}}\n' "$id" "$kavo_goal"
      id=$((id+1))
      continue ;;
    *'"thread/goal/set"'*)
      goal_rpcs=$((goal_rpcs+1))
      case "$msg" in *'"objective":"'*) kavo_goal_objective=$(printf '%s' "$msg" | sed 's/.*"objective":"\([^"]*\)".*/\1/') ;; esac
      case "$msg" in *'"status":"paused"'*) kavo_goal_status=paused ;; *'"status":"active"'*) kavo_goal_status=active ;; esac
      kavo_goal=$(goal_json)
      printf '{"id":%d,"result":{"goal":%s}}\n' "$id" "$kavo_goal"
      id=$((id+1))
      continue ;;
    *'"thread/goal/clear"'*)
      goal_rpcs=$((goal_rpcs+1))
      kavo_goal=null
      printf '{"id":%d,"result":{"cleared":true}}\n' "$id"
      id=$((id+1))
      continue ;;
    *'"thread/compact/start"'*)
      case "$msg" in *'"params":{"threadId":"a"}'*) ;; *) exit 30 ;; esac
      printf '{"id":%d,"result":{}}\n' "$id"
      printf '{"method":"turn/started","params":{"threadId":"a","turn":{"id":"cp%d"}}}\n' "$id"
      printf '{"method":"item/completed","params":{"threadId":"a","turnId":"cp%d","item":{"id":"c","type":"contextCompaction"}}}\n' "$id"
      printf '{"method":"thread/tokenUsage/updated","params":{"threadId":"a","turnId":"cp%d","tokenUsage":{"last":{"totalTokens":12000},"modelContextWindow":200000}}}\n' "$id"
      printf '{"method":"turn/completed","params":{"threadId":"a","turn":{"id":"cp%d","status":"completed"}}}\n' "$id"
      id=$((id+1))
      continue ;;
    *'"turn/start"'*) ;;
    *) exit 3 ;;
  esac
  if [ "$model" != local ]; then
    case "$msg" in *'"model":"'"$model"'"'*) ;; *) exit 13 ;; esac
  fi
  case "$msg" in
    *expect-high*) case "$msg" in *'"effort":"high"'*) ;; *) exit 14 ;; esac ;;
    *expect-low*) case "$msg" in *'"effort":"low"'*) ;; *) exit 15 ;; esac ;;
    *expect-default*) case "$msg" in *'"effort":'*) exit 16 ;; esac ;;
  esac
  if [ "${expect_excerpt:-}" = 1 ]; then
    case "$msg" in
      *'"text":"审查 long.txt:10（未暂存 · 新 · '*'）\n> updated 10\n批注：待编辑\n\n文件 long.txt:2\n> line 2\n> \n\n终端 1 · 第 1 行\n> read\n检查终端"'*) ;;
      *) exit 41 ;;
    esac
    expect_excerpt=0
  fi
  if [ "${expect_review:-}" = 1 ]; then
    case "$msg" in
      *'"text":"审查 long.txt:10（未暂存 · 新 · '*'）\n> updated 10\n批注：review-probe\n\n请处理差异批注。"'*) ;;
      *) exit 41 ;;
    esac
    expect_review=0
  fi
  case "$msg" in
    *"ask-before-completing review-queue"*) expect_review=1 ;;
    *"ask-before-completing excerpt-queue"*) expect_excerpt=1 ;;
    *"review-followup"*)
      case "$msg" in *"review-probe"*|*"updated 10"*) exit 41 ;; esac ;;
    *live-branch*) exit 47 ;;
    *first-branch*|*reset-branch*)
      case "$request" in *'"thread/start"'*'"approvalPolicy":"never"'*'"sandbox":"read-only"'*) ;; *) exit 47 ;; esac
      case "$msg" in *private-fixture*|*context-probe-old*|*final3*) exit 47 ;; esac
      case "$msg" in
        *side-parent-first*B-start*first-branch*) : > "$KAVO_LAUNCH_LOG.side-first" ;;
        *side-parent-reset*reset-branch*) : > "$KAVO_LAUNCH_LOG.side-reset" ;;
        *) exit 47 ;;
      esac ;;
    *fresh-probe*)
      case "$request" in *'"thread/start"'*) ;; *) exit 46 ;; esac
      case "$msg" in *'"text":"fresh-probe"'*) ;; *) exit 46 ;; esac ;;
    *skill-wire*)
      case "$msg" in *'"text":"$check skill-wire"'*) ;; *) exit 36 ;; esac ;;
    *attachment-probe*)
      case "$msg" in *"sample.txt"*"quoted-example"*'"type":"image","url":"data:image/png;base64,iVBOR'*) ;; *) exit 34 ;; esac ;;
    *attachment-undeclared*)
      [ "$model" = no-effort ] || exit 34
      case "$msg" in *'"type":"image","url":"data:image/png;base64,iVBOR'*) ;; *) exit 34 ;; esac ;;
    *attachment-followup*)
      case "$msg" in *"quoted-example"*|*'"type":"image"'*) exit 35 ;; esac ;;
    *continue-moved-codex*)
      [ "${PWD##*/}" = docs ] || exit 43
      case "$request" in *'"thread/resume"'*'"cwd":"'"$(pwd -P)"'"'*'"threadId":"a"'*) ;; *) exit 44 ;; esac
      case "$msg" in *'"text":"continue-moved-codex"'*'"threadId":"a"'*) ;; *) exit 45 ;; esac ;;
    *"return to Codex"*)
      case "$request" in *'"thread/resume"'*) ;; *) exit 31 ;; esac
      case "$msg" in *"Claude first"*|*"independent"*) exit 32 ;; esac ;;
    *"queue-model-override"*) [ "$model" = no-effort ] || exit 35 ;;
    *handoff-return*)
      case "$request" in *'"thread/resume"'*) ;; *) exit 31 ;; esac
      case "$msg" in *"你好"*|*"handoff-codex"*) exit 32 ;; *"echo:received"*"Current user request:"*"handoff-return"*) ;; *) exit 33 ;; esac ;;
    *handoff-codex*)
      case "$msg" in *"echo:你好"*"Current user request:"*"handoff-codex"*) ;; *) exit 32 ;; esac ;;
    *reject-turn*) printf '{"id":%d,"error":{"code":-32602,"message":"rejected turn"}}\n' "$id"; exit 0 ;;
    *drop-before-id*) exit 0 ;;
  esac
  turn="$$-$id"
  printf '{"id":%d,"result":{"turn":{"id":"t%s"}}}\n' "$id" "$turn"
  case "$msg" in
    *"goal is already set"*)
      IFS= read -r activate
      case "$activate" in *'"method":"thread/goal/set"'*'"status":"active"'*) ;; *) exit 37 ;; esac
      kavo_goal_status=active
      kavo_goal=$(goal_json)
      printf '{"id":%d,"result":{"goal":%s}}\n' "$((id+1))" "$kavo_goal"
      id=$((id+1)) ;;
  esac
  case "$msg" in
    *context-probe*)
      printf '{"method":"thread/tokenUsage/updated","params":{"threadId":"a","turnId":"t%s","tokenUsage":{"last":{"totalTokens":124000},"total":{"totalTokens":481000},"modelContextWindow":200000}}}\n' "$turn"
      reset_short=$(( $(date +%s) + 18000 ))
      reset_long=$(( $(date +%s) + 172800 ))
      printf '{"method":"account/rateLimits/updated","params":{"rateLimits":{"planType":"pro","primary":{"usedPercent":12,"windowDurationMins":300,"resetsAt":%d},"secondary":{"usedPercent":8,"windowDurationMins":10080,"resetsAt":%d}}}}\n' "$reset_short" "$reset_long" ;;
  esac
  case "$msg" in
    *question-async-probe*)
      printf '{"method":"item/completed","params":{"threadId":"a","turnId":"t%s","item":{"type":"agentMessage","id":"async-form","text":"Which branch?","delivery":"async","questions":[{"title":"Which branch?","options":["main","dev"]}]}}}\n' "$turn"
      printf '{"method":"turn/completed","params":{"threadId":"a","turn":{"id":"t%s","status":"completed"}}}\n' "$turn"
      id=$((id+1))
      continue ;;
    *question-multi*)
      printf '{"id":"43","method":"item/tool/requestUserInput","params":{"threadId":"a","turnId":"t%s","itemId":"multi","questions":[{"id":"os","question":"平台","multiSelect":true,"isOther":true,"options":[{"label":"Linux"},{"label":"macOS"}]}]}}\n' "$turn"
      IFS= read -r answer
      case "$answer" in
        '{"id":"43","result":{"answers":{"os":{"answers":["Linux","macOS","BSD"]}}}}'|'{"id":"43","result":{"answers":{}}}') ;;
        *) interrupt "$answer"; continue ;;
      esac ;;
    *structured-input*)
      printf '{"id":"42","method":"item/tool/requestUserInput","params":{"threadId":"a","turnId":"t%s","itemId":"user-input","questions":[{"id":"target","header":"平台","question":"支持哪个平台？","options":[{"label":"Linux","description":"桌面版"},{"label":"macOS","description":"笔记本"}]},{"id":"notes","header":"细节","question":"还有什么要求？","isOther":true}]}}\n' "$turn"
      IFS= read -r answer
      case "$answer" in
        '{"id":"42","result":{"answers":{"notes":{"answers":["中文"]},"target":{"answers":["Linux"]}}}}') ;;
        *) interrupt "$answer"; continue ;;
      esac ;;
    *steer-check*)
      IFS= read -r answer
      case "$msg" in
        *steer-check-indented*) steer_text='    more\n' ;;
        *) steer_text=more ;;
      esac
      case "$answer" in
        *'"method":"turn/steer"'*'"expectedTurnId":"t'"$turn"'"'*'"text":"'"$steer_text"'"'*'"threadId":"a"'*) ;;
        *) interrupt "$answer"; continue ;;
      esac
      id=$((id+1))
      case "$msg" in
        *reject*) printf '{"id":%d,"error":{"code":-32602,"message":"Not accepted"}}\n' "$id" ;;
        *unconfirmed*) printf '{"id":%d,"result":{"turnId":"t%s"}}\n' "$id" "$turn" ;;
        *)
          client=$(printf '%s' "$answer" | sed 's/.*"clientUserMessageId":"\([^"]*\)".*/\1/')
          printf '{"method":"item/started","params":{"threadId":"a","turnId":"t%s","item":{"id":"s","type":"userMessage","clientId":"%s"}}}\n' "$turn" "$client"
          printf '{"id":%d,"result":{"turnId":"t%s"}}\n' "$id" "$turn" ;;
      esac ;;
    *ask-before-completing*)
      printf '{"id":42,"method":"item/commandExecution/requestApproval","params":{"threadId":"a","turnId":"t%s","itemId":"c","command":"example"}}\n' "$turn"
      IFS= read -r answer
      case "$answer" in
        '{"id":42,"result":{"decision":"decline"}}') result=declined ;;
        '{"id":42,"result":{"decision":"accept"}}') result=completed ;;
        *) interrupt "$answer"; continue ;;
      esac
      case "$msg" in
        *queue-drop*) exit 0 ;;
        *queue-fail*)
          printf '{"method":"turn/completed","params":{"threadId":"a","turn":{"id":"t%s","status":"failed","error":{"message":"failed normally"}}}}\n' "$turn"
          continue ;;
      esac
      printf '{"method":"item/completed","params":{"threadId":"a","turnId":"t%s","item":{"type":"commandExecution","id":"c","command":"example","status":"%s"}}}\n' "$turn" "$result" ;;
    *wait-for-stop*)
      printf '{"method":"item/agentMessage/delta","params":{"threadId":"a","turnId":"t%s","itemId":"m","delta":"waiting-for-stop"}}\n' "$turn"
      IFS= read -r answer
      interrupt "$answer"
      continue ;;
    *hold-terminal*)
      printf '{"method":"item/agentMessage/delta","params":{"threadId":"a","turnId":"t%s","itemId":"m","delta":"partial"}}\n' "$turn" ;;
    *"goal is already set"*)
      if [ -n "${KAVO_GOAL_HOLD:-}" ]; then
        printf '{"method":"item/agentMessage/delta","params":{"threadId":"a","turnId":"t%s","itemId":"m","delta":"Working on the goal: %s"}}\n' "$turn" "$kavo_goal_objective"
        IFS= read -r answer
        interrupt "$answer"
        continue
      fi ;;
    *'"text":"side-parent-'*)
      case "$msg" in *side-parent-next*) gate=next ;; *side-parent-reset*) gate=reset ;; *) gate=first ;; esac
      if [ "$gate" != reset ]; then
        printf '{"method":"item/agentMessage/delta","params":{"threadId":"a","turnId":"t%s","itemId":"m","delta":"B-start"}}\n' "$turn"
      fi
      attempts=0
      while [ ! -f "$KAVO_LAUNCH_LOG.side-$gate" ] && [ "$attempts" -lt 120 ]; do
        attempts=$((attempts+1))
        sleep 0.05
      done ;;
    *slow-reply*)
      printf '{"method":"item/agentMessage/delta","params":{"threadId":"a","turnId":"t%s","itemId":"m","delta":"B-start"}}\n' "$turn"
      sleep 1.5 ;;
    *output-flood*)
      printf '{"method":"item/started","params":{"threadId":"a","turnId":"t%s","item":{"type":"commandExecution","id":"c","command":"test"}}}\n' "$turn"
      awk -v id="$turn" 'BEGIN { d=sprintf("%070000d",0); print "{\"method\":\"item/commandExecution/outputDelta\",\"params\":{\"threadId\":\"a\",\"turnId\":\"t" id "\",\"itemId\":\"c\",\"delta\":\"" d "\"}}"}'
      printf '{"method":"item/completed","params":{"threadId":"a","turnId":"t%s","item":{"type":"commandExecution","command":"test","id":"c","status":"failed","exitCode":1}}}\n' "$turn" ;;
    *drop-after-id*) exit 0 ;;
    *handoff-source-task*)
      printf '{"method":"item/completed","params":{"threadId":"a","turnId":"t%s","item":{"type":"commandExecution","id":"c","command":"cargo test --token private-argument","status":"failed","aggregatedOutput":"private-log","exitCode":101}}}\n' "$turn"
      printf '{"method":"turn/completed","params":{"threadId":"a","turn":{"id":"t%s","status":"failed","error":{"message":"failed normally"}}}}\n' "$turn"
      exit 0 ;;
    *fail-turn*) printf '{"method":"turn/completed","params":{"threadId":"a","turn":{"id":"t%s","status":"failed","error":{"message":"failed normally"}}}}\n' "$turn"; exit 0 ;;
  esac
  case "$msg" in
    *first-branch*|*reset-branch*) printf '{"method":"item/completed","params":{"threadId":"a","turnId":"t%s","item":{"type":"agentMessage","id":"m","text":"side-only"}}}\n' "$turn" ;;
    *) printf '{"method":"item/completed","params":{"threadId":"a","turnId":"t%s","item":{"type":"agentMessage","id":"m","text":"final%d"}}}\n' "$turn" "$((id - goal_rpcs))" ;;
  esac
  printf '{"method":"item/agentMessage/delta","params":{"threadId":"a","turnId":"t%s","itemId":"m","delta":"tail"}}\n' "$turn"
  case "$msg" in *hold-terminal*) sleep 1.5 ;; esac
  printf '{"method":"turn/completed","params":{"threadId":"a","turn":{"id":"t%s","status":"completed"}}}\n' "$turn"
  case "$msg" in
    *"goal is already set"*)
      turn2="g$id"
      printf '{"method":"turn/started","params":{"threadId":"a","turn":{"id":"%s"}}}\n' "$turn2"
      printf '{"method":"item/completed","params":{"threadId":"a","turnId":"%s","item":{"type":"agentMessage","id":"m2","text":"goal continued"}}}\n' "$turn2"
      kavo_goal_status=complete
      kavo_goal_tokens=2400
      kavo_goal_time=77
      kavo_goal=$(goal_json)
      printf '{"method":"thread/goal/updated","params":{"threadId":"a","goal":%s}}\n' "$kavo_goal"
      printf '{"method":"turn/completed","params":{"threadId":"a","turn":{"id":"%s","status":"completed"}}}\n' "$turn2" ;;
  esac
  id=$((id+1))
done
