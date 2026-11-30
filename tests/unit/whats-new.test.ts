import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { takeWhatsNew } from "../../src/updates/whats-new.js";

const NOTES = { "1.2.0": ["修复任务超时问题"] };

describe("what's new", () => {
  it("shows a version's notes once, then stays quiet until the next version", async () => {
    const state = join(await mkdtemp(join(tmpdir(), "psyclaw-whats-new-")), "nested", "whats-new.json");
    expect(await takeWhatsNew("1.2.0", state, NOTES)).toBe("PsyClaw 已更新到 v1.2.0：\n· 修复任务超时问题");
    expect(JSON.parse(await readFile(state, "utf8"))).toEqual({ lastSeenVersion: "1.2.0" });
    expect(await takeWhatsNew("1.2.0", state, NOTES)).toBeUndefined();
    expect(await takeWhatsNew("1.2.1", state, NOTES)).toBeUndefined();
    expect(JSON.parse(await readFile(state, "utf8"))).toEqual({ lastSeenVersion: "1.2.1" });
  });
});

describe("what's new banner (12-01)", () => {
  it("shows the release's notes for its previews, framed with the version", async () => {
    const { notesFor, WHATS_NEW } = await import("../../src/updates/whats-new.js");
    const { whatsNewBanner } = await import("../../src/tui/quiet-work.js");
    expect(notesFor("0.34.0-preview.6")).toBe(WHATS_NEW["0.34.0"]);
    expect(notesFor("9.9.9")).toBeUndefined();
    const plain = { fg: (_c: string, t: string) => t } as any;
    const lines = whatsNewBanner("0.34.0-preview.6", ["界面更安静", "命令只剩 9 个"], plain).render(60);
    expect(lines[0]).toContain("PsyClaw 已更新到 v0.34.0-preview.6");
    expect(lines.some((l) => l.includes("· 界面更安静"))).toBe(true);
    expect(lines.at(-1)).toContain("发第一条消息后收起");
  });
});

describe("picking up an earlier analysis (12-01)", () => {
  it("asks for a summary on the first reply of a new session in a folder with a handoff or report", async () => {
    const { mkdir, writeFile } = await import("node:fs/promises");
    const extension = (await import("../../src/adapters/pi/extension.js")).default;
    const handlers: Array<(e: any, c: any) => any> = [];
    extension({ registerCommand() {}, registerTool() {}, appendEntry() {}, on(n: string, h: any) { if (n === "before_agent_start") handlers.push(h); } } as any);
    const root = await mkdtemp(join(tmpdir(), "psyclaw-resume-"));
    await mkdir(join(root, ".psyclaw"), { recursive: true });
    await mkdir(join(root, "analysis", "results"), { recursive: true });
    await writeFile(join(root, "analysis", "results", "task2_report.md"), "# report");
    const event = { messageType: "user", prompt: "你好", systemPrompt: "", systemPromptOptions: {} };
    const ctx = { cwd: root, sessionManager: { getBranch: () => [] } };
    const results = await Promise.all(handlers.map((h) => Promise.resolve(h(event, ctx)).catch(() => undefined)));
    const note = results.map((r) => r?.message).find((m) => m?.customType === "psyclaw-resume");
    expect(note?.display).toBe(false);
    expect(note?.content).toContain("analysis/results/task2_report.md");
    // Once per session.
    const again = await Promise.all(handlers.map((h) => Promise.resolve(h(event, ctx)).catch(() => undefined)));
    expect(again.map((r) => r?.message).find((m) => m?.customType === "psyclaw-resume")).toBeUndefined();
  });
});
