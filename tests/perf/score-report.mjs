import { aggregate, cliNames, fixed, improvement, memoryLimits, percentile, realLimits, tier } from "./score.mjs";

export function realSummary(rounds) {
  if (rounds.length !== 3) throw new Error("真实探测需要三轮");
  return cliNames.map(name => {
    const rows = rounds.map(r => r[name]);
    if (rows.some(r => !r || !["ok", "invalid", "missing", "exit", "timeout", "auth", "rejected"].includes(r.status)))
      throw new Error("缺少执行端记录 " + name);
    const versions = new Set(rows.map(r => r.version));
    if (versions.size !== 1) throw new Error("测试过程中执行端版本变化 " + name);
    const successes = rows.filter(r => r.status === "ok");
    for (const r of successes) {
      if (!(r.ms > 0) || r.memory?.length !== 2 || !r.memory.every(m => Number.isFinite(m) && m > 0))
        throw new Error("执行端采样不完整 " + name);
    }
    const median = f => successes.length === 3 ? percentile(successes.map(f)) : null;
    const ms = median(r => r.ms);
    const idle = median(r => r.memory[1]);
    return {
      name, version: rows[0].version, ms, early: median(r => r.memory[0]), idle,
      startup: tier(ms, realLimits), memory: tier(idle, memoryLimits),
      count: successes.length, forced: rows.filter(r => r.forced).length,
      issues: [...new Set(rows.filter(r => r.status !== "ok").map(r => r.status))].join(" / "),
    };
  });
}

export function regression(values, prior) {
  const base = percentile(prior);
  const increase = percentile(values) - base;
  return values.every((value, i) => value > prior[i]) && increase >= base * .1 &&
    increase > Math.max(...prior) - Math.min(...prior);
}

export function compare(current, base, pinned = true) {
  if (pinned && (base.commit !== fixed || base.dirty)) throw new Error("固定基线提交不匹配");
  if (base.schema !== current.schema || !base.passed || !current.passed) throw new Error("版本或正确性检查不匹配");
  const differences = Object.keys(current.environment).filter(key => current.environment[key] !== base.environment[key]);
  const { scores } = aggregate(base.rounds);
  return { differences, values: new Map(scores.flatMap(d => d.rows.map(r => [r.id, r]))) };
}

function fmt(n) {
  return n == null ? "N/A" : n.toFixed(2);
}

function change(now, before) {
  const result = improvement(now, before);
  return result ? fmt(result.gain) + "% " + result.tier : "—";
}

