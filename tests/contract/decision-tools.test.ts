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

    const runScript = (id: string, command: string) => handlers.get("tool_call")!({ toolName: "bash", toolCallId: id, input: { command } }, ctx);
    const refused = await runScript("r1", "python3 analysis/scripts/run_all.py");
    expect(refused).toMatchObject({ block: true });
    expect(refused.reason).toContain("还没批准");
    expect(await runScript("r2", "python3 analysis/scripts/explore_data.py")).toBeUndefined();
    expect(await runScript("r2b", "ls analysis")).toBeUndefined();

    const submitted = await tools.get("psyclaw_plan").execute("p1", {
      action: "submit", primaryOutcome: "rt", primaryAnalysis: "Welch t test", missingDataPlan: "listwise", multiplicityPlan: "single test", exclusionCriteria: "none",
    }, undefined, undefined, ctx);
    expect(submitted.content[0].text).toContain("已提交");
    expect((await readActiveAnalysisPlan(root))?.status).toBe("awaiting-confirm");

    await handlers.get("input")!({ text: "可以", source: "interactive" }, ctx);
    expect((await readActiveAnalysisPlan(root))?.status).toBe("running");
    expect(await runScript("r3", "python3 analysis/scripts/run_all.py")).toBeUndefined();
  });

  it("puts the whole plan in one numbered message and settles it from one reply", async () => {
    const { tools, handlers } = load();
    const root = await mkdtemp(join(tmpdir(), "psyclaw-plan-message-"));
    await bootstrapProject({ root, goal: "plan message", paradigm: "survey-observational" });
    await writeAnalysisPlan(root, { ...createAnalysisPlan({ goal: "plan message" }), status: "drafting" });
    const ctx = {
      cwd: root,
      hasUI: true,
      ui: { notify() {}, select: async () => undefined },
      sessionManager: { getBranch: () => [{ type: "custom", customType: "psyclaw-session-mode", data: { mode: "research" } }] },
    };
    const submitted = await tools.get("psyclaw_plan").execute("p1", {
      action: "submit", primaryOutcome: "rt", primaryAnalysis: "Welch t test",
      decisions: [
        { question: "Outliers", options: ["trim 2.5 SD", "keep all"], recommended: 1 },
        { question: "Covariates", options: ["none", "age"], recommended: 2 },
        { question: "Alpha", by: "analyst", reason: "0.05 two-sided" },
      ],
    }, undefined, undefined, ctx);
    const text = submitted.content[0].text;
    expect(text).toContain("Post the message below");
    expect(text).toContain("**D1** Outliers");
    expect(text).toContain("**D3** Alpha");
    const plan = await readActiveAnalysisPlan(root);
    expect((await readDecisions(root)).filter((d) => d.status === "open").map((d) => d.id)).toEqual([`${plan!.id}:D1`, `${plan!.id}:D2`]);

    const reply = await handlers.get("input")!({ text: "D2 选 1，其余按推荐，批准。另外加一个按性别分组的分析", source: "interactive" }, ctx);
    expect(reply.action).toBe("transform");
    expect(reply.text).toContain("psyclaw_plan action=answers");

    const answered = await tools.get("psyclaw_plan").execute("p2", {
      action: "answers", quote: "D2 选 1，其余按推荐，批准。另外加一个按性别分组的分析",
      answers: [{ d: "D2", option: 1 }], rest: "recommended", approved: true, additions: ["by sex"],
    }, undefined, undefined, ctx);
    expect(answered.content[0].text).toContain("已批准");
    const after = await readActiveAnalysisPlan(root);
    expect(after?.status).toBe("running");
    expect(after?.exploratoryAnalyses).toContain("by sex");
    const decisions = await readDecisions(root);
    expect(decisions.find((d) => d.id.endsWith(":D2"))).toMatchObject({ status: "settled", by: "researcher", choice: "none" });
    expect(decisions.find((d) => d.id.endsWith(":D1"))).toMatchObject({ status: "settled", choice: "trim 2.5 SD" });
  });
});
