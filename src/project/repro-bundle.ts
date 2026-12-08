/**
 * One-click transparent reproducibility exporter:
 *   1. Standalone HTML reproducibility bundle (`outputs/reproducibility_bundle.html`)
 *      — zero dependencies, offline self-contained (base64 figures, tables, practice comparison,
 *        decisions, AI check, forkcheck, scripts, directory change & anti-tampering audit),
 *        also served live in PsyClaw Panel (`/bundle`).
 *   2. Word academic report (`outputs/report.docx`)
 *      — Pandoc primary (with `--resource-path` so figures embed) + zero-dep OpenXML fallback.
 *   3. Reproducible ZIP pack (`outputs/<project>-pack-<timestamp>.zip`) via `writePack`
 *      — bundles scripts, raw data (respecting `/secret`), results, HTML bundle, and `integrity_audit.md`
 *        so anyone receiving the ZIP can inspect and re-run directly.
 *
 * Respects `/secret` (`script-only`) rules: protected data files are never read or embedded.
 */
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { basename, dirname, extname, join, relative, resolve, sep } from "node:path";
import { markdownToDocx } from "../core/docx.js";
import { accessFor, loadDataAccess } from "../safety/data-access.js";
import {
  formatIntegrityReportMarkdown,
  readIntegritySummary,
  scanWorkspaceIntegrity,
  type IntegritySummary,
} from "../safety/integrity.js";
import { findReferenceDoc } from "../workflows/publish.js";
import { pythonEnvironment, writePack, zipBuffer } from "./pack.js";

export type ExportFormat = "html" | "docx" | "zip" | "all";

export interface BundleFigure {
  rel: string;
  abs: string;
  name: string;
  ext: ".png" | ".jpg" | ".jpeg" | ".svg";
  mime: string;
  caption?: string;
  note?: string;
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
  integrity?: IntegritySummary;
}

export interface ExportBundleResult {
  project: string;
  htmlPath?: string;
  docxPath?: string;
  docxEngine?: "pandoc" | "builtin";
  zipPath?: string;
  zipBytes?: number;
  figuresIncluded: number;
  tablesIncluded: number;
  scriptsIncluded: number;
  suspiciousChanges: number;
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

function extractFigureCaptions(markdown: string): { altByKey: Map<string, string>; noteByKey: Map<string, string> } {
  const altByKey = new Map<string, string>();
  const noteByKey = new Map<string, string>();
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const normStem = (name: string) =>
    name.toLowerCase().replace(/\.[^.]+$/, "").replace(/(?:_polished|_final|_v\d+|_clean)$/i, "");

  for (let i = 0; i < lines.length; i++) {
    const line = (lines[i] ?? "").trim();
    const m = line.match(/^!\[([^\]]*)\]\(([^)]+)\)/);
    if (!m) continue;
    const alt = (m[1] ?? "").trim();
    const target = (m[2] ?? "").trim();
    if (!target) continue;
    const base = basename(target).toLowerCase();
    const stem = normStem(base);
    if (alt) {
      altByKey.set(base, alt);
      altByKey.set(stem, alt);
    }
    for (let j = i + 1; j < Math.min(lines.length, i + 4); j++) {
      const next = (lines[j] ?? "").trim();
      if (!next) continue;
      if (/^(?:图\s*\d+|Figure\s*\d+|Fig\.\s*\d+)/i.test(next)) {
        noteByKey.set(base, next);
        noteByKey.set(stem, next);
      }
      break;
    }
  }
  return { altByKey, noteByKey };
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

