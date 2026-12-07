import { describe, expect, it } from "vitest";
import { mkdir, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { confirmIntent, intentBrief, quoted, readIntent, recordSaid, renderIntent, restateIntent } from "../../src/research/intent.js";
import { readDecisions, recordDeviation, recordSettled } from "../../src/research/decisions.js";
import { researchQuestionLabels } from "../../src/research/materials.js";

async function project() {
  const root = await mkdtemp(join(tmpdir(), "psyclaw-intent-"));
  await mkdir(join(root, ".psyclaw"), { recursive: true });
  return root;
}

describe("intent record", () => {
  it("keeps the researcher's words, restates with quotes, and confirms a version", async () => {
    const root = await project();
    expect(await recordSaid(root, "我想看干预对焦虑的影响，主要看焦虑总分")).toBe(true);
    expect(await recordSaid(root, "我想看干预对焦虑的影响，主要看焦虑总分")).toBe(false); // same message twice
    expect(await recordSaid(root, "/plan auto")).toBe(false);
    expect(await recordSaid(root, "[psyclaw] note")).toBe(false);
    const said = (await readIntent(root)).said.map((x) => x.text).join("\n");

    const refused = await restateIntent(root, { items: [{ field: "outcome", text: "anxiety total", quote: "焦虑总分" }], materials: "", said });
    expect(refused.problems[0]).toContain("at least one research question");
    const bad = await restateIntent(root, { items: [{ field: "question", text: "x", quote: "他从来没说过这句" }], materials: "", said });
    expect(bad.problems[0]).toContain("not found word for word");

    const ok = await restateIntent(root, {
      items: [
        { field: "question", label: "RQ1", text: "Does the intervention lower anxiety?", quote: "干预对焦虑的影响" },
        { field: "outcome", text: "anxiety total score", quote: "主要看焦虑总分" },
        { field: "hypothesis", label: "H1", text: "anxiety falls more in the intervention group" },
        { field: "data", text: "two waves", quote: "two waves of the GAD-7" },
      ],
      flow: "theory", materials: "The study has two waves of the GAD-7.", said,
    });
    expect(ok.problems).toEqual([]);
    expect(ok.version).toBe(1);
    expect(ok.items.map((x) => x.source)).toEqual(["researcher", "researcher", "inferred", "brief"]);
    const msg = renderIntent(ok.items, "theory");
    expect(msg).toContain("- RQ1：Does the intervention lower anxiety?（你说：「干预对焦虑的影响」）");
    expect(msg).toContain("（材料：「two waves of the GAD-7」）");
    expect(msg).toMatch(/这些是我推断的[\s\S]*假设与预测（H1）：anxiety falls more/);
    expect(msg).toContain("理论驱动");

    // The confirmation must be a message written after the restated intent.
    await expect(confirmIntent(root, "对")).rejects.toThrow("not found");
    await recordSaid(root, "对，没问题");
    expect((await confirmIntent(root, "对")).version).toBe(1);
    const state = await readIntent(root);
    expect(state.current?.confirmed?.quote).toBe("对");
    expect(intentBrief(state)).toContain("研究意图 v1（研究者已确认），理论驱动");

    // A new restatement is a new version, unconfirmed until the next reply.
    const v2 = await restateIntent(root, { items: [{ field: "question", text: "Does the intervention lower anxiety at follow-up?", quote: "干预对焦虑的影响" }], materials: "", said });
    expect(v2.version).toBe(2);
    expect((await readIntent(root)).current?.confirmed).toBeUndefined();
  });

  it("matches short Chinese quotes exactly", () => {
    expect(quoted("主要看焦虑总分", "我想看干预对焦虑的影响，主要看焦虑总分")).toBe(true);
    expect(quoted("焦虑", "焦虑总分")).toBe(false); // too short to count as a quote
  });

  it("downgrades a bare option number quote (e.g. '3') to inferred instead of rejecting restate", async () => {
    const root = await project();
    await recordSaid(root, "3");
    const said = (await readIntent(root)).said.map((x) => x.text).join("\n");
    const res = await restateIntent(root, {
      items: [{ field: "question", text: "探索哪些变量最能区分糖尿病风险。", quote: "3" }],
      flow: "data",
      materials: "",
      said,
    });
    expect(res.problems).toEqual([]);
    expect(res.items[0]?.source).toBe("inferred");
    expect(res.items[0]?.quote).toBeUndefined();
  });
});

describe("deviations", () => {
  it("records a change to a researcher decision and clears it when they settle it again", async () => {
    const root = await project();
    await recordSettled(root, { id: "ap_1:D1", question: "Outliers", by: "researcher", choice: "trim 2.5 SD", quote: "D1 按推荐" });
    await recordSettled(root, { id: "ap_1:D2", question: "Decimals", by: "analyst", choice: "2", reason: "APA" });
    await expect(recordDeviation(root, { id: "ap_1:D2", choice: "3", reason: "x" })).rejects.toThrow("not by the researcher");
    await recordDeviation(root, { id: "ap_1:D1", choice: "keep all", reason: "few outliers" });
    let d = (await readDecisions(root)).find((x) => x.id === "ap_1:D1")!;
    expect(d.deviation).toMatchObject({ from: "trim 2.5 SD", fromBy: "researcher", to: "keep all", reason: "few outliers", confirmed: false });
    expect(d.by).toBe("analyst");
    await recordSettled(root, { id: "ap_1:D1", by: "researcher", choice: "keep all", quote: "可以，全部保留" });
    d = (await readDecisions(root)).find((x) => x.id === "ap_1:D1")!;
    expect(d.deviation?.confirmed).toBe(true);
    await expect(recordSettled(root, { question: "Extra", by: "added", choice: "equivalence test" })).rejects.toThrow("needs a reason");
  });
});

describe("step-0 fixes", () => {
  it("does not take H0 for a research-question label", () => {
    expect(researchQuestionLabels("H0: no difference. H1: a difference. RQ2 asks about age.")).toEqual(["H1", "RQ2"]);
  });

});

describe("11-29 run fixes", () => {
  it("matches a comparison label by its first word and keeps duplicates apart", async () => {
    const { askedRows, rowFor, pathsOf } = await import("../../src/research/practice.js");
    const base = { options: [], status: "settled" as const, by: "researcher" as const, history: [], quote: "q" };
    const rows = askedRows([
      { ...base, id: "ap_1:A3", question: "研究者要补的分析", choice: "balance check" },
      { ...base, id: "x:A3", question: "Balance test status", choice: "check only" },
      { ...base, id: "ap_1:D2", question: "Covariates", choice: "none" },
    ], { said: [], versions: 1, current: { version: 1, at: "", items: [{ field: "question", label: "RQ1", text: "q1", source: "researcher", quote: "q1" }] } });
    expect(rows.map((r) => r.label)).toEqual(["ap_1:A3", "x:A3", "D2", "I1 RQ1"]);
    expect(rowFor(rows, "I1 RQ1")?.key).toBe("I1");
    expect(rowFor(rows, "i1")?.key).toBe("I1");
    expect(rowFor(rows, "d2")?.key).toBe("ap_1:D2");
    expect(rowFor(rows, "x:A3")?.key).toBe("x:A3");
    expect(rowFor(rows, "A3")).toBeUndefined(); // ambiguous
    expect(pathsOf("results/analysis.py (REF and cov_term), results/t1.csv#row2")).toEqual(["results/analysis.py", "results/t1.csv"]);
  });

  it("does not read daily time on social media as a daily-diary design", async () => {
    const { methodTopicsIn } = await import("../../src/analysis/method-rules.js");
    expect(methodTopicsIn("The survey recorded daily time on social media.")).not.toContain("multilevel");
    expect(methodTopicsIn("Participants completed daily diary entries for 14 days.")).toContain("multilevel");
  });
});
