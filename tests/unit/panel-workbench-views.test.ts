import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { bootstrapProject } from "../../src/project/bootstrap.js";
import { createPanelServer } from "../../src/panel/server.js";
import { appendClaim } from "../../src/research/ledger.js";
import { recordAsked, recordSettled } from "../../src/research/decisions.js";
import { saveLearnedRule, userBrainRoot } from "../../src/brain/learn.js";
import { captureCandidates } from "../../src/brain/preferences.js";
import { JsonlMemoryStore } from "../../src/memory/store.js";

async function withPanelServer<T>(
  root: string,
  options: { brainHome?: string },
  fn: (base: string) => Promise<T>,
): Promise<T> {
  const htmlPath = resolve("apps/panel/index.html");
  const server = createPanelServer(root, { panelHtmlPath: htmlPath, ...options });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  try {
    return await fn(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise<void>((done) => server.close(() => done()));
  }
}

describe("panel workbench views (ecosystem, crosscheck details, brain)", () => {
  it("returns project verification details in GET /api/crosscheck", async () => {
    const root = await mkdtemp(join(tmpdir(), "psyclaw-panel-check-"));
    await bootstrapProject({ root, goal: "检验自我效能感对学业投入的中介效应", paradigm: "qualitative-thematic" });
    await mkdir(join(root, "analysis", "results"), { recursive: true });
    await writeFile(join(root, "analysis", "results", "summary.md"), "# 回归结果\nN = 412\n", "utf8");
    await appendClaim(root, {
      id: "claim_0123456789abcdef",
      text: "自我效能感显著正向预测学业投入 (β = 0.42)",
      kind: "result",
      evidenceIds: [],
      status: "uncertain",
    });
    const asked = await recordAsked(root, { question: "缺失值处理方式？" });
    await recordSettled(root, {
      id: asked.id,
      question: asked.question,
      by: "researcher",
      choice: "FIML 全信息极大似然",
      quote: "用 FIML 处理缺失值",
      reason: "缺失率低于 5%",
    });

    await withPanelServer(root, {}, async (base) => {
      const res = await fetch(`${base}/api/crosscheck`);
      expect(res.status).toBe(200);
      const data = (await res.json()) as {
        checklist: { items: Array<{ id: string }> };
        details: {
          project: { goal: string | null; paradigm: string | null };
          decisions: Array<{ question: string; choice: string | null }>;
          ledger: { claims: Array<{ id: string; text: string }> };
          files: string[];
        };
      };
      expect(data.checklist.items.some((item) => item.id === "primary-effect")).toBe(true);
      expect(data.details.project.goal).toContain("自我效能感");
      expect(data.details.decisions).toContainEqual(expect.objectContaining({
        question: "缺失值处理方式？",
        choice: "FIML 全信息极大似然",
      }));
      expect(data.details.ledger.claims).toContainEqual(expect.objectContaining({
        id: "claim_0123456789abcdef",
      }));
      expect(data.details.files).toContain("analysis/results/summary.md");
    });
  });

  it("exposes brain pages, learned rules, preference candidates, and memories via /api/brain-memory", async () => {
    const root = await mkdtemp(join(tmpdir(), "psyclaw-panel-brain-"));
    const fakeHome = await mkdtemp(join(tmpdir(), "psyclaw-panel-home-"));
    await bootstrapProject({ root, goal: "Brain panel test", paradigm: "qualitative-thematic" });

    await saveLearnedRule(
      {
        id: "apa_table_notes",
        title: "APA 表格附注规范",
        when: "撰写实证论文结果表时",
        body: "1. 表格下方统一标注 *p* < .05, **p** < .01。\n2. 报告完整样本量 N。",
        scope: "project",
      },
      { cwd: root, home: fakeHome },
    );
    await captureCandidates(userBrainRoot(fakeHome), "以后画图统一用黑白灰配色，不要彩虹色。", "session-test");
    const store = new JsonlMemoryStore(root);
    await store.draft({
      id: "mem_001",
      scope: "project",
      status: "pending",
      confidence: 0.9,
      sourceRefs: ["notes/goal.md"],
      content: { note: "样本来自三所高校本科生" },
      createdAt: "2026-12-05T00:00:00.000Z",
      updatedAt: "2026-12-05T00:00:00.000Z",
    });
    await store.approve("mem_001");

    await withPanelServer(root, { brainHome: fakeHome }, async (base) => {
      const res = await fetch(`${base}/api/brain-memory`);
      expect(res.status).toBe(200);
      const data = (await res.json()) as {
        rules: Array<{ slug: string; scope: string; title: string }>;
        candidates: Array<{ said: string; state: string }>;
        pages: Array<{ id: string; layer: string }>;
        memories: Array<{ id: string }>;
        summary: { rules: number; pendingCandidates: number; memories: number };
      };
      expect(data.rules).toContainEqual(expect.objectContaining({
        slug: "apa_table_notes",
        scope: "project",
        title: "APA 表格附注规范",
      }));
      expect(data.candidates.some((c) => c.said.includes("黑白灰配色") && c.state === "new")).toBe(true);
      expect(data.pages.length).toBeGreaterThan(0);
      expect(data.memories.some((m) => m.id === "mem_001")).toBe(true);
      expect(data.summary.rules).toBe(1);
      expect(data.summary.pendingCandidates).toBe(1);
      expect(data.summary.memories).toBe(1);

      const rmRes = await fetch(`${base}/api/brain-memory/remove-rule`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ slug: "apa_table_notes", scope: "project" }),
      });
      expect(rmRes.status).toBe(200);
      const afterRes = await fetch(`${base}/api/brain-memory`);
      const after = (await afterRes.json()) as { rules: Array<{ slug: string }> };
      expect(after.rules.some((r) => r.slug === "apa_table_notes")).toBe(false);
    });
  });

  it("omits built-in core skills from ecosystem UI and exposes checklist detail & brain views in panel HTML", async () => {
    const html = await readFile(resolve("apps/panel/index.html"), "utf8");
    expect(html).not.toContain("...(enabled.coreSkills || [])");
    expect(html).toContain('id="checklist-detail"');
    expect(html).toContain('id="checklist-context"');
    expect(html).toContain('data-view="brain"');
    expect(html).toContain('id="view-brain"');
  });

  it("serves CSV and TSV files with their format so the panel can render a table", async () => {
    const root = await mkdtemp(join(tmpdir(), "psyclaw-panel-csv-"));
    await mkdir(join(root, "analysis", "results"), { recursive: true });
    await writeFile(join(root, "analysis", "results", "coef.csv"), "term,estimate\nx,0.42\n", "utf8");
    await writeFile(join(root, "analysis", "results", "coef.tsv"), "term\testimate\nx\t0.42\n", "utf8");
    await withPanelServer(root, {}, async (base) => {
      for (const [file, format] of [["coef.csv", "csv"], ["coef.tsv", "tsv"]]) {
        const res = await fetch(`${base}/api/project-file?path=${encodeURIComponent(`analysis/results/${file}`)}`);
        expect(res.status).toBe(200);
        expect(((await res.json()) as { format: string }).format).toBe(format);
      }
    });
    const html = await readFile(resolve("apps/panel/index.html"), "utf8");
    expect(html).toContain('id="console-refs"');
    expect(html).toContain("function renderDataTable(");
    expect(html).toContain("columnRefsPrefix() + typed");
  });
});
