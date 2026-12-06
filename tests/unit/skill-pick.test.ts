import { describe, expect, it, vi } from "vitest";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { keywordPick, parsePick, pickPrompt, PICK_LIMIT } from "../../src/skills/skill-pick.js";
import { chooseLocalSkills, localSkillOn, readUserSkillState, recordAutoPick } from "../../src/skills/user-skills.js";
import { registrySkillListing } from "../../src/session/skill-invoke.js";

const rows = [
  { name: "mne-erp", description: "ERP / ERF analysis of EEG/MEG via MNE. Long tail." },
  { name: "psytrainer-ml", description: "Train and compare tabular CSV classification models." },
  { name: "mediation-lavaan", description: "问卷数据的中介分析与结构方程模型（lavaan）。" },
];

describe("background skill pick", () => {
  it("asks for a JSON list of names over every header and reads only real names back", () => {
    const p = pickPrompt("问卷调查：检验压力通过睡眠影响焦虑的中介效应", rows);
    expect(p.user).toContain("- mne-erp: ERP / ERF analysis of EEG/MEG via MNE.");
    expect(p.user).not.toContain("Long tail");
    expect(p.system).toContain(`at most ${PICK_LIMIT}`);
    expect(parsePick('Here: ["mediation-lavaan", "MNE-ERP", "nope", "mediation-lavaan"]', rows.map((r) => r.name))).toEqual(["mediation-lavaan", "mne-erp"]);
    expect(parsePick("no list", rows.map((r) => r.name))).toEqual([]);
  });

  it("falls back to shared words without a model", () => {
    expect(keywordPick("问卷数据做中介分析", rows)).toEqual(["mediation-lavaan"]);
    expect(keywordPick("ERP analysis of EEG recordings", rows)).toEqual(["mne-erp"]);
    expect(keywordPick("写一首诗", rows)).toEqual([]);
  });

  it("shows the picked skills until the researcher chooses, and never replaces their choice", async () => {
    const root = await mkdtemp(join(tmpdir(), "psyclaw-pick-state-"));
    await mkdir(join(root, ".psyclaw"), { recursive: true });
    await recordAutoPick(root, ["mediation-lavaan"], "model", "问卷调查：中介");
    let state = await readUserSkillState(root);
    expect(state.auto).toMatchObject({ names: ["mediation-lavaan"], by: "model", task: "问卷调查：中介" });
    expect(localSkillOn(state, "mediation-lavaan")).toBe(true);
    expect(localSkillOn(state, "mne-erp")).toBe(false);
    await chooseLocalSkills(root, ["mne-erp"], "user");
    state = await readUserSkillState(root);
    expect(localSkillOn(state, "mne-erp")).toBe(true);
    expect(localSkillOn(state, "mediation-lavaan")).toBe(false);
  });

  it("lists only the picked user skills; core and writing skills always show", () => {
    const prompt = ["<available_skills>",
      ...["mne-erp", "mediation-lavaan"].map((n) => `  <skill>\n    <name>${n}</name>\n    <description>${n} does things.</description>\n    <location>/home/u/.claude/skills/${n}/SKILL.md</location>\n  </skill>`),
      "  <skill>\n    <name>analysis-plan</name>\n    <description>Plan.</description>\n    <location>/pkg/skills/core/analysis-plan/SKILL.md</location>\n  </skill>",
      "</available_skills>"].join("\n");
    const { systemPrompt, skills } = registrySkillListing(prompt, (s) => s.name === "mediation-lavaan");
    expect(systemPrompt).toContain("- mediation-lavaan: mediation-lavaan does things.");
    expect(systemPrompt).toContain("- analysis-plan: Plan.");
    expect(systemPrompt).not.toContain("mne-erp");
    expect(skills.map((s) => s.name)).toContain("mne-erp"); // still loadable when named
  });
});

describe("background pick through the extension", () => {
  it("picks on the first task message with one side call, then lists only the picked skill", async () => {
    const { default: extension } = await import("../../src/adapters/pi/extension.js");
    const handlers = new Map<string, (event: any, ctx: any) => Promise<any>>();
    extension({ registerCommand() {}, registerTool() {}, appendEntry() {}, on(name: string, h: any) { handlers.set(name, h); } } as any);
    const root = await mkdtemp(join(tmpdir(), "psyclaw-pick-e2e-"));
    for (const r of rows) {
      await mkdir(join(root, ".claude", "skills", r.name), { recursive: true });
      await writeFile(join(root, ".claude", "skills", r.name, "SKILL.md"), `---\nname: ${r.name}\ndescription: ${r.description}\n---\nbody\n`, "utf8");
    }
    await mkdir(join(root, ".psyclaw"), { recursive: true });
    const calls: string[] = [];
    const notes: string[] = [];
    const ctx = {
      cwd: root, hasUI: true,
      ui: { notify: (m: string) => notes.push(m), setStatus() {} },
      model: { id: "m" },
      modelRegistry: { complete: async (_m: unknown, c: { messages: Array<{ content: string }> }) => { calls.push(c.messages[0]!.content); return { content: [{ type: "text", text: '["mediation-lavaan"]' }], usage: { input: 900, output: 8 } }; } },
      sessionManager: { getBranch: () => [{ type: "custom", customType: "psyclaw-session-mode", data: { mode: "basic" } }] },
    };
    await handlers.get("input")!({ text: "问卷调查：检验压力通过睡眠影响焦虑的中介效应", source: "interactive" }, ctx);
    // with a UI the pick runs in the background (preview.8 input-latency change): wait for its one call
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]).toContain("- mne-erp:");
    expect(notes.join("\n")).not.toContain("skill"); // the pick is silent (11-30)
    // A second message does not pick again.
    await handlers.get("input")!({ text: "继续", source: "interactive" }, ctx);
    expect(calls).toHaveLength(1);
    const prompt = ["intro", "<available_skills>",
      ...rows.map((r) => `  <skill>\n    <name>${r.name}</name>\n    <description>${r.description}</description>\n    <location>${join(root, ".claude", "skills", r.name, "SKILL.md")}</location>\n  </skill>`),
      "</available_skills>"].join("\n");
    const out = await handlers.get("before_agent_start")!({ systemPrompt: prompt, systemPromptOptions: {} }, ctx);
    expect(out.systemPrompt).toContain("- mediation-lavaan:");
    expect(out.systemPrompt).not.toContain("mne-erp");
    expect(out.systemPrompt).not.toContain("psytrainer-ml");
  });
});
