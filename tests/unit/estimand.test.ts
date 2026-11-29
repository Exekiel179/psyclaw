import { describe, expect, it } from "vitest";
import { mkdtemp, mkdir, writeFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { applyAnswers, cardItems, gaps, loadSpec, recordResult, researchQuestionLabels, saveSpec, writeSpec } from "../../src/analysis/estimand.js";

const brief = "Respondents were randomly assigned, 3:1, to a treatment group shown five images of misinformation.";
const attrs = {
  population: { value: "all respondents", by: "brief", quote: "Respondents were randomly assigned, 3:1, to a treatment group" },
  outcome: { by: "open", options: ["4-point intent as ordinal", "binary: yes definitely vs other"], recommended: 2 },
  contrast: { value: "treatment vs control", by: "brief", quote: "a treatment group shown five images of misinformation" },
  summary: { by: "analyst", options: ["difference in proportions", "odds ratio"], recommended: 1, reason: "readable on the probability scale" },
  model: { by: "analyst", options: ["two-sample test of proportions", "logistic regression"], recommended: 1, reason: "randomised two-arm design" },
  adjustment: { by: "analyst", options: ["none", "baseline intent"], recommended: 2, reason: "precision under randomisation" },
  missing: { by: "analyst", options: ["complete cases", "multiple imputation"], recommended: 1, reason: "no missing values" },
  interval: { by: "analyst", options: ["95% Wald", "95% bootstrap"], recommended: 1, reason: "large n" },
};

async function project() {
  const root = await mkdtemp(join(tmpdir(), "estimand-"));
  await writeFile(join(root, "BRIEF.md"), `${brief}\n\n1. RQ1 ...\n2. RQ2 ...`);
  return root;
}

describe("analysis (estimand) specification", () => {
  it("checks quotes, renders a card, records only after confirmation, and gates on the report", async () => {
    const root = await project();
    const rqs = researchQuestionLabels(brief + " RQ1 RQ2");
    expect(rqs).toEqual(["RQ1", "RQ2"]);
    expect(() => writeSpec(root, { E1: { rq: "RQ2", quantity: "effect on intent", shell: "rows: country; cells: diff, 95% CI", attrs: { ...attrs, population: { value: "x", by: "brief", quote: "a sentence that is not in the brief at all" } } } }, rqs, brief, "")).toThrow(/not found word for word/);
    const saved = writeSpec(root, { E1: { rq: "RQ2", quantity: "effect on intent", shell: "rows: country; cells: diff, 95% CI", attrs } }, rqs, brief, "");
    expect(saved).toContain("No estimand yet for: RQ1");
    const s = loadSpec(root)!;
    const items = cardItems(s.estimands.E1!);
    expect(items.map((i) => i.attr)).toEqual(["outcome", "summary", "model", "adjustment", "missing", "interval", "report"]);
    await mkdir(join(root, "analysis", "results"), { recursive: true });
    await writeFile(join(root, "analysis", "results", "e1.txt"), "diff -0.065 (-0.09, -0.04)");
    expect(() => recordResult(root, s, "E1", { diff: -0.065 }, "analysis/results/e1.txt")).toThrow(/not confirmed/);
    // first pass: a bare "something else" on outcome keeps it open
    let notes = applyAnswers(s, "E1", "C1", items, [{ kind: "other", text: "" }, ...items.slice(1).map(() => ({ kind: "option" as const, index: 0 }))]);
    expect(notes.join(" ")).toMatch(/without saying what/);
    expect(s.estimands.E1!.confirmed_at).toBeUndefined();
    notes = applyAnswers(s, "E1", "C2", items, [{ kind: "option", index: 1 }, ...items.slice(1).map(() => ({ kind: "option" as const, index: 0 }))]);
    expect(notes[0]).toBe("E1 is confirmed.");
    expect(s.estimands.E1!.attrs.outcome).toMatchObject({ by: "researcher", value: "binary: yes definitely vs other" });
    expect(recordResult(root, s, "E1", { diff: -0.065, lo: -0.09, hi: -0.04 }, "analysis/results/e1.txt")).toBe("Recorded E1.");
    saveSpec(root, s);
    expect(await readFile(join(root, "analysis", "spec.md"), "utf8")).toContain("researcher (confirmation C2.1)");
    expect(gaps(root, s, ["RQ2"], "analysis/report.md")).toEqual(["Write analysis/report.md with every recorded number."]);
    await writeFile(join(root, "analysis", "report.md"), "The effect was -0.065 (95% CI -0.09 to -0.04).");
    expect(gaps(root, s, ["RQ2"], "analysis/report.md")).toEqual([]);
  });
});

describe("report check", () => {
  it("accepts a tiny p value reported as < .001", async () => {
    const { inReport, reportNumbers } = await import("../../src/analysis/estimand.js");
    const text = "The difference was -0.169 (95% CI -0.205 to -0.133), p < .001.";
    expect(inReport("9.398816444707764e-9", reportNumbers(text), text)).toBe(true);
    expect(inReport("0.0004", reportNumbers("p = .02"), "p = .02")).toBe(false);
    expect(inReport("-0.1692044", reportNumbers(text), text)).toBe(true);
  });
});

describe("research question labels", () => {
  it("numbers an unlabelled research-question list", async () => {
    const { researchQuestionLabels } = await import("../../src/analysis/estimand.js");
    expect(researchQuestionLabels("## Research questions\n\n1. What share...\n2. Does X lower Y?\n\n## Analysis\n3. not a question")).toEqual(["RQ1", "RQ2"]);
    expect(researchQuestionLabels("We test H1 and H2a.")).toEqual(["H1", "H2A"]);
  });
});

describe("time-limit settlement", () => {
  it("settles open attributes by recommendation, marks them, and confirms", async () => {
    const { settleByRecommendation } = await import("../../src/analysis/estimand.js");
    const s: any = { cards: 0, estimands: { E1: { rq: "RQ1", quantity: "q", shell: "s", changed_at: "x", attrs: {
      population: { value: "all", by: "brief", quote: "q" }, outcome: { by: "open", options: ["a", "b"], recommended: 2 }, contrast: { value: "t vs c", by: "brief", quote: "q" },
      summary: { by: "analyst", options: ["d", "or"], recommended: 1, reason: "r", value: "d" }, model: { by: "analyst", options: ["m1", "m2"], recommended: 1, reason: "r", value: "m1" },
      adjustment: { by: "analyst", options: ["none", "base"], recommended: 1, reason: "r", value: "none" }, missing: { by: "analyst", options: ["cc", "mi"], recommended: 1, reason: "r", value: "cc" }, interval: { by: "analyst", options: ["w", "b"], recommended: 1, reason: "r", value: "w" } } } } };
    const notes = settleByRecommendation(s, "E1", "not put to the researcher because of the time limit");
    expect(s.estimands.E1.confirmed_at).toBeTruthy();
    expect(s.estimands.E1.attrs.outcome).toMatchObject({ by: "analyst", value: "b" });
    expect(s.estimands.E1.report_notes).toContain("not put to the researcher because of the time limit");
    expect(notes).toHaveLength(1);
  });
});

describe("one-message confirmation", () => {
  it("numbers every open choice and applies one reply", async () => {
    const { applyReply, planMessage, toConfirm } = await import("../../src/analysis/estimand.js");
    const root = await project();
    const rqs = ["RQ1", "RQ2"];
    writeSpec(root, {
      E1: { rq: "RQ1", quantity: "baseline intent", shell: "rows: country", attrs },
      E2: { rq: "RQ2", quantity: "effect on intent", shell: "rows: country; cells: diff, 95% CI", attrs },
    }, rqs, brief, "");
    const s = loadSpec(root)!;
    const ids = toConfirm(s);
    expect(ids).toEqual(["E1", "E2"]);
    const msg = planMessage(s, ids);
    expect(msg).toContain("**E1.1** ");
    expect(msg).toContain("**E2.6** ");
    expect(msg).toContain("2) binary: yes definitely vs other（推荐）");
    const r = applyReply(s, ids, [{ item: "E2.1", option: 1 }, { item: "e1.4", text: "adjust for age and sex" }], "recommended");
    expect(r.left).toEqual([]);
    expect(s.estimands.E2!.attrs.outcome).toMatchObject({ by: "researcher", value: "4-point intent as ordinal" });
    expect(s.estimands.E1!.attrs.adjustment).toMatchObject({ by: "researcher", value: "adjust for age and sex" });
    expect(s.estimands.E1!.attrs.outcome).toMatchObject({ by: "researcher", value: "binary: yes definitely vs other" });
    const strict = loadSpec(root)!;
    expect(applyReply(strict, ids, [{ item: "E1.1", option: 1 }], "open").left).toEqual(["E1", "E2"]);
  });
});