/** Collect all safe project artifacts + integrity audit for export. */
export async function collectBundleContext(root: string, options: { version: string; now?: Date }): Promise<BundleContext> {
  const now = options.now ?? new Date();
  const project = basename(resolve(root));
  const { entries: access } = await loadDataAccess(root);
  const skippedSecret: string[] = [];

  await scanWorkspaceIntegrity(root, { actor: "pack", now }).catch(() => undefined);
  const integrity = await readIntegritySummary(root).catch(() => undefined);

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

  const { altByKey, noteByKey } = extractFigureCaptions(reportMarkdown);
  const normStem = (name: string) =>
    name.toLowerCase().replace(/\.[^.]+$/, "").replace(/(?:_polished|_final|_v\d+|_clean)$/i, "");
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
        const key = name.toLowerCase();
        const stem = normStem(key);
        const caption = altByKey.get(key) ?? altByKey.get(stem);
        const note = noteByKey.get(key) ?? noteByKey.get(stem);
        figures.push({
          rel,
          abs,
          name,
          ext: ext as BundleFigure["ext"],
          mime,
          ...(caption ? { caption } : {}),
          ...(note ? { note } : {}),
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
    ...(integrity ? { integrity } : {}),
  };
}

// ---------------------------------------------------------------------------
// 1. Standalone HTML Reproducibility Bundle
// ---------------------------------------------------------------------------

function renderInlineMarkdown(text: string, figureByBase: Map<string, BundleFigure>): string {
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
  const parts = raw.split(/(`[^`]+`)/g);
  return parts.map((part) => {
    if (part.startsWith("`") && part.endsWith("`") && part.length >= 2) {
      return `<code>${escapeHtml(part.slice(1, -1))}</code>`;
    }
    let s = escapeHtml(part);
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

    if (/^```/.test(line.trim())) {
      const lang = line.trim().slice(3).trim();
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !/^```/.test((lines[i] ?? "").trim())) {
        codeLines.push(lines[i] ?? "");
        i++;
      }
      i++;
      out.push(`<pre><code class="lang-${escapeHtml(lang)}">${escapeHtml(codeLines.join("\n"))}</code></pre>`);
      continue;
    }

    const heading = line.match(/^(#{1,4})\s+(.+)$/);
    if (heading?.[1] && heading[2]) {
      const level = heading[1].length;
      out.push(`<h${level}>${renderInlineMarkdown(heading[2].trim(), figureByBase)}</h${level}>`);
      i++;
      continue;
    }

    if (/^(-{3,}|\*{3,}|_{3,})$/.test(line.trim())) {
      out.push("<hr />");
      i++;
      continue;
    }

    if (line.trim().startsWith("|") && i + 1 < lines.length && /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1] ?? "")) {
      const splitCells = (row: string) =>
        row.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());
      const headers = splitCells(line);
      i += 2;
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

    if (line.trim().startsWith(">")) {
      const qLines: string[] = [];
      while (i < lines.length && (lines[i] ?? "").trim().startsWith(">")) {
        qLines.push((lines[i] ?? "").trim().replace(/^>\s?/, ""));
        i++;
      }
      out.push(`<blockquote>${qLines.map((l) => renderInlineMarkdown(l, figureByBase)).join("<br />")}</blockquote>`);
      continue;
    }

    if (/^\s*[-*]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i] ?? "")) {
        items.push((lines[i] ?? "").replace(/^\s*[-*]\s+/, ""));
        i++;
      }
      out.push("<ul>" + items.map((it) => `<li>${renderInlineMarkdown(it, figureByBase)}</li>`).join("") + "</ul>");
      continue;
    }

    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i] ?? "")) {
        items.push((lines[i] ?? "").replace(/^\s*\d+\.\s+/, ""));
        i++;
      }
      out.push("<ol>" + items.map((it) => `<li>${renderInlineMarkdown(it, figureByBase)}</li>`).join("") + "</ol>");
      continue;
    }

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

  const suspiciousCount = ctx.integrity?.suspiciousEvents.length ?? 0;
  const integrityPill = suspiciousCount > 0
    ? `<span class="pill pill-danger" style="cursor:pointer" onclick="switchTab('integrity')">⚠️ 可疑改动 ${suspiciousCount} 条</span>`
    : `<span class="pill pill-ok" style="cursor:pointer" onclick="switchTab('integrity')">✅ 原始数据完整无篡改</span>`;

  const integrityHtml = ctx.integrity
    ? markdownToHtml(formatIntegrityReportMarkdown(ctx.integrity), ctx.figures)
    : '<p class="empty-note">尚未建立目录指纹基线。</p>';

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
  .pill-ok { background: rgba(20,184,166,.22); border-color: #5eead4; color: #ccfbf1; font-weight: 600; }
  .pill-danger { background: rgba(220,38,38,.35); border-color: #fca5a5; color: #fee2e2; font-weight: 600; }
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
  .tab-btn.alert { color: #b91c1c; }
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
  blockquote { border-left: 3px solid var(--accent); margin: 12px 0; padding: 8px 14px; background: var(--accent-soft); color: #134e4a; border-radius: 0 6px 6px 0; }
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
      ${integrityPill}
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
    <button class="tab-btn${suspiciousCount > 0 ? " alert" : ""}" data-tab="integrity" onclick="switchTab('integrity')">改动与防篡改审计${suspiciousCount > 0 ? ` (${suspiciousCount})` : ""}</button>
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
  <div class="panel" id="tab-integrity">
    <section class="card">${integrityHtml}</section>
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

<footer>由 PsyClaw ${escapeHtml(ctx.version)} 一键生成 · 单文件离线可读 · 同时支持在 PsyClaw 工作台查看</footer>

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
// 3. Unified Export Orchestrator
// ---------------------------------------------------------------------------

export async function exportReproBundle(
  root: string,
  options: {
    formats: ExportFormat[];
    version: string;
    withData?: boolean;
    includeEnv?: boolean;
    now?: Date;
  },
): Promise<ExportBundleResult> {
  const want = new Set<ExportFormat>(
    options.formats.includes("all") ? ["html", "docx", "zip"] : options.formats,
  );
  // Always ensure HTML bundle is fresh when building a ZIP so the pack is self-contained
  if (want.has("zip")) want.add("html");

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
    suspiciousChanges: ctx.integrity?.suspiciousEvents.length ?? 0,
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

  if (want.has("zip")) {
    const pack = await writePack(root, { withData: options.withData === true, version: options.version, now: ctx.now });
    result.zipPath = posix(relative(root, pack.zipPath));
    result.zipBytes = pack.bytes;
    result.suspiciousChanges = Math.max(result.suspiciousChanges, pack.suspiciousCount);
    if (pack.skippedSecret.length) {
      warnings.push(`${pack.skippedSecret.length} 个 /secret 受保护文件未放入 ZIP。`);
    }
  }

  if (result.suspiciousChanges > 0) {
    warnings.push(`检测到 ${result.suspiciousChanges} 条可疑目录改动（如原始数据被改或结果表被直接编辑），详见「改动与防篡改审计」。`);
  }

  return result;
}
