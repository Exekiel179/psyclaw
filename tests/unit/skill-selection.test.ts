import { describe, expect, it } from "vitest";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import extension from "../../src/adapters/pi/extension.js";
import { enabledLocalSkillPaths, readUserSkillState } from "../../src/skills/user-skills.js";
import { skillMatchesTopic } from "../../src/analysis/skill-resolution.js";

describe("skill selection (opt-in)", () => {
  it("records the skills the model picks from the researcher's intent and refuses unknown names", async () => {
    const tools = new Map<string, any>();
    extension({ registerCommand() {}, registerTool(t: any) { tools.set(t.name, t); } } as any);
    const root = await mkdtemp(join(tmpdir(), "psyclaw-skill-pick-"));
    for (const name of ["mediation-helper", "mne-erp"]) {
      await mkdir(join(root, ".claude", "skills", name), { recursive: true });
      await writeFile(join(root, ".claude", "skills", name, "SKILL.md"), `---\nname: ${name}\ndescription: ${name} fixture\n---\nbody\n`, "utf8");
    }
    const ctx = { cwd: root };
    const bad = await tools.get("psyclaw_skill").execute("s0", { action: "choose", names: ["nope"] }, undefined, undefined, ctx);
    expect(bad.isError).toBe(true);
    const ok = await tools.get("psyclaw_skill").execute("s1", { action: "choose", names: ["Mediation-Helper"], intent: "问卷调查的中介分析" }, undefined, undefined, ctx);
    expect(ok.content[0].text).toContain("启用 1 个本地 skill：mediation-helper");
    expect(await readUserSkillState(root)).toMatchObject({ chosen: true, enabled: ["mediation-helper"], by: "auto", intent: "问卷调查的中介分析" });
    const loaded = await enabledLocalSkillPaths(root);
    expect(loaded.loaded.filter((s) => s.path.startsWith(root)).map((s) => s.name)).toEqual(["mediation-helper"]);
  });

  it("lets only a declared topic stand in for the core method rules, not words in a description", () => {
    const erp = { name: "mne-erp", description: "ERP analysis: baseline correction, condition contrast, group comparisons, repeated measures", topics: [] };
    expect(skillMatchesTopic(erp, "change-scores", "method-change-scores")).toBe(false);
    expect(skillMatchesTopic(erp, "multilevel", "method-multilevel")).toBe(false);
    expect(skillMatchesTopic({ ...erp, topics: ["multilevel"] }, "multilevel", "method-multilevel")).toBe(true);
  });
});

describe("discover headers → match → inject", () => {
  it("reads only headers, matches a declared topic, then reads that skill's body as an index", async () => {
    const { userSkillsOutsideScriptOnly, composeMethodInjection } = await import("../../src/analysis/skill-resolution.js");
    const { chooseLocalSkills } = await import("../../src/skills/user-skills.js");
    const root = await mkdtemp(join(tmpdir(), "psyclaw-skill-stages-"));
    const sections = Array.from({ length: 4 }, (_v, i) => `## Part ${i + 1}\nStep ${i + 1} of the moderation workflow.\n${"detail ".repeat(150)}\n`).join("\n");
    for (const [name, topics] of [["my-moderation", "topics:\n  - interactions\n"], ["eeg-erp", ""]] as const) {
      await mkdir(join(root, ".psyclaw", "skills", name), { recursive: true });
      await writeFile(join(root, ".psyclaw", "skills", name, "SKILL.md"), `---\nname: ${name}\ndescription: ${name} — moderation and baseline condition contrasts\n${topics}---\n${sections}`, "utf8");
    }
    await chooseLocalSkills(root, ["my-moderation", "eeg-erp"], "user");
    const headers = await userSkillsOutsideScriptOnly(root);
    expect(headers.map((h) => [h.name, h.topics, h.body])).toEqual([["eeg-erp", [], undefined], ["my-moderation", ["interactions"], undefined]]);
    const composed = await composeMethodInjection({ cwd: root, topics: ["interactions", "change-scores"], seen: new Set(), hasUI: false, userSkills: headers });
    expect(composed.text).toContain('<skill-index name="my-moderation"');
    expect(composed.text).toContain("- Part 1 — Step 1 of the moderation workflow.");
    expect(composed.text).not.toContain("detail detail");
    expect(composed.text).not.toContain("eeg-erp"); // no declared topic: never injected
  });
});
