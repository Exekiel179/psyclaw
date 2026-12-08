/**
 * One-click transparent reproducibility & presentation exporter:
 *   1. Standalone HTML reproducibility bundle (`outputs/reproducibility_bundle.html`)
 *      — zero dependencies, self-contained (base64 figures, tables, practice comparison,
 *        decisions, AI check, forkcheck, scripts, print-ready CSS).
 *   2. Word academic report (`outputs/report.docx`)
 *      — Pandoc primary (with `--resource-path` so figures embed) + zero-dep OpenXML fallback.
 *   3. Academic presentation PPTX (`outputs/presentation.pptx`)
 *      — zero-dep pure-TypeScript 16:9 OpenXML generator (title, overview, methods/decisions,
 *        key findings, aspect-ratio-preserved figure slides, limitations & transparency).
 *   4. Optional ZIP reproducibility pack via `writePack`.
 *
 * Respects `/secret` (`script-only`) rules: protected data files are never read or embedded.
 */
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { basename, dirname, extname, join, relative, resolve, sep } from "node:path";
import { markdownToDocx } from "../core/docx.js";
import { accessFor, loadDataAccess } from "../safety/data-access.js";
import { findReferenceDoc } from "../workflows/publish.js";
import { pythonEnvironment, writePack, zipBuffer } from "./pack.js";

export type ExportFormat = "html" | "docx" | "pptx" | "zip" | "all";
export type PptxThemeId = "academic-navy" | "nature-minimal" | "editorial-warm" | "clean-slate";

export interface PptxThemeMeta {
  id: PptxThemeId;
  name: string;
  tagline: string;
}

export const PPTX_THEMES: readonly PptxThemeMeta[] = [
  { id: "academic-navy", name: "深海学术蓝（默认）", tagline: "深蓝封面 + 冰白卡片 + 青绿点缀，适合答辩与正式汇报" },
  { id: "nature-minimal", name: "顶刊极简白", tagline: "纯白画廊风 + 炭黑排版 + 期刊红线，适合学术会议" },
  { id: "editorial-warm", name: "人文暖纸风", tagline: "暖米纸底 + 深棕标题 + 陶土橙点缀，适合社科与心理汇报" },
  { id: "clean-slate", name: "现代组会青灰", tagline: "青灰封面 + 柔灰底卡片 + 钴蓝强调，适合实验室组会" },
] as const;

export interface PptxCustomSlide {
  kind: "cards" | "figure";
  kicker?: string;
  title: string;
  points?: Array<{ heading?: string; body: string }>;
  figureName?: string;
  takeaway?: string;
}

export interface PptxOptions {
  theme?: PptxThemeId;
  title?: string;
  subtitle?: string;
  author?: string;
  kpis?: Array<{ value: string; label: string }>;
  customSlides?: PptxCustomSlide[];
}

export interface BundleFigure {
  rel: string;
  abs: string;
  name: string;
  ext: ".png" | ".jpg" | ".jpeg" | ".svg";
  mime: string;
  caption?: string;
  data: Buffer;
  width?: number;
  height?: number;
}

export interface BundleTable {
  rel: string;
  name: string;
  markdown: string;
}

export interface BundleScript {
  rel: string;
  name: string;
  content: string;
}

export interface BundleContext {
  root: string;
  project: string;
  version: string;
  now: Date;
  title: string;
  reportRel: string | null;
  reportMarkdown: string;
  practiceComparison: string;
  aiCheck: string;
  handoff: string;
  decisionsMd: string;
  planMd: string;
  forkcheckTable: string;
  decisionsCount: number;
  intentCount: number;
  figures: BundleFigure[];
  tables: BundleTable[];
  scripts: BundleScript[];
  skippedSecret: string[];
}

export interface ExportBundleResult {
  project: string;
  htmlPath?: string;
  docxPath?: string;
  docxEngine?: "pandoc" | "builtin";
  pptxPath?: string;
  pptxSlides?: number;
  pptxTheme?: PptxThemeId;
  zipPath?: string;
  zipBytes?: number;
  figuresIncluded: number;
  tablesIncluded: number;
  scriptsIncluded: number;
  warnings: string[];
}

const posix = (p: string) => p.split(sep).join("/");

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function escapeXml(text: string): string {
  // Strip illegal XML 1.0 control chars (except \t \n \r)
  const clean = text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "");
  return clean
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

/** Read PNG or JPEG pixel dimensions directly from header bytes (no external deps). */
export function readImageDimensions(buf: Buffer, ext: string): { width: number; height: number } | undefined {
  if (ext === ".png" && buf.length >= 24 && buf.readUInt32BE(0) === 0x89504e47) {
    const width = buf.readUInt32BE(16);
    const height = buf.readUInt32BE(20);
    if (width > 0 && height > 0) return { width, height };
  }
  if ((ext === ".jpg" || ext === ".jpeg") && buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) { i++; continue; }
      const marker = buf[i + 1];
      if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
        const height = buf.readUInt16BE(i + 5);
        const width = buf.readUInt16BE(i + 7);
        if (width > 0 && height > 0) return { width, height };
        break;
      }
      const segLen = buf.readUInt16BE(i + 2);
      if (segLen < 2) break;
      i += 2 + segLen;
    }
  }
  return undefined;
}

async function readIfAllowed(root: string, rel: string, access: Awaited<ReturnType<typeof loadDataAccess>>["entries"], skippedSecret: string[]): Promise<string> {
  if (accessFor(rel, access) === "script-only") {
    skippedSecret.push(rel);
    return "";
  }
  const abs = join(root, rel);
  if (!existsSync(abs)) return "";
  try {
    return await readFile(abs, "utf8");
  } catch {
    return "";
  }
}

async function countJsonlLines(root: string, rel: string): Promise<number> {
  const abs = join(root, rel);
  if (!existsSync(abs)) return 0;
  try {
    const text = await readFile(abs, "utf8");
    return text.split(/\r?\n/).filter((l) => l.trim().startsWith("{")).length;
  } catch {
    return 0;
  }
}

async function findPrimaryReport(root: string): Promise<string | null> {
  const direct = [
    "outputs/report.md",
    "results/report.md",
    "analysis/report.md",
    "notes/manuscript.md",
  ];
  for (const rel of direct) {
    if (existsSync(join(root, rel))) return rel;
  }
  for (const dir of ["paper", "outputs", "analysis/results"]) {
    const abs = join(root, dir);
    if (!existsSync(abs)) continue;
    try {
      const names = (await readdir(abs)).sort();
      const match = names.find((n) => /\.md$/i.test(n) && (dir === "paper" || /report/i.test(n)));
      if (match) return `${dir}/${match}`;
    } catch { /* ignore */ }
  }
  return null;
}

/** Extract markdown image captions (`![caption](path)`) from report text to label figure slides. */
function extractFigureCaptions(markdown: string): Map<string, string> {
  const map = new Map<string, string>();
  const re = /!\[([^\]]*)\]\(([^)]+)\)/g;
  for (const m of markdown.matchAll(re)) {
    const caption = (m[1] ?? "").trim();
    const target = (m[2] ?? "").trim();
    if (!caption || !target) continue;
    map.set(basename(target).toLowerCase(), caption);
  }
  return map;
}

function csvToMarkdownTable(csv: string, maxRows = 25): string {
  const lines = csv.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length === 0) return "";
  const parseRow = (line: string): string[] => {
    const cells: string[] = [];
    let cur = "";
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') { cur += '"'; i++; }
        else inQuotes = !inQuotes;
      } else if (ch === "," && !inQuotes) {
        cells.push(cur.trim());
        cur = "";
      } else {
        cur += ch;
      }
    }
    cells.push(cur.trim());
    return cells;
  };
  const header = parseRow(lines[0] ?? "");
  const rows = lines.slice(1, maxRows + 1).map(parseRow);
  const out = [
    `| ${header.join(" | ")} |`,
    `| ${header.map(() => "---").join(" | ")} |`,
    ...rows.map((r) => `| ${header.map((_, idx) => (r[idx] ?? "").replaceAll("|", "\\|")).join(" | ")} |`),
  ];
  if (lines.length - 1 > maxRows) {
    out.push("", `*（共 ${lines.length - 1} 行，此处预览前 ${maxRows} 行）*`);
  }
  return out.join("\n");
}

