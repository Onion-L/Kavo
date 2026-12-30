#!/bin/sh
set -eu
cd "$(dirname "$0")/../.."
scenario=${1:-switch}
interval=300
case $scenario in
  switch|idle) steps="0:60 50:60 50:60 50:60 150:15 150:15 150:60" ;;
  startup|energy|profile) steps="" ;;
  short) steps="0:6 50:10" ;;
  editor)
    interval=90
    steps="0:7 600:10 600:10 600:30" ;;
  long|long-idle)
    interval=90
    steps="0:7 600:10 600:10 600:15 600:10 1200:10 1200:10 1200:30 0:60" ;;
  pages|pages-idle)
    interval=${2:-50}
    steps="0:7 600:10 600:10 600:30 600:10 1200:10 1200:10 1200:30 0:60" ;;
  *) echo 'Usage: bun run perf:memory [startup|energy|profile|switch|idle|short|editor|long|long-idle|pages|pages-idle]' >&2; exit 2 ;;
esac
case $scenario in
  idle|long-idle|pages-idle) mode=idle ;;
  *) mode=switch ;;
esac
case $scenario in
  pages*)
    mkdir -p target
    work=$(mktemp -d "$PWD/target/pages-XXXXXX") ;;
  *) work=$(mktemp -d) ;;
esac
pid=
cleanup() {
  if [ -n "${pid:-}" ]; then
    kill "$pid" 2>/dev/null || true
    wait "$pid" 2>/dev/null || true
  fi
  rm -rf "$work"
}
trap cleanup EXIT
trap 'exit 1' INT TERM HUP
export LC_ALL=C
unset KAVO_DATA_DIR KAVO_LAUNCH_LOG NSH_FPS
clang -fobjc-arc -O2 -framework AppKit -framework ApplicationServices -lsqlite3 \
  tests/perf/memory.m -o "$work/observe"
"$work/observe" --check
sampler="$PWD/tests/perf/processes.py"
if [ "$scenario" = profile ] && [ -n "${2:-}" ]; then
  mkdir "$work/source"
  git archive --format=tar -o "$work/source.tar" "$2"
  tar -xf "$work/source.tar" -C "$work/source"
  cd "$work/source"
fi
KAVO_LAUNCH_LOG="$work/starts" cargo test --locked --release \
  --manifest-path ext/kavo-native/Cargo.toml perf_desktop -- --ignored
db="$work/kavo-test/daily.sqlite3"
test -s "$db"
history="SELECT snapshot FROM workspace WHERE id=1;"
if [ "$(sqlite3 "$db" "SELECT count(*) FROM sqlite_schema WHERE name='sessions'")" = 1 ]; then
  sqlite3 "$db" "UPDATE sessions SET payload=json_set(payload,
    '$.title',CASE position WHEN 0 THEN 'KavoLong' ELSE 'KavoShort' END)"
  history="$history SELECT * FROM sessions ORDER BY position; SELECT * FROM turns ORDER BY session,ordinal;
    SELECT * FROM messages ORDER BY session,turn,ordinal"
  mark="UPDATE messages SET payload=json_set(payload,'$.text','KavoLastReply')
    WHERE session='s1' AND turn=99 AND ordinal=1 AND json_extract(payload,'$.kind')='reply'"
else
  sqlite3 "$db" "UPDATE workspace SET snapshot=json_set(snapshot,
    '$.sessions[0].title','KavoLong','$.sessions[1].title','KavoShort')"
  mark="UPDATE workspace SET snapshot=json_set(snapshot,'$.sessions[0].turns[99].items[1].text','KavoLastReply')
    WHERE json_extract(snapshot,'$.sessions[0].turns[99].items[1].kind')='reply'"
fi
sqlite3 "$db" "$history" >"$work/initial"
CARGO_PROFILE_RELEASE_STRIP=none nsh package --target macos --name KavoBench \
  --id app.kavo.residency --sign - -o "$work/app"
if [ "$scenario" = startup ] || [ "$scenario" = profile ]; then
  rounds="0 1 2 3"
  if [ "$scenario" = startup ]; then
    echo "| 进程启动至历史和输入框就绪 ms | 静置 MB | 峰值 MB | 中断唤醒 次/s |"
    echo "| ---: | ---: | ---: | ---: |"
    rounds="-1 -2 -3"
  fi
  for round in $rounds; do
    home="$work/home-$round"
    mkdir "$home"
    cp -R "$work/kavo-test" "$home/data"
    test "$(sqlite3 "$home/data/daily.sqlite3" "$mark; SELECT changes()")" = 1
    env -i HOME="$home" CFFIXED_USER_HOME="$home" KAVO_DATA_DIR="$home/data" \
      CODEX_HOME="$home/.codex" XDG_CACHE_HOME="$home/cache" XDG_CONFIG_HOME="$home/config" \
      XDG_DATA_HOME="$home/data-local" PATH=/usr/bin:/bin:/usr/sbin:/sbin \
      "$work/observe" --startup "$work/app/KavoBench.app/Contents/MacOS/KavoBench" "$round"
  done
  if [ "$scenario" = startup ]; then exit 0; fi
