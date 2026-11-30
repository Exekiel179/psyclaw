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

/** Tools whose rows carry the researcher's own answers or the plan: never folded. */
const KEEP_FULL = /(^|_)(ask|intent)$/;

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
    case "psyclaw_plan": return "整理分析方案";
    case "psyclaw_decide": return "记录决定";
    case "psyclaw_skill": return "查方法说明";
    case "psyclaw_spec": return "整理估计量";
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
 * Tool renderer resolver: folded (default) → one dim line per call and nothing for a successful result;
 * an error keeps its first line. Expanded (ctrl+o) → Pi's own renderers, unchanged.
 */
export function quietToolRenderer(toolName: string, next: () => Renderers | undefined): Renderers | undefined {
  const base = next();
  if (KEEP_FULL.test(toolName)) return base;
  return {
    ...(base?.renderShell === undefined ? {} : { renderShell: base.renderShell }),
    renderCall(args: any, theme: Theme, context: any) {
      if (context?.expanded && base?.renderCall) return base.renderCall(args, theme, context);
      if (context?.expanded) return new Text(theme.fg("toolTitle", toolName), 0, 0);
      const took = typeof context?.durationMs === "number" ? `  ${formatDuration(context.durationMs)}` : "";
      const mark = context?.isError ? theme.fg("error", "✗") : theme.fg("dim", "·");
      return new Text(`${mark} ${theme.fg("dim", `${toolActivity(toolName, args)}${took}`)}`, 0, 0);
    },
    renderResult(result: any, options: any, theme: Theme, context: any) {
      if (options?.expanded) {
        if (base?.renderResult) return base.renderResult(result, options, theme, context);
        const content = Array.isArray(result?.content) ? result.content : [];
        return new Text(content.map((part: any) => (typeof part?.text === "string" ? part.text : "")).join("\n"), 0, 0);
      }
      if (context?.isError) return new Text(theme.fg("error", `  ${firstLine(result)}`), 0, 0);
      return new Container();
    },
  };
}

/** Phrases for the stretches with no tool running (the model is thinking or writing). */
const IDLE_PHRASES = ["琢磨中", "理一理思路", "翻翻笔记", "斟酌措辞", "想一想下一步"];

type WorkUi = { setWorkingMessage?: (message?: string) => void; setStatus?: (key: string, text: string | undefined) => void };

/** The working row: "<activity> · <elapsed>", ticking each second; the last turn's time stays in the footer. */
export class WorkTimer {
  private startedAt: number | undefined;
  private activity: string | undefined;
  private timer: ReturnType<typeof setInterval> | undefined;
  private ui: WorkUi | undefined;
  private idle = 0;

  constructor(private readonly now: () => number = Date.now) {}

  start(ui: WorkUi | undefined): void {
    this.stop(undefined);
    this.ui = ui;
    this.startedAt = this.now();
    this.activity = undefined;
    this.idle = 0;
    this.ui?.setStatus?.("psyclaw-work", undefined);
    this.render();
    this.timer = setInterval(() => this.render(), 1000);
    (this.timer as { unref?: () => void }).unref?.();
  }

  toolStarted(toolName: string, args: unknown): void {
    if (this.startedAt === undefined) return;
    this.activity = toolActivity(toolName, args);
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
    const phrase = this.activity ?? IDLE_PHRASES[this.idle % IDLE_PHRASES.length];
    return `${phrase} · ${formatDuration(this.now() - this.startedAt)}`;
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