/** Collect all safe project artifacts for export. */
export async function collectBundleContext(root: string, options: { version: string; now?: Date }): Promise<BundleContext> {
  const now = options.now ?? new Date();
  const project = basename(resolve(root));
  const { entries: access } = await loadDataAccess(root);
  const skippedSecret: string[] = [];

  const reportRel = await findPrimaryReport(root);
  const reportMarkdown = reportRel ? await readIfAllowed(root, reportRel, access, skippedSecret) : "";
  const practiceComparison = await readIfAllowed(root, "notes/practice_comparison.md", access, skippedSecret);
  const aiCheck = await readIfAllowed(root, "notes/ai_check.md", access, skippedSecret);
  const handoff = await readIfAllowed(root, "notes/HANDOFF.md", access, skippedSecret);
  const decisionsMd = await readIfAllowed(root, "notes/decisions.md", access, skippedSecret);
  const planMd = await readIfAllowed(root, "notes/plan.md", access, skippedSecret);
  const forkcheckTable = await readIfAllowed(root, ".psyclaw/forkcheck/fork_check/decisions_table.md", access, skippedSecret);
  const decisionsCount = await countJsonlLines(root, ".psyclaw/decisions.jsonl");
  const intentCount = await countJsonlLines(root, ".psyclaw/intent.jsonl");

  const titleMatch = reportMarkdown.match(/^#\s+(.+)$/m);
  const title = titleMatch?.[1] ? titleMatch[1].trim() : `${project} 研究分析与复现报告`;

  const captions = extractFigureCaptions(reportMarkdown);
  const figures: BundleFigure[] = [];
  const seenFig = new Set<string>();
  for (const dir of ["outputs/figures", "results/figures", "analysis/figures"]) {
    const absDir = join(root, dir);
    if (!existsSync(absDir)) continue;
    let names: string[];
    try { names = (await readdir(absDir)).sort(); } catch { continue; }
    for (const name of names) {
      const ext = extname(name).toLowerCase();
      if (ext !== ".png" && ext !== ".jpg" && ext !== ".jpeg" && ext !== ".svg") continue;
      const rel = `${dir}/${name}`;
      if (seenFig.has(rel)) continue;
      if (accessFor(rel, access) === "script-only") { skippedSecret.push(rel); continue; }
      const abs = join(root, rel);
      try {
        const info = await stat(abs);
        if (!info.isFile() || info.size > 20 * 1024 * 1024) continue;
        const data = await readFile(abs);
        const dims = readImageDimensions(data, ext);
        const mime = ext === ".svg" ? "image/svg+xml" : ext === ".png" ? "image/png" : "image/jpeg";
        const caption = captions.get(name.toLowerCase());
        figures.push({
          rel,
          abs,
          name,
          ext: ext as BundleFigure["ext"],
          mime,
          ...(caption ? { caption } : {}),
          data,
          ...(dims ? { width: dims.width, height: dims.height } : {}),
        });
        seenFig.add(rel);
      } catch { /* ignore unreadable figure */ }
    }
  }

  const tables: BundleTable[] = [];
  for (const dir of ["outputs/tables", "results/tables"]) {
    const absDir = join(root, dir);
    if (!existsSync(absDir)) continue;
    let names: string[];
    try { names = (await readdir(absDir)).sort(); } catch { continue; }
    const mdNames = new Set(names.filter((n) => n.endsWith(".md")).map((n) => n.slice(0, -3)));
    for (const name of names) {
      const rel = `${dir}/${name}`;
      if (accessFor(rel, access) === "script-only") { skippedSecret.push(rel); continue; }
      if (name.endsWith(".md")) {
        const content = await readIfAllowed(root, rel, access, skippedSecret);
        if (content.trim()) tables.push({ rel, name, markdown: content });
      } else if (name.endsWith(".csv") && !mdNames.has(name.slice(0, -4))) {
        const content = await readIfAllowed(root, rel, access, skippedSecret);
        const md = csvToMarkdownTable(content);
        if (md) tables.push({ rel, name, markdown: md });
      }
    }
  }

  const scripts: BundleScript[] = [];
  const scriptsDir = join(root, "analysis/scripts");
  if (existsSync(scriptsDir)) {
    try {
      const names = (await readdir(scriptsDir)).sort();
      for (const name of names) {
        if (!/\.(py|r|R|jl|sh|m)$/i.test(name)) continue;
        const rel = `analysis/scripts/${name}`;
        const content = await readIfAllowed(root, rel, access, skippedSecret);
        if (content.trim()) scripts.push({ rel, name, content });
      }
    } catch { /* ignore */ }
  }

  return {
    root,
    project,
    version: options.version,
    now,
    title,
    reportRel,
    reportMarkdown,
    practiceComparison,
    aiCheck,
    handoff,
    decisionsMd,
    planMd,
    forkcheckTable,
    decisionsCount,
    intentCount,
    figures,
    tables,
    scripts,
    skippedSecret,
  };
}

// ---------------------------------------------------------------------------
// 1. Standalone HTML Reproducibility Bundle
// ---------------------------------------------------------------------------

function renderInlineMarkdown(text: string, figureByBase: Map<string, BundleFigure>): string {
  // Handle inline images first: ![alt](src)
  let out = "";
  let idx = 0;
  const imgRe = /!\[([^\]]*)\]\(([^)]+)\)/g;
  for (const m of text.matchAll(imgRe)) {
    const start = m.index ?? 0;
    out += renderInlineText(text.slice(idx, start));
    const alt = escapeHtml((m[1] ?? "").trim());
    const src = (m[2] ?? "").trim();
    const fig = figureByBase.get(basename(src).toLowerCase());
    if (fig) {
      const b64 = fig.data.toString("base64");
      out += `<figure class="inline-fig"><img src="data:${fig.mime};base64,${b64}" alt="${alt}" onclick="openLightbox(this.src, this.alt)" /><figcaption>${alt || escapeHtml(fig.name)}</figcaption></figure>`;
    } else {
      out += `<span class="missing-fig">[图：${alt || escapeHtml(src)}]</span>`;
    }
    idx = start + m[0].length;
  }
  out += renderInlineText(text.slice(idx));
  return out;
}

function renderInlineText(raw: string): string {
  // Split by inline code spans so we don't format inside `...`
  const parts = raw.split(/(`[^`]+`)/g);
  return parts.map((part) => {
    if (part.startsWith("`") && part.endsWith("`") && part.length >= 2) {
      return `<code>${escapeHtml(part.slice(1, -1))}</code>`;
    }
    let s = escapeHtml(part);
    // Links [label](href)
    s = s.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_m, label: string, href: string) => {
      if (/^tables\//i.test(href) || /tables\/[^/]+\.(md|csv)$/i.test(href)) {
        const anchor = `table-${basename(href).replace(/[^a-zA-Z0-9_-]/g, "-")}`;
        return `<a href="#${anchor}" onclick="switchTab('artifacts')">${label}</a>`;
      }
      if (/^https?:\/\//i.test(href)) {
        return `<a href="${href}" target="_blank" rel="noopener noreferrer">${label}</a>`;
      }
      return `<span class="ref-link">${label}</span>`;
    });
    s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    s = s.replace(/\*([^*]+)\*/g, "<em>$1</em>");
    // Highlight PsyClaw status markers
    s = s.replace(/●\s*研究者确定的做法/g, '<span class="badge badge-solid">● 研究者确定</span>');
    s = s.replace(/○\s*分析者补充的分析/g, '<span class="badge badge-info">○ 分析者补充</span>');
    s = s.replace(/○\s*分析中改动的做法/g, '<span class="badge badge-warn">○ 分析中改动</span>');
    s = s.replace(/◐\s*按惯例确定的做法/g, '<span class="badge badge-muted">◐ 按惯例确定</span>');
    return s;
  }).join("");
}

export function markdownToHtml(markdown: string, figures: BundleFigure[] = []): string {
  const figureByBase = new Map<string, BundleFigure>();
  for (const fig of figures) figureByBase.set(fig.name.toLowerCase(), fig);

  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const out: string[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i] ?? "";
    if (!line.trim()) { i++; continue; }

    // Fenced code block
    if (/^```/.test(line.trim())) {
      const lang = line.trim().slice(3).trim();
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !/^```/.test((lines[i] ?? "").trim())) {
        codeLines.push(lines[i] ?? "");
        i++;
      }
      i++; // skip closing fence
      out.push(`<pre><code class="lang-${escapeHtml(lang)}">${escapeHtml(codeLines.join("\n"))}</code></pre>`);
      continue;
    }

    // Heading
    const heading = line.match(/^(#{1,4})\s+(.+)$/);
    if (heading?.[1] && heading[2]) {
      const level = heading[1].length;
      out.push(`<h${level}>${renderInlineMarkdown(heading[2].trim(), figureByBase)}</h${level}>`);
      i++;
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(line.trim())) {
      out.push("<hr />");
      i++;
      continue;
    }

    // GFM Pipe Table
    if (line.trim().startsWith("|") && i + 1 < lines.length && /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1] ?? "")) {
      const splitCells = (row: string) =>
        row.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());
      const headers = splitCells(line);
      i += 2; // skip header + separator
      const rows: string[][] = [];
      while (i < lines.length && (lines[i] ?? "").trim().startsWith("|")) {
        rows.push(splitCells(lines[i] ?? ""));
        i++;
      }
      out.push(
        '<div class="table-wrap"><table><thead><tr>' +
        headers.map((h) => `<th>${renderInlineMarkdown(h, figureByBase)}</th>`).join("") +
        "</tr></thead><tbody>" +
        rows.map((r) => "<tr>" + headers.map((_, col) => `<td>${renderInlineMarkdown(r[col] ?? "", figureByBase)}</td>`).join("") + "</tr>").join("") +
        "</tbody></table></div>",
      );
      continue;
    }

    // Blockquote
    if (line.trim().startsWith(">")) {
      const qLines: string[] = [];
      while (i < lines.length && (lines[i] ?? "").trim().startsWith(">")) {
        qLines.push((lines[i] ?? "").trim().replace(/^>\s?/, ""));
        i++;
      }
      out.push(`<blockquote>${qLines.map((l) => renderInlineMarkdown(l, figureByBase)).join("<br />")}</blockquote>`);
      continue;
    }

    // Unordered list
    if (/^\s*[-*]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i] ?? "")) {
        items.push((lines[i] ?? "").replace(/^\s*[-*]\s+/, ""));
        i++;
      }
      out.push("<ul>" + items.map((it) => `<li>${renderInlineMarkdown(it, figureByBase)}</li>`).join("") + "</ul>");
      continue;
    }

    // Ordered list
    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i] ?? "")) {
        items.push((lines[i] ?? "").replace(/^\s*\d+\.\s+/, ""));
        i++;
      }
      out.push("<ol>" + items.map((it) => `<li>${renderInlineMarkdown(it, figureByBase)}</li>`).join("") + "</ol>");
      continue;
    }

    // Paragraph (coalesce contiguous plain lines)
    const pLines: string[] = [line];
    i++;
    while (
      i < lines.length &&
      (lines[i] ?? "").trim() &&
      !/^(#{1,4}\s|```|>|\s*[-*]\s+|\s*\d+\.\s+|\||-{3,}$)/.test(lines[i] ?? "")
    ) {
      pLines.push(lines[i] ?? "");
      i++;
    }
    out.push(`<p>${renderInlineMarkdown(pLines.join(" "), figureByBase)}</p>`);
  }

  return out.join("\n");
}

