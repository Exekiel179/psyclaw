import { describe, expect, it } from "vitest";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import extension from "../../src/adapters/pi/extension.js";
import { bootstrapProject } from "../../src/project/bootstrap.js";
import { createAnalysisPlan, readActiveAnalysisPlan, writeAnalysisPlan } from "../../src/analysis/plan.js";
import { readDecisions } from "../../src/research/decisions.js";
import { existsSync } from "node:fs";

function load() {
  const tools = new Map<string, any>();
  const handlers = new Map<string, (event: any, ctx: any) => Promise<any>>();
  const api = {
    registerCommand() {},
    registerTool(tool: any) { tools.set(tool.name, tool); },
    appendEntry() {},
    on(name: string, handler: (event: any, ctx: any) => Promise<any>) { handlers.set(name, handler); },
  } as any;
  extension(api);
  return { tools, handlers };
}

describe("decision tools", () => {
  it("registers psyclaw_ask and psyclaw_decide in place of the four old tools", () => {
    const { tools } = load();
    expect(tools.has("psyclaw_ask")).toBe(true);
    expect(tools.has("psyclaw_decide")).toBe(true);
    for (const old of ["psyclaw_wake_options", "psyclaw_record_choice", "psyclaw_research_decision", "psyclaw_resolve_research_decision"]) {
      expect(tools.has(old)).toBe(false);
    }
  });

  it("keeps an unanswered question open, settles it from text, and gates plan approval on it", async () => {
    const { tools, handlers } = load();
    const root = await mkdtemp(join(tmpdir(), "psyclaw-decision-tools-"));
    await bootstrapProject({ root, goal: "decision tools", paradigm: "survey-observational" });
    const plan = await writeAnalysisPlan(root, { ...createAnalysisPlan({ goal: "decision tools" }), status: "awaiting-confirm" });
    const notes: string[] = [];
    const ctx = {
      cwd: root,
      hasUI: false,
      ui: { notify(message: string) { notes.push(message); } },
      sessionManager: { getBranch: () => [{ type: "custom", customType: "psyclaw-session-mode", data: { mode: "research" } }] },
    };

    const asked = await tools.get("psyclaw_ask").execute("t1", {
      id: "outliers",
      title: "极端反应时怎么处理",
      mode: "choice",
      options: [{ id: "trim", label: "剔除 2.5 SD 以外" }, { id: "keep", label: "全部保留" }],
      recommendation: "剔除 2.5 SD 以外",
      timeoutMs: 5_000,
    }, undefined, undefined, ctx);
    expect(asked.isError).toBe(true);
    expect(asked.content[0].text).toContain("决定 outliers 仍待定");
    let [decision] = await readDecisions(root);
    expect(decision).toMatchObject({ id: "outliers", status: "open", planId: plan.id, recommendation: "剔除 2.5 SD 以外" });

    const approve = await handlers.get("input")!({ text: "可以", source: "interactive" }, ctx);
    expect(approve.action).toBe("transform");
    expect(approve.text).toContain("outliers");
    expect((await readActiveAnalysisPlan(root))?.status).not.toBe("running");

    const decided = await tools.get("psyclaw_decide").execute("t2", {
      id: "outliers", by: "researcher", choice: "全部保留", quote: "都留着吧",
    }, undefined, undefined, ctx);
    expect(decided.isError).toBeUndefined();
    [decision] = await readDecisions(root);
    expect(decision).toMatchObject({ status: "settled", by: "researcher", choice: "全部保留", via: "text" });
    expect(await readFile(join(root, "notes/decisions.md"), "utf8")).toContain("全部保留");
    expect(await readFile(join(root, `analysis/plans/${plan.id}.md`), "utf8")).toContain("## Decisions");

    const listed = await tools.get("psyclaw_decide").execute("t3", { action: "list" }, undefined, undefined, ctx);
    expect(listed.content[0].text).toContain("outliers");

    const refused = await tools.get("psyclaw_decide").execute("t4", { question: "Alpha", by: "analyst", choice: ".05" }, undefined, undefined, ctx);
    expect(refused.isError).toBe(true);
    expect(refused.content[0].text).toContain("reason");

    await handlers.get("input")!({ text: "可以", source: "interactive" }, ctx);
    expect((await readActiveAnalysisPlan(root))?.status).toBe("running");
  });

  it("builds the workspace when the researcher picks 在这里建立 and continues into the analysis flow", async () => {
    const { handlers } = load();
    const root = await mkdtemp(join(tmpdir(), "psyclaw-build-here-"));
    const ctx = {
      cwd: root,
      hasUI: true,
      ui: { notify() {}, select: async () => "在这里建立（推荐）" },
      sessionManager: { getBranch: () => [{ type: "custom", customType: "psyclaw-session-mode", data: { mode: "research" } }] },
    };
    const result = await handlers.get("input")!({ text: "帮我分析一下 data/survey.csv", source: "interactive" }, ctx);
    expect(existsSync(join(root, "psyclaw.md"))).toBe(true);
    expect(result.action).toBe("transform");
    expect(result.text).not.toMatch(/^\/init/);
    expect(result.text).toContain("/skill:analysis-plan");
  });

  it("opens a plan on takeover, refuses the confirmatory run before approval, and runs after a yes", async () => {
    const { tools, handlers } = load();
    const root = await mkdtemp(join(tmpdir(), "psyclaw-plan-gate-"));
    await bootstrapProject({ root, goal: "plan gate", paradigm: "survey-observational" });
    const ctx = {
      cwd: root,
      hasUI: true,
      ui: { notify() {}, select: async () => undefined },
      sessionManager: { getBranch: () => [{ type: "custom", customType: "psyclaw-session-mode", data: { mode: "research" } }] },
    };
    const takeover = await handlers.get("input")!({ text: "两组有没有差异？分析这份数据", source: "interactive" }, ctx);
    expect(takeover.text).toMatch(/Plan ap_\d+ is open/);
    const plan = await readActiveAnalysisPlan(root);
    expect(plan?.status).toBe("clarifying");

    const early = await handlers.get("input")!({ text: "可以", source: "interactive" }, ctx);
    expect(early.text).toContain("has not been submitted yet");

    const refused = await tools.get("psyclaw_run_analysis").execute("r1", {}, undefined, undefined, ctx);
    expect(refused.isError).toBe(true);
    expect(refused.content[0].text).toContain("还没批准");
    const explore = await tools.get("psyclaw_run_analysis").execute("r2", { entrypoint: "analysis/scripts/explore_data.py" }, undefined, undefined, ctx);
    expect(explore.content[0].text).not.toContain("还没批准");

    const submitted = await tools.get("psyclaw_plan").execute("p1", {
      action: "submit", primaryOutcome: "rt", primaryAnalysis: "Welch t test", missingDataPlan: "listwise", multiplicityPlan: "single test", exclusionCriteria: "none",
    }, undefined, undefined, ctx);
    expect(submitted.content[0].text).toContain("已提交");
    expect((await readActiveAnalysisPlan(root))?.status).toBe("awaiting-confirm");

    await handlers.get("input")!({ text: "可以", source: "interactive" }, ctx);
    expect((await readActiveAnalysisPlan(root))?.status).toBe("running");
    const allowed = await tools.get("psyclaw_run_analysis").execute("r3", {}, undefined, undefined, ctx);
    expect(allowed.content[0].text).not.toContain("还没批准");
  });
});