export function render(data, baseline, rolling) {
  if (!data.passed) throw new Error("功能检查未通过，停止评分");
  const { scores, score, grade, adapters } = aggregate(data.rounds);
  const real = realSummary(data.real);
  const lines = [];
  const line = value => lines.push(value);
  const row = (...cells) => line("| " + cells.join(" | ") + " |");
  function table(...headers) {
    line("");
    row(...headers);
    row("---", ...headers.slice(1).map(() => "---:"));
  }
  const e = data.environment;
  const comparisons = [];
  line("# Kavo 性能评分 · " + grade + " · " + fmt(score) + " / 100\n");
  line(data.date + " · " + data.commit + (data.dirty ? "（含工作区改动）" : "") + " · " + e.cpu + " · " + e.ram +
    " GiB · macOS " + e.os + " · " + e.hz + " Hz · " + e.nsh + " · " + e.rust + " · Bun " + e.bun + "。\n");
  line("固定基线为 " + fixed + "。真实 CLI 仅探测离线协议初始化和内存，独立展示。总分来自 Kavo 与本地协议替身。");
  line("\n在 macOS 上运行 `RUSTUP_TOOLCHAIN=1.100.1 bun run perf:score` 完整复测，追加 `--rolling 上次快照路径` 同时比较上次结果。`bun run perf:score --show` 查看固定基线。");
  line("\n单项 A 至 E 分别计 100、85、75、65、50 分，维度内等权，维度之间加权。总分与维度得分达到 90、80、70、60 分对应 A、B、C、D，其余为 E。");
  line("\n相对收益按降低比例分档。A、B、C 分别至少降低 50%、25%、10%，退化达到 10% 为 E，其余为 D。零基数不计收益。");
  for (const [name, ref] of [["固定", baseline], ["滚动", rolling]]) {
    if (!ref) continue;
    const comparison = compare(data, ref, name === "固定");
    if (comparison.differences.length) {
      line("\n" + name + "对照环境不同，本轮不计算收益。差异项为 " + comparison.differences.join("、") + "。");
    } else {
      comparisons.push({ name, real: realSummary(ref.real), values: comparison.values });
      line("\n" + name + "对照来自 " + ref.commit + "，采于 " + ref.date + "。正数表示耗时或资源降低。");
    }
  }
  for (const c of comparisons) {
    const warnings = scores.flatMap(d => d.rows).filter(r => regression(r.values, c.values.get(r.id).values));
    if (warnings.length) line("\n与" + c.name + "对照相比，以下指标连续三轮变差并超出原波动范围，需交替复测确认。\n\n" +
      warnings.map(r => r.name).join("、") + "。");
  }
  if (!baseline) line("\n本次为基线首次测量，尚无相对收益。");
  table("维度", "权重", "得分", "等级", "最低档指标");
  for (const d of scores) {
    const lowest = Math.min(...d.rows.map(r => r.score));
    row(d.name, d.weight + "%", fmt(d.score), d.grade, lowest === 100 ? "—" :
      d.rows.filter(r => r.score === lowest).map(r => r.name + " " + r.grade).join("、"));
  }
  line("\n## 本地替身下的 Kavo 执行链路\n");
  line("每轮每端新建 1 次，续聊 13 次去掉前 3 次，停止 10 次。表内为三轮对应分位数的中位数，单位为毫秒。停止从请求取消至中断结果保存完成。");
  table("适配器", "连接 P50", "首发正文 P50", "续聊 P50", "续聊 P95", "停止 P95", "得分", "等级");
  for (const a of adapters) row(a.h, ...a.rows.map(r => fmt(r.value) + " " + r.grade), fmt(a.score), a.grade);
  line("\n## 真实执行端\n");
  line("使用独立临时主目录并禁用外网，OpenCode 允许本机回环通信，不发送模型请求。版本不一致或未知时省略该端的相对收益。每轮启动新进程，计至初始化响应，Pi 计至首次状态返回。内存为进程树物理占用之和。三次成功才评级。强制回收统计关闭输入 2 秒后仍需终止的次数。");
  line("\n握手 A 到 D 上限为 " + realLimits.join(" / ") + " ms，10 秒占用上限为 " + memoryLimits.join(" / ") + " MB。");
  table("执行端", "版本", "就绪/3", "握手中位 ms", "1 秒 MB", "10 秒 MB", "强制回收", "异常",
    ...comparisons.flatMap(c => [c.name + "握手收益", c.name + "内存收益"]));
  for (const r of real) row(r.name, r.version || "—", r.count, fmt(r.ms) + (r.ms ? " " + r.startup : ""), fmt(r.early),
    fmt(r.idle) + (r.idle ? " " + r.memory : ""), r.forced, r.issues || "—", ...comparisons.flatMap(c => {
      const base = c.real.find(b => b.name === r.name);
      if (!r.version || r.version !== base.version) return ["—", "—"];
      return [change(r.ms, base.ms), change(r.idle, base.idle)];
    }));
  line("\nGrok 的默认 SDK 桥与原生 grokCli 分开记录。auth 表示需要认证，exit 表示提前退出，missing 表示未安装，invalid 表示协议不匹配，timeout 表示超时，rejected 表示请求被拒绝。");
  line("\n## 原生窗口持续负载\n");
  line("初始静置和每轮 50 次切换后各等待 60 秒，随后三轮各滚动 30 秒。增长项取相对初始静置的最大非负差，覆盖本次观察窗口。");
  table("累计切换", "静置 MB", "JS 堆 MB", "节点", "静置 CPU %", "切换最高帧 P95 ms", "滚动 FPS 中位", "滚动最高帧 P95 ms");
  for (const m of data.memory) {
    const s = data.scroll[m[0] - 1];
    row(m[0] * 50, m[2], m[7], m[8], m[4], m[5], s?.[5] ?? "—", s?.[7] ?? "—");
  }
  line("\n## 计分明细\n");
  line("原生打开、输入、搜索和点击包含自动化驱动往返及状态确认，不能当作主线程阻塞时间。流式更新在无窗口环境测至布局，未计屏幕显示。");
  line("\n三轮范围对应每轮计分指标。单轮只有一次时仅用于三轮中位数。没有物理屏幕呈现时间或整机电量测量。CPU 和中断唤醒用于观察负载。");
  for (const d of scores) {
    line("\n### " + d.name);
    table("指标", "口径", "中位", "三轮范围", "单轮样本", "最差单次", "等级", "A / B / C / D 上限", ...comparisons.map(c => c.name + "收益"));
    for (const r of d.rows) {
      const samples = r.stat === "value" ? [] : data.rounds.map(round => round[r.id]);
      row(r.name, (r.stat === "value" ? "" : r.stat + " ") + r.unit, fmt(r.value),
        fmt(Math.min(...r.values)) + "–" + fmt(Math.max(...r.values)), samples[0]?.n ?? "—",
        samples.length ? fmt(Math.max(...samples.map(s => s.max))) : "—", r.grade, r.limits.join(" / "),
        ...comparisons.map(c => change(r.value, c.values.get(r.id).value)));
    }
  }
  return lines.join("\n") + "\n";
}
