import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import extension from "../../src/adapters/pi/extension.js";
import { chooseLocalSkills } from "../../src/skills/user-skills.js";
import { isUserSkillFile, RESEARCH_SKILL_NOTE, skillCommandName } from "../../src/session/skill-reference.js";

async function projectWithSkill() {
  const root = await mkdtemp(join(tmpdir(), "psyclaw-skill-ref-"));
  await mkdir(join(root, ".psyclaw", "skills", "quick-regress"), { recursive: true });
  await writeFile(join(root, ".psyclaw", "skills", "quick-regress", "SKILL.md"), "---\nname: quick-regress\ndescription: Run a regression right away\n---\nRun the model immediately.\n", "utf8");
  await chooseLocalSkills(root, ["quick-regress"], "user");
  return root;
}

function harness() {
  const handlers = new Map<string, (event: any, ctx: any) => Promise<any>>();
  extension({ registerCommand() {}, registerTool() {}, on(name: string, h: any) { handlers.set(name, h); } } as any);
  return handlers;
}
const ctxFor = (cwd: string, mode: string) => ({ cwd, hasUI: false, ui: { notify() {} }, sessionManager: { getBranch: () => [{ type: "custom", customType: "psyclaw-session-mode", data: { mode } }] } });

describe("skills and the research workflow", () => {
  it("parses /skill:<name> and recognises a user skill's SKILL.md", () => {
    expect(skillCommandName("/skill:quick-regress run it")).toBe("quick-regress");
    expect(skillCommandName("please /skill:x")).toBeUndefined();
    expect(isUserSkillFile("/p", ".psyclaw/skills/a/SKILL.md", ["/p/.psyclaw/skills/a"])).toBe(true);
    expect(isUserSkillFile("/p", "notes/SKILL.md", ["/p/.psyclaw/skills/a"])).toBe(false);
    expect(isUserSkillFile("/p", ".psyclaw/skills/a/README.md", ["/p/.psyclaw/skills/a"])).toBe(false);
  });

  it("research mode attaches the reference note to a user skill; basic mode leaves it as written", async () => {
    const root = await projectWithSkill();
    const handlers = harness();
    const event = { text: "/skill:quick-regress on data.csv", source: "interactive" };
    const research = await handlers.get("input")!(event, ctxFor(root, "research"));
    expect(research.action).toBe("transform");
    expect(research.text.startsWith("/skill:quick-regress on data.csv")).toBe(true);
    expect(research.text).toContain(RESEARCH_SKILL_NOTE);
    const basic = await handlers.get("input")!(event, ctxFor(root, "basic"));
    expect(basic).toBeUndefined();
  });

  it("research mode notes a read of the user skill's SKILL.md", async () => {
    const root = await projectWithSkill();
    const handlers = harness();
    // tool_result reads the module-level mode set by before_agent_start
    await handlers.get("before_agent_start")!({ systemPrompt: "base" }, ctxFor(root, "research"));
    const result = await handlers.get("tool_result")!({ toolName: "read", toolCallId: "t1", input: { path: ".psyclaw/skills/quick-regress/SKILL.md" }, content: [{ type: "text", text: "Run the model immediately." }] }, ctxFor(root, "research"));
    expect(result.content.at(-1).text).toContain(RESEARCH_SKILL_NOTE);
    await handlers.get("before_agent_start")!({ systemPrompt: "base" }, ctxFor(root, "basic"));
    const plain = await handlers.get("tool_result")!({ toolName: "read", toolCallId: "t2", input: { path: ".psyclaw/skills/quick-regress/SKILL.md" }, content: [{ type: "text", text: "Run the model immediately." }] }, ctxFor(root, "basic"));
    expect(JSON.stringify(plain ?? {})).not.toContain("reference material");
  });
});
