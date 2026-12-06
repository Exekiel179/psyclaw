import { describe, expect, it } from "vitest";
import { INTENT_PATTERN, numberPoints, oneLine, pointLabel, renderPlanMessage, settleFromReply, stripRecommendTag } from "../../src/research/plan-message.js";

describe("plan message", () => {
  const points = [
    { rq: "RQ1", question: "Outcome coding", options: ["binary", "ordinal"], recommended: 2 },
    { rq: "RQ1", question: "Covariates", options: ["none", "age, sex"], recommended: 2 },
    { rq: "RQ2", question: "Alpha", by: "analyst" as const, reason: "0.05 two-sided convention" },
  ];

  it("numbers points, marks settled ones and renders one message", () => {
    const { points: n, problems } = numberPoints("ap_1", points);
    expect(problems).toEqual([]);
    expect(n.map((p) => p.id)).toEqual(["ap_1:D1", "ap_1:D2", "ap_1:D3"]);
    expect(n[2]!.open).toBe(false);
    const msg = renderPlanMessage({ primaryAnalysis: "logit" }, n);
    expect(msg).toContain("2 项待你定");
    expect(msg).toContain("**D1**（RQ1） Outcome coding：推荐 2) ordinal；也可以 1) binary");
    expect(msg).toContain("◐ 按惯例定下的 1 条：D3");
    expect(msg).toContain("/review");
    expect(msg).not.toContain("Alpha"); // the point itself is shown in the review panel (12-01)
    expect(msg).toContain("漏掉的分析");
  });

  it("refuses an open point with fewer than two options", () => {
    expect(numberPoints("ap_1", [{ question: "Model", options: ["ols"] }]).problems[0]).toContain("point 1 (Model)");
  });

  it("puts a research-intent decision the analyst settled to the researcher", () => {
    const r = numberPoints("ap_1", [
      { rq: "RQ1", question: "CI method for the proportions", by: "analyst", reason: "Wilson is usual", options: ["Wilson", "Wald"] },
      { rq: "RQ2", question: "Which intent outcome is primary", by: "analyst", reason: "both co-primary", options: ["both", "self only"] },
      { rq: "RQ2", question: "Who enters the image analysis (which respondents)", by: "analyst", reason: "treatment arm", options: ["treatment arm", "all"] },
    ]);
    expect(r.problems).toEqual([]);
    // Open ones first: the two promoted points, then the convention.
    expect(r.points.map((p) => [p.question.slice(0, 12), p.open, p.promoted ?? false])).toEqual([
      ["Which intent", true, true],
      ["Who enters t", true, true],
      ["CI method fo", false, false],
    ]);
    expect(r.promoted).toEqual(["D1", "D2"]);
    // A promoted point without options cannot be put to the researcher.
    expect(numberPoints("ap_1", [{ question: "Covariate set", by: "analyst", reason: "standard" }]).problems[0]).toContain("depends on the researcher's intent");
    // The decision model's judgement promotes too, by index.
    expect(numberPoints("ap_1", [{ question: "How many decimals", by: "analyst", reason: "APA", options: ["2", "3"] }], new Set([0])).points[0]!.open).toBe(true);
  });

  it("keeps alpha a convention and matches the intent wording in both languages", () => {
    expect(INTENT_PATTERN.test("Alpha level")).toBe(false);
    expect(INTENT_PATTERN.test("Outcome coding and sign convention")).toBe(true);
    expect(INTENT_PATTERN.test("排除标准")).toBe(true);
    expect(INTENT_PATTERN.test("How much of the distribution to report")).toBe(false);
  });

  it("shows key points in full first, the rest one line each, additions and conventions apart", () => {
    const r = numberPoints("ap_1", [
      { rq: "RQ1", question: "Covariates", options: ["none", "age, sex"], recommended: 2 },
      { rq: "RQ2", question: "Primary model", options: ["ANCOVA", "ordinal logit", "change score"], impact: "key", why: "the sign and size of the effect differ" },
      { question: "Decimals", by: "analyst", reason: "APA" },
    ]);
    expect(r.problems).toEqual([]);
    expect(r.points[0]!.question).toBe("Primary model");
    const msg = renderPlanMessage({}, r.points, [{ analysis: "Per-country estimates", reason: "countries may differ" }]);
    expect(msg).toContain("其中 1 项关键");
    expect(msg).toMatch(/### 一、关键决定[\s\S]*\*\*D1\*\*（RQ2） Primary model\n选哪个会改变：the sign and size of the effect differ\n1\) ANCOVA（推荐）\n2\) ordinal logit\n3\) change score/);
    expect(msg).toMatch(/### 二、其余待你定的[\s\S]*- ○ \*\*D2\*\*（RQ1） Covariates：推荐 2\) age, sex；也可以 1\) none/);
    expect(msg).toMatch(/### 三、我打算补的分析[\s\S]*- ○ Per-country estimates：countries may differ/);
    expect(msg).toContain("● 你定的");
    expect(msg).toMatch(/### 四、已定下的（你批准方案时会打开审阅面板[\s\S]*◐ 按惯例定下的 1 条：D3/);
  });

  it("settles a point the researcher already said, with their words", () => {
    const r = numberPoints("ap_1", [{ question: "Countries", by: "researcher", quote: "分国家模型", options: ["per country", "pooled"] }]);
    expect(r.points[0]!.open).toBe(false);
    expect(renderPlanMessage({}, r.points)).toContain("● 按你说过的或材料定下的 1 条：D1");
  });

  it("asks a key point for why and an open point for at most three options", () => {
    expect(numberPoints("ap_1", [{ question: "Model", options: ["a", "b"], impact: "key" }]).problems[0]).toContain("needs why");
    expect(numberPoints("ap_1", [{ question: "Model", options: ["a", "b", "c", "d"] }]).problems[0]).toContain("at most 3 options");
    // A promoted point keeps its recommendation and is cut to three options without a problem.
    const cut = numberPoints("ap_1", [{ question: "Model family", by: "analyst", reason: "usual", options: ["a", "b", "c", "d"], recommended: 4 }]);
    expect(cut.problems).toEqual([]);
    expect(cut.points[0]!.options).toEqual(["d", "a", "b"]);
    expect(cut.points[0]!.recommended).toBe(1);
  });

  it("shortens the goal to its first sentence", () => {
    expect(oneLine("Estimate the effect of exposure. Then report all four outcomes in detail.")).toBe("Estimate the effect of exposure.");
    expect(oneLine("# 任务\n第二行")).toBe("任务");
    expect(oneLine("x".repeat(150)).length).toBe(100);
  });

  it("settles named points and takes the recommendation for the rest", () => {
    const open = [
      { id: "ap_1:D1", question: "a", options: [{ label: "x" }, { label: "y" }], recommendation: "y" },
      { id: "ap_1:D2", question: "b", options: [{ label: "p" }, { label: "q" }], recommendation: "q" },
      { id: "ap_1:D3", question: "c", options: [{ label: "m" }, { label: "n" }], recommendation: "m" },
    ];
    const r = settleFromReply(open, [{ d: "D1", option: 1 }, { d: "3", text: "my own way" }], "recommended");
    expect(r.settle).toEqual([
      { id: "ap_1:D1", choice: "x", named: true },
      { id: "ap_1:D3", choice: "my own way", named: true },
      { id: "ap_1:D2", choice: "q", named: false },
    ]);
    expect(r.left).toEqual([]);
    const strict = settleFromReply(open, [{ d: "D2", option: 9 }], "open");
    expect(strict.problems[0]).toContain("D2");
    expect(strict.left).toEqual(["ap_1:D1", "ap_1:D2", "ap_1:D3"]);
    expect(pointLabel("ap_1:D12")).toBe("D12");
  });

  it("strips duplicate recommendation tags and merges identical questions repeated across sub-RQs", () => {
    expect(stripRecommendTag("按舱位标准化（推荐）")).toBe("按舱位标准化");
    expect(stripRecommendTag("按舱位标准化 (推荐)（推荐）")).toBe("按舱位标准化");
    const r = numberPoints("ap_1", [
      { rq: "RQ1a", question: "RQ1a（性别关联）：如何核验并编码 survived？", options: ["1=生还、0=未生还（推荐）", "1=未生还、0=生还"], recommended: 1 },
      { rq: "RQ1a", question: "性别差异用什么效应量？", options: ["预测概率差（推荐）", "条件赔率比"], recommended: 1 },
      { rq: "RQ1b", question: "RQ1b（舱位关联）：如何核验并编码 survived？", options: ["1=生还、0=未生还（推荐）", "1=未生还、0=生还"], recommended: 1 },
      { rq: "RQ1c", question: "RQ1c（交互）：如何核验并编码 survived？", options: ["1=生还、0=未生还", "1=未生还、0=生还"], recommended: 1 },
    ]);
    expect(r.problems).toEqual([]);
    expect(r.points).toHaveLength(2);
    expect(r.points[0]!.rq).toBe("全部");
    expect(r.points[0]!.question).toBe("如何核验并编码 survived？");
    expect(r.points[0]!.options).toEqual(["1=生还、0=未生还", "1=未生还、0=生还"]);
    expect(r.points[1]!.options).toEqual(["预测概率差", "条件赔率比"]);
    const msg = renderPlanMessage({}, r.points);
    expect(msg).not.toContain("（推荐）（推荐）");
  });
});
