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
  it("lists names only, grouped and sorted, and keeps the rest of the prompt", () => {
    const { systemPrompt, skills } = registrySkillListing(prompt);
    expect(skills.map((s) => s.name)).toEqual(["mne-erp", "analysis-plan", "deep-research"]);
    expect(systemPrompt).toContain("PsyClaw: analysis-plan\nWriting: deep-research\nYours: mne-erp");
    expect(systemPrompt).not.toContain("<description>");
    expect(systemPrompt).not.toContain("SKILL.md");
    expect(systemPrompt).toContain("Load a skill with psyclaw_skill");
    expect(systemPrompt.startsWith("intro")).toBe(true);
    expect(systemPrompt.endsWith("tail")).toBe(true);
    expect(registrySkillListing(prompt).systemPrompt).toBe(systemPrompt); // stable across turns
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
    expect(invokeSkill("demo", "do it", false)).toMatch(/^<skill name="demo"[\s\S]*<\/skill>\n\ndo it$/);
    expect(invokeSkill("other", "do it", false)).toBe("/skill:other do it");
    setSkillPathResolver(undefined);
  });
});
