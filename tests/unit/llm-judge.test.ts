import { describe, expect, it } from "vitest";
import { judgePrompt, parseJudge } from "../../src/router/llm-judge.js";
import { APPROVAL_QUESTION, ASK_RESEARCHER_QUESTION } from "../../src/router/decision-model.js";

describe("large-model judge", () => {
  it("puts the question, the options and the text in one prompt", () => {
    const p = judgePrompt(APPROVAL_QUESTION, { reply: "可以，但把协变量去掉" });
    expect(p.user).toContain(APPROVAL_QUESTION.instructions);
    expect(p.user).toContain("- revise:");
    expect(p.user).toContain("可以，但把协变量去掉");
  });

  it("reads only a known option", () => {
    expect(parseJudge('{"answer": "revise"}', APPROVAL_QUESTION)).toBe("revise");
    expect(parseJudge('Sure. {"answer":"Approve"}', APPROVAL_QUESTION)).toBe("approve");
    expect(parseJudge('{"answer": "maybe"}', APPROVAL_QUESTION)).toBeUndefined();
    expect(parseJudge("not json", APPROVAL_QUESTION)).toBeUndefined();
    expect(parseJudge('{"answer": "yes"}', ASK_RESEARCHER_QUESTION)).toBe(true);
    expect(parseJudge('{"answer": "no"}', ASK_RESEARCHER_QUESTION)).toBe(false);
  });
});

describe("ask-researcher batch", () => {
  it("puts every choice, the intent and the materials in one prompt, and reads answers by position", async () => {
    const { askResearcherPrompt, parseAskResearcher } = await import("../../src/router/llm-judge.js");
    const p = askResearcherPrompt([
      { question: "Alpha", choice: ".05", reason: "common" },
      { question: "Seed", choice: "2026", reason: "reproducibility" },
    ], { intent: "RQ1: does X predict Y", materials: "Preregistered alpha .01" });
    expect(p.user).toContain("1. Alpha");
    expect(p.user).toContain("2. Seed");
    expect(p.user).toContain("RQ1: does X predict Y");
    expect(p.user).toContain("Preregistered alpha .01");
    expect(parseAskResearcher('{"answers":[{"n":2,"answer":"no"},{"n":1,"answer":"YES"}]}', 2)).toEqual([true, false]);
    expect(parseAskResearcher('{"answers":[{"n":1,"answer":"maybe"}]}', 2)).toEqual([undefined, undefined]);
    expect(parseAskResearcher("not json", 1)).toEqual([undefined]);
  });
});

describe("plan review: missing choices", () => {
  it("adds the whole plan and the second task only when a plan is given, and caps what it reads", async () => {
    const { askResearcherPrompt, parseMissing, MISSING_MAX } = await import("../../src/router/llm-judge.js");
    const plain = askResearcherPrompt([{ question: "Alpha", choice: ".05", reason: "common" }], { intent: "", materials: "" });
    expect(plain.system).not.toContain("whole plan");
    expect(plain.user).not.toContain("The whole plan");
    const review = askResearcherPrompt([], { intent: "", materials: "" }, ["RQ1 Test → Wilcoxon (researcher)"]);
    expect(review.system).toContain(`at most ${MISSING_MAX}`);
    expect(review.user).toContain("1. RQ1 Test → Wilcoxon (researcher)");
    expect(review.user).toContain("Choices:\n(none)");
    const many = JSON.stringify({ answers: [], missing: Array.from({ length: 8 }, (_, i) => ({ rq: "RQ1", choice: `c${i}` })) });
    expect(parseMissing(many)).toHaveLength(MISSING_MAX);
    expect(parseMissing('{"missing":[{"choice":"scoring"},{"rq":"RQ2"}]}')).toEqual(["scoring"]);
    expect(parseMissing("no json")).toEqual([]);
  });

  it("asks for overlap groups and keeps only valid groups of two or more", async () => {
    const { askResearcherPrompt, parseOverlap, OVERLAP_MAX } = await import("../../src/router/llm-judge.js");
    const review = askResearcherPrompt([], { intent: "", materials: "" }, ["a", "b"]);
    expect(review.user).toContain("1. a");
    expect(review.system).toContain("overlap");
    expect(parseOverlap('{"overlap":[{"points":[1,3],"why":"same"},{"points":[2]},{"points":[9,1]}]}', 4))
      .toEqual([{ points: [0, 2], why: "same" }]);
    const many = JSON.stringify({ overlap: Array.from({ length: 8 }, () => ({ points: [1, 2] })) });
    expect(parseOverlap(many, 4)).toHaveLength(OVERLAP_MAX);
    expect(parseOverlap("no json", 4)).toEqual([]);
  });
});