export function renderHtmlBundle(ctx: BundleContext, envText?: string): string {
  const dateStr = ctx.now.toISOString().slice(0, 16).replace("T", " ") + " UTC";
  const reportHtml = ctx.reportMarkdown
    ? markdownToHtml(ctx.reportMarkdown, ctx.figures)
    : '<p class="empty-note">当前项目尚未生成报告文件（outputs/report.md）。</p>';

  const practiceHtml = ctx.practiceComparison
    ? markdownToHtml(ctx.practiceComparison, ctx.figures)
    : '<p class="empty-note">当前项目暂无做法对照记录（notes/practice_comparison.md）。</p>';

  const decisionsHtml = ctx.decisionsMd
    ? `<details class="fold-block"><summary>完整决策记录（notes/decisions.md）</summary>${markdownToHtml(ctx.decisionsMd, ctx.figures)}</details>`
    : "";

  const planHtml = ctx.planMd
    ? `<details class="fold-block"><summary>分析方案原文（notes/plan.md）</summary>${markdownToHtml(ctx.planMd, ctx.figures)}</details>`
    : "";

  const verifyParts: string[] = [];
  if (ctx.aiCheck) verifyParts.push(`<section class="card"><h2>AI 核查记录</h2>${markdownToHtml(ctx.aiCheck, ctx.figures)}</section>`);
  if (ctx.forkcheckTable) verifyParts.push(`<section class="card"><h2>稳健性与分叉路径检验（Forkcheck）</h2>${markdownToHtml(ctx.forkcheckTable, ctx.figures)}</section>`);
  if (ctx.handoff) verifyParts.push(`<section class="card"><h2>交接与人审记录（HANDOFF）</h2>${markdownToHtml(ctx.handoff, ctx.figures)}</section>`);
  const verifyHtml = verifyParts.length
    ? verifyParts.join("\n")
    : '<section class="card"><p class="empty-note">当前项目暂无核查或交接记录。</p></section>';

  const figCards = ctx.figures.length
    ? `<div class="fig-grid">${ctx.figures.map((f) => {
        const b64 = f.data.toString("base64");
        const dims = f.width && f.height ? `${f.width} × ${f.height}` : f.ext.slice(1).toUpperCase();
        return `<figure class="fig-card">
          <img src="data:${f.mime};base64,${b64}" alt="${escapeHtml(f.caption ?? f.name)}" onclick="openLightbox(this.src, this.alt)" />
          <figcaption><strong>${escapeHtml(f.name)}</strong> <span class="meta-dim">${dims}</span>${f.caption ? `<div class="fig-cap">${escapeHtml(f.caption)}</div>` : ""}</figcaption>
        </figure>`;
      }).join("")}</div>`
    : '<p class="empty-note">未发现图表文件（outputs/figures/）。</p>';

  const tableCards = ctx.tables.length
    ? ctx.tables.map((t) => {
        const anchor = `table-${t.name.replace(/[^a-zA-Z0-9_-]/g, "-")}`;
        return `<div class="table-section" id="${anchor}"><h3>${escapeHtml(t.name)}</h3>${markdownToHtml(t.markdown, ctx.figures)}</div>`;
      }).join("\n")
    : '<p class="empty-note">未发现结果表文件（outputs/tables/）。</p>';

  const scriptCards = ctx.scripts.length
    ? ctx.scripts.map((s) => `<details class="fold-block" open><summary><code>${escapeHtml(s.rel)}</code></summary><pre><code>${escapeHtml(s.content)}</code></pre></details>`).join("\n")
    : '<p class="empty-note">未发现分析脚本（analysis/scripts/）。</p>';

  const envBlock = envText
    ? `<details class="fold-block"><summary>Python 运行环境（environment.txt）</summary><pre><code>${escapeHtml(envText)}</code></pre></details>`
    : "";

  const secretNotice = ctx.skippedSecret.length
    ? `<div class="secret-banner">隐私保护：${ctx.skippedSecret.length} 个受 <code>/secret</code> 保护的文件未纳入本复现包。</div>`
    : "";

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${escapeHtml(ctx.title)} — PsyClaw 透明复现包</title>
<style>
  :root {
    --bg: #f8fafc;
    --surface: #ffffff;
    --ink: #0f172a;
    --muted: #475569;
    --border: #e2e8f0;
    --accent: #0f766e;
    --accent-soft: #f0fdfa;
    --navy: #0f172a;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Segoe UI", Roboto, sans-serif;
    color: var(--ink);
    background: var(--bg);
    line-height: 1.7;
    font-size: 15px;
  }
  header.hero {
    background: linear-gradient(135deg, #0f172a 0%, #134e4a 100%);
    color: #fff;
    padding: 28px 32px 22px;
  }
  .hero-inner { max-width: 1080px; margin: 0 auto; }
  .hero-top { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; flex-wrap: wrap; }
  .eyebrow { font-size: 12px; letter-spacing: .08em; text-transform: uppercase; color: #5eead4; font-weight: 600; margin-bottom: 6px; }
  .hero h1 { margin: 0 0 10px; font-size: 26px; line-height: 1.3; font-weight: 700; }
  .meta-row { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; }
  .pill { background: rgba(255,255,255,.12); border: 1px solid rgba(255,255,255,.2); padding: 3px 10px; border-radius: 999px; font-size: 12px; color: #e2e8f0; }
  .print-btn {
    background: #14b8a6; color: #042f2e; border: none; border-radius: 8px;
    padding: 8px 16px; font-size: 13px; font-weight: 600; cursor: pointer;
  }
  .print-btn:hover { background: #2dd4bf; }
  nav.tabs {
    background: var(--surface);
    border-bottom: 1px solid var(--border);
    position: sticky; top: 0; z-index: 20;
  }
  .tabs-inner { max-width: 1080px; margin: 0 auto; display: flex; gap: 4px; overflow-x: auto; padding: 0 24px; }
  .tab-btn {
    background: none; border: none; border-bottom: 2.5px solid transparent;
    padding: 13px 16px; font-size: 14px; font-weight: 600; color: var(--muted);
    cursor: pointer; white-space: nowrap;
  }
  .tab-btn.active { color: var(--accent); border-bottom-color: var(--accent); }
  main { max-width: 1080px; margin: 24px auto 64px; padding: 0 24px; }
  .panel { display: none; }
  .panel.active { display: block; }
  .card {
    background: var(--surface); border: 1px solid var(--border); border-radius: 12px;
    padding: 28px 32px; margin-bottom: 20px; box-shadow: 0 1px 2px rgba(15,23,42,.04);
  }
  h1, h2, h3, h4 { color: var(--navy); line-height: 1.35; }
  .card h1 { font-size: 22px; margin-top: 0; border-bottom: 1px solid var(--border); padding-bottom: 10px; }
  .card h2 { font-size: 18px; margin-top: 26px; padding-left: 10px; border-left: 3.5px solid var(--accent); }
  .card h3 { font-size: 15.5px; margin-top: 20px; }
  p { margin: 10px 0; }
  code { background: #f1f5f9; padding: 1.5px 5px; border-radius: 4px; font-size: 13px; font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; }
  pre { background: #0f172a; color: #e2e8f0; padding: 16px; border-radius: 8px; overflow-x: auto; font-size: 12.5px; line-height: 1.55; }
  pre code { background: none; color: inherit; padding: 0; }
  .table-wrap { overflow-x: auto; margin: 14px 0; }
  table { border-collapse: collapse; width: 100%; font-size: 13.5px; }
  th, td { border-bottom: 1px solid var(--border); padding: 8px 10px; text-align: left; vertical-align: top; }
  thead th { background: #f8fafc; border-top: 2px solid var(--navy); border-bottom: 1.5px solid var(--navy); font-weight: 600; color: var(--navy); }
  tbody tr:hover { background: #f8fafc; }
  blockquote { border-left: 3px solid var(--accent); margin: 12px 0; padding: 6px 14px; background: var(--accent-soft); color: #134e4a; border-radius: 0 6px 6px 0; }
  .inline-fig { margin: 18px 0; text-align: center; }
  .inline-fig img { max-width: 100%; height: auto; border: 1px solid var(--border); border-radius: 8px; cursor: zoom-in; }
  .inline-fig figcaption { font-size: 13px; color: var(--muted); margin-top: 6px; }
  .fig-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(360px, 1fr)); gap: 18px; }
  .fig-card { margin: 0; background: #fff; border: 1px solid var(--border); border-radius: 10px; overflow: hidden; }
  .fig-card img { width: 100%; height: auto; display: block; cursor: zoom-in; background: #fff; }
  .fig-card figcaption { padding: 10px 14px; border-top: 1px solid var(--border); font-size: 13px; }
  .meta-dim { color: var(--muted); font-size: 12px; margin-left: 6px; }
  .fig-cap { color: var(--muted); margin-top: 4px; }
  .badge { display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 12px; font-weight: 600; }
  .badge-solid { background: #ccfbf1; color: #115e59; }
  .badge-info { background: #e0f2fe; color: #075985; }
  .badge-warn { background: #fef3c7; color: #92400e; }
  .badge-muted { background: #f1f5f9; color: #475569; }
  .fold-block { border: 1px solid var(--border); border-radius: 8px; padding: 10px 14px; margin: 12px 0; background: #fcfdfd; }
  .fold-block summary { cursor: pointer; font-weight: 600; color: var(--navy); }
  .secret-banner { background: #fef2f2; border: 1px solid #fecaca; color: #991b1b; padding: 10px 14px; border-radius: 8px; margin-bottom: 16px; font-size: 13px; }
  .empty-note { color: var(--muted); font-style: italic; }
  .table-section { margin-bottom: 28px; }
  #lightbox {
    display: none; position: fixed; inset: 0; background: rgba(15,23,42,.85); z-index: 100;
    align-items: center; justify-content: center; flex-direction: column; padding: 24px; cursor: zoom-out;
  }
  #lightbox.open { display: flex; }
  #lightbox img { max-width: 94vw; max-height: 84vh; background: #fff; border-radius: 8px; }
  #lightbox p { color: #e2e8f0; margin-top: 10px; font-size: 14px; }
  footer { text-align: center; color: var(--muted); font-size: 12.5px; padding: 16px; }
  @media print {
    nav.tabs, .print-btn, #lightbox { display: none !important; }
    .panel { display: block !important; page-break-after: auto; }
    .card { box-shadow: none; border: none; padding: 8px 0; }
    body { background: #fff; font-size: 11pt; }
  }
</style>
</head>
<body>
<header class="hero">
  <div class="hero-inner">
    <div class="hero-top">
      <div>
        <div class="eyebrow">PsyClaw Transparent Reproducibility Bundle</div>
        <h1>${escapeHtml(ctx.title)}</h1>
      </div>
      <button class="print-btn" onclick="window.print()">打印 / 另存 PDF</button>
    </div>
    <div class="meta-row">
      <span class="pill">项目：${escapeHtml(ctx.project)}</span>
      <span class="pill">生成时间：${escapeHtml(dateStr)}</span>
      <span class="pill">PsyClaw ${escapeHtml(ctx.version)}</span>
      <span class="pill">决策记录 ${ctx.decisionsCount} 条</span>
      <span class="pill">图表 ${ctx.figures.length} 张</span>
      <span class="pill">结果表 ${ctx.tables.length} 张</span>
      <span class="pill">脚本 ${ctx.scripts.length} 个</span>
    </div>
  </div>
</header>

<nav class="tabs">
  <div class="tabs-inner">
    <button class="tab-btn active" data-tab="report" onclick="switchTab('report')">核心报告</button>
    <button class="tab-btn" data-tab="practice" onclick="switchTab('practice')">做法对照与决策</button>
    <button class="tab-btn" data-tab="verify" onclick="switchTab('verify')">核查与稳健性</button>
    <button class="tab-btn" data-tab="artifacts" onclick="switchTab('artifacts')">图表与结果表</button>
    <button class="tab-btn" data-tab="scripts" onclick="switchTab('scripts')">复现脚本与环境</button>
  </div>
</nav>

<main>
  ${secretNotice}
  <div class="panel active" id="tab-report">
    <article class="card">${reportHtml}</article>
  </div>
  <div class="panel" id="tab-practice">
    <section class="card">${practiceHtml}${decisionsHtml}${planHtml}</section>
  </div>
  <div class="panel" id="tab-verify">
    ${verifyHtml}
  </div>
  <div class="panel" id="tab-artifacts">
    <section class="card"><h2>图表画廊（点击放大）</h2>${figCards}</section>
    <section class="card"><h2>完整结果表</h2>${tableCards}</section>
  </div>
  <div class="panel" id="tab-scripts">
    <section class="card"><h2>可复现分析脚本</h2>${scriptCards}${envBlock}</section>
  </div>
</main>

<div id="lightbox" onclick="this.classList.remove('open')">
  <img id="lightbox-img" src="" alt="" />
  <p id="lightbox-cap"></p>
</div>

<footer>由 PsyClaw ${escapeHtml(ctx.version)} 一键生成 · 单文件离线可读 · 可直接提交审稿人、导师或 OSF</footer>

<script>
function switchTab(id) {
  document.querySelectorAll('.panel').forEach(p => p.classList.remove('active'));
  document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
  const panel = document.getElementById('tab-' + id);
  const btn = document.querySelector('.tab-btn[data-tab="' + id + '"]');
  if (panel) panel.classList.add('active');
  if (btn) btn.classList.add('active');
}
function openLightbox(src, alt) {
  document.getElementById('lightbox-img').src = src;
  document.getElementById('lightbox-cap').textContent = alt || '';
  document.getElementById('lightbox').classList.add('open');
}
</script>
</body>
</html>`;
}

// ---------------------------------------------------------------------------
// 2. Word (.docx) — Pandoc primary + zero-dep OpenXML fallback
// ---------------------------------------------------------------------------

/** Minimal valid OpenXML .docx built with zipBuffer when Pandoc is unavailable. */
export function buildFallbackDocxBuffer(title: string, markdown: string): Buffer {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const bodyParts: string[] = [];

  const para = (text: string, style?: string, bold?: boolean) => {
    const pPr = style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : "";
    const rPr = bold ? "<w:rPr><w:b/></w:rPr>" : "";
    return `<w:p>${pPr}<w:r>${rPr}<w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r></w:p>`;
  };

  let i = 0;
  while (i < lines.length) {
    const line = lines[i] ?? "";
    if (!line.trim()) { i++; continue; }
    const h = line.match(/^(#{1,3})\s+(.+)$/);
    if (h?.[1] && h[2]) {
      bodyParts.push(para(h[2].trim(), `Heading${h[1].length}`, true));
      i++;
      continue;
    }
    if (line.trim().startsWith("|") && i + 1 < lines.length && /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1] ?? "")) {
      const splitCells = (row: string) => row.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());
      const header = splitCells(line);
      i += 2;
      const rows: string[][] = [header];
      while (i < lines.length && (lines[i] ?? "").trim().startsWith("|")) {
        rows.push(splitCells(lines[i] ?? ""));
        i++;
      }
      const trs = rows.map((r, rIdx) =>
        "<w:tr>" +
        header.map((_, cIdx) => `<w:tc>${para(r[cIdx] ?? "", undefined, rIdx === 0)}</w:tc>`).join("") +
        "</w:tr>",
      ).join("");
      bodyParts.push(`<w:tbl><w:tblPr><w:tblBorders><w:top w:val="single" w:sz="6" w:color="0F172A"/><w:bottom w:val="single" w:sz="6" w:color="0F172A"/><w:insideH w:val="single" w:sz="4" w:color="CBD5E1"/></w:tblBorders></w:tblPr>${trs}</w:tbl>`);
      continue;
    }
    if (/^\s*[-*]\s+/.test(line)) {
      bodyParts.push(para(`• ${line.replace(/^\s*[-*]\s+/, "")}`));
      i++;
      continue;
    }
    bodyParts.push(para(line.replace(/\*\*([^*]+)\*\*/g, "$1").replace(/`([^`]+)`/g, "$1")));
    i++;
  }

  if (bodyParts.length === 0) bodyParts.push(para(title, "Heading1", true));

  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
</Types>`;

  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

  const docRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:rPr><w:b/><w:sz w:val="32"/><w:color w:val="0F172A"/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:rPr><w:b/><w:sz w:val="26"/><w:color w:val="0F766E"/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:rPr><w:b/><w:sz w:val="22"/><w:color w:val="1E293B"/></w:rPr></w:style>
</w:styles>`;

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    ${bodyParts.join("\n    ")}
    <w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr>
  </w:body>
</w:document>`;

  return zipBuffer([
    { name: "[Content_Types].xml", data: Buffer.from(contentTypes, "utf8") },
    { name: "_rels/.rels", data: Buffer.from(rels, "utf8") },
    { name: "word/_rels/document.xml.rels", data: Buffer.from(docRels, "utf8") },
    { name: "word/styles.xml", data: Buffer.from(styles, "utf8") },
    { name: "word/document.xml", data: Buffer.from(documentXml, "utf8") },
  ]);
}

// ---------------------------------------------------------------------------
// 3. Zero-Dependency Academic PPTX Generator (16:9 Widescreen, 4 Built-in Themes)
// ---------------------------------------------------------------------------

interface ThemePalette {
  coverBg: string;
  coverPanel: string;
  coverTitle: string;
  coverSubtitle: string;
  coverEyebrow: string;
  coverMetaBg: string;
  coverMetaText: string;
  slideBg: string;
  cardBg: string;
  cardBorder: string;
  titleColor: string;
  kickerColor: string;
  bodyColor: string;
  mutedColor: string;
  accent: string;
  accentSoft: string;
  accentSoftText: string;
  divider: string;
  calloutBg: string;
}

const THEME_PALETTES: Record<PptxThemeId, ThemePalette> = {
  "academic-navy": {
    coverBg: "0F172A",
    coverPanel: "1E293B",
    coverTitle: "FFFFFF",
    coverSubtitle: "CBD5E1",
    coverEyebrow: "5EEAD4",
    coverMetaBg: "1E293B",
    coverMetaText: "E2E8F0",
    slideBg: "F8FAFC",
    cardBg: "FFFFFF",
    cardBorder: "E2E8F0",
    titleColor: "0F172A",
    kickerColor: "0F766E",
    bodyColor: "1E293B",
    mutedColor: "64748B",
    accent: "0F766E",
    accentSoft: "CCFBF1",
    accentSoftText: "115E59",
    divider: "CBD5E1",
    calloutBg: "F0FDFA",
  },
  "nature-minimal": {
    coverBg: "FFFFFF",
    coverPanel: "F3F4F6",
    coverTitle: "111827",
    coverSubtitle: "4B5563",
    coverEyebrow: "B91C1C",
    coverMetaBg: "F3F4F6",
    coverMetaText: "374151",
    slideBg: "FFFFFF",
    cardBg: "F9FAFB",
    cardBorder: "E5E7EB",
    titleColor: "111827",
    kickerColor: "B91C1C",
    bodyColor: "1F2937",
    mutedColor: "6B7280",
    accent: "B91C1C",
    accentSoft: "FEE2E2",
    accentSoftText: "991B1B",
    divider: "E5E7EB",
    calloutBg: "FEF2F2",
  },
  "editorial-warm": {
    coverBg: "FAF7F2",
    coverPanel: "292524",
    coverTitle: "1C1917",
    coverSubtitle: "57534E",
    coverEyebrow: "B45309",
    coverMetaBg: "F3EDE2",
    coverMetaText: "44403C",
    slideBg: "FAF7F2",
    cardBg: "FFFFFF",
    cardBorder: "E7E5E4",
    titleColor: "1C1917",
    kickerColor: "B45309",
    bodyColor: "292524",
    mutedColor: "78716C",
    accent: "B45309",
    accentSoft: "FEF3C7",
    accentSoftText: "92400E",
    divider: "D6D3D1",
    calloutBg: "FFFBEB",
  },
  "clean-slate": {
    coverBg: "1E293B",
    coverPanel: "1E3A8A",
    coverTitle: "FFFFFF",
    coverSubtitle: "CBD5E1",
    coverEyebrow: "38BDF8",
    coverMetaBg: "334155",
    coverMetaText: "F1F5F9",
    slideBg: "F1F5F9",
    cardBg: "FFFFFF",
    cardBorder: "CBD5E1",
    titleColor: "0F172A",
    kickerColor: "2563EB",
    bodyColor: "1E293B",
    mutedColor: "64748B",
    accent: "2563EB",
    accentSoft: "DBEAFE",
    accentSoftText: "1E40AF",
    divider: "CBD5E1",
    calloutBg: "EFF6FF",
  },
};

export interface CardPoint {
  heading?: string;
  body: string;
}

export interface SlideSpec {
  kind: "cover" | "overview" | "cards" | "figure";
  kicker?: string;
  title: string;
  subtitle?: string;
  kpis?: Array<{ value: string; label: string }>;
  points?: CardPoint[];
  figure?: BundleFigure;
  takeaway?: string;
  footer?: string;
  metaPills?: string[];
}

/** Extract clean, concise bullet sentences from a markdown section. */
function extractSectionBullets(markdown: string, headingPattern: RegExp, maxBullets = 4): string[] {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  let inside = false;
  const collected: string[] = [];
  for (const line of lines) {
    const h = line.match(/^#{1,3}\s+(.+)$/);
    if (h?.[1]) {
      if (inside) break;
      if (headingPattern.test(h[1])) { inside = true; continue; }
    }
    if (!inside) continue;
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("|") || trimmed.startsWith("![") || trimmed.startsWith("```")) continue;
    const clean = trimmed
      .replace(/^[-*]\s+/, "")
      .replace(/^\d+\.\s+/, "")
      .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
      .replace(/\*\*([^*]+)\*\*/g, "$1")
      .replace(/`([^`]+)`/g, "$1")
      .trim();
    if (!clean) continue;
    const sentences = clean.split(/(?<=[。！？.!?])\s*/).map((s) => s.trim()).filter((s) => s.length >= 6);
    for (const s of sentences) {
      collected.push(s.length > 96 ? `${s.slice(0, 93)}…` : s);
      if (collected.length >= maxBullets) return collected;
    }
  }
  return collected;
}

/** Split a sentence into optional short heading + body for cleaner card display. */
function toCardPoint(text: string): CardPoint {
  const colonIdx = text.search(/[：:]/);
  if (colonIdx > 1 && colonIdx <= 18) {
    return {
      heading: text.slice(0, colonIdx).trim(),
      body: text.slice(colonIdx + 1).trim(),
    };
  }
  return { body: text };
}

/** Auto-extract 3–4 quantitative KPIs from report text & project counts. */
function extractAutoKpis(ctx: BundleContext): Array<{ value: string; label: string }> {
  const kpis: Array<{ value: string; label: string }> = [];
  const sampleMatch = ctx.reportMarkdown.match(/(?:包含|纳入(?:全部)?|样本量(?:为)?|N\s*=\s*)(\d[\d,]*)\s*(?:条|例|名|个|份|人)?/i);
  if (sampleMatch?.[1]) {
    kpis.push({ value: `N = ${sampleMatch[1]}`, label: "纳入分析样本量" });
  }
  const varMatch = ctx.reportMarkdown.match(/(\d+)\s*项(?:连续)?(?:化学)?(?:指标|变量|总体检验)/);
  if (varMatch?.[1]) {
    kpis.push({ value: `${varMatch[1]} 项`, label: "核心检验指标" });
  }
  if (ctx.decisionsCount > 0) {
    kpis.push({ value: `${ctx.decisionsCount} 条`, label: "可追溯分析决定" });
  }
  if (ctx.figures.length > 0) {
    kpis.push({ value: `${ctx.figures.length} 张`, label: "可视化图表" });
  }
  if (kpis.length < 3 && ctx.tables.length > 0) {
    kpis.push({ value: `${ctx.tables.length} 张`, label: "统计结果表" });
  }
  if (kpis.length < 3 && ctx.scripts.length > 0) {
    kpis.push({ value: `${ctx.scripts.length} 个`, label: "可复现脚本" });
  }
  return kpis.slice(0, 4);
}

export function buildPresentationSlides(ctx: BundleContext, pptxOpts?: PptxOptions): SlideSpec[] {
  const dateStr = ctx.now.toISOString().slice(0, 10);
  const authorPart = pptxOpts?.author ? `${pptxOpts.author} · ` : "";
  const footer = `${authorPart}${ctx.project} · PsyClaw ${ctx.version} · ${dateStr}`;
  const slides: SlideSpec[] = [];

  const summaryBullets = extractSectionBullets(ctx.reportMarkdown, /摘要|Abstract|概述/i, 4);
  const rqBullets = extractSectionBullets(ctx.reportMarkdown, /研究问题|数据|背景|Introduction/i, 4);
  const methodBullets = extractSectionBullets(ctx.reportMarkdown, /方法|Method|分析方案/i, 4);
  const resultBullets = extractSectionBullets(ctx.reportMarkdown, /结果|Result|发现/i, 4);
  const limitBullets = extractSectionBullets(ctx.reportMarkdown, /结论|局限|讨论|敏感性|Conclusion|Discussion|Limitation/i, 4);

  const metaPills = [
    `图表 ${ctx.figures.length} 张`,
    `结果表 ${ctx.tables.length} 张`,
    ...(ctx.decisionsCount > 0 ? [`分析决定 ${ctx.decisionsCount} 条`] : []),
    `脚本 ${ctx.scripts.length} 个`,
  ];

  // Slide 1: Architectural Hero Cover
  slides.push({
    kind: "cover",
    kicker: "TRANSPARENT RESEARCH PRESENTATION",
    title: pptxOpts?.title?.trim() || ctx.title,
    subtitle: pptxOpts?.subtitle?.trim() || summaryBullets[0] || rqBullets[0] || "透明可复现科研数据分析汇报",
    metaPills,
    footer,
  });

  // If LLM provided tailored Assertion-Evidence customSlides, render those with exact figure lookup
  if (pptxOpts?.customSlides?.length) {
    const figByName = new Map<string, BundleFigure>();
    for (const f of ctx.figures) {
      figByName.set(f.name.toLowerCase(), f);
      figByName.set(f.rel.toLowerCase(), f);
    }
    const kpis = pptxOpts.kpis?.length ? pptxOpts.kpis.slice(0, 4) : extractAutoKpis(ctx);
    for (let idx = 0; idx < pptxOpts.customSlides.length; idx++) {
      const cs = pptxOpts.customSlides[idx];
      if (!cs) continue;
      if (cs.kind === "figure") {
        const fig = cs.figureName
          ? figByName.get(cs.figureName.toLowerCase()) ?? ctx.figures.find((f) => f.name.toLowerCase().includes(cs.figureName!.toLowerCase()) && (f.ext === ".png" || f.ext === ".jpg" || f.ext === ".jpeg"))
          : undefined;
        if (fig && (fig.ext === ".png" || fig.ext === ".jpg" || fig.ext === ".jpeg")) {
          slides.push({
            kind: "figure",
            kicker: cs.kicker || "KEY EVIDENCE",
            title: cs.title,
            figure: fig,
            ...(cs.takeaway ? { takeaway: cs.takeaway } : fig.caption ? { takeaway: fig.caption } : {}),
            footer,
          });
          continue;
        }
      }
      const pts = (cs.points ?? []).slice(0, 4).map((p) => ({
        ...(p.heading ? { heading: p.heading } : {}),
        body: p.body,
      }));
      slides.push({
        kind: idx === 0 && kpis.length >= 2 ? "overview" : "cards",
        kicker: cs.kicker || "RESEARCH SUMMARY",
        title: cs.title,
        ...(idx === 0 && kpis.length >= 2 ? { kpis } : {}),
        points: pts,
        footer,
      });
    }
    return slides;
  }

  // Default deterministic academic deck
  const kpis = pptxOpts?.kpis?.length ? pptxOpts.kpis.slice(0, 4) : extractAutoKpis(ctx);
  const overviewBullets = rqBullets.length ? rqBullets : summaryBullets;
  if (overviewBullets.length || kpis.length) {
    slides.push({
      kind: kpis.length >= 2 ? "overview" : "cards",
      kicker: "01 · STUDY OVERVIEW",
      title: "研究问题与数据概览",
      ...(kpis.length >= 2 ? { kpis } : {}),
      points: overviewBullets.slice(0, 4).map(toCardPoint),
      footer,
    });
  }

  const practiceLine = ctx.practiceComparison.split(/\r?\n/).find((l) => /研究者确定/.test(l))?.trim();
  const methodSlideBullets = [
    ...methodBullets.slice(0, 3),
    ...(practiceLine ? [practiceLine.length > 96 ? `${practiceLine.slice(0, 93)}…` : practiceLine] : []),
  ].slice(0, 4);
  if (methodSlideBullets.length) {
    slides.push({
      kind: "cards",
      kicker: "02 · METHODOLOGY & TRANSPARENCY",
      title: "分析方法与透明决策轨迹",
      points: methodSlideBullets.map(toCardPoint),
      footer,
    });
  }

  if (resultBullets.length) {
    slides.push({
      kind: "cards",
      kicker: "03 · MAIN FINDINGS",
      title: "核心分析结果",
      points: resultBullets.slice(0, 4).map(toCardPoint),
      footer,
    });
  }

  // Raster Figures (PNG / JPG — prioritize polished versions, max 6)
  const rasterFigs = ctx.figures
    .filter((f) => f.ext === ".png" || f.ext === ".jpg" || f.ext === ".jpeg")
    .sort((a, b) => {
      const ap = /polished/i.test(a.name) ? 0 : 1;
      const bp = /polished/i.test(b.name) ? 0 : 1;
      return ap - bp || a.name.localeCompare(b.name);
    })
    .slice(0, 6);

  for (let idx = 0; idx < rasterFigs.length; idx++) {
    const fig = rasterFigs[idx];
    if (!fig) continue;
    const prettyName = fig.name.replace(/\.[^.]+$/, "").replaceAll("_", " ");
    slides.push({
      kind: "figure",
      kicker: `04 · FIGURE ${idx + 1}`,
      title: fig.caption ? (fig.caption.length > 38 ? `${fig.caption.slice(0, 36)}…` : fig.caption) : `关键可视化：${prettyName}`,
      takeaway: fig.caption ?? `数据图表来源：${fig.rel}`,
      figure: fig,
      footer,
    });
  }

  const finalBullets = [
    ...limitBullets.slice(0, 2),
    ...(ctx.aiCheck ? ["实质核查：已完成 AI 核查，确认代码、结果表、图注与结论边界一致。"] : []),
    ...(ctx.scripts.length ? [`完整复现：全部 ${ctx.scripts.length} 个脚本与做法对照表已随包归档，支持一键复现。`] : []),
  ].slice(0, 4);
  if (finalBullets.length) {
    slides.push({
      kind: "cards",
      kicker: "05 · VERIFICATION & LIMITATIONS",
      title: "核查、局限与可复现说明",
      points: finalBullets.map(toCardPoint),
      footer,
    });
  }

  return slides;
}

const SLIDE_W = 12192000; // 13.333 in (16:9)
const SLIDE_H = 6858000;  // 7.5 in

function rectShapeXml(
  id: number,
  name: string,
  x: number,
  y: number,
  cx: number,
  cy: number,
  fillHex: string,
  options?: { rounded?: boolean; borderHex?: string; borderPt?: number },
): string {
  const geom = options?.rounded
    ? '<a:prstGeom prst="roundRect"><a:avLst><a:gd name="adj" fmla="val 6000"/></a:avLst></a:prstGeom>'
    : '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>';
  const lineXml = options?.borderHex
    ? `<a:ln w="${Math.round((options.borderPt ?? 0.75) * 12700)}"><a:solidFill><a:srgbClr val="${options.borderHex}"/></a:solidFill></a:ln>`
    : "<a:ln><a:noFill/></a:ln>";
  return `<p:sp>
    <p:nvSpPr><p:cNvPr id="${id}" name="${escapeXml(name)}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>
    <p:spPr>
      <a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm>
      ${geom}
      <a:solidFill><a:srgbClr val="${fillHex}"/></a:solidFill>
      ${lineXml}
    </p:spPr>
  </p:sp>`;
}

function textBoxXml(
  id: number,
  name: string,
  x: number,
  y: number,
  cx: number,
  cy: number,
  paragraphs: Array<{
    text: string;
    sizePt: number;
    colorHex: string;
    bold?: boolean;
    align?: "l" | "ctr" | "r";
    spaceAfterPt?: number;
  }>,
  anchor: "t" | "ctr" | "b" = "t",
): string {
  const ps = paragraphs.map((p) => {
    const algn = p.align ? ` algn="${p.align}"` : "";
    const spcAft = p.spaceAfterPt ? `<a:spcAft><a:spcPts val="${p.spaceAfterPt * 100}"/></a:spcAft>` : "";
    return `<a:p>
      <a:pPr${algn}>${spcAft}<a:buNone/></a:pPr>
      <a:r>
        <a:rPr lang="zh-CN" sz="${p.sizePt * 100}"${p.bold ? ' b="1"' : ""}>
          <a:solidFill><a:srgbClr val="${p.colorHex}"/></a:solidFill>
          <a:latin typeface="Helvetica Neue"/><a:ea typeface="PingFang SC"/>
        </a:rPr>
        <a:t>${escapeXml(p.text)}</a:t>
      </a:r>
    </a:p>`;
  }).join("");
  return `<p:sp>
    <p:nvSpPr><p:cNvPr id="${id}" name="${escapeXml(name)}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>
    <p:spPr>
      <a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm>
      <a:prstGeom prst="rect"><a:avLst/></a:prstGeom>
      <a:noFill/><a:ln><a:noFill/></a:ln>
    </p:spPr>
    <p:txBody><a:bodyPr wrap="square" anchor="${anchor}" lIns="60000" tIns="40000" rIns="60000" bIns="40000"/><a:lstStyle/>${ps}</p:txBody>
  </p:sp>`;
}

function renderSlideXml(slide: SlideSpec, index: number, total: number, palette: ThemePalette, imageRelId?: string): string {
  const shapes: string[] = [];
  let nextId = 2;
  const uid = () => nextId++;

  if (slide.kind === "cover") {
    shapes.push(rectShapeXml(uid(), "Bg", 0, 0, SLIDE_W, SLIDE_H, palette.coverBg));
    // Architectural right geometric accent panel + crisp left accent bar
    shapes.push(rectShapeXml(uid(), "RightPanel", 9450000, 0, SLIDE_W - 9450000, SLIDE_H, palette.coverPanel));
    shapes.push(rectShapeXml(uid(), "LeftRule", 0, 0, 140000, SLIDE_H, palette.accent));
    shapes.push(rectShapeXml(uid(), "AccentDash", 760000, 1380000, 1150000, 72000, palette.accent));

    shapes.push(textBoxXml(uid(), "Eyebrow", 760000, 960000, 8200000, 340000, [
      { text: slide.kicker || "TRANSPARENT RESEARCH PRESENTATION", sizePt: 12, colorHex: palette.coverEyebrow, bold: true },
    ]));
    shapes.push(textBoxXml(uid(), "Title", 760000, 1660000, 8200000, 2000000, [
      { text: slide.title, sizePt: 32, colorHex: palette.coverTitle, bold: true },
    ]));
    if (slide.subtitle) {
      shapes.push(textBoxXml(uid(), "Subtitle", 760000, 3760000, 8100000, 1200000, [
        { text: slide.subtitle, sizePt: 15, colorHex: palette.coverSubtitle },
      ]));
    }
    // Metadata pills in right architectural panel
    const pills = slide.metaPills ?? [];
    for (let pIdx = 0; pIdx < pills.length; pIdx++) {
      const py = 1750000 + pIdx * 760000;
      shapes.push(rectShapeXml(uid(), `PillBg${pIdx}`, 9820000, py, 1980000, 540000, palette.coverMetaBg, {
        rounded: true,
        borderHex: palette.accent,
        borderPt: 0.75,
      }));
      shapes.push(textBoxXml(uid(), `PillTxt${pIdx}`, 9880000, py + 40000, 1860000, 460000, [
        { text: pills[pIdx] ?? "", sizePt: 13, colorHex: palette.coverMetaText, bold: true, align: "ctr" },
      ], "ctr"));
    }
    shapes.push(textBoxXml(uid(), "Footer", 760000, 6100000, 8200000, 380000, [
      { text: slide.footer ?? "", sizePt: 11, colorHex: palette.mutedColor },
    ]));
  } else {
    // Clean gallery/editorial content canvas
    shapes.push(rectShapeXml(uid(), "Bg", 0, 0, SLIDE_W, SLIDE_H, palette.slideBg));
    shapes.push(rectShapeXml(uid(), "TopAccent", 0, 0, SLIDE_W, 65000, palette.accent));
    if (slide.kicker) {
      shapes.push(textBoxXml(uid(), "Kicker", 620000, 220000, 10900000, 280000, [
        { text: slide.kicker, sizePt: 11, colorHex: palette.kickerColor, bold: true },
      ]));
    }
    shapes.push(textBoxXml(uid(), "HeaderTitle", 620000, 460000, 10900000, 560000, [
      { text: slide.title, sizePt: 23, colorHex: palette.titleColor, bold: true },
    ]));
    shapes.push(rectShapeXml(uid(), "HeaderDivider", 620000, 1050000, 10950000, 14000, palette.divider));

    if (slide.kind === "overview") {
      const kpis = slide.kpis ?? [];
      const kCount = Math.max(1, Math.min(4, kpis.length));
      const gap = 210000;
      const totalW = 10950000;
      const cardW = Math.floor((totalW - gap * (kCount - 1)) / kCount);
      for (let k = 0; k < kCount; k++) {
        const kpi = kpis[k];
        if (!kpi) continue;
        const kx = 620000 + k * (cardW + gap);
        shapes.push(rectShapeXml(uid(), `KpiCard${k}`, kx, 1260000, cardW, 1340000, palette.cardBg, {
          rounded: true,
          borderHex: palette.cardBorder,
          borderPt: 0.75,
        }));
        shapes.push(rectShapeXml(uid(), `KpiTop${k}`, kx + 180000, 1260000, cardW - 360000, 48000, palette.accent));
        shapes.push(textBoxXml(uid(), `KpiVal${k}`, kx + 120000, 1420000, cardW - 240000, 560000, [
          { text: kpi.value, sizePt: 24, colorHex: palette.accent, bold: true, align: "ctr" },
        ], "ctr"));
        shapes.push(textBoxXml(uid(), `KpiLbl${k}`, kx + 120000, 2000000, cardW - 240000, 420000, [
          { text: kpi.label, sizePt: 12, colorHex: palette.mutedColor, align: "ctr" },
        ], "ctr"));
      }
      // 2-column summary cards below KPIs
      const pts = (slide.points ?? []).slice(0, 4);
      const colW = Math.floor((totalW - gap) / 2);
      const rowH = pts.length > 2 ? 1560000 : 3200000;
      for (let p = 0; p < pts.length; p++) {
        const pt = pts[p];
        if (!pt) continue;
        const col = p % 2;
        const row = Math.floor(p / 2);
        const cx = 620000 + col * (colW + gap);
        const cy = 2840000 + row * (rowH + 180000);
        shapes.push(rectShapeXml(uid(), `OvCard${p}`, cx, cy, colW, rowH, palette.cardBg, {
          rounded: true,
          borderHex: palette.cardBorder,
          borderPt: 0.75,
        }));
        shapes.push(rectShapeXml(uid(), `OvBadge${p}`, cx + 180000, cy + 160000, 440000, 320000, palette.accentSoft, { rounded: true }));
        shapes.push(textBoxXml(uid(), `OvNum${p}`, cx + 180000, cy + 160000, 440000, 320000, [
          { text: `0${p + 1}`, sizePt: 11, colorHex: palette.accentSoftText, bold: true, align: "ctr" },
        ], "ctr"));
        const bodyParas: Array<{ text: string; sizePt: number; colorHex: string; bold?: boolean; spaceAfterPt?: number }> = [];
        if (pt.heading) bodyParas.push({ text: pt.heading, sizePt: 14, colorHex: palette.titleColor, bold: true, spaceAfterPt: 4 });
        bodyParas.push({ text: pt.body, sizePt: 13, colorHex: palette.bodyColor });
        shapes.push(textBoxXml(uid(), `OvTxt${p}`, cx + 720000, cy + 140000, colW - 880000, rowH - 260000, bodyParas));
      }
    } else if (slide.kind === "cards" && slide.points?.length) {
      const pts = slide.points.slice(0, 4);
      const totalW = 10950000;
      const gap = 220000;
      const useGrid = pts.length >= 3;
      const colW = useGrid ? Math.floor((totalW - gap) / 2) : totalW;
      const rowH = useGrid ? 2280000 : (pts.length === 1 ? 4500000 : 2180000);
      for (let p = 0; p < pts.length; p++) {
        const pt = pts[p];
        if (!pt) continue;
        const col = useGrid ? p % 2 : 0;
        const row = useGrid ? Math.floor(p / 2) : p;
        const cx = 620000 + col * (colW + gap);
        const cy = 1320000 + row * (rowH + 220000);
        shapes.push(rectShapeXml(uid(), `Card${p}`, cx, cy, colW, rowH, palette.cardBg, {
          rounded: true,
          borderHex: palette.cardBorder,
          borderPt: 0.75,
        }));
        shapes.push(rectShapeXml(uid(), `CardStrip${p}`, cx, cy + 180000, 65000, rowH - 360000, palette.accent));
        shapes.push(rectShapeXml(uid(), `Badge${p}`, cx + 220000, cy + 200000, 460000, 340000, palette.accentSoft, { rounded: true }));
        shapes.push(textBoxXml(uid(), `BadgeNum${p}`, cx + 220000, cy + 200000, 460000, 340000, [
          { text: `0${p + 1}`, sizePt: 12, colorHex: palette.accentSoftText, bold: true, align: "ctr" },
        ], "ctr"));
        const bodyParas: Array<{ text: string; sizePt: number; colorHex: string; bold?: boolean; spaceAfterPt?: number }> = [];
        if (pt.heading) bodyParas.push({ text: pt.heading, sizePt: 16, colorHex: palette.titleColor, bold: true, spaceAfterPt: 6 });
        bodyParas.push({ text: pt.body, sizePt: useGrid ? 14 : 16, colorHex: palette.bodyColor });
        shapes.push(textBoxXml(uid(), `CardTxt${p}`, cx + 220000, cy + 620000, colW - 400000, rowH - 760000, bodyParas));
      }
    } else if (slide.kind === "figure" && slide.figure && imageRelId) {
      // Crisp white elevated stage card for the figure
      const stageX = 620000;
      const stageY = 1220000;
      const stageW = 10950000;
      const stageH = slide.takeaway ? 4260000 : 4920000;
      shapes.push(rectShapeXml(uid(), "FigStage", stageX, stageY, stageW, stageH, "FFFFFF", {
        rounded: true,
        borderHex: palette.cardBorder,
        borderPt: 0.75,
      }));
      const pad = 140000;
      const maxW = stageW - pad * 2;
      const maxH = stageH - pad * 2;
      const w = slide.figure.width ?? 1600;
      const h = slide.figure.height ?? 1000;
      const scale = Math.min(maxW / w, maxH / h);
      const cx = Math.round(w * scale);
      const cy = Math.round(h * scale);
      const x = stageX + Math.round((stageW - cx) / 2);
      const y = stageY + Math.round((stageH - cy) / 2);
      shapes.push(`<p:pic>
        <p:nvPicPr>
          <p:cNvPr id="${uid()}" name="${escapeXml(slide.figure.name)}"/>
          <p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr>
          <p:nvPr/>
        </p:nvPicPr>
        <p:blipFill>
          <a:blip r:embed="${imageRelId}"/>
          <a:stretch><a:fillRect/></a:stretch>
        </p:blipFill>
        <p:spPr>
          <a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm>
          <a:prstGeom prst="rect"><a:avLst/></a:prstGeom>
        </p:spPr>
      </p:pic>`);
      if (slide.takeaway) {
        const callY = 5620000;
        const callH = 620000;
        shapes.push(rectShapeXml(uid(), "TakeawayBg", stageX, callY, stageW, callH, palette.calloutBg, {
          rounded: true,
          borderHex: palette.cardBorder,
          borderPt: 0.5,
        }));
        shapes.push(rectShapeXml(uid(), "TakeawayBar", stageX, callY, 85000, callH, palette.accent));
        shapes.push(textBoxXml(uid(), "TakeawayTxt", stageX + 200000, callY + 50000, stageW - 320000, callH - 100000, [
          { text: slide.takeaway, sizePt: 12, colorHex: palette.bodyColor },
        ], "ctr"));
      }
    }

    // Minimal academic footer with right-aligned page number
    shapes.push(textBoxXml(uid(), "FooterLeft", 620000, 6420000, 8600000, 300000, [
      { text: slide.footer ?? "", sizePt: 10, colorHex: palette.mutedColor },
    ]));
    shapes.push(textBoxXml(uid(), "FooterRight", 9400000, 6420000, 2170000, 300000, [
      { text: `${index + 1} / ${total}`, sizePt: 10, colorHex: palette.accent, bold: true, align: "r" },
    ]));
  }

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
       xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"
       xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld>
    <p:spTree>
      <p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
      <p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>
      ${shapes.join("\n      ")}
    </p:spTree>
  </p:cSld>
  <p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>
</p:sld>`;
}

export function buildPptxBuffer(slides: SlideSpec[], theme: PptxThemeId = "academic-navy"): Buffer {
  const palette = THEME_PALETTES[theme] ?? THEME_PALETTES["academic-navy"];
  const files: Array<{ name: string; data: Buffer }> = [];
  const slideOverrides: string[] = [];
  const presSlideIds: string[] = [];
  const presRels: string[] = [
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="slideMasters/slideMaster1.xml"/>',
  ];
  let mediaIndex = 0;

  for (let i = 0; i < slides.length; i++) {
    const slideNum = i + 1;
    const relIdForPres = `rId${slideNum + 1}`;
    slideOverrides.push(`<Override PartName="/ppt/slides/slide${slideNum}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`);
    presSlideIds.push(`<p:sldId id="${256 + i}" r:id="${relIdForPres}"/>`);
    presRels.push(`<Relationship Id="${relIdForPres}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide${slideNum}.xml"/>`);

    const slideRels: string[] = [
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>',
    ];
    let imgRelId: string | undefined;
    const slide = slides[i];
    if (!slide) continue;
    if (slide.kind === "figure" && slide.figure) {
      mediaIndex++;
      const ext = slide.figure.ext === ".png" ? "png" : "jpeg";
      const mediaName = `image${mediaIndex}.${ext}`;
      files.push({ name: `ppt/media/${mediaName}`, data: slide.figure.data });
      imgRelId = "rId2";
      slideRels.push(`<Relationship Id="${imgRelId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/${mediaName}"/>`);
    }

    files.push({
      name: `ppt/slides/slide${slideNum}.xml`,
      data: Buffer.from(renderSlideXml(slide, i, slides.length, palette, imgRelId), "utf8"),
    });
    files.push({
      name: `ppt/slides/_rels/slide${slideNum}.xml.rels`,
      data: Buffer.from(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${slideRels.join("\n  ")}
</Relationships>`, "utf8"),
    });
  }

  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Default Extension="png" ContentType="image/png"/>
  <Default Extension="jpeg" ContentType="image/jpeg"/>
  <Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>
  <Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/>
  <Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>
  <Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>
  ${slideOverrides.join("\n  ")}
</Types>`;

  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>
</Relationships>`;

  const presentationXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:presentation xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
                xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"
                xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>
  <p:sldIdLst>${presSlideIds.join("")}</p:sldIdLst>
  <p:sldSz cx="${SLIDE_W}" cy="${SLIDE_H}" type="screen16x9"/>
  <p:notesSz cx="${SLIDE_H}" cy="${SLIDE_W}"/>
</p:presentation>`;

  const presentationRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${presRels.join("\n  ")}
</Relationships>`;

  const slideMasterXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sldMaster xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
             xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"
             xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld>
  <p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>
  <p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst>
</p:sldMaster>`;

  const slideMasterRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="../theme/theme1.xml"/>
</Relationships>`;

  const slideLayoutXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sldLayout xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
             xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"
             xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" type="blank" preserve="1">
  <p:cSld name="Blank"><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld>
  <p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>
</p:sldLayout>`;

  const slideLayoutRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="../slideMasters/slideMaster1.xml"/>
</Relationships>`;

  const themeXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="PsyClaw">
  <a:themeElements>
    <a:clrScheme name="PsyClaw">
      <a:dk1><a:srgbClr val="${palette.titleColor}"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1>
      <a:dk2><a:srgbClr val="${palette.bodyColor}"/></a:dk2><a:lt2><a:srgbClr val="${palette.slideBg}"/></a:lt2>
      <a:accent1><a:srgbClr val="${palette.accent}"/></a:accent1><a:accent2><a:srgbClr val="${palette.kickerColor}"/></a:accent2>
      <a:accent3><a:srgbClr val="0284C7"/></a:accent3><a:accent4><a:srgbClr val="D97706"/></a:accent4>
      <a:accent5><a:srgbClr val="7C3AED"/></a:accent5><a:accent6><a:srgbClr val="DC2626"/></a:accent6>
      <a:hlink><a:srgbClr val="${palette.accent}"/></a:hlink><a:folHlink><a:srgbClr val="${palette.mutedColor}"/></a:folHlink>
    </a:clrScheme>
    <a:fontScheme name="PsyClaw">
      <a:majorFont><a:latin typeface="Helvetica Neue"/><a:ea typeface="PingFang SC"/><a:cs typeface=""/></a:majorFont>
      <a:minorFont><a:latin typeface="Helvetica Neue"/><a:ea typeface="PingFang SC"/><a:cs typeface=""/></a:minorFont>
    </a:fontScheme>
    <a:fmtScheme name="PsyClaw">
      <a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst>
      <a:lnStyleLst><a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst>
      <a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst>
      <a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst>
    </a:fmtScheme>
  </a:themeElements>
</a:theme>`;

  files.push(
    { name: "[Content_Types].xml", data: Buffer.from(contentTypes, "utf8") },
    { name: "_rels/.rels", data: Buffer.from(rootRels, "utf8") },
    { name: "ppt/presentation.xml", data: Buffer.from(presentationXml, "utf8") },
    { name: "ppt/_rels/presentation.xml.rels", data: Buffer.from(presentationRels, "utf8") },
    { name: "ppt/slideMasters/slideMaster1.xml", data: Buffer.from(slideMasterXml, "utf8") },
    { name: "ppt/slideMasters/_rels/slideMaster1.xml.rels", data: Buffer.from(slideMasterRels, "utf8") },
    { name: "ppt/slideLayouts/slideLayout1.xml", data: Buffer.from(slideLayoutXml, "utf8") },
    { name: "ppt/slideLayouts/_rels/slideLayout1.xml.rels", data: Buffer.from(slideLayoutRels, "utf8") },
    { name: "ppt/theme/theme1.xml", data: Buffer.from(themeXml, "utf8") },
  );

  return zipBuffer(files);
}

// ---------------------------------------------------------------------------
// 4. Unified Export Orchestrator
// ---------------------------------------------------------------------------

export async function exportReproBundle(
  root: string,
  options: {
    formats: ExportFormat[];
    version: string;
    withData?: boolean;
    includeEnv?: boolean;
    pptx?: PptxOptions;
    now?: Date;
  },
): Promise<ExportBundleResult> {
  const want = new Set<ExportFormat>(
    options.formats.includes("all") ? ["html", "docx", "pptx", "zip"] : options.formats,
  );
  const ctx = await collectBundleContext(root, {
    version: options.version,
    ...(options.now ? { now: options.now } : {}),
  });
  const warnings: string[] = [];
  await mkdir(join(root, "outputs"), { recursive: true });

  const result: ExportBundleResult = {
    project: ctx.project,
    figuresIncluded: ctx.figures.length,
    tablesIncluded: ctx.tables.length,
    scriptsIncluded: ctx.scripts.length,
    warnings,
  };

  if (want.has("html")) {
    const envText = options.includeEnv === false ? undefined : await pythonEnvironment(root).catch(() => undefined);
    const html = renderHtmlBundle(ctx, envText);
    const abs = join(root, "outputs", "reproducibility_bundle.html");
    await writeFile(abs, html, "utf8");
    result.htmlPath = posix(relative(root, abs));
  }

  if (want.has("docx")) {
    const absOut = join(root, "outputs", "report.docx");
    const reportSource = ctx.reportRel ? join(root, ctx.reportRel) : null;
    let usedPandoc = false;
    if (reportSource && existsSync(reportSource)) {
      try {
        const refRel = await findReferenceDoc(root).catch(() => null);
        const refAbs = refRel ? join(root, refRel) : undefined;
        const resPath = [dirname(reportSource), join(root, "outputs"), root].join(process.platform === "win32" ? ";" : ":");
        await markdownToDocx(reportSource, absOut, refAbs, resPath);
        usedPandoc = true;
      } catch (err) {
        warnings.push(`Pandoc 不可用或转换失败，已自动使用内置 Word 生成器（${err instanceof Error ? err.message.slice(0, 80) : "fallback"}）`);
      }
    }
    if (!usedPandoc) {
      const md = ctx.reportMarkdown || ctx.practiceComparison || `# ${ctx.title}\n\n暂无报告正文。`;
      await writeFile(absOut, buildFallbackDocxBuffer(ctx.title, md));
    }
    result.docxPath = posix(relative(root, absOut));
    result.docxEngine = usedPandoc ? "pandoc" : "builtin";
  }

  if (want.has("pptx")) {
    const theme: PptxThemeId = options.pptx?.theme ?? "academic-navy";
    const slides = buildPresentationSlides(ctx, options.pptx);
    const absOut = join(root, "outputs", "presentation.pptx");
    await writeFile(absOut, buildPptxBuffer(slides, theme));
    result.pptxPath = posix(relative(root, absOut));
    result.pptxSlides = slides.length;
    result.pptxTheme = theme;
  }

  if (want.has("zip")) {
    const pack = await writePack(root, { withData: options.withData === true, version: options.version, now: ctx.now });
    result.zipPath = posix(relative(root, pack.zipPath));
    result.zipBytes = pack.bytes;
    if (pack.skippedSecret.length) {
      warnings.push(`${pack.skippedSecret.length} 个 /secret 受保护文件未放入 ZIP。`);
    }
  }

  return result;
}
