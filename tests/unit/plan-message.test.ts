import { describe, expect, it } from "vitest";
import { numberPoints, pointLabel, renderPlanMessage, settleFromReply } from "../../src/research/plan-message.js";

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
    expect(msg).toContain("**D1** Outcome coding");
    expect(msg).toContain("2) ordinal（推荐）");
    expect(msg).toContain("**D3** Alpha（惯例：0.05 two-sided convention）");
    expect(msg).toContain("漏掉的分析");
  });

  it("refuses an open point with fewer than two options", () => {
    expect(numberPoints("ap_1", [{ question: "Model", options: ["ols"] }]).problems[0]).toContain("D1");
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
});