fi
mkdir "$work/home"
if [ "$scenario" = energy ] || [ "$scenario" = profile ]; then
  set -- env -i
else
  set -- env
fi
"$@" HOME="$work/home" CFFIXED_USER_HOME="$work/home" KAVO_DATA_DIR="$work/kavo-test" \
  CODEX_HOME="$work/home/.codex" XDG_CACHE_HOME="$work/home/cache" \
  XDG_CONFIG_HOME="$work/home/config" XDG_DATA_HOME="$work/home/data" PATH=/usr/bin:/bin:/usr/sbin:/sbin \
  "$work/app/KavoBench.app/Contents/MacOS/KavoBench" >"$work/client.log" 2>&1 &
pid=$!
sleep 3
verify_history() {
  sqlite3 -readonly "$db" "$history" >"$work/final"
  if ! cmp -s "$work/initial" "$work/final"; then
    echo '切换期间完整快照发生了变化' >&2
    exit 1
  fi
}
if [ "$scenario" = energy ] || [ "$scenario" = profile ]; then
  python3 "$sampler" energy "$work/observe" "$pid" "$db"
  verify_history
  exit 0
fi
echo "场景 $scenario · 间隔 ${interval} ms · idle 组按相同节奏等待，实际切换次数为零"
extra=
columns=
rule=
case $scenario in
  pages*)
    columns=' 默认区碎片 MB | Small 脏页和交换 MB | Small 已分配 MB | Small 差额 MB | Small 空区脏页和交换 MB |'
    rule=' ---: | ---: | ---: | ---: | ---: |' ;;
esac
echo "| 累计切换或等待次数 | 本轮静置秒数 | 静置 MB | 进程峰值 MB | 堆已分配 MB | 堆碎片 MB | NshView | NshTextView | NSKeyValueDependency | NSKeyValueDependencyContext | 五类对象 MB |${columns}"
echo "| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |${rule}"
total=0
for step in $steps; do
  count=${step%:*}
  total=$((total + count))
  "$work/observe" "$pid" "$db" "$count" "${step#*:}" "$mode" "$interval" >"$work/footprint"
  if [ -n "$columns" ]; then
    vmmap -wide -noCoalesce "$pid" >"$work/vm" 2>&1
    heap -s --noContent "$pid" >"$work/heap" 2>&1
    heap --addresses=all --noContent "$pid" >"$work/blocks"
    extra=" $(bun tests/perf/pages.mjs "$work/vm" "$work/blocks")"
  else
    heap -s --noContent "$pid" >"$work/heap" 2>&1
    vmmap -summary "$pid" >"$work/vm" 2>&1
  fi
  if [ "$scenario" = editor ]; then
    for class in NshTextView NshTextScrollView; do
      heap --addresses="$class" --noContent "$pid" >"$work/list"
      awk -v class="$class" '/^0x/ && $2 == class { print $1; n++ } END { if (n != 1) exit 1 }' \
        "$work/list" >"$work/address"
      if [ "$total" = 0 ]; then
        cp "$work/address" "$work/$class"
      elif ! cmp -s "$work/address" "$work/$class"; then
        echo "第 $total 次采样时 $class 地址与启动时不同" >&2
      fi
    done
  fi
  awk -v n="$total" -v rest="${step#*:}" -v proc="$(cat "$work/footprint")" -v extra="$extra" '
    /^All zones: [0-9]+ nodes \([0-9]+ bytes\)/ { alloc = substr($5,2) / 1000000 }
    $4 == "NshView" { views = $1 }
    $4 == "NshTextView" { inputs = $1 }
    $4 == "NSKeyValueDependency" { deps = $1; bytes += $2 }
    $4 == "NSKeyValueDependencyContext" { contexts = $1; bytes += $2 }
    $4 == "__NSMallocBlock__" || $4 == "__NSExactBlockVariable__" ||
      $4 == "Swift._SetStorage<Gestures.RelationDefinition>" { bytes += $2 }
    /^MALLOC ZONE/ { zone = 1 }
    zone && /^TOTAL / && $8 ~ /^[0-9.]+[KMG]$/ {
      frag = $8 * 1024 ^ index("KMG", substr($8,length($8))) / 1000000
    }
    END {
      if (!alloc || !views || frag == "") exit 1
      printf "| %d | %d | %s | %.2f | %.2f | %d | %d | %d | %d | %.3f |%s\n",
        n, rest, proc, alloc, frag, views, inputs, deps, contexts, bytes / 1000000, extra
    }' "$work/heap" "$work/vm"
done
verify_history
leaks --noContent --nostacks "$pid" >"$work/leaks" 2>&1 || test "$?" = 1
grep 'leaks for .*total leaked bytes' "$work/leaks"
