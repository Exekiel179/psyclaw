import { describe, expect, it } from "vitest";
import { createServer } from "node:http";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DecisionModel, gateFor } from "../../src/router/decision-model.js";
import { mentionsLoadedSkill } from "../../src/analysis/method-rules.js";
import { resolveStatsIntent } from "../../src/analysis/stats-router.js";
import { bootstrapProject } from "../../src/project/bootstrap.js";
import { createAnalysisPlan, readActiveAnalysisPlan, writeAnalysisPlan } from "../../src/analysis/plan.js";

describe("decision model client", () => {
  it("is off unless the URL is loopback, and returns null on failure", async () => {
    expect(new DecisionModel(undefined).enabled).toBe(false);
    expect(new DecisionModel("http://example.com:8090").enabled).toBe(false);
    const failing = new DecisionModel("http://127.0.0.1:8090", async () => { throw new Error("down"); });
    expect(failing.enabled).toBe(true);
    expect(await failing.ask("route", {}, {})).toBeNull();
    expect(failing.log.at(-1)?.error).toBe("down");
    // after a failure it rests instead of retrying on every message
    expect(await failing.ask("route", {}, {})).toBeNull();
    expect(failing.log).toHaveLength(1);
    expect(new DecisionModel("off").enabled).toBe(false);
    expect(new DecisionModel("").enabled).toBe(true); // empty: the default local server
  });

  it("reports what each wording said, and why it gave no answer", async () => {
    const q = { question: "?", criteria: { yes: "y", no: "n" } };
    const seen: number[] = [];
    const answering = new DecisionModel("http://127.0.0.1:8090", async (_url, _body, timeoutMs) => {
      seen.push(timeoutMs);
      return { answers: { a: { type: "choice", choice: "yes", confidence: 0.9 }, b: { type: "noul", noul: 0.3 } } };
    });
    const check = await answering.check("route", {}, q, q);
    expect(check.status).toBe("answered");
    expect(check.value).toBeUndefined(); // the wordings disagree
    expect(check.a).toEqual({ value: "yes", confidence: 0.9 });
    expect(check.b).toEqual({ value: false, p_yes: 0.3, confidence: 0.4 });
    expect((await answering.warm(15_000)).ok).toBe(true);
    expect(seen).toEqual([2_000, 15_000]); // the warm-up waits longer than a real judgment
    const failing = new DecisionModel("http://127.0.0.1:8090", async () => { throw new Error("timeout"); });
    expect(await failing.check("route", {}, q, q)).toMatchObject({ status: "failed", error: "timeout" });
    expect((await failing.check("route", {}, q, q)).status).toBe("resting");
    expect((await new DecisionModel("off").check("route", {}, q, q)).status).toBe("off");
  });

  it("counts a two-wording answer only when both agree above the gate", () => {
    const c = (choice: string, confidence: number) => ({ type: "choice" as const, choice, confidence });
    expect(DecisionModel.agreed(c("approve", 0.9), c("approve", 0.6))).toBe("approve");
    expect(DecisionModel.agreed(c("approve", 0.9), c("other", 0.9))).toBeUndefined();
    expect(DecisionModel.agreed(c("approve", 0.5), c("approve", 0.5))).toBeUndefined();
    const y = (noul: number) => ({ type: "noul" as const, noul });
    expect(DecisionModel.agreed(y(0.9), y(0.8))).toBe(true);
    expect(DecisionModel.agreed(y(0.1), y(0.2))).toBe(false);
    expect(DecisionModel.agreed(y(0.7), y(0.6))).toBeUndefined(); // agree, but mean confidence 0.3
    expect(DecisionModel.agreed(y(0.9), undefined)).toBeUndefined();
  });

  it("gates by judgment and answer: a costly answer keeps 0.5, a cheap one passes at 0.4 (12-01)", async () => {
    expect(gateFor("plan-approval", "approve")).toBe(0.5);
    expect(gateFor("plan-approval", "revise")).toBe(0.4);
    expect(gateFor("plan-approval", "other")).toBe(0.4);
    expect(gateFor("has-question", true)).toBe(0.4);
    expect(gateFor("has-question", false)).toBe(0.5);
    expect(gateFor("route", "analysis")).toBe(0.5);
    const q = { type: "choice" as const, instructions: "?", criteria: { approve: "a", revise: "r", other: "o" } };
    const both = (choice: string, ca: number, cb: number) => new DecisionModel("http://127.0.0.1:8090", async () => ({
      answers: { a: { type: "choice", choice, confidence: ca }, b: { type: "choice", choice, confidence: cb } },
    }));
    // run psyclaw_77_coop_t50: a reply asking for changes, both wordings "approve" at mean 0.47 -> large model decides
    expect((await both("approve", 0.644, 0.288).check("plan-approval", {}, q, q)).value).toBeUndefined();
    expect((await both("revise", 0.5, 0.36).check("plan-approval", {}, q, q)).value).toBe("revise");
    expect((await both("revise", 0.4, 0.38).check("plan-approval", {}, q, q)).value).toBeUndefined();
    expect((await both("approve", 0.6, 0.5).check("plan-approval", {}, q, q)).value).toBe("approve");
    // other judgments keep 0.5 for every answer; an explicit min still overrides
    expect((await both("analysis", 0.5, 0.36).check("route", {}, q, q)).value).toBeUndefined();
    expect((await both("approve", 0.5, 0.36).check("plan-approval", {}, q, q, 0.3)).value).toBe("approve");
    // route: concept / named_skill / other are all non-routed; agreeing it is neither analysis nor writing avoids a 2s LLM fallback
    const pair = (ca: string, pa: number, cb: string, pb: number) => new DecisionModel("http://127.0.0.1:8090", async () => ({
      answers: { a: { type: "choice", choice: ca, confidence: pa }, b: { type: "choice", choice: cb, confidence: pb } },
    }));
    expect((await pair("concept", 0.458, "other", 0.859).check("route", {}, q, q)).value).toBe("other");
    expect((await pair("concept", 0.303, "other", 0.524).check("route", {}, q, q)).value).toBe("other");
    expect((await pair("analysis", 0.7, "other", 0.7).check("route", {}, q, q)).value).toBeUndefined();
    const yn = (pa: number, pb: number) => new DecisionModel("http://127.0.0.1:8090", async () => ({
      answers: { a: { type: "noul", noul: pa }, b: { type: "noul", noul: pb } },
    }));
    const hq = { type: "noul" as const, instructions: "?" };
    expect((await yn(0.72, 0.73).check("has-question", {}, hq, hq)).value).toBe(true); // mean 0.45 > 0.4
    expect((await yn(0.28, 0.27).check("has-question", {}, hq, hq)).value).toBeUndefined(); // "no" needs > 0.5
  });

  it("applies the confidence gates", () => {
    expect(DecisionModel.confident({ type: "choice", choice: "analysis", confidence: 0.95 })).toBe("analysis");
    expect(DecisionModel.confident({ type: "choice", choice: "analysis", confidence: 0.7 })).toBe("analysis");
    expect(DecisionModel.confident({ type: "choice", choice: "analysis", confidence: 0.4 })).toBeUndefined();
    expect(DecisionModel.confident({ type: "choice", choice: "analysis", confidence: 0.7 }, 0.9)).toBeUndefined();
    expect(DecisionModel.yesNo({ type: "noul", noul: 0.93 })).toBe(true);
    expect(DecisionModel.yesNo({ type: "noul", noul: 0.05 })).toBe(false);
    expect(DecisionModel.yesNo({ type: "noul", noul: 0.5 })).toBeUndefined();
    expect(DecisionModel.yesNo({ type: "noul", noul: 0.57 })).toBe(true);
    expect(DecisionModel.yesNo({ type: "noul", noul: 0.45 })).toBe(false);
    expect(DecisionModel.yesNo({ type: "noul", noul: 0.57 }, 0.9)).toBeUndefined();
  });
});

