import { describe, expect, it } from "vitest";
import extension from "../../src/adapters/pi/extension.js";
import { breakToolGroup, commandActivity, formatDuration, quietToolRenderer, toolActivity, WorkTimer } from "../../src/tui/quiet-work.js";

const theme = { fg: (_c: string, t: string) => t } as any;
const render = (component: any) => component.render(120).join("\n").trim();

describe("quiet work display", () => {
  it("names what a tool call is doing in a few words", () => {
    expect(toolActivity("read", { path: "analysis/results/task2_fit.log" })).toBe("读 task2_fit.log");
    expect(toolActivity("edit", { path: "analysis/plans/plan.md" })).toBe("改 plan.md");
    expect(commandActivity("python analysis/scripts/02_fit_task2.py")).toBe("拟合模型中（02_fit_task2.py）");
    expect(commandActivity("Rscript anova_rt.R")).toBe("方差分析中（anova_rt.R）");
    expect(commandActivity("uv pip install statsmodels")).toBe("装包中");
    expect(commandActivity("ls -la")).toBe("跑命令中");
    expect(formatDuration(83_000)).toBe("1分23秒");
    expect(formatDuration(4_000)).toBe("4秒");
  });

  it("folds a tool row to one line and shows Pi's own view when expanded", () => {
    const base = { renderCall: () => ({ render: () => ["FULL CALL"] }), renderResult: () => ({ render: () => ["FULL DIFF"] }) } as any;
    const r = quietToolRenderer("edit", () => base)!;
    const folded = { expanded: false, isError: false, durationMs: 2000 };
    expect(render(r.renderCall!({ path: "a/plan.md" }, theme, folded as any))).toBe("· 改 plan.md  2秒");
    expect(render(r.renderResult!({ content: [{ type: "text", text: "diff…" }] } as any, { expanded: false, isPartial: false }, theme, folded as any))).toBe("");
    const failed = { expanded: false, isError: true };
    expect(render(r.renderResult!({ content: [{ type: "text", text: "\nNo such file\nmore" }] } as any, { expanded: false, isPartial: false }, theme, failed as any))).toBe("提醒：No such file");
    expect(render(r.renderResult!({ content: [{ type: "text", text: "方案还没提交：这些研究问题的决定点少于 3 项：RQ1A。" }] } as any, { expanded: false, isPartial: false }, theme, failed as any))).toBe("");
    const open = { expanded: true };
    expect(render(r.renderCall!({}, theme, open as any))).toBe("FULL CALL");
    expect(render(r.renderResult!({ content: [] } as any, { expanded: true, isPartial: false }, theme, open as any))).toBe("FULL DIFF");
    // psyclaw_ask and psyclaw_intent both fold cleanly so internal tool arguments stay hidden.
    const ask = quietToolRenderer("psyclaw_ask", () => base)!;
    expect(ask).not.toBe(base);
    expect(render(ask.renderCall!({ title: "选择结果核查范围" }, theme, { expanded: false, isError: false } as any))).toBe("· 等你作答");
    const intent = quietToolRenderer("psyclaw_intent", () => base)!;
    expect(intent).not.toBe(base);
    expect(render(intent.renderCall!({ action: "restate", items: [] }, theme, { expanded: false, isError: false } as any))).toBe("· 整理研究意图");
    expect(render(intent.renderCall!({ action: "confirm", quote: "对" }, theme, { expanded: false, isError: false } as any))).toBe("· 确认研究意图");
    expect(render(intent.renderResult!({ content: [{ type: "text", text: "研究意图 v1 已记下。Post the message below to the researcher..." }] } as any, { expanded: false, isPartial: false }, theme, { expanded: false, isError: false } as any))).toBe("");
  });

  it("merges look-only calls in a row into one line, keeps writes and errors apart, hides sub-second times (12-02)", () => {
    breakToolGroup();
    let redraws = 0;
    const ctx = (id: string, extra: object = {}) => ({ expanded: false, isError: false, toolCallId: id, invalidate: () => { redraws += 1; }, ...extra }) as any;
    const read = quietToolRenderer("read", () => undefined)!;
    expect(read.renderShell).toBe("self");
    const host = read.renderCall!({ path: "notes/HANDOFF.md" }, theme, ctx("r1"));
    expect(render(host)).toBe("· 读 HANDOFF.md");
    expect(render(read.renderCall!({ path: "x/practice_comparison.md" }, theme, ctx("r2")))).toBe(""); // joins the line above
    read.renderCall!({ path: "x/practice_comparison.md" }, theme, ctx("r3")); // the same file again counts once
    read.renderCall!({ path: "outputs/task2_report.md" }, theme, ctx("r4"));
    expect(render(host)).toBe("· 读了 3 个文件：HANDOFF.md、practice_comparison.md、task2_report.md");
    expect(redraws).toBeGreaterThan(0);
    // A write breaks the run and keeps its own line; under a second, no time is shown.
    const write = quietToolRenderer("write", () => undefined)!;
    expect(render(write.renderCall!({ path: "analysis/scripts/02_model.py" }, theme, ctx("w1", { durationMs: 300 })))).toBe("· 写 02_model.py");
    expect(render(read.renderCall!({ path: "a/data.csv" }, theme, ctx("r5")))).toBe("· 读 data.csv"); // a new run
    // An error stays calm (muted dot, no scary red cross) and keeps its own line.
    expect(render(read.renderCall!({ path: "a/missing.md" }, theme, ctx("r6", { isError: true })))).toBe("· 读 missing.md");
    expect(toolActivity("recall_output", {})).toBe("回看前面输出");
    breakToolGroup();
  });

  it("ticks the working row with the activity and elapsed time, and keeps the last turn's time", () => {
    let now = 0;
    const shown: Array<string | undefined> = [];
    const status: Record<string, string | undefined> = {};
    const timer = new WorkTimer(() => now);
    timer.start({ setWorkingMessage: (m) => shown.push(m), setStatus: (k, t) => { status[k] = t; } });
    expect(timer.message()).toBe("思考中 · 0秒");
    now = 65_000;
    timer.toolStarted("bash", { command: "python 03_plot_task2.py" });
    expect(shown.at(-1)).toBe("画图中（03_plot_task2.py） · 1分05秒");
    timer.toolEnded();
    expect(timer.message()).toBe("整理下一步 · 1分05秒");
    now = 90_000;
    timer.stop(undefined);
    expect(status["psyclaw-work"]).toBe("上一轮用时 1分30秒");
    expect(timer.message()).toBeUndefined();
  });

  it("sends PsyClaw's additions as a hidden message and leaves the researcher's words alone", async () => {
    const handlers = new Map<string, Array<(event: any, ctx: any) => any>>();
    extension({ registerCommand() {}, registerTool() {}, appendEntry() {}, on(n: string, h: any) { handlers.set(n, [...(handlers.get(n) ?? []), h]); } } as any);
    const beforeStart = handlers.get("before_agent_start")!;
    // No note pending: nothing extra.
    for (const handler of beforeStart) {
      const result = await handler({ messageType: "user", prompt: "hi", systemPrompt: "", systemPromptOptions: {} }, { cwd: process.cwd() });
      expect(result?.message).toBeUndefined();
    }
  });
});
