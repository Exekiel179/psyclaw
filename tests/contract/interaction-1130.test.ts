import { describe, expect, it } from "vitest";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import extension from "../../src/adapters/pi/extension.js";
import { bootstrapProject } from "../../src/project/bootstrap.js";
import { createAnalysisPlan, readActiveAnalysisPlan, writeAnalysisPlan } from "../../src/analysis/plan.js";
import { recordAsked, readDecisions, recordSettled } from "../../src/research/decisions.js";

function load() {
  const tools = new Map<string, any>();
  extension({ registerCommand() {}, registerTool(tool: any) { tools.set(tool.name, tool); }, appendEntry() {}, on() {} } as any);
  return tools;
}
const research = { getBranch: () => [{ type: "custom", customType: "psyclaw-session-mode", data: { mode: "research" } }] };

describe("interaction fixes (11-30)", () => {
  it("psyclaw_open refuses paths outside the project and missing files", async () => {
    const tools = load();
    const root = await mkdtemp(join(tmpdir(), "psyclaw-open-"));
    const outside = await tools.get("psyclaw_open").execute("o1", { path: "../elsewhere.md" }, undefined, undefined, { cwd: root });
    expect(outside.isError).toBe(true);
    expect(outside.content[0].text).toContain("不在项目文件夹里");
    const missing = await tools.get("psyclaw_open").execute("o2", { path: "analysis/results/report.md" }, undefined, undefined, { cwd: root });
    expect(missing.content[0].text).toContain("找不到");
  });

  it("refuses a choice card before the intent is restated: the first questions go in one chat message", async () => {
    const tools = load();
    const root = await mkdtemp(join(tmpdir(), "psyclaw-ask-first-"));
    await bootstrapProject({ root, goal: "ask first", paradigm: "survey-observational" });
    const result = await tools.get("psyclaw_ask").execute("a1", { title: "选择 task2 的分析问题", mode: "choice", options: [{ id: "1", label: "物种差异" }, { id: "2", label: "喙与体重" }] },
      undefined, undefined, { cwd: root, hasUI: true, ui: { notify() {} }, sessionManager: research });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain("one chat message (no card)");
  });

  it("shows every point in the review panel; Esc keeps the plan from running, a change is recorded as the researcher's (12-01)", async () => {
    const tools = load();
    const root = await mkdtemp(join(tmpdir(), "psyclaw-review-"));
    await bootstrapProject({ root, goal: "review", paradigm: "survey-observational" });
    const plan = await writeAnalysisPlan(root, { ...createAnalysisPlan({ goal: "review" }), status: "awaiting-confirm" });
    await recordAsked(root, { id: `${plan.id}:D1`, question: "RQ1 样本", options: [{ id: "1", label: "全部" }, { id: "2", label: "排除" }], recommendation: "全部", planId: plan.id, rq: "RQ1" });
    await recordSettled(root, { id: `${plan.id}:D1`, by: "researcher", choice: "全部", quote: "其余按推荐", via: "text", planId: plan.id, rq: "RQ1" });
    await recordSettled(root, { id: `${plan.id}:D2`, question: "RQ1 反应时汇总", by: "analyst", choice: "每格均值", reason: "便于方差分析", options: [{ id: "1", label: "每格均值" }, { id: "2", label: "每格中位数" }], planId: plan.id, rq: "RQ1" });
    await writeFile(join(root, ".keep"), "");
    let shown: any;
    const panel = (result: any) => ({ cwd: root, hasUI: true, sessionManager: research,
      ui: { notify() {}, custom: async (factory: any) => { shown = factory({ requestRender() {} }, { fg: (_: string, t: string) => t, bold: (t: string) => t }, { matches: () => false }, () => {}); return result; } } });
    const esc = await tools.get("psyclaw_plan").execute("p1", { action: "answers", quote: "其余按推荐，批准", rest: "recommended", approved: true }, undefined, undefined, panel({ type: "cancel" }));
    expect(esc.content[0].text).toContain("没有开始执行");
    const text = shown.render(120).join("\n");
    expect(text).toContain("D2 反应时汇总：每格均值");
    expect(text).toContain("RQ1");
    expect(text).not.toContain("不必全看");
    expect((await readActiveAnalysisPlan(root))?.status).not.toBe("running");
    const changed = await tools.get("psyclaw_plan").execute("p2", { action: "answers", quote: "批准", rest: "recommended", approved: true }, undefined, undefined,
      panel({ type: "submit", agreed: [], changed: [{ id: `${plan.id}:D2`, option: 2, label: "每格中位数" }], seen: 2 }));
    expect(changed.content[0].text).toContain("已批准");
    expect(changed.content[0].text).toContain("每格均值 → 每格中位数");
    expect((await readActiveAnalysisPlan(root))?.status).toBe("running");
    const d2 = (await readDecisions(root)).find((d) => d.id === `${plan.id}:D2`)!;
    expect(d2).toMatchObject({ by: "researcher", choice: "每格中位数", via: "panel" });
  });
});