describe("skill-name mentions (regex fallback)", () => {
  it("does not treat a plain word that is also a skill name as a mention (11-28 run 72)", () => {
    const names = ["share", "review", "goal", "mne-erp", "kami"];
    expect(mentionsLoadedSkill("whether they would share it", names)).toBe(false);
    expect(mentionsLoadedSkill("my goal is to test H1", names)).toBe(false);
    expect(mentionsLoadedSkill("use the review skill", names)).toBe(true);
    expect(mentionsLoadedSkill("/skill:share now", names)).toBe(true);
    expect(mentionsLoadedSkill("做 mne-erp 分析", names)).toBe(true);
    const brief = "Your job is to analyse the data and write up the results. Respondents rated whether they would share it.";
    expect(resolveStatsIntent(brief, { userSkillNames: names })).not.toBeNull();
  });
});

describe("extension with the decision model on", () => {
  it("routes by the model and reads a 'yes, but' reply as a revision", async () => {
    // Both wordings (a, b) get the same reply: the two wordings agree.
    let reply: unknown;
    const server = createServer((req, res) => {
      let body = "";
      req.on("data", (d) => { body += d; });
      req.on("end", () => {
        const q = Object.keys(JSON.parse(body).questions);
        const answers = Object.fromEntries(q.map((k) => [k, reply]));
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ answers }));
      });
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
    const port = (server.address() as { port: number }).port;
    process.env.PSYCLAW_DECIDER_URL = `http://127.0.0.1:${port}`;
    try {
      const { default: extension } = await import("../../src/adapters/pi/extension.js");
      const handlers = new Map<string, (event: any, ctx: any) => Promise<any>>();
      extension({ registerCommand() {}, registerTool() {}, appendEntry() {}, on(n: string, h: any) { if (n === "input" && handlers.has("input")) handlers.set("input2", h); else handlers.set(n, h); } } as any);
      const root = await mkdtemp(join(tmpdir(), "psyclaw-decider-"));
      await bootstrapProject({ root, goal: "x", paradigm: "experimental" });
      const ctx = { cwd: root, hasUI: true, ui: { notify() {}, select: async () => undefined }, sessionManager: { getBranch: () => [{ type: "custom", customType: "psyclaw-session-mode", data: { mode: "research" } }] } };
      const input = handlers.get("input2")!;

      reply = { type: "choice", choice: "analysis", confidence: 0.97 };
      const routed = await input({ text: "Here are the survey files; tell me whether the treatment moved intent.", source: "interactive" }, ctx);
      expect(routed?.hidden).toMatch(/<skill(-index)? name="analysis-plan"/);

      reply = { type: "choice", choice: "other", confidence: 0.98 };
      expect(await input({ text: "分析一下这个文件夹为什么这么大", source: "interactive" }, ctx)).toBeUndefined();

      await writeAnalysisPlan(root, { ...createAnalysisPlan({ goal: "x" }), status: "awaiting-confirm" });
      reply = { type: "choice", choice: "revise", confidence: 0.95 };
      await input({ text: "可以，但把协变量去掉", source: "interactive" }, ctx);
      expect((await readActiveAnalysisPlan(root))?.status).toBe("awaiting-confirm");
    } finally {
      delete process.env.PSYCLAW_DECIDER_URL;
      server.close();
    }
  });
});

describe("no research question yet", () => {
  it("recognises the wish without a question", async () => {
    const { lacksResearchQuestion } = await import("../../src/analysis/stats-router.js");
    expect(lacksResearchQuestion("想用它写篇文章，但还没想好具体研究什么问题")).toBe(true);
    expect(lacksResearchQuestion("I have survey data but not sure what to study")).toBe(true);
    expect(lacksResearchQuestion("比较两组的反应时有没有差异")).toBe(false);
  });
});
