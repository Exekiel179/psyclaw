import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  buildFallbackDocxBuffer,
  collectBundleContext,
  exportReproBundle,
  markdownToHtml,
  readImageDimensions,
  renderHtmlBundle,
} from "../../src/project/repro-bundle.js";
import {
  formatIntegrityReportMarkdown,
  readIntegritySummary,
  scanWorkspaceIntegrity,
} from "../../src/safety/integrity.js";
import { sessionHelpDocument } from "../../src/session/help.js";

// Valid 1x1 PNG (67 bytes)
const TINY_PNG = Buffer.from(
  "89504e470d0a1a0a0000000d4948445200000001000000010802000000907753de" +
  "0000000c49444154789c63f8cfc000000301010018dd8d0b0000000049454e44ae426082",
  "hex",
);

const tempDirs: string[] = [];

async function makeSampleProject(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "psyclaw-repro-"));
  tempDirs.push(root);
  await mkdir(join(root, "data"), { recursive: true });
  await mkdir(join(root, "outputs", "figures"), { recursive: true });
  await mkdir(join(root, "outputs", "tables"), { recursive: true });
  await mkdir(join(root, "notes"), { recursive: true });
  await mkdir(join(root, "analysis", "scripts"), { recursive: true });
  await mkdir(join(root, ".psyclaw"), { recursive: true });

  await writeFile(join(root, "data", "raw.csv"), "group,score\n0,10.2\n1,12.8\n", "utf8");
  await writeFile(join(root, "outputs", "report.md"), [
    "# 葡萄酒化学指标组间差异分析",
    "",
    "## 摘要",
    "本分析比较三组样本在13项化学指标上的差异。Welch ANOVA 与 Kruskal-Wallis 均显著（p < .001）。",
    "",
    "## 3 结果",
    "所有 13 项指标校正后 p < .001，完整统计量见[表1](tables/summary.md)。",
    "",
    "![三组均值及95%置信区间](figures/group_means.png)",
  ].join("\n"), "utf8");

  await writeFile(join(root, "outputs", "figures", "group_means.png"), TINY_PNG);
  await writeFile(join(root, "outputs", "tables", "summary.md"), [
    "| 指标 | F | p_holm |",
    "|---|---|---|",
    "| alcohol | 120.5 | < .001 |",
  ].join("\n"), "utf8");
  await writeFile(join(root, "notes", "practice_comparison.md"), "## 做法对照\n研究者确定的 3 项中，照做 3 项。", "utf8");
  await writeFile(join(root, "notes", "ai_check.md"), "实质核查通过：代码与报告数值一致。", "utf8");
  await writeFile(join(root, "analysis", "scripts", "01_analysis.py"), "print('ok')\n", "utf8");
  await writeFile(join(root, ".psyclaw", "decisions.jsonl"), "{\"id\":\"D1\"}\n{\"id\":\"D2\"}\n", "utf8");
  await writeFile(join(root, ".psyclaw", "intent.jsonl"), "{\"id\":\"I1\"}\n", "utf8");
  return root;
}

afterEach(async () => {
  while (tempDirs.length) {
    const dir = tempDirs.pop()!;
    await rm(dir, { recursive: true, force: true });
  }
});

