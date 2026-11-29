import { describe, expect, it } from "vitest";
import { findSkills, registrySkillListing } from "../../src/session/skill-invoke.js";

const prompt = [
  "intro",
  "Use the read tool to load a skill's file when the task matches its description.",
  "<available_skills>",
  "  <skill>\n    <name>mne-erp</name>\n    <description>ERP analysis of EEG/MEG via MNE. Long tail text.</description>\n    <location>/home/u/.agents/skills/mne-erp/SKILL.md</location>\n  </skill>",
  "  <skill>\n    <name>analysis-plan</name>\n    <description>Analysis-mode process skill &amp; plan.</description>\n    <location>/pkg/skills/core/analysis-plan/SKILL.md</location>\n  </skill>",
  "  <skill>\n    <name>deep-research</name>\n    <description>Literature search and systematic review.</description>\n    <location>/pkg/vendor/ars/deep-research/SKILL.md</location>\n  </skill>",
  "</available_skills>",
  "tail",
].join("\n");

describe("skill registry", () => {
  it("lists each skill's header (name and first sentence), grouped and sorted, and keeps the rest of the prompt", () => {
    const { systemPrompt, skills } = registrySkillListing(prompt);
    expect(skills.map((s) => s.name)).toEqual(["mne-erp", "analysis-plan", "deep-research"]);
    expect(systemPrompt).toContain("PsyClaw:\n- analysis-plan: Analysis-mode process skill & plan.\nWriting:\n- deep-research: Literature search and systematic review.\nYours:\n- mne-erp: ERP analysis of EEG/MEG via MNE.");
    expect(systemPrompt).not.toContain("Long tail text");
    expect(systemPrompt).not.toContain("<description>");
    expect(systemPrompt).not.toContain("SKILL.md");
    expect(systemPrompt).toContain("Load a skill with psyclaw_skill");
    expect(systemPrompt.startsWith("intro")).toBe(true);
    expect(systemPrompt.endsWith("tail")).toBe(true);
    expect(registrySkillListing(prompt).systemPrompt).toBe(systemPrompt); // stable across turns
  });

  it("falls back to names for the largest groups past the budget", async () => {
    const { SKILL_LISTING_BUDGET } = await import("../../src/session/skill-invoke.js");
    const many = Array.from({ length: 80 }, (_v, i) => `  <skill>\n    <name>s${i}</name>\n    <description>${"x".repeat(100)}.</description>\n    <location>/home/u/.claude/skills/s${i}/SKILL.md</location>\n  </skill>`);
    const big = ["<available_skills>", ...many, "  <skill>\n    <name>analysis-plan</name>\n    <description>Plan.</description>\n    <location>/pkg/skills/core/analysis-plan/SKILL.md</location>\n  </skill>", "</available_skills>"].join("\n");
    const { systemPrompt } = registrySkillListing(big);
    expect(systemPrompt).toContain("Yours (names only): s0, s1, s10");
    expect(systemPrompt).toContain("- analysis-plan: Plan.");
    expect(systemPrompt.length).toBeLessThan(SKILL_LISTING_BUDGET + 1_000);
  });

  it("finds skills by task words", () => {
    const { skills } = registrySkillListing(prompt);
    expect(findSkills(skills, "ERP EEG").map((s) => s.name)).toEqual(["mne-erp"]);
    expect(findSkills(skills, "literature review")[0]?.name).toBe("deep-research");
    expect(findSkills(skills, "zzz")).toEqual([]);
  });
});

describe("skill digest", () => {
  it("leaves out on-demand sections of a large skill and lists them; loads one by heading", async () => {
    const { mkdtemp, writeFile } = await import("node:fs/promises");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const { skillDigestBlock, readSkillSection, invokeSkill, setSkillPathResolver } = await import("../../src/session/skill-invoke.js");
    const dir = await mkdtemp(join(tmpdir(), "digest-"));
    const big = "x".repeat(12_000);
    const file = join(dir, "SKILL.md");
    await writeFile(file, `---\nname: demo\n---\n# Demo\n\n## Quick Start\nUse it.\n\n## Version History\n${big}\n\n## Model Tiering\n${big}\n\n## Quality Standards\nBe careful.\n`);
    const block = skillDigestBlock("demo", file)!;
    expect(block.startsWith('<skill name="demo" location=')).toBe(true);
    expect(block).toContain("## Quick Start");
    expect(block).toContain("## Quality Standards");
    expect(block).not.toContain(big);
    expect(block).toContain('"Version History", "Model Tiering"');
    expect(readSkillSection(file, "version history")).toContain(big);
    setSkillPathResolver((name) => (name === "demo" ? file : undefined));
    // A large skill goes into a message as its index: what it is for, one line per section.
    const invoked = invokeSkill("demo", "do it", false);
    expect(invoked).toMatch(/^<skill-index name="demo"[\s\S]*<\/skill-index>\n\ndo it$/);
    expect(invoked).toContain("- Quick Start — Use it.");
    expect(invoked).toContain('psyclaw_skill name=demo section="<heading>"');
    expect(invoked).not.toContain(big);
    expect(invokeSkill("other", "do it", false)).toBe("/skill:other do it");
    setSkillPathResolver(undefined);
  });

  it("puts a small skill in whole and counts an index as loaded", async () => {
    const { skillIndexFromText, skillLoaded } = await import("../../src/session/skill-invoke.js");
    expect(skillIndexFromText("tiny", "---\nname: tiny\n---\n## A\nshort\n## B\nshort\n")).toBeUndefined();
    const branch = [{ message: { role: "user", content: '<skill-index name="analysis-plan" location="x">…</skill-index>' } }];
    expect(skillLoaded(branch as never, "analysis-plan")).toBe(true);
    expect(skillLoaded(branch as never, "other")).toBe(false);
  });
});
