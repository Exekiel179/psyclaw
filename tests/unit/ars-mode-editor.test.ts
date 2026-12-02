import { describe, expect, it } from "vitest";
import {
  MODE_STATUS,
  nextSessionMode,
  parseSessionMode,
  sessionModePrompt,
  startingSessionMode,
} from "../../src/session/modes.js";
import { ARS_MODE_STATUS, enterArsModeEditorText, isArsModeEditorText } from "../../src/ars/mode-editor.js";
import { defaultVerifyChecklist, formatVerifyChecklist } from "../../src/verify/checklist.js";

describe("session modes", () => {
  it("switches basic ↔ research and labels each in the footer (analysis mode removed 12-02)", () => {
    expect(nextSessionMode("basic")).toBe("research");
    expect(nextSessionMode("research")).toBe("basic");
    expect(MODE_STATUS.basic).toBe("基础");
    expect(MODE_STATUS.research).toBe("研究");
    expect(parseSessionMode("estimand")).toBe("research");
    expect(parseSessionMode("分析")).toBe("research");
    expect(ARS_MODE_STATUS).toBe("academic");
  });

  it("reads sessions saved by older versions", () => {
    expect(parseSessionMode("chat")).toBe("basic");
    expect(parseSessionMode("analysis")).toBe("research");
    expect(parseSessionMode("academic")).toBe("research");
    expect(parseSessionMode("prior")).toBe("research");
    expect(parseSessionMode("nonsense")).toBeUndefined();
  });

  it("starts in research inside a workspace, in basic elsewhere, unless PSYCLAW_MODE says otherwise", () => {
    expect(startingSessionMode(true, {})).toBe("research");
    expect(startingSessionMode(false, {})).toBe("basic");
    expect(startingSessionMode(false, { PSYCLAW_MODE: "research" })).toBe("research");
    expect(startingSessionMode(true, { PSYCLAW_MODE: "basic" })).toBe("basic");
  });

  it("research mode carries both workflows; basic mode keeps skills and MCP without gates", () => {
    const research = sessionModePrompt("research");
    expect(research).toContain("Pipeline: intent (open questions → restated intent confirmed)");
    expect(research).toContain("psyclaw_ars_multi_agent");
    expect(research).toContain("a skill is reference material");
    expect(research).not.toContain("我已审阅并批准本方案");
    const basic = sessionModePrompt("basic");
    expect(basic).toContain("No research workflow or approval gates");
    expect(basic).not.toContain("Pipeline: clarify");
  });
});

describe("ARS editor helpers", () => {
  it("detects ars: prefix", () => {
    expect(isArsModeEditorText("ars: hello")).toBe(true);
    expect(enterArsModeEditorText("ars")).toBe("ars: ");
  });
});

describe("verify checklist", () => {
  it("formats AI crosscheck checklist without sha language", () => {
    const text = formatVerifyChecklist(defaultVerifyChecklist("2026-01-01T00:00:00.000Z"));
    expect(text).toContain("AI 快查");
    expect(text).toContain("[ ] n/stats");
    expect(text).not.toMatch(/\/check/);
    expect(text).not.toContain("sha256");
  });
});

describe("basic mode prompt", () => {
  it("is three lines in place of the research identity prompt", async () => {
    const { PSYCLAW_BASIC_PROMPT, PSYCLAW_IDENTITY_PROMPT } = await import("../../src/branding.js");
    expect(PSYCLAW_BASIC_PROMPT.split("\n")).toHaveLength(3);
    expect(PSYCLAW_BASIC_PROMPT).toContain("psyclaw_ask");
    expect(PSYCLAW_BASIC_PROMPT.length).toBeLessThan(PSYCLAW_IDENTITY_PROMPT.length / 20);
  });
});

describe("research stage sections", () => {
  it("sends the analyst or the writer section once a request is routed, both before", async () => {
    const { sessionModePrompt } = await import("../../src/session/modes.js");
    const both = sessionModePrompt("research");
    const analysis = sessionModePrompt("research", "analysis");
    const writing = sessionModePrompt("research", "writing");
    expect(both).toContain("### Data analysis");
    expect(both).toContain("### Academic work");
    expect(analysis).toContain("### Data analysis");
    expect(analysis).not.toContain("### Academic work");
    expect(analysis).toContain("working as the study's analyst");
    expect(writing).toContain("### Academic work");
    expect(writing).not.toContain("Standing method rules");
    expect(analysis.length).toBeLessThan(both.length);
    expect(sessionModePrompt("research", "analysis")).toBe(analysis);
  });
});
