/**
 * Quiet work display (user, 11-30): the model's tool work means nothing to the researcher, so by default
 * each tool call is one dim line (ctrl+o expands everything back to Pi's full view), and the working row
 * says in a few words what is going on plus how long this turn has run. The conversation between the
 * researcher and the model is what should stand out.
 */
import { basename } from "node:path";
import type { Theme, ToolRenderers } from "@earendil-works/pi-coding-agent";
import { Container, Text, truncateToWidth, visibleWidth, wrapTextWithAnsi } from "@earendil-works/pi-tui";

type Renderers = ToolRenderers;

/** Tools whose rows carry interactive prompts for the researcher: never folded. */
const KEEP_FULL = /(^|_)ask$/;

function str(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function fileOf(args: any): string | undefined {
  const path = str(args?.path) ?? str(args?.file_path) ?? str(args?.file);
  return path ? basename(path) : undefined;
}

/** What a shell command is doing, in a few words; the script name usually says it. */
export function commandActivity(command: string): string {
  const c = command.toLowerCase();
  const script = command.match(/[\w.-]+\.(?:py|r|R|jl|sh)\b/)?.[0];
  const rules: Array<[RegExp, string]> = [
    [/\b(pip|uv|conda|mamba)\b.*\binstall\b|install\.packages/, "装包中"],
    [/anova|aov\b|方差/, "方差分析中"],
    [/mixed|lmer|mixedlm|glmm/, "拟合混合模型中"],
    [/regress|\bols\b|\blm\(|\bglm\b|_fit|fit_|model/, "拟合模型中"],
    [/corr?\b|correl|相关/, "算相关中"],
    [/t_?test|ttest|wilcox|chisq|chi2/, "做检验中"],
    [/plot|figure|fig_|_fig|chart|画图/, "画图中"],
    [/diagnos|residual|influence|assumption/, "检查模型假设中"],
    [/descri|profile|summary|describe|head\b|wc -l/, "看数据中"],
    [/clean|prepare|prep_|recode|impute|merge/, "整理数据中"],
    [/report|docx|pandoc|markdown/, "写报告中"],
    [/pytest|vitest|test/, "跑测试中"],
  ];
  for (const [pattern, phrase] of rules) if (pattern.test(c)) return script ? `${phrase}（${script}）` : phrase;
  return script ? `运行 ${script}` : "跑命令中";
}

/** One short phrase for a tool call. */
export function toolActivity(toolName: string, args: any): string {
  const file = fileOf(args);
  switch (toolName) {
    case "read": return file ? `读 ${file}` : "读文件";
    case "edit": return file ? `改 ${file}` : "改文件";
    case "write": return file ? `写 ${file}` : "写文件";
    case "bash":
    case "powershell": return commandActivity(str(args?.command) ?? "");
    case "grep":
    case "find":
    case "ls": return "找文件";
    case "psyclaw_intent": {
      const action = str(args?.action);
      if (action === "confirm") return "确认研究意图";
      if (action === "status") return "查看研究意图";
      return "整理研究意图";
    }
    case "psyclaw_plan": {
      const action = str(args?.action);
      if (action === "answers") return "记录方案决定";
      if (action === "compare") return "核对做法对照";
      if (action === "status") return "查看分析方案";
      return "整理分析方案";
    }
    case "psyclaw_ask": return "等你作答";
    case "psyclaw_decide": return "记录决定";
    case "psyclaw_data_profile":
    case "data_profile": return "查看数据概况";
    case "read_results": return "读结果";
    case "psyclaw_learn": {
      const action = str(args?.action);
      if (action === "list") return "查看已学规则";
      if (action === "read") return "读取已学规则";
      if (action === "remove") return "删除已学规则";
      return "写入学习规则";
    }
    case "psyclaw_skill": return "查方法说明";
    case "psyclaw_check": return "核查分析结果";
    case "psyclaw_verify": return "记录核验状态";
    case "recall_output": return "回看前面输出";
    case "tool_search": return "找工具";
    default:
      if (/^mcp__mne__|^mne_/.test(toolName)) return "处理脑电数据";
      if (/lit|paper|search|web|fetch|scholar|crossref|pubmed/i.test(toolName)) return "查文献";
      return toolName.replace(/^mcp__[^_]+__/, "").replace(/^psyclaw_/, "");
  }
}

export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return m > 0 ? `${m}分${String(s).padStart(2, "0")}秒` : `${s}秒`;
}

function firstLine(result: any): string {
  const content = Array.isArray(result?.content) ? result.content : [];
  const text = content.map((part: any) => (typeof part?.text === "string" ? part.text : "")).join("\n");
  return text.split("\n").map((line: string) => line.trim()).find(Boolean)?.slice(0, 160) ?? "";
}

/**
 * Look-only calls in a row share one line (12-02, user): "读了 3 个文件：a、b、c". Reads, searches and listings
 * do not change anything, so the researcher needs only what was looked at; writes, edits and runs keep a line
 * each, and an error always gets its own line. The group is the run of look-only calls since the last other
 * call or the researcher's last message (breakToolGroup).
 */
const LOOK_ONLY = new Set(["read", "grep", "find", "ls"]);
interface LookGroup { ids: string[]; labels: Map<string, string>; reads: boolean; text: Text; invalidate?: () => void }
let openGroup: LookGroup | undefined;
const roles = new Map<string, { group: LookGroup; host: boolean }>();

/** Ends the current run of look-only calls (a new message from the researcher, or another kind of call). */
export function breakToolGroup(): void {
  openGroup = undefined;
}

function isSoftRetry(result: any): boolean {
  const line = firstLine(result);
  return /^(?:方案还没提交|研究意图还没记下|研究意图还没复述|做法对照还没生成)/.test(line);
}

function groupLine(group: LookGroup, theme: Theme): string {
  const labels = [...new Set(group.ids.map((id) => group.labels.get(id)).filter((x): x is string => !!x))];
  const shown = labels.slice(0, 6).join("、") + (labels.length > 6 ? ` 等 ${labels.length} 个` : "");
  const text = group.reads
    ? labels.length <= 1 ? `读 ${labels[0] ?? "文件"}` : `读了 ${labels.length} 个文件：${shown}`
    : group.ids.length <= 1 ? "找文件" : `找了 ${group.ids.length} 次文件`;
  return `  ${theme.fg("dim", "·")} ${theme.fg("dim", text)}`;
}

/**
 * Tool renderer resolver: folded (default) → one dim line per call, look-only calls in a row merged into one
 * line, nothing for a successful result, an error's first line kept. The row has no box, background or blank
 * line around it (renderShell "self"; scripts/rebrand-pi.mjs drops Pi's blank line before self-drawn rows).
 * Expanded (ctrl+o) → Pi's own renderers.
 */
export function quietToolRenderer(toolName: string, next: () => Renderers | undefined): Renderers | undefined {
  const base = next();
  if (KEEP_FULL.test(toolName)) return base;
  return {
    renderShell: "self",
    renderCall(args: any, theme: Theme, context: any) {
      if (context?.expanded && base?.renderCall) return base.renderCall(args, theme, context);
      if (context?.expanded) return new Text(theme.fg("toolTitle", toolName), 0, 0);
      const id = String(context?.toolCallId ?? "");
      if (LOOK_ONLY.has(toolName) && !context?.isError) {
        let role = id ? roles.get(id) : undefined;
        if (!role) {
          const reads = toolName === "read";
          if (!openGroup || openGroup.reads !== reads) {
            openGroup = { ids: [], labels: new Map(), reads, text: new Text("", 0, 0) };
            role = { group: openGroup, host: true };
          } else role = { group: openGroup, host: false };
          role.group.ids.push(id);
          if (id) roles.set(id, role);
        }
        const label = fileOf(args);
        if (label) role.group.labels.set(id, label);
        role.group.text.setText(groupLine(role.group, theme));
        if (role.host) {
          role.group.invalidate = context?.invalidate;
          return role.group.text;
        }
        role.group.invalidate?.();
        return new Container();
      }
      if (!LOOK_ONLY.has(toolName)) breakToolGroup();
      const took = typeof context?.durationMs === "number" && context.durationMs >= 1000 ? `  ${formatDuration(context.durationMs)}` : "";
      const mark = context?.isError ? theme.fg("warning", "·") : theme.fg("dim", "·");
      return new Text(`  ${mark} ${theme.fg("dim", `${toolActivity(toolName, args)}${took}`)}`, 0, 0);
    },
    renderResult(result: any, options: any, theme: Theme, context: any) {
      if (options?.expanded) {
        if (base?.renderResult) return base.renderResult(result, options, theme, context);
        const content = Array.isArray(result?.content) ? result.content : [];
        return new Text(content.map((part: any) => (typeof part?.text === "string" ? part.text : "")).join("\n"), 0, 0);
      }
      if (context?.isError) {
        const line = firstLine(result);
        if (!line) return new Container();
        if (isSoftRetry(result)) return new Text(theme.fg("dim", `    提示：${line}`), 0, 0);
        return new Text(theme.fg("warning", `    提醒：${line}`), 0, 0);
      }
      return new Container();
    },
  };
}

/** Phrases for the stretches with no tool running (the model is thinking or writing). */
const IDLE_PHRASES = ["琢磨中", "理一理思路", "翻翻笔记", "斟酌措辞", "想一想下一步"];

/** Rough expected duration hint for heavier stages so long waits feel predictable. */
function stageEstimate(toolName: string, args: unknown): string | undefined {
  const file = fileOf(args) ?? "";
  if (toolName === "psyclaw_check") return "通常约 1–2 分钟";
  if (toolName === "psyclaw_plan" || toolName === "psyclaw_intent") return "通常约 30–90 秒";
  if ((toolName === "write" || toolName === "edit") && /report|handoff|table|manuscript/i.test(file)) return "写作通常约 1–3 分钟";
  if (toolName === "bash" || toolName === "powershell") {
    const cmd = str((args as { command?: unknown })?.command) ?? "";
    if (/\.(?:py|r|R|jl)\b/.test(cmd)) return "视数据量约 10–60 秒";
  }
  return undefined;
}

type WorkUi = { setWorkingMessage?: (message?: string) => void; setStatus?: (key: string, text: string | undefined) => void };

/** The working row: "<activity> · <elapsed>", ticking each second; the last turn's time stays in the footer. */
export class WorkTimer {
  private startedAt: number | undefined;
  private activity: string | undefined;
  private lastActivity: string | undefined;
  private estimate: string | undefined;
  private timer: ReturnType<typeof setInterval> | undefined;
  private ui: WorkUi | undefined;
  private idle = 0;

  constructor(private readonly now: () => number = Date.now) {}

  start(ui: WorkUi | undefined): void {
    this.stop(undefined);
    this.ui = ui;
    this.startedAt = this.now();
    this.activity = undefined;
    this.lastActivity = undefined;
    this.estimate = undefined;
    this.idle = 0;
    this.ui?.setStatus?.("psyclaw-work", undefined);
    this.render();
    this.timer = setInterval(() => this.render(), 1000);
    (this.timer as { unref?: () => void }).unref?.();
  }

  toolStarted(toolName: string, args: unknown): void {
    if (this.startedAt === undefined) return;
    this.activity = toolActivity(toolName, args);
    this.lastActivity = this.activity;
    this.estimate = stageEstimate(toolName, args) ?? this.estimate;
    this.render();
  }

  toolEnded(): void {
    if (this.startedAt === undefined) return;
    this.activity = undefined;
    this.idle += 1;
    this.render();
  }

  stop(ui: WorkUi | undefined): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
    const target = ui ?? this.ui;
    if (this.startedAt !== undefined && target) {
      target.setWorkingMessage?.();
      target.setStatus?.("psyclaw-work", `上一轮用时 ${formatDuration(this.now() - this.startedAt)}`);
    }
    this.startedAt = undefined;
  }

  /** The text the working row shows now (exported for tests). */
  message(): string | undefined {
    if (this.startedAt === undefined) return undefined;
    const elapsed = formatDuration(this.now() - this.startedAt);
    const phrase = this.activity
      ?? (this.lastActivity ? `刚完成「${this.lastActivity}」，整理下一步` : IDLE_PHRASES[this.idle % IDLE_PHRASES.length]);
    return this.estimate ? `${phrase} · ${elapsed}（${this.estimate}）` : `${phrase} · ${elapsed}`;
  }

  private render(): void {
    const text = this.message();
    if (text) this.ui?.setWorkingMessage?.(text);
  }
}

