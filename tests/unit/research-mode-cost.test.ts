import { describe, expect, it } from "vitest";
import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compactSkillListing, firstSentence, invokeSkill, skillLoaded } from "../../src/session/skill-invoke.js";
import { maskHeavyParts } from "../../src/adapters/pi/observation-mask.js";
import { formatMcpListing, unwrapMcpResult } from "../../src/integrations/mcp-format.js";
import { formatAnalysisPlanTakeover } from "../../src/analysis/stats-router.js";
import { formatAcademicSoftRouteInvocation, resolveAcademicSoftRoute } from "../../src/ars/academic-router.js";
import { chooseLocalSkills, enabledLocalSkillPaths } from "../../src/skills/user-skills.js";

describe("skill invocation", () => {
  it("puts a space after the skill name so Pi expands it, and loads a body once", () => {
    const first = formatAnalysisPlanTakeover("分析这份数据");
    expect(first.startsWith("/skill:analysis-plan ")).toBe(true);
    const again = formatAnalysisPlanTakeover("再分析一次", undefined, { skillLoaded: true });
    expect(again.startsWith("/skill:")).toBe(false);
    expect(again).toContain("analysis-plan skill is loaded earlier");
    expect(invokeSkill("x", "rest", false)).toBe("/skill:x rest");
    const branch = [{ type: "message", message: { role: "user", content: [{ type: "text", text: '<skill name="analysis-plan" location="/a">body</skill>' }] } }];
    expect(skillLoaded(branch, "analysis-plan")).toBe(true);
    expect(skillLoaded(branch, "academic-paper")).toBe(false);
  });

  it("sends the writing rules with the first writing request only", () => {
    const match = resolveAcademicSoftRoute("帮我写论文的引言");
    expect(match).toBeTruthy();
    const first = formatAcademicSoftRouteInvocation(match!, "帮我写论文的引言");
    expect(first.startsWith(`/skill:${match!.skill} `)).toBe(true);
    expect(first).toContain("Writing rules for this project");
    const later = formatAcademicSoftRouteInvocation(match!, "再改一下", [], { skillLoaded: true });
    expect(later).not.toContain("Writing rules for this project");
  });

  it("lists skills by their first sentence in research mode", () => {
    const prompt = "head\n<available_skills>\n  <skill>\n    <name>a</name>\n    <description>Does one thing. Then a long list of details that the listing does not need.</description>\n  </skill>\n</available_skills>\ntail";
    const compact = compactSkillListing(prompt);
    expect(compact).toContain("<description>Does one thing.</description>");
    expect(compact.startsWith("head")).toBe(true);
    expect(compact.endsWith("tail")).toBe(true);
    expect(firstSentence("x".repeat(500), 50)).toHaveLength(50);
  });
});

describe("context trimming", () => {
  it("drops images and clips long tool arguments before the last assistant message only", () => {
    const longCode = "print(1)\n".repeat(400);
    const messages = [
      { role: "user", content: [{ type: "text", text: "go" }] },
      { role: "assistant", content: [{ type: "toolCall", id: "1", name: "write", arguments: { path: "a.py", content: longCode } }] },
      { role: "toolResult", toolName: "read", toolCallId: "1", content: [{ type: "text", text: "figure" }, { type: "image", data: "AAAA", mimeType: "image/png" }] },
      { role: "assistant", content: [{ type: "toolCall", id: "2", name: "write", arguments: { path: "b.py", content: longCode } }] },
      { role: "toolResult", toolName: "read", toolCallId: "2", content: [{ type: "image", data: "BBBB", mimeType: "image/png" }] },
    ];
    const out = maskHeavyParts(messages) as any[];
    expect(out[1].content[0].arguments.content.length).toBeLessThan(1_000);
    expect(out[1].content[0].arguments.path).toBe("a.py");
    expect(out[2].content.some((p: any) => p.type === "image")).toBe(false);
    expect(out[3].content[0].arguments.content).toBe(longCode);
    expect(out[4].content[0].type).toBe("image");
  });
});

describe("MCP formatting", () => {
  const servers = [{ serverId: "mne", serverName: "MNE-Python", tools: [
    { name: "mne_load", description: "Load a recording. Supports many formats.", inputSchema: { properties: { path: { type: "string" }, preload: { type: "boolean" } }, required: ["path"] } },
  ] }];
  it("lists one line per tool and shows one tool's schema on request", () => {
    const listing = formatMcpListing(servers);
    expect(listing).toContain("- mne_load: Load a recording. [params: path*, preload]");
    expect(formatMcpListing(servers, "mne_load")).toContain('"required":["path"]');
    expect(formatMcpListing(servers, "nope")).toContain("No tool named nope");
  });
  it("returns the server's own text", () => {
    expect(unwrapMcpResult({ _meta: { x: 1 }, content: [{ type: "text", text: "**stdout:**\nok" }, { type: "image", mimeType: "image/png" }], isError: false }))
      .toEqual({ text: "**stdout:**\nok\n[image image/png omitted]", isError: false });
    expect(unwrapMcpResult({ content: [{ type: "text", text: "bad" }], isError: true }).isError).toBe(true);
  });
});

describe("skill discovery", () => {
  it("skips a host app's synced skill mirror", async () => {
    const cwd = await mkdtemp(join(tmpdir(), "psyclaw-synced-"));
    const write = async (dir: string, name: string) => {
      await mkdir(dir, { recursive: true });
      await writeFile(join(dir, "SKILL.md"), `---\nname: ${name}\ndescription: d\n---\nbody\n`, "utf8");
    };
    await write(join(cwd, ".agents/skills/mine"), "mine");
    await write(join(cwd, ".agents/skills/synced/abc/computer-use"), "computer-use");
    await mkdir(join(cwd, ".claude/skills/bucketed"), { recursive: true });
    await writeFile(join(cwd, ".claude/skills/bucketed/.bucket-1"), "", "utf8");
    await write(join(cwd, ".claude/skills/bucketed/docs"), "docs");
    await chooseLocalSkills(cwd, ["mine", "computer-use", "docs"], "user");
    const found = await enabledLocalSkillPaths(cwd);
    const names = found.loaded.map((s) => s.name);
    expect(names).toContain("mine");
    expect(names).not.toContain("computer-use");
    expect(names).not.toContain("docs");
  });
});

describe("routing", () => {
  it("treats an analysis request that asks for figures as analysis, and a writing request as writing", async () => {
    const { resolveStatsIntent } = await import("../../src/analysis/stats-router.js");
    const task = "请用 MNE MCP 分析 MNE 官方 sample 数据集中的脑磁（MEG）数据，作为教材实例，一步一步完成，每一步都要出图并解释。要求：所有图保存到 outputs/meg/。";
    expect(resolveStatsIntent(task)).toBeTruthy();
    expect(resolveAcademicSoftRoute(task)).toBeTruthy(); // both match; the input hook gives analysis priority
    expect(resolveStatsIntent("帮我写论文的引言")).toBeNull();
  });
});
