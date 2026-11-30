import { describe, expect, it } from "vitest";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { discoverMcpSkills, frontmatterDescription, knownMcpSkills, mcpSkillNamed, resetMcpSkills, type McpResourceServer } from "../../src/skills/mcp-skills.js";
import { registrySkillListing } from "../../src/session/skill-invoke.js";

const SKILL = "---\nname: mne-erp\ndescription: >\n  ERP / ERF analysis of EEG via MNE,\n  run skeptically.\n---\n# ERP\nSee references/erp.md\n";

function fakeServer(): McpResourceServer & { reads: string[] } {
  const files: Record<string, string> = {
    "skill://mne-erp/SKILL.md": SKILL,
    "skill://mne-erp/references/erp.md": "# ERP reference\n",
    "skill://mne-erp/_manifest": "{}",
    "data://other": "not a skill",
  };
  const reads: string[] = [];
  return {
    name: "mne",
    reads,
    allResources: async () => Object.keys(files).map((uri) => ({ uri })),
    readResource: async (uri: string) => { reads.push(uri); return { contents: [{ uri, text: files[uri]! }] }; },
  };
}

describe("skills served by MCP servers (11-30)", () => {
  it("reads a folded frontmatter description", () => {
    expect(frontmatterDescription(SKILL)).toBe("ERP / ERF analysis of EEG via MNE, run skeptically.");
    expect(frontmatterDescription("---\nname: x\ndescription: Plain one\n---\n")).toBe("Plain one");
  });

  it("discovers skill:// resources, fetches them into the cache once, and finds them by name", async () => {
    resetMcpSkills();
    const root = await mkdtemp(join(tmpdir(), "psyclaw-mcp-skills-"));
    const server = fakeServer();
    const found = await discoverMcpSkills(root, [server]);
    expect(found).toEqual([{ name: "mne-erp", description: "ERP / ERF analysis of EEG via MNE, run skeptically.", server: "mne", location: join(root, "mne", "mne-erp", "SKILL.md") }]);
    expect(await readFile(join(root, "mne", "mne-erp", "references", "erp.md"), "utf8")).toContain("ERP reference");
    expect(server.reads).not.toContain("skill://mne-erp/_manifest");
    expect(server.reads).not.toContain("data://other");
    const before = server.reads.length;
    await discoverMcpSkills(root, [server]);
    expect(server.reads.length).toBe(before); // same servers: no refetch
    expect(mcpSkillNamed("MNE-ERP")?.server).toBe("mne");
    expect(knownMcpSkills()).toHaveLength(1);
  });

  it("lists served skills for the model and drops a local copy of the same name", () => {
    const prompt = [
      "<available_skills>",
      "<skill><name>mne-erp</name><description>old local copy</description><location>/home/.psyclaw/skills/mne-erp/SKILL.md</location></skill>",
      "<skill><name>my-own</name><description>mine</description><location>/home/.psyclaw/skills/my-own/SKILL.md</location></skill>",
      "</available_skills>",
    ].join("\n");
    const listed = registrySkillListing(prompt, () => true, [{ name: "mne-erp", description: "ERP via MNE", location: "/cache/mne/mne-erp/SKILL.md", group: "MCP" }]);
    expect(listed.skills.filter((s) => s.name === "mne-erp")).toEqual([{ name: "mne-erp", description: "ERP via MNE", location: "/cache/mne/mne-erp/SKILL.md", group: "MCP" }]);
    expect(listed.systemPrompt).toContain("MCP:\n- mne-erp: ERP via MNE");
    expect(listed.systemPrompt).not.toContain("old local copy");
  });
});
