import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  buildFallbackDocxBuffer,
  buildPptxBuffer,
  buildPresentationSlides,
  collectBundleContext,
  exportReproBundle,
  markdownToHtml,
  PPTX_THEMES,
  readImageDimensions,
  renderHtmlBundle,
} from "../../src/project/repro-bundle.js";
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
  await mkdir(join(root, "outputs", "figures"), { recursive: true });
  await mkdir(join(root, "outputs", "tables"), { recursive: true });
  await mkdir(join(root, "notes"), { recursive: true });
  await mkdir(join(root, "analysis", "scripts"), { recursive: true });
  await mkdir(join(root, ".psyclaw"), { recursive: true });

  await writeFile(join(root, "outputs", "report.md"), [
    "# 葡萄酒化学指标组间差异分析",
    "",
    "## 摘要",
    "本分析比较三组样本在13项化学指标上的差异。Welch ANOVA 与 Kruskal-Wallis 均显著（p < .001）。",
    "",
    "## 1 研究问题与数据",
    "纳入 178 条无缺失记录，三组样本量分别为 59、71、48。",
    "",
    "## 2 分析方法",
    "采用 Welch 单因素方差分析并进行 Holm 多重检验校正。",
    "",
    "## 3 结果",
    "所有 13 项指标校正后 p < .001，完整统计量见[表1](tables/summary.md)。",
    "",
    "![三组均值及95%置信区间](figures/group_means.png)",
    "",
    "## 4 结论与局限",
    "本结果为探索性组间差异，不能外推因果关系。",
  ].join("\n"), "utf8");

  await writeFile(join(root, "outputs", "figures", "group_means.png"), TINY_PNG);
  await writeFile(join(root, "outputs", "tables", "summary.md"), [
    "| 指标 | F | p_holm |",
    "|---|---|---|",
    "| alcohol | 120.5 | < .001 |",
  ].join("\n"), "utf8");
  await writeFile(join(root, "notes", "practice_comparison.md"), [
    "## 做法对照（逐项记录）",
    "研究者确定的 3 项中，照做 3 项；分析者补充 1 项分析。",
    "### ● 研究者确定的做法（3 项）",
    "| 编号 | 决定 | 做法 |",
    "|---|---|---|",
    "| D1 | 总体模型 | Welch ANOVA |",
  ].join("\n"), "utf8");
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

describe("repro-bundle", () => {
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

  it("generates self-contained HTML, fallback DOCX, and 16:9 PPTX buffers", async () => {
    const root = await makeSampleProject();
    const ctx = await collectBundleContext(root, { version: "0.36.0-preview.1" });
    expect(ctx.figures).toHaveLength(1);
    expect(ctx.tables).toHaveLength(1);
    expect(ctx.scripts).toHaveLength(1);
    expect(ctx.decisionsCount).toBe(2);

    const html = renderHtmlBundle(ctx, "Python 3.11");
    expect(html).toContain("data:image/png;base64,");
    expect(html).toContain("葡萄酒化学指标组间差异分析");
    expect(html).toContain("print(&#39;ok&#39;)");
    expect(html).toContain("实质核查通过");

    const docx = buildFallbackDocxBuffer(ctx.title, ctx.reportMarkdown);
    expect(docx.subarray(0, 2).toString("ascii")).toBe("PK");
    expect(docx.toString("latin1")).toContain("word/document.xml");

    const slides = buildPresentationSlides(ctx);
    expect(slides.length).toBeGreaterThanOrEqual(5);
    expect(slides.some((s) => s.kind === "figure")).toBe(true);
    const pptx = buildPptxBuffer(slides);
    expect(pptx.subarray(0, 2).toString("ascii")).toBe("PK");
    expect(pptx.toString("latin1")).toContain("ppt/presentation.xml");
    expect(pptx.toString("latin1")).toContain("ppt/media/image1.png");
  });

  it("exports all formats end-to-end", async () => {
    const root = await makeSampleProject();
    const res = await exportReproBundle(root, {
      formats: ["all"],
      version: "0.36.0-preview.1",
      includeEnv: false,
    });
    expect(res.htmlPath).toBe("outputs/reproducibility_bundle.html");
    expect(res.docxPath).toBe("outputs/report.docx");
    expect(res.pptxPath).toBe("outputs/presentation.pptx");
    expect(res.pptxSlides).toBeGreaterThanOrEqual(5);
    expect(res.zipPath).toMatch(/^outputs\/.*-pack-.*\.zip$/);
    const html = await readFile(join(root, res.htmlPath!), "utf8");
    expect(html).toContain("PsyClaw Transparent Reproducibility Bundle");
  });

  it("keeps new-user help streamlined to 3 steps and 2 command tiers", () => {
    const doc = sessionHelpDocument();
    expect(doc.steps).toHaveLength(3);
    const groups = new Set(doc.commands.map((c) => c.group));
    expect(groups.size).toBe(2);
    expect(doc.commands.some((c) => c.cmd === "/pack")).toBe(true);
  });

  it("supports all 4 built-in PPTX themes and custom Assertion-Evidence slides", async () => {
    const root = await makeSampleProject();
    expect(PPTX_THEMES).toHaveLength(4);
    for (const t of PPTX_THEMES) {
      const res = await exportReproBundle(root, {
        formats: ["pptx"],
        version: "0.36.0-preview.1",
        pptx: {
          theme: t.id,
          author: "PsyClaw Lab",
          kpis: [
            { value: "N = 178", label: "样本量" },
            { value: "13 项", label: "化学指标" },
            { value: "p < .001", label: "校正显著性" },
          ],
          customSlides: [
            {
              kind: "cards",
              kicker: "01 · OVERVIEW",
              title: "三组葡萄酒在 13 项化学指标上均存在显著差异",
              points: [
                { heading: "研究样本", body: "纳入 178 条完整记录，三组分别为 59 / 71 / 48。" },
                { heading: "统计策略", body: "Welch ANOVA + 跨指标 Holm 校正，辅以 Kruskal-Wallis。" },
              ],
            },
            {
              kind: "figure",
              kicker: "02 · EVIDENCE",
              title: "各组均值与 95% 置信区间清晰分离",
              figureName: "group_means.png",
              takeaway: "全部 13 项指标在组间呈现显著差异，效应方向依指标而异。",
            },
          ],
        },
      });
      expect(res.pptxTheme).toBe(t.id);
      expect(res.pptxSlides).toBe(3);
    }
  });
});
