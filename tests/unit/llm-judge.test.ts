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
