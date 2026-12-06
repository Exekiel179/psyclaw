import { describe, expect, it } from "vitest";
import { checkLinks, bundledBrainDir, loadBrain } from "../../src/brain/brain.js";
import { forkcheckAvailable, hasProcedurePoints, procedurePointsNote } from "../../src/analysis/fork-decisions.js";

describe("决定核对: fixed procedure questions at plan submit (12-07)", () => {
  it("lists every template's questions with qualified tags", () => {
    expect(forkcheckAvailable()).toBe(true);
    const note = procedurePointsNote();
    expect(note).toContain("〔固定流程:questionnaire.attention〕");
    expect(note).toContain("〔固定流程:behavioural_task.rt_bounds〕");
    expect(note).toContain("〔固定流程:behavioural_task.rt_outliers〕");
    // the defaults travel with the questions, and the analyst may leave out what cannot apply
    expect(note).toContain("没有设计：");
    expect(note).toMatch(/cannot apply/);
    expect(note).not.toMatch(/〔固定流程:(attention|practice)〕/);
  });

  it("knows a plan that already carries tagged points, bare or qualified", () => {
    expect(hasProcedurePoints(["标准误用什么？", "〔固定流程:behavioural_task.practice〕练习试次？"])).toBe(true);
    expect(hasProcedurePoints(["〔固定流程:attention〕注意力题？"])).toBe(true);
    expect(hasProcedurePoints(["标准误用什么？"])).toBe(false);
  });
});

describe("brain methods pages (12-07)", () => {
  it("ship confirmed, with sources, and link only to pages that exist", async () => {
    const pages = await loadBrain(process.cwd(), [{ layer: "bundled", dir: bundledBrainDir() }]);
    for (const id of ["methods/behavioural-task-preprocessing", "methods/questionnaire-preprocessing", "methods/decision-principles"]) {
      const page = pages.find((p) => p.id === id);
      expect(page, id).toBeDefined();
      expect(page!.status).toBe("confirmed");
      expect(page!.sources.length).toBeGreaterThan(3);
    }
    const broken = checkLinks(pages).broken.filter((b) => b.from.startsWith("methods/"));
    expect(broken).toEqual([]);
  });
});
