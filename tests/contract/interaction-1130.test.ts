import { describe, expect, it } from "vitest";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import extension from "../../src/adapters/pi/extension.js";
import { bootstrapProject } from "../../src/project/bootstrap.js";
import { createAnalysisPlan, readActiveAnalysisPlan, writeAnalysisPlan } from "../../src/analysis/plan.js";
import { recordAsked, recordSettled } from "../../src/research/decisions.js";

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

  it("does not run a plan until the researcher ticks every point as read", async () => {
    const tools = load();
    const root = await mkdtemp(join(tmpdir(), "psyclaw-read-check-"));
    await bootstrapProject({ root, goal: "read check", paradigm: "survey-observational" });
    const plan = await writeAnalysisPlan(root, { ...createAnalysisPlan({ goal: "read check" }), status: "awaiting-confirm" });
    for (const [n, q] of [[1, "样本"], [2, "主要结果"]] as const) {
      await recordAsked(root, { id: `${plan.id}:D${n}`, question: q, options: [{ id: "a", label: "推荐" }], recommendation: "推荐", planId: plan.id });
      await recordSettled(root, { id: `${plan.id}:D${n}`, by: "researcher", choice: "推荐", quote: "其余按推荐", via: "text", planId: plan.id });
    }
    await writeFile(join(root, ".keep"), "");
    let shown: any;
    const tickOnly = (ids: string[]) => ({ cwd: root, hasUI: true, sessionManager: research,
      ui: { notify() {}, custom: async (factory: any) => { shown = factory({ requestRender() {} }, { fg: (_: string, t: string) => t, bold: (t: string) => t }, { matches: () => false }, () => {}); return { type: "submit", selectedIds: ids }; } } });
    const partly = await tools.get("psyclaw_plan").execute("p1", { action: "answers", quote: "其余按推荐，批准", rest: "recommended", approved: true }, undefined, undefined, tickOnly([`${plan.id}:D1`]));
    expect(partly.content[0].text).toContain("未勾：D2");
    expect(shown).toBeDefined();
    expect((await readActiveAnalysisPlan(root))?.status).not.toBe("running");
    const all = await tools.get("psyclaw_plan").execute("p2", { action: "answers", quote: "批准", rest: "recommended", approved: true }, undefined, undefined, tickOnly([`${plan.id}:D1`, `${plan.id}:D2`]));
    expect(all.content[0].text).toContain("已批准");
    expect((await readActiveAnalysisPlan(root))?.status).toBe("running");
  });
});
