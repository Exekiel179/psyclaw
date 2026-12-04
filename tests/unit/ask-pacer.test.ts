import { describe, expect, it } from "vitest";
import { AskPacer, OWN_CHOICE, validatePaced, type PacedQuestion } from "../../src/research/ask-pacer.js";

const q = (id: string, group: string, onlyIf?: PacedQuestion["onlyIf"]): PacedQuestion => ({
  id, group, question: id, recommended: "1",
  options: [{ key: "1", label: `${id}-A` }, { key: "2", label: `${id}-B` }],
  ...(onlyIf ? { onlyIf } : {}),
});

describe("ask pacer", () => {
  it("rejects structural problems", () => {
    const bad = [{ ...q("D1", "RQ1"), recommended: "9" }, q("D1", "RQ1"), q("D3", "", { id: "D9", in: ["1"] })];
    const errors = validatePaced(bad);
    expect(errors.join("\n")).toMatch(/recommended/);
    expect(errors.join("\n")).toMatch(/duplicate/);
    expect(errors.join("\n")).toMatch(/no group/);
    expect(errors.join("\n")).toMatch(/not an earlier question/);
    expect(() => new AskPacer(bad)).toThrow();
  });

  it("asks related questions in a row, in the model's order", () => {
    const p = new AskPacer([q("D1", "RQ1"), q("D2", "RQ2"), q("D3", "RQ1")]);
    const seen: string[] = [];
    for (let x = p.next(); x; x = p.next()) { seen.push(x.id); p.answer(x, "1"); }
    expect(seen).toEqual(["D1", "D3", "D2"]);
    expect(p.done()).toBe(true);
  });

  it("skips a question whose condition fails, and brings it back after going back", () => {
    const p = new AskPacer([q("D1", "g"), q("D2", "g", { id: "D1", in: ["1"] }), q("D3", "g")]);
    p.answer(p.next()!, "2");
    expect(p.next()!.id).toBe("D3");
    expect(p.answers.get("D2")!.by).toBe("skipped_condition");
    expect(p.progress()).toEqual({ at: 2, total: 2 });
    p.back();
    p.answer(p.next()!, "1");
    expect(p.next()!.id).toBe("D2");
  });

  it("records how each answer was given", () => {
    const p = new AskPacer([q("D1", "g"), q("D2", "g"), q("D3", "g"), q("D4", "g")]);
    p.answer(p.next()!, "1");
    p.answer(p.next()!, "2");
    p.answerOwn(p.next()!, "my way");
    p.acceptRest();
    const rows = p.summary().rows;
    expect(rows.map((r) => r.by)).toEqual(["accepted_recommended", "researcher", "researcher", "rest_by_recommendation"]);
    expect(rows[2]!.choice).toBe(OWN_CHOICE);
    expect(p.summary().lines[2]).toMatch(/my way/);
    expect(p.summary().lines).toHaveLength(4);
  });
});