describe("repro-bundle & integrity audit", () => {
  it("reads PNG dimensions from header bytes", () => {
    expect(readImageDimensions(TINY_PNG, ".png")).toEqual({ width: 1, height: 1 });
  });

  it("renders markdown tables, inline code, and escapes HTML safely", () => {
    const html = markdownToHtml("# Title <script>\n\n| A | B |\n|---|---|\n| `x` | p < .001 |");
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain("<table>");
    expect(html).toContain("<code>x</code>");
    expect(html).toContain("p &lt; .001");
  });

  it("tracks directory changes and flags suspicious raw-data, result, and audit tampering", async () => {
    const root = await makeSampleProject();

    // 1. Initial baseline produces no false alarms
    const init = await scanWorkspaceIntegrity(root, { actor: "session_start" });
    expect(init.initialized).toBe(true);
    expect(init.events).toHaveLength(0);

    // 2. Normal script edit is recorded as non-suspicious
    await writeFile(join(root, "analysis", "scripts", "01_analysis.py"), "print('updated')\n", "utf8");
    const normalScan = await scanWorkspaceIntegrity(root, { actor: "edit" });
    expect(normalScan.events).toHaveLength(1);
    expect(normalScan.suspiciousEvents).toHaveLength(0);

    // 3. Direct tampering with raw data -> critical raw-data-modified
    await writeFile(join(root, "data", "raw.csv"), "group,score\n0,99.9\n1,12.8\n", "utf8");
    const rawTamper = await scanWorkspaceIntegrity(root, { actor: "bash", commandHint: "python3 tweak.py" });
    expect(rawTamper.suspiciousEvents).toHaveLength(1);
    expect(rawTamper.suspiciousEvents[0]?.flag).toBe("raw-data-modified");
    expect(rawTamper.suspiciousEvents[0]?.severity).toBe("critical");

    // 4. Direct edit to result table -> critical result-edited-without-script
    await writeFile(join(root, "outputs", "tables", "summary.md"), "| 指标 | F | p_holm |\n|---|---|---|\n| alcohol | 999 | < .001 |\n", "utf8");
    const resultTamper = await scanWorkspaceIntegrity(root, { actor: "edit" });
    expect(resultTamper.suspiciousEvents).toHaveLength(1);
    expect(resultTamper.suspiciousEvents[0]?.flag).toBe("result-edited-without-script");

    // 5. Direct edit to decisions.jsonl -> critical audit-record-tampered
    await writeFile(join(root, ".psyclaw", "decisions.jsonl"), "{\"id\":\"D1\",\"fake\":true}\n", "utf8");
    const auditTamper = await scanWorkspaceIntegrity(root, { actor: "write" });
    expect(auditTamper.suspiciousEvents).toHaveLength(1);
    expect(auditTamper.suspiciousEvents[0]?.flag).toBe("audit-record-tampered");

    const summary = await readIntegritySummary(root);
    expect(summary.criticalCount).toBe(3);
    expect(summary.rawDataFiles[0]?.intact).toBe(false);
    const md = formatIntegrityReportMarkdown(summary);
    expect(md).toContain("已篡改");
    expect(md).toContain("可疑改动明细");
  });

  it("exports HTML bundle with integrity audit, Word report, and ready-to-rerun ZIP", async () => {
    const root = await makeSampleProject();
    const res = await exportReproBundle(root, {
      formats: ["all"],
      version: "0.35.1-preview.2",
      withData: true,
      includeEnv: false,
    });
    expect(res.htmlPath).toBe("outputs/reproducibility_bundle.html");
    expect(res.docxPath).toBe("outputs/report.docx");
    expect(res.zipPath).toMatch(/^outputs\/.*-pack-.*\.zip$/);
    expect(res.suspiciousChanges).toBe(0);

    const html = await readFile(join(root, res.htmlPath!), "utf8");
    expect(html).toContain("PsyClaw Transparent Reproducibility Bundle");
    expect(html).toContain("改动与防篡改审计");
    expect(html).toContain("原始数据完整无篡改");
    expect(html).toContain("data:image/png;base64,");

    const zipBuf = await readFile(join(root, res.zipPath!));
    const zipStr = zipBuf.toString("latin1");
    expect(zipStr).toContain("data/raw.csv");
    expect(zipStr).toContain("integrity_audit.md");
    expect(zipStr).not.toContain("outputs/reproducibility_bundle.html");

    const ctx = await collectBundleContext(root, { version: "0.35.1-preview.2" });
    const docx = buildFallbackDocxBuffer(ctx.title, ctx.reportMarkdown);
    expect(docx.subarray(0, 2).toString("ascii")).toBe("PK");
    const rendered = renderHtmlBundle(ctx);
    expect(rendered).toContain("葡萄酒化学指标组间差异分析");
  });

  it("keeps new-user help streamlined to 3 steps and 2 command tiers", () => {
    const doc = sessionHelpDocument();
    expect(doc.steps).toHaveLength(3);
    const groups = new Set(doc.commands.map((c) => c.group));
    expect(groups.size).toBe(2);
    expect(doc.commands.some((c) => c.cmd === "/pack")).toBe(true);
  });
});
