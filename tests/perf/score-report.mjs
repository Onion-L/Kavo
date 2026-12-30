import { aggregate, applyProfile, clientKeys, cliNames, energyKeys, fixed, improvement, memoryLimits, percentile,
  realLimits, tier, validateProfile } from "./score.mjs";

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

function validate(data) {
  if (!data.passed || ![1, 2, 3].includes(data.schema)) throw new Error("版本或正确性检查不匹配");
  if (data.schema === 1) return;
  const keys = data.schema === 2 ? energyKeys : [...energyKeys, ...clientKeys];
  if (data.nsh?.length !== 3 || data.nsh.some(r => keys.some(k => {
    const x = k === "launch" ? r[k]?.p50 : r[k];
    return !Number.isFinite(x) || x < 0;
  }))) throw new Error("缺少 NSH 诊断样本");
  if (data.schema === 3) validateProfile(data);
}

export function compare(current, base, pinned = true, supplement) {
  if (pinned && (base.commit !== fixed || base.dirty || base.schema !== 1)) throw new Error("固定基线提交不匹配");
  validate(current);
  validate(base);
  const differences = Object.keys(current.environment).filter(key => current.environment[key] !== base.environment[key]);
  let source = base;
  if (pinned && supplement && current.schema === 3) {
    if (supplement.commit !== fixed || supplement.schema !== 3 || !supplement.date) throw new Error("打包版补测基线无效");
    if (Object.keys(base.environment).every(k => supplement.environment[k] === base.environment[k]))
      source = applyProfile(base, supplement.profile);
  }
  const { scores } = aggregate(source.rounds);
  const values = new Map(scores.flatMap(d => d.rows.map(r => [r.id, r])));
  for (const [version, keys] of [[2, energyKeys], [3, clientKeys]]) {
    if ((current.schema >= version) !== (source.schema >= version))
      for (const id of keys) values.delete(id);
  }
  return { differences, values, supplemented: source !== base };
}

function fmt(n) {
  return n == null ? "N/A" : n.toFixed(2);
}

function change(now, before) {
  const result = improvement(now, before);
  return result ? fmt(result.gain) + "% " + result.tier : "—";
}

export function render(data, baseline, rolling, supplement) {
  validate(data);
  const result = aggregate(data.rounds);
  const { scores, score, grade, adapters } = result;
  if (data.schema === 3) {
    const labels = { launch: "打包版进程启动至历史与输入就绪", idle: "打包版空闲物理占用",
      peak: "打包版切换和静置采样峰值", growth: "打包版静置物理占用最大增量" };
    for (const d of scores) for (const r of d.rows) if (labels[r.id]) r.name = labels[r.id];
  }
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
    const comparison = compare(data, ref, name === "固定", supplement);
    if (comparison.differences.length) {
      line("\n" + name + "对照环境不同，本轮不计算收益。差异项为 " + comparison.differences.join("、") + "。");
    } else {
      if (comparison.supplemented)
        line("\n固定基线中启动、物理内存和 CPU 与能耗的七项数据取自同一提交的打包版补测，采于 " + supplement.date + "。");
      const skipped = scores.flatMap(d => d.rows).filter(r => !comparison.values.has(r.id));
      if (skipped.length) line("\n" + name + "对照的采样来源不同，以下项目不计算收益或退化告警。\n\n" +
        skipped.map(r => r.name).join("、") + "。");
      comparisons.push({ name, real: realSummary(ref.real), values: comparison.values });
      line("\n" + name + "对照来自 " + ref.commit + "，采于 " + ref.date + "。正数表示耗时或资源降低。");
    }
  }
  for (const c of comparisons) {
    const warnings = scores.flatMap(d => d.rows).filter(r => c.values.has(r.id) && regression(r.values, c.values.get(r.id).values));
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
  if (data.schema === 3) {
    const previous = aggregate(data.rounds.map((r, i) => {
      const { launch, idle, peak, growth } = data.nsh[i];
      return { ...r, launch, idle, peak, growth };
    }));
    line("\n## 打包版启动与物理内存 · NSH 自动化宿主仅供诊断\n");
    line("从新进程启动计至同一窗口的最后一条历史回复和可用输入框同时出现。新打包产物首次启动 " +
      fmt(data.first.ms) + " ms，空闲 " + fmt(data.first.idle) + " MB，单列。随后三次各启动新进程，静置 10 秒后取 5 秒物理占用中位数。");
    line("\n连续切换另用同一进程。初始静置及每轮 50 次切换后各等待 60 秒。每轮取每秒采样峰值，增长取末 5 秒中位数相对初始的最大非负差。");
    table("轮次", "启动 ms", "空闲 MB", "切换峰值 MB", "静置末段 MB");
    row("初始静置", "—", "—", "—", fmt(data.settled[0]));
    data.rounds.forEach((r, i) => row(i + 1, fmt(r.launch.p50), fmt(r.idle), fmt(r.peak), fmt(data.settled[i + 1])));
    table("同批次来源", "启动 ms", "空闲 MB", "峰值 MB", "最大增长 MB", "总分");
    for (const [name, summary] of [["打包版（正式）", result], ["NSH 四项（第二版试算）", previous]]) {
      const metrics = summary.scores.flatMap(d => d.rows);
      row(name, ...clientKeys.map(k => {
        const r = metrics.find(r => r.id === k);
        return fmt(r.value) + " " + r.grade;
      }), fmt(summary.score) + " " + summary.grade);
    }
  }
  if (data.schema >= 2) {
    const legacy = aggregate(data.rounds.map((r, i) => {
      const { cpu, busy, wake } = data.nsh[i];
      return { ...r, cpu, busy, wake };
    }));
    line("\n## CPU 与能耗 · 真实打包版计分，NSH 自动化宿主仅供诊断\n");
    line("打包版关闭帧监视器，初始静置 60 秒。每轮以至少 100 ms 间隔切换 50 次，再静置 60 秒。每秒采样应用进程，取全轮峰值和末 5 秒 CPU 中位数，唤醒按末 5 秒实际时长折算。");
    line("\n下表仅替换同轮三项指标。宿主使用自动化驱动及帧监视器，切换节奏也不同。分差反映计分口径变化，不能推断节电幅度。");
    table("来源", "静置 CPU", "峰值 CPU", "中断唤醒", "维度得分", "总分");
    function source(label, total) {
      const d = total.scores.find(group => group.rows.some(r => r.id === "cpu"));
      row(label, ...d.rows.map(r => fmt(r.value) + " " + r.unit + " " + r.grade),
        fmt(d.score) + " " + d.grade, fmt(total.score) + " " + total.grade);
    }
    source("真实打包版（正式）", result);
    source("NSH 自动化宿主（仅替换 CPU 三项）", legacy);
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
  line("\n## NSH 自动化宿主持续负载\n");
  line("初始静置和每轮 50 次切换后各等待 60 秒，随后三轮各滚动 30 秒。增长项取相对初始静置的最大非负差，覆盖本次观察窗口。");
  table("累计切换", "静置 MB", "JS 堆 MB", "节点", "宿主静置 CPU %", "切换最高帧 P95 ms", "滚动 FPS 中位", "滚动最高帧 P95 ms");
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
        ...comparisons.map(c => change(r.value, c.values.get(r.id)?.value)));
    }
  }
  return lines.join("\n") + "\n";
}
