import { describe, expect, it } from "vitest";
import { mkdir, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { confirmIntent, intentBrief, quoted, readIntent, recordSaid, renderIntent, restateIntent } from "../../src/research/intent.js";
import { readDecisions, recordDeviation, recordSettled } from "../../src/research/decisions.js";
import { researchQuestionLabels, shellText } from "../../src/analysis/estimand.js";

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

  it("renders a table shell given as an object or a list as text", () => {
    expect(shellText({ rows: "country", columns: ["estimate", "95% CI"] })).toBe("rows: country; columns: estimate; 95% CI");
    expect(shellText("  a table  ")).toBe("a table");
    expect(shellText(undefined)).toBe("");
  });
});