/**
 * The "what's new" banner above the input box after an update (12-01): a framed box in the accent with
 * the version and a few lines; it folds away after the researcher's first message.
 */
export function whatsNewBanner(version: string, notes: readonly string[], theme: Theme): { render(width: number): string[]; invalidate(): void } {
  return {
    invalidate() {},
    render(width: number) {
      const inner = Math.max(20, Math.min(width, 100) - 4);
      const edge = (text: string) => theme.fg("accent", text);
      const title = ` PsyClaw 已更新到 v${version} `;
      const top = edge(`╭─${title}${"─".repeat(Math.max(0, inner + 1 - visibleWidth(title)))}╮`);
      const body: string[] = [];
      for (const note of notes) {
        const wrapped = wrapTextWithAnsi(note, inner - 2);
        wrapped.forEach((line, i) => {
          const text = `${i === 0 ? theme.fg("accent", "·") : " "} ${line}`;
          body.push(`${edge("│")} ${text}${" ".repeat(Math.max(0, inner - visibleWidth(text)))} ${edge("│")}`);
        });
      }
      const hint = " 发第一条消息后收起 · /help 看全部说明 ";
      const bottom = `${edge("╰─")}${theme.fg("dim", hint)}${edge(`${"─".repeat(Math.max(0, inner + 1 - visibleWidth(hint)))}╯`)}`;
      return [top, ...body, bottom].map((line) => truncateToWidth(line, width));
    },
  };
}
