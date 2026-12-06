import { describe, expect, it } from "vitest";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import extension from "../../src/adapters/pi/extension.js";
import { bootstrapProject } from "../../src/project/bootstrap.js";
import { createAnalysisPlan, readActiveAnalysisPlan, writeAnalysisPlan } from "../../src/analysis/plan.js";
import { readDecisions } from "../../src/research/decisions.js";

function load() {
  const tools = new Map<string, any>();
  const handlers = new Map<string, (event: any, ctx: any) => Promise<any>>();
  extension({
    registerCommand() {}, appendEntry() {},
    registerTool(tool: any) { tools.set(tool.name, tool); },
    on(name: string, handler: (event: any, ctx: any) => Promise<any>) { handlers.set(name, handler); },
  } as any);
  return { tools, handlers };
}

async function planReady(cards: unknown[], titles: string[]) {
  const { tools, handlers } = load();
  const root = await mkdtemp(join(tmpdir(), "psyclaw-ask-pacer-"));
  await bootstrapProject({ root, goal: "pacer", paradigm: "survey-observational" });
  await writeAnalysisPlan(root, { ...createAnalysisPlan({ goal: "pacer" }), status: "drafting" });
  const ctx = {
    cwd: root,
    hasUI: true,
    ui: {
      notify() {},
      select: async () => undefined,
      input: async () => "",
      // Each card or panel takes the next scripted result; the title shows what was on screen.
      custom: async (factory: any) => {
        const component = factory({ requestRender() {} }, { fg: (_c: string, s: string) => s, bold: (s: string) => s }, { matches: () => false }, () => {});
        titles.push(String(component.render?.(120)?.[0] ?? ""));
        return cards.shift();
      },
    },
    sessionManager: { getBranch: () => [{ type: "custom", customType: "psyclaw-session-mode", data: { mode: "research" } }] },
  };
  await handlers.get("input")!({ text: "请分析这份反应时数据，比较干预组和对照组。", source: "interactive" }, ctx);
  await handlers.get("input")!({ text: "我想知道干预组的反应时是不是更快，主要看平均反应时，我原本打算用 t 检验。", source: "interactive" }, ctx);
  await tools.get("psyclaw_intent").execute("i1", {
    action: "restate", flow: "theory",
    items: [
      { field: "question", label: "RQ1", text: "Is reaction time faster in the intervention group?", quote: "干预组的反应时是不是更快" },
      { field: "outcome", text: "mean reaction time", quote: "主要看平均反应时" },
      { field: "approach", text: "t test", quote: "我原本打算用 t 检验" },
    ],
  }, undefined, undefined, ctx);
  await handlers.get("input")!({ text: "对，就是这样", source: "interactive" }, ctx);
  await tools.get("psyclaw_intent").execute("i2", { action: "confirm", quote: "对，就是这样" }, undefined, undefined, ctx);
  const submit = () => tools.get("psyclaw_plan").execute("p1", {
    action: "submit", primaryOutcome: "rt", primaryAnalysis: "Welch t test",
    decisions: [
      { rq: "RQ1", question: "Outliers", options: ["trim 2.5 SD", "keep all"], recommended: 1 },
      { rq: "RQ1", question: "Covariates", options: ["none", "age"], recommended: 2 },
      { rq: "RQ1", question: "Transform", options: ["raw RT", "log RT"], recommended: 1 },
      { question: "Alpha", by: "analyst", reason: "0.05 two-sided" },
    ],
  }, undefined, undefined, ctx);
  return { root, submit };
}

describe("question rounds after plan submit", () => {
  it("asks open points one at a time, records them, and starts through the review panel", async () => {
    const titles: string[] = [];
    const cards = [
      { type: "submit", selectedIds: ["2"] },          // D1: keep all (not the recommendation)
      { type: "submit", selectedIds: ["__rest"] },     // D2 and the rest: as recommended
      { type: "submit", selectedIds: ["start"] },      // start the analysis
      { type: "submit", agreed: [], changed: [], seen: 0 }, // review panel
    ];
    const { root, submit } = await planReady(cards, titles);
    const out = await submit();
    const text = out.content[0].text as string;
    expect(titles[0]).toContain("RQ1 · 第 1/3 题");
    expect(titles[1]).toContain("RQ1 · 第 2/3 题");
    expect(text).toContain("answered 3 open point(s)");
    expect(text).toContain("keep all [chosen by the researcher]");
    expect(text).toContain("accepted all remaining recommendations");
    expect(text).toContain("状态改为 running");
    expect(text).not.toContain("Post the message below");
    expect((await readActiveAnalysisPlan(root))?.status).toBe("running");
    const d = await readDecisions(root);
    expect(d.find((x) => x.id.endsWith(":D1"))).toMatchObject({ status: "settled", by: "researcher", choice: "keep all", via: "terminal" });
    expect(d.filter((x) => x.status === "open")).toHaveLength(0);
  });

  it("Esc stops the rounds: answered points stay recorded, the rest stay open, the plan message goes out", async () => {
    const titles: string[] = [];
    const { root, submit } = await planReady([{ type: "submit", selectedIds: ["1"] }, { type: "cancel" }], titles);
    const text = (await submit()).content[0].text as string;
    expect(text).toContain("answered 1 open point(s)");
    expect(text).toContain("still open");
    expect(text).toContain("Post the message below");
    const d = await readDecisions(root);
    expect(d.filter((x) => x.status === "open")).toHaveLength(2);
    expect((await readActiveAnalysisPlan(root))?.status).not.toBe("running");
  });

  it("with 决定核对 on, the first submit goes back once for the fixed procedure questions", async () => {
    const before = process.env.PSYCLAW_FORKCHECK;
    process.env.PSYCLAW_FORKCHECK = "on";
    try {
      const titles: string[] = [];
      const cards = [
        { type: "submit", selectedIds: ["__rest"] },
        { type: "submit", selectedIds: ["start"] },
        { type: "submit", agreed: [], changed: [], seen: 0 },
      ];
      const { submit } = await planReady(cards, titles);
      const first = (await submit()).content[0].text as string;
      expect(first).toContain("方案还没提交");
      expect(first).toContain("〔固定流程:questionnaire.attention〕");
      expect(first).toContain("〔固定流程:behavioural_task.rt_bounds〕");
      const second = (await submit()).content[0].text as string;
      expect(second).not.toContain("fixed procedure questions");
    } finally {
      if (before === undefined) delete process.env.PSYCLAW_FORKCHECK; else process.env.PSYCLAW_FORKCHECK = before;
    }
  });
});
