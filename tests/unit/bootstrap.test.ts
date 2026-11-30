import { describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { bootstrapProject, writeHandoff, hasCanonicalWorkspace, ensureProjectBinding } from "../../src/project/bootstrap.js";
import { assertSafeProjectPath, projectPaths } from "../../src/project/paths.js";

async function tempProject(): Promise<string> {
  return mkdtemp(join(tmpdir(), "psyclaw-test-"));
}

describe("project bootstrap 0.29", () => {
  it("scaffolds clean workspace with data/raw and psyclaw.md without grill", async () => {
    const root = await tempProject();
    const project = await bootstrapProject({
      root,
      projectId: "project-test",
      now: "2026-01-01T00:00:00.000Z",
    });
    expect(project.goal).toBe("未命名研究项目");
    const paths = projectPaths(root);
    expect(paths.raw).toBe(join(root, "data", "raw"));
    // 11-30: no empty folders up front; each is made when something is first written there.
    // 11-30 layout: only folders a run fills; data/secret, paper/, literature/, logs/ come when first used.
    expect(existsSync(join(root, ".psyclaw", "logs"))).toBe(true);
    for (const dir of ["data", "analysis", "outputs", "notes", "paper", "literature", "logs"]) expect(existsSync(join(root, dir))).toBe(false);
    expect(existsSync(join(root, ".psyclaw", "skills"))).toBe(true);
    expect(await readFile(join(root, "psyclaw.md"), "utf8")).toContain("Shift+Tab");
    expect(existsSync(join(root, "notes", "HANDOFF.md"))).toBe(false);
    expect(existsSync(join(root, "notes", "research-spec.md"))).toBe(false);
    await writeHandoff(root, {
      projectId: project.id,
      runId: "run-test",
      goal: project.goal,
      completed: ["bootstrap"],
      verified: ["project.json"],
      blocked: [],
      nextSteps: ["analyze"],
      verificationCommands: ["pnpm test"],
      generatedAt: "2026-01-01T00:00:00.000Z",
    });
    expect(JSON.parse(await readFile(paths.handoffJson, "utf8")).schemaVersion).toBe("psyclaw/handoff/v1");
  });

  it("rejects protected raw writes under data/raw", async () => {
    const root = await tempProject();
    await expect(assertSafeProjectPath(root, "data/raw/new.csv")).rejects.toThrow("Protected");
    await expect(assertSafeProjectPath(root, ".psyclaw/data/raw/new.csv")).rejects.toThrow("Protected");
  });

  it("reuses canonical workspace across sessions without re-init error", async () => {
    const root = await tempProject();
    const first = await bootstrapProject({
      root,
      projectId: "project-reuse",
      now: "2026-01-01T00:00:00.000Z",
    });
    expect(await hasCanonicalWorkspace(root)).toBe(true);
    const second = await bootstrapProject({ root, goal: "新目标" });
    expect(second.id).toBe(first.id);
    const rebound = await ensureProjectBinding({ root });
    expect(rebound.project.id).toBe(first.id);
    expect(rebound.created).toBe(false);
  });
});
