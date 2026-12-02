import { describe, expect, it } from "vitest";
import { askResearcherPrompt } from "../../src/router/llm-judge.js";
import { bundledBrainDir, loadBrain, areaOf } from "../../src/brain/brain.js";

describe("decision knowledge for the ask-researcher judge (12-02)", () => {
  it("ships the reference-categories page with its literature sources", async () => {
    const pages = await loadBrain(process.cwd(), [{ layer: "bundled", dir: bundledBrainDir() }]);
    const page = pages.find((p) => p.id === "decisions/reference-categories");
    expect(page).toBeDefined();
    expect(areaOf(page!.id)).toBe("decisions");
    expect(page!.status).toBe("confirmed");
    expect(page!.sources.map((s) => s.ref)).toEqual(expect.arrayContaining([expect.stringContaining("Aiken & West")]));
  });

  it("puts the knowledge in the judge's prompt, and leaves it out when there is none", () => {
    const item = [{ question: "Reference categories and how each sociodemographic block is tested", choice: "most frequent level", reason: "convention" }];
    const withK = askResearcherPrompt(item, { intent: "", materials: "", knowledge: "## Reference categories\nAsk the researcher." });
    expect(withK.user).toContain("Method knowledge");
    expect(withK.user).toContain("Ask the researcher.");
    const without = askResearcherPrompt(item, { intent: "", materials: "" });
    expect(without.user).not.toContain("Method knowledge");
  });
});
