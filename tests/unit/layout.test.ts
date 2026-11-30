import { describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import extension from "../../src/adapters/pi/extension.js";
import { layoutTarget, misplacedSince, strayDataFiles } from "../../src/project/layout.js";

describe("workspace layout (11-30)", () => {
  it("says where a new file belongs", () => {
    // In place.
    for (const ok of ["analysis/scripts/01_prepare.py", "analysis/results/model_terms.csv", "outputs/report.md", "outputs/figures/a.png",
      "outputs/tables/t1.csv", "notes/plan.md", "data/clean/x.csv", "paper/draft.md", ".psyclaw/logs/fit.log", "psyclaw.md"]) {
      expect(layoutTarget(ok)).toBeUndefined();
    }
    // What the demo run left around.
    expect(layoutTarget("analysis/results/task2_fit.log")).toBe(".psyclaw/logs/task2_fit.log");
    expect(layoutTarget("analysis/results/task2_report.md")).toBe("outputs/task2_report.md");
    expect(layoutTarget("outputs/task2_bill_mass.png")).toBe("outputs/figures/task2_bill_mass.png");
    expect(layoutTarget("task1/results/cluster_profiles.csv")).toBe("analysis/results/cluster_profiles.csv");
    expect(layoutTarget("task1/analysis/cluster_analysis.py")).toBe("analysis/scripts/cluster_analysis.py");
    expect(layoutTarget("analysis/plans/ap_1.md")).toBe("outputs/ap_1.md");
    expect(layoutTarget("summary.md")).toBe("outputs/summary.md");
    expect(layoutTarget("../outside.md")).toBeUndefined();
  });

  it("finds files a turn left in the wrong place, and data left outside data/", async () => {
    const root = await mkdtemp(join(tmpdir(), "psyclaw-layout-"));
    await mkdir(join(root, "task2"), { recursive: true });
    await writeFile(join(root, "task2", "penguins.csv"), "a\n1\n");
    await writeFile(join(root, "task2", "README.md"), "brief");
    const since = Date.now() - 1000;
    await mkdir(join(root, "analysis", "results"), { recursive: true });
    await writeFile(join(root, "analysis", "results", "fit.log"), "ok");
    await writeFile(join(root, "analysis", "results", "terms.csv"), "x");
    expect(await misplacedSince(root, since)).toEqual(expect.arrayContaining([{ path: "analysis/results/fit.log", target: ".psyclaw/logs/fit.log" }]));
    expect((await misplacedSince(root, since)).map((m) => m.path)).not.toContain("analysis/results/terms.csv");
    expect(await strayDataFiles(root)).toEqual(["task2/penguins.csv"]);
  });

  it("refuses a new file outside the layout in an interactive workspace session", async () => {
    const root = await mkdtemp(join(tmpdir(), "psyclaw-layout-guard-"));
    await mkdir(join(root, ".psyclaw"), { recursive: true });
    await writeFile(join(root, ".psyclaw", "project.json"), "{}");
    let toolCall: any;
    extension({ registerCommand() {}, registerTool() {}, appendEntry() {}, on(n: string, h: any) { if (n === "tool_call") toolCall = h; } } as any);
    const ctx = { cwd: root, hasUI: true, ui: { notify() {} }, sessionManager: { getBranch: () => [] } };
    const wrong = await toolCall({ toolName: "write", toolCallId: "w1", input: { path: "outputs/plot.png", content: "" } }, ctx);
    expect(wrong?.block).toBe(true);
    expect(wrong.reason).toContain("outputs/figures/plot.png");
    const right = await toolCall({ toolName: "write", toolCallId: "w2", input: { path: "analysis/scripts/01_fit.py", content: "" } }, ctx);
    expect(right?.block).not.toBe(true);
    // Unattended runs write where their task says.
    const headless = await toolCall({ toolName: "write", toolCallId: "w3", input: { path: "results/report.md", content: "" } }, { ...ctx, hasUI: false });
    expect(headless?.block).not.toBe(true);
  });

  it("offers to move data files into data/raw/ when the workspace is set up", async () => {
    const root = await mkdtemp(join(tmpdir(), "psyclaw-layout-move-"));
    await mkdir(join(root, "task2"), { recursive: true });
    await writeFile(join(root, "task2", "penguins.csv"), "a\n1\n");
    let input: any;
    extension({ registerCommand() {}, registerTool() {}, appendEntry() {}, on(n: string, h: any) { if (n === "input") input = h; } } as any);
    const asked: string[] = [];
    await input({ text: "/init", source: "interactive" }, { cwd: root, hasUI: true,
      ui: { notify() {}, select: async (q: string, options: string[]) => { asked.push(q); return options[0]; } } });
    expect(asked[0]).toContain("task2/penguins.csv");
    expect(existsSync(join(root, "data", "raw", "task2", "penguins.csv"))).toBe(true);
    expect(existsSync(join(root, "task2"))).toBe(false);
  });
});

describe("skills by their own name (11-30)", () => {
  it("maps /<skill name> to /skill:<name>, leaves other text alone", async () => {
    const inputs: Array<(event: any, ctx: any) => any> = [];
    extension({ registerCommand() {}, registerTool() {}, appendEntry() {}, on(n: string, h: any) { if (n === "input") inputs.push(h); } } as any);
    const first = inputs[1]!; // after the script-only marks handler
    const ctx = { cwd: await mkdtemp(join(tmpdir(), "psyclaw-skill-name-")), hasUI: true, ui: { notify() {} } };
    expect(await first({ text: "/academic-grill 我的想法", source: "interactive" }, ctx)).toEqual({ action: "transform", text: "/skill:academic-grill 我的想法" });
    expect(await first({ text: "/skill:academic-grill x", source: "interactive" }, ctx)).toBeUndefined();
    expect(await first({ text: "/no-such-skill x", source: "interactive" }, ctx)).toBeUndefined();
    expect(await first({ text: "帮我分析 /data", source: "interactive" }, ctx)).toBeUndefined();
  });
});
