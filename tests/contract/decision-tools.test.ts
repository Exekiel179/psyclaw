import { fakeJudge } from "../helpers.js";
import { describe, expect, it } from "vitest";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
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
    const ctx = { ...fakeJudge(),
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
    expect(approve.action).toBe("continue");
    expect(approve.hidden).toContain("outliers");
    expect((await readActiveAnalysisPlan(root))?.status).not.toBe("running");

    const decided = await tools.get("psyclaw_decide").execute("t2", {
      id: "outliers", by: "researcher", choice: "全部保留", quote: "都留着吧",
    }, undefined, undefined, ctx);
    expect(decided.isError).toBeUndefined();
    [decision] = await readDecisions(root);
    expect(decision).toMatchObject({ status: "settled", by: "researcher", choice: "全部保留", via: "text" });
    expect(await readFile(join(root, "notes/decisions.md"), "utf8")).toContain("全部保留");
    expect(await readFile(join(root, `.psyclaw/analysis-plans/${plan.id}.md`), "utf8")).toContain("## Decisions");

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
    const ctx = { ...fakeJudge(),
      cwd: root,
      hasUI: true,
      ui: { notify() {}, select: async () => "在这里建立（推荐）" },
      sessionManager: { getBranch: () => [{ type: "custom", customType: "psyclaw-session-mode", data: { mode: "research" } }] },
    };
    const result = await handlers.get("input")!({ text: "帮我分析一下 data/survey.csv，看两组是否有差异", source: "interactive" }, ctx);
    expect(existsSync(join(root, ".psyclaw", "project.json"))).toBe(true);
    expect(result.action).toBe("continue");
    expect(result.hidden).not.toMatch(/^\/init/);
    expect(result.hidden).toMatch(/<skill(-index)? name="analysis-plan"/);
  });

  it("opens a plan on takeover, refuses the confirmatory run before approval, and runs after a yes", async () => {
    const { tools, handlers } = load();
    const root = await mkdtemp(join(tmpdir(), "psyclaw-plan-gate-"));
    await bootstrapProject({ root, goal: "plan gate", paradigm: "survey-observational" });
    const ctx = { ...fakeJudge(),
      cwd: root,
      hasUI: true,
      ui: { notify() {}, select: async () => undefined },
      sessionManager: { getBranch: () => [{ type: "custom", customType: "psyclaw-session-mode", data: { mode: "research" } }] },
    };
    const takeover = await handlers.get("input")!({ text: "两组有没有差异？分析这份数据", source: "interactive" }, ctx);
    expect(takeover.hidden).toMatch(/Plan ap_\d+ is open/);
    const plan = await readActiveAnalysisPlan(root);
    expect(plan?.status).toBe("clarifying");

    const early = await handlers.get("input")!({ text: "可以", source: "interactive" }, ctx);
    expect(early.hidden).toContain("has not been submitted yet");

    const runScript = (id: string, command: string) => handlers.get("tool_call")!({ toolName: "bash", toolCallId: id, input: { command } }, ctx);
    const refused = await runScript("r1", "python3 analysis/scripts/run_all.py");
    expect(refused).toMatchObject({ block: true });
    expect(refused.reason).toContain("还没批准");
    expect(await runScript("r2", "python3 analysis/scripts/explore_data.py")).toBeUndefined();
    expect(await runScript("r2b", "ls analysis")).toBeUndefined();

    // The plan is built on the researcher's confirmed intent.
    await handlers.get("input")!({ text: "我想比较两组的平均分", source: "interactive" }, ctx);
    await tools.get("psyclaw_intent").execute("i1", { action: "restate", items: [{ field: "question", text: "Do the two groups differ?", quote: "我想比较两组的平均分" }] }, undefined, undefined, ctx);
    await handlers.get("input")!({ text: "对", source: "interactive" }, ctx);
    await tools.get("psyclaw_intent").execute("i2", { action: "confirm", quote: "对" }, undefined, undefined, ctx);

    const submitted = await tools.get("psyclaw_plan").execute("p1", {
      action: "submit", primaryOutcome: "rt", primaryAnalysis: "Welch t test",
      missingDataPlan: "listwise", multiplicityPlan: "single test", exclusionCriteria: "none",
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
    // The plan waits for the researcher's confirmed intent.
    const early = await tools.get("psyclaw_plan").execute("p0", { action: "submit", primaryAnalysis: "Welch t test", decisions: [] }, undefined, undefined, ctx);
    expect(early.isError).toBe(true);
    expect(early.content[0].text).toContain("研究者还没确认研究意图");
    await handlers.get("input")!({ text: "请分析这份反应时数据，比较干预组和对照组。", source: "interactive" }, ctx);
    // Only the brief so far: ask openly before restating.
    const tooEarly = await tools.get("psyclaw_intent").execute("i-1", { action: "restate", items: [{ field: "question", text: "x", quote: "比较干预组和对照组" }] }, undefined, undefined, ctx);
    expect(tooEarly.content[0].text).toContain("First ask them openly");
    // No decision card before the plan either (here: before the intent is even restated, allowed; see below).
    await handlers.get("input")!({ text: "我想知道干预组的反应时是不是更快，主要看平均反应时，我原本打算用 t 检验。", source: "interactive" }, ctx);
    const restated = await tools.get("psyclaw_intent").execute("i1", {
      action: "restate", flow: "theory",
      items: [
        { field: "question", label: "RQ1", text: "Is reaction time faster in the intervention group?", quote: "干预组的反应时是不是更快" },
        { field: "outcome", text: "mean reaction time", quote: "主要看平均反应时" },
        { field: "approach", text: "t test", quote: "我原本打算用 t 检验" },
        { field: "data", text: "one trial per participant" },
      ],
    }, undefined, undefined, ctx);
    expect(restated.content[0].text).toContain("## 我理解的研究意图");
    expect(restated.content[0].text).toContain("（你说：「主要看平均反应时」）");
    expect(restated.content[0].text).toMatch(/这些是我推断的[\s\S]*one trial per participant/);
    const badQuote = await tools.get("psyclaw_intent").execute("i0", { action: "restate", items: [{ field: "question", text: "x", quote: "从来没说过的一句很长的话" }] }, undefined, undefined, ctx);
    expect(badQuote.isError).toBe(true);
    const cardWhileWaiting = await tools.get("psyclaw_ask").execute("a1", { title: "Outliers", mode: "choice", options: [{ id: "a", label: "trim" }, { id: "b", label: "keep" }] }, undefined, undefined, ctx);
    expect(cardWhileWaiting.content[0].text).toContain("waiting for the researcher's reply");
    const yes = await handlers.get("input")!({ text: "对，就是这样", source: "interactive" }, ctx);
    expect(yes.action).toBe("continue");
    expect(yes.hidden).toContain("psyclaw_intent action=confirm");
    const confirmed = await tools.get("psyclaw_intent").execute("i2", { action: "confirm", quote: "对，就是这样" }, undefined, undefined, ctx);
    expect(confirmed.content[0].text).toContain("已由研究者确认");
    expect(existsSync(join(root, ".psyclaw", "intent.jsonl"))).toBe(true);
    const cardBeforePlan = await tools.get("psyclaw_ask").execute("a2", { title: "Outliers", mode: "choice", options: [{ id: "a", label: "trim" }, { id: "b", label: "keep" }] }, undefined, undefined, ctx);
    expect(cardBeforePlan.content[0].text).toContain("put this decision into the plan");
    // A brief quote must be in the materials or the messages.
    const badBrief = await tools.get("psyclaw_plan").execute("p0b", { action: "submit", primaryAnalysis: "t", decisions: [{ question: "Design", by: "brief", quote: "a sentence nobody ever wrote here" }] }, undefined, undefined, ctx);
    expect(badBrief.content[0].text).toContain("not found word for word in the materials or the messages");

    const submitted = await tools.get("psyclaw_plan").execute("p1", {
      action: "submit", primaryOutcome: "rt", primaryAnalysis: "Welch t test",
      agentAdditions: [{ analysis: "Median RT as a robustness check", reason: "RT is skewed" }],
      decisions: [
        { question: "Outliers", options: ["trim 2.5 SD", "keep all"], recommended: 1 },
        { question: "Covariates", options: ["none", "age"], recommended: 2 },
        { question: "Alpha", by: "analyst", reason: "0.05 two-sided" },
        { question: "Groups compared", by: "brief", quote: "比较干预组和对照组" },
      ],
    }, undefined, undefined, ctx);
    const text = submitted.content[0].text;
    expect(text).toContain("Post the message below");
    expect(text).toContain("**D1** Outliers");
    expect(text).toContain("按惯例定下的 1 条：D3");
    const plan = await readActiveAnalysisPlan(root);
    expect((await readDecisions(root)).filter((d) => d.status === "open").map((d) => d.id)).toEqual([`${plan!.id}:D1`, `${plan!.id}:D2`]);

    const reply = await handlers.get("input")!({ text: "D2 选 1，其余按推荐，批准。另外加一个按性别分组的分析", source: "interactive" }, ctx);
    expect(reply.action).toBe("continue");
    expect(reply.hidden).toContain("psyclaw_plan action=answers");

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
    expect(decisions.find((d) => d.id.endsWith(":A1"))).toMatchObject({ status: "settled", by: "researcher", choice: "by sex" });
    expect(decisions.find((d) => d.id.endsWith(":X1"))).toMatchObject({ status: "settled", by: "added", choice: "Median RT as a robustness check" });

    // While executing: a later addition and a change to what the researcher settled.
    const added = await tools.get("psyclaw_decide").execute("x1", { action: "add", question: "Equivalence test", reason: "a null result needs it" }, undefined, undefined, ctx);
    expect(added.content[0].text).toContain("我补的");
    const changed = await tools.get("psyclaw_decide").execute("x2", { action: "change", id: `${plan!.id}:D1`, choice: "keep all", reason: "only 3 trials beyond 2.5 SD" }, undefined, undefined, ctx);
    expect(changed.content[0].text).toContain("trim 2.5 SD → keep all");
    const refusedChange = await tools.get("psyclaw_decide").execute("x3", { action: "change", id: `${plan!.id}:D3`, choice: "0.01", reason: "x" }, undefined, undefined, ctx);
    expect(refusedChange.isError).toBe(true);

    // 做法对照: one check per item the researcher asked for.
    const incomplete = await tools.get("psyclaw_plan").execute("c1", { action: "compare", checks: [] }, undefined, undefined, ctx);
    expect(incomplete.isError).toBe(true);
    expect(incomplete.content[0].text).toContain("No check yet for");
    const { mkdir, writeFile } = await import("node:fs/promises");
    await mkdir(join(root, "analysis", "scripts"), { recursive: true });
    await writeFile(join(root, "analysis", "scripts", "01_t.R"), "fit <- t.test(rt ~ group, data = d)  # covariates: none\n");
    const missingFile = await tools.get("psyclaw_plan").execute("c2", { action: "compare", checks: [
      { d: "D2", status: "done", where: "analysis/scripts/nope.R (main model)", evidence: "covariates: none" },
      { d: "A1", status: "done", where: "analysis/scripts/01_t.R" },
      { d: "I1 RQ1", status: "done", where: "analysis/scripts/01_t.R", evidence: "lm(rt ~ group + age)" },
    ] }, undefined, undefined, ctx);
    const why = missingFile.content[0].text;
    expect(why).toContain("analysis/scripts/nope.R is not a file");
    expect(why).toContain("A1: done needs evidence");
    expect(why).toContain("not found word for word in analysis/scripts/01_t.R");
    expect(why).not.toContain("I1 RQ1: not something");
    const compared = await tools.get("psyclaw_plan").execute("c3", { action: "compare", checks: [
      { d: "D2", status: "done", where: "analysis/scripts/01_t.R", evidence: "covariates: none" },
      { d: "A1", status: "not-done", note: "sex was not recorded" },
      { d: "i1 rq1", status: "done", where: "analysis/scripts/01_t.R", evidence: "t.test(rt ~ group, data = d)" },
      { d: "D4", status: "done", where: "analysis/scripts/01_t.R", evidence: "rt ~ group" },
    ] }, undefined, undefined, ctx);
    const practice = compared.content[0].text;
    expect(practice).toContain("## 做法对照（逐项记录）");
    expect(practice).toContain("研究者确定的 4 项中，照做 3 项，未做 1 项；分析者补充 2 项分析，改动 1 项研究者确定的做法，按惯例确定 1 项。");
    expect(practice).toMatch(/### ● 研究者确定的做法（4 项）[\s\S]*\| D2 \| — \| Covariates \| none \| 照做 \| `analysis\/scripts\/01_t.R` \|/);
    expect(practice).toMatch(/\| D4 \| — \| Groups compared \| 比较干预组和对照组（材料写明） \| 照做 \|/);
    expect(practice).toMatch(/\| A1 \| — \| 研究者要补的分析 \| by sex \| 未做：sex was not recorded \|/);
    expect(practice).toMatch(/\| I1 \| RQ1 \| 研究问题 \| Is reaction time faster/);
    expect(practice).not.toContain("covariates: none`"); // code excerpts stay out of the appendix
    // for the report's 附录A: what the summary must cover, and the short tables to paste
    expect(practice).toContain("name every id in brackets: D2、D4、A1、I1、D1、D3");
    expect(practice).toContain("Section 1 of the report lists each research-question label with one full sentence: RQ1;");
    expect(practice).toMatch(/#### ○ 分析中改动的做法（1 项，待研究者确认）/);
    expect(practice).toMatch(/### ○ 分析者补充的分析（2 项）[\s\S]*Median RT as a robustness check[\s\S]*Equivalence test/);
    expect(practice).toMatch(/### ○ 分析中改动的做法（1 项，待研究者确认）[\s\S]*\| D1 \| Outliers \| trim 2.5 SD \| keep all \| only 3 trials beyond 2.5 SD \|/);
    expect(practice).toMatch(/### ◐ 按惯例确定的做法（1 项，研究者未逐项审阅）[\s\S]*\| D3 \| Alpha \|/);
    const record = await readFile(join(root, "notes", "practice_comparison.md"), "utf8");
    expect(record.startsWith("## 做法对照（逐项记录）")).toBe(true);
    expect(practice).toContain(record); // the full record, then the instructions for 附录A
  });
  it("judges a settled choice once, with the intent and materials, and escalates only on yes (11-30)", async () => {
    const { tools } = load();
    const root = await mkdtemp(join(tmpdir(), "psyclaw-ask-researcher-"));
    await bootstrapProject({ root, goal: "ask researcher", paradigm: "survey-observational" });
    await writeFile(join(root, "BRIEF.md"), "Preregistered: two-sided alpha .05.\n", "utf8");
    const prompts: string[] = [];
    const ctx = {
      model: { id: "fake" },
      modelRegistry: {
        async complete(_m: unknown, context: { systemPrompt: string; messages: Array<{ content: string }> }) {
          const user = context.messages[0]!.content;
          prompts.push(user);
          // Says yes to the missing-data choice only.
          const n = user.split("\n").filter((l) => /^\d+\. /.test(l));
          return { content: [{ type: "text", text: JSON.stringify({ answers: n.map((l, i) => ({ n: i + 1, answer: /Missing/.test(l) ? "yes" : "no" })) }) }] };
        },
      },
      cwd: root, hasUI: false, ui: { notify() {} },
      sessionManager: { getBranch: () => [{ type: "custom", customType: "psyclaw-session-mode", data: { mode: "research" } }] },
    };
    const decide = (question: string, choice: string) => tools.get("psyclaw_decide").execute("t", { question, by: "analyst", choice, reason: "convention" }, undefined, undefined, ctx);
    const missing = await decide("Missing data handling", "Listwise deletion");
    expect(missing.content[0].text).toContain("请用 psyclaw_ask 问研究者");
    expect(prompts[0]).toContain("Preregistered: two-sided alpha .05."); // the materials go with the question
    const seed = await decide("Random seed", "2026");
    expect(seed.content[0].text).not.toContain("psyclaw_ask");
    await decide("Missing data handling", "Listwise deletion"); // same choice again: answered from the first call
    expect(prompts).toHaveLength(2);
    const log = (await readFile(join(root, ".psyclaw", "judge.jsonl"), "utf8")).trim().split("\n").map((l) => JSON.parse(l));
    expect(log.filter((x) => x.purpose === "ask-researcher")).toHaveLength(2);
  });
  it("sends the plan back once with consequential choices it leaves out (11-30)", async () => {
    const { tools } = load();
    const root = await mkdtemp(join(tmpdir(), "psyclaw-plan-missing-"));
    await bootstrapProject({ root, goal: "plan missing", paradigm: "survey-observational" });
    await writeAnalysisPlan(root, { ...createAnalysisPlan({ goal: "plan missing" }), status: "drafting" });
    const systems: string[] = [];
    const ctx = {
      model: { id: "fake" },
      modelRegistry: {
        async complete(_m: unknown, context: { systemPrompt: string }) {
          systems.push(context.systemPrompt);
          const review = /whole plan/.test(context.systemPrompt);
          return { content: [{ type: "text", text: JSON.stringify({ answers: [{ n: 1, answer: "no" }], ...(review ? { missing: [{ rq: "RQ1", choice: "How the 7-point labels are turned into numbers" }] } : {}) }) }] };
        },
      },
      cwd: root, hasUI: false, ui: { notify() {} },
      sessionManager: { getBranch: () => [{ type: "custom", customType: "psyclaw-session-mode", data: { mode: "research" } }] },
    };
    const plan = { action: "submit", primaryOutcome: "score", primaryAnalysis: "one-sample test", decisions: [
      { rq: "RQ1", question: "Test", by: "analyst", reason: "convention" },
    ] };
    const first = await tools.get("psyclaw_plan").execute("p1", plan, undefined, undefined, ctx);
    expect(first.isError).toBe(true);
    expect(first.content[0].text).toContain("RQ1: How the 7-point labels are turned into numbers");
    const again = await tools.get("psyclaw_plan").execute("p2", { ...plan, decisions: [...plan.decisions,
      { rq: "RQ1", question: "Scoring of the 7-point labels", options: ["1 to 7", "-3 to +3"], recommended: 2 }] }, undefined, undefined, ctx);
    expect(again.content[0].text).toContain("Post the message below");
    expect(systems.filter((x) => /whole plan/.test(x))).toHaveLength(1); // reviewed once
    const log = (await readFile(join(root, ".psyclaw", "judge.jsonl"), "utf8")).trim().split("\n").map((l) => JSON.parse(l));
    expect(log.find((x) => x.purpose === "plan-review")?.missing).toEqual(["RQ1: How the 7-point labels are turned into numbers"]);
  });
  it("lists every registered psyclaw_ tool in the agent's --tools allowlist (11-30: psyclaw_check was missing)", async () => {
    const { FULL_AGENT_TOOLS } = await import("../../src/chat.js");
    const { tools } = load();
    const allowed = FULL_AGENT_TOOLS.split(",");
    // Pi only exposes tools named in --tools: a registered tool missing there can never be called.
    // psyclaw_create has never been exposed (since 0.28.0); whether the model may create skills, rules, hooks
    // and subagents on request is a product decision still open (11-30).
    const notExposed = ["psyclaw_create"];
    expect([...tools.keys()].filter((name) => name.startsWith("psyclaw_") && !allowed.includes(name) && !notExposed.includes(name))).toEqual([]);
  });
});
