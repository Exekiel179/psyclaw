/**
 * Directory-level change tracking & research integrity auditor:
 *   - Snapshots SHA-256 fingerprints of project files into `.psyclaw/integrity-baseline.json`
 *   - Appends every detected addition/modification/deletion to `.psyclaw/integrity.jsonl`
 *   - Flags suspicious tampering:
 *       1. Direct modification or deletion of raw data files (`raw-data-modified` / `raw-data-deleted`)
 *       2. Manual/LLM direct `edit`/`write` to statistical result tables instead of script execution (`result-edited-without-script`)
 *       3. Direct external/manual tampering with decision/intent/practice audit records (`audit-record-tampered`)
 *       4. Out-of-band modifications made outside PsyClaw sessions (`external-modification`)
 *   - Uses mtimeMs + size short-circuiting so incremental scans after tool calls take < 5ms.
 */
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { appendFile, mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { basename, extname, join, sep } from "node:path";

export type FileRole = "raw-data" | "script" | "result" | "report" | "record" | "other";
export type IntegrityActor = "session_start" | "write" | "edit" | "bash" | "pack" | "external";
export type IntegrityFlag =
  | "raw-data-modified"
  | "raw-data-deleted"
  | "result-edited-without-script"
  | "audit-record-tampered"
  | "external-modification";

export interface IntegrityFileRecord {
  sha256: string;
  size: number;
  mtimeMs: number;
  role: FileRole;
  firstSeenAt: string;
  /** Original baseline hash when first observed (for raw-data immutability verification). */
  initialSha256: string;
}

export interface IntegrityBaseline {
  schemaVersion: "psyclaw/integrity-baseline/v1";
  initializedAt: string;
  updatedAt: string;
  files: Record<string, IntegrityFileRecord>;
}

export interface IntegrityEvent {
  at: string;
  path: string;
  action: "added" | "modified" | "deleted";
  role: FileRole;
  actor: IntegrityActor;
  commandHint?: string;
  sha256Before?: string;
  sha256After?: string;
  sizeBefore?: number;
  sizeAfter?: number;
  severity: "normal" | "warning" | "critical";
  suspicious: boolean;
  flag?: IntegrityFlag;
  reason?: string;
}

export interface IntegrityScanResult {
  initialized: boolean;
  events: IntegrityEvent[];
  suspiciousEvents: IntegrityEvent[];
  totalTracked: number;
}

export interface IntegritySummary {
  initialized: boolean;
  initializedAt?: string;
  totalTracked: number;
  rawDataFiles: Array<{ path: string; size: number; initialSha256: string; currentSha256: string; intact: boolean }>;
  allEvents: IntegrityEvent[];
  suspiciousEvents: IntegrityEvent[];
  criticalCount: number;
  warningCount: number;
}

export const INTEGRITY_BASELINE_REL = ".psyclaw/integrity-baseline.json";
export const INTEGRITY_LOG_REL = ".psyclaw/integrity.jsonl";

const DATA_EXTS = new Set([
  ".csv", ".tsv", ".xlsx", ".xls", ".sav", ".dta", ".rds", ".rda", ".rdata",
  ".parquet", ".feather", ".mat", ".edf", ".bdf", ".fif", ".set", ".vhdr", ".eeg",
]);
const SCRIPT_EXTS = new Set([".py", ".r", ".jl", ".sh", ".m", ".ipynb"]);
const SKIP_DIRS = new Set([
  ".git", "node_modules", ".venv", "venv", "env", "__pycache__", ".ipynb_checkpoints",
  "dist", ".pytest_cache", ".mypy_cache", ".Rproj.user",
]);
const SKIP_FILES = new Set([".DS_Store", "Thumbs.db"]);
const MAX_HASH_BYTES = 50 * 1024 * 1024;
const PACK_ZIP_RE = /-pack-\d{8}-\d{4}\.zip$/;

const posix = (p: string) => p.split(sep).join("/");

export function classifyFileRole(rel: string): FileRole {
  const norm = posix(rel);
  const lower = norm.toLowerCase();
  const ext = extname(lower);
  const base = basename(lower);

  if (
    lower === "notes/practice_comparison.md" ||
    lower === ".psyclaw/decisions.jsonl" ||
    lower === ".psyclaw/intent.jsonl" ||
    lower.startsWith(".psyclaw/analysis-plans/")
  ) {
    return "record";
  }
  if (lower.startsWith("data/")) {
    if (/^(readme|codebook)/.test(base)) return "other";
    return "raw-data";
  }
  if (!lower.includes("/") && DATA_EXTS.has(ext)) {
    return "raw-data";
  }
  if (lower.startsWith("analysis/scripts/") || (SCRIPT_EXTS.has(ext) && !lower.startsWith("outputs/"))) {
    return "script";
  }
  if (
    lower.startsWith("analysis/results/") ||
    lower.startsWith("outputs/tables/") ||
    lower.startsWith("results/tables/")
  ) {
    return "result";
  }
  if (
    lower === "outputs/report.md" ||
    lower === "outputs/report.docx" ||
    lower === "notes/handoff.md" ||
    lower.startsWith("paper/")
  ) {
    return "report";
  }
  return "other";
}

function shouldIgnoreRel(rel: string): boolean {
  const norm = posix(rel);
  if (norm === INTEGRITY_BASELINE_REL || norm === INTEGRITY_LOG_REL) return true;
  if (norm === "outputs/reproducibility_bundle.html") return true;
  if (PACK_ZIP_RE.test(norm)) return true;
  if (norm.startsWith(".psyclaw/")) {
    // Only track audit-critical records inside .psyclaw/
    return !(
      norm === ".psyclaw/decisions.jsonl" ||
      norm === ".psyclaw/intent.jsonl" ||
      norm.startsWith(".psyclaw/analysis-plans/")
    );
  }
  return false;
}

async function walkWorkspace(root: string, dir: string, out: string[]): Promise<void> {
  let names: string[];
  try {
    names = await readdir(join(root, dir));
  } catch {
    return;
  }
  for (const name of names.sort()) {
    if (SKIP_FILES.has(name) || name.endsWith(".pyc")) continue;
    const rel = dir ? `${dir}/${name}` : name;
    if (SKIP_DIRS.has(name) && rel !== ".psyclaw") continue;
    if (dir === ".psyclaw" && name !== "decisions.jsonl" && name !== "intent.jsonl" && name !== "analysis-plans") {
      continue;
    }
    let info;
    try {
      info = await stat(join(root, rel));
    } catch {
      continue;
    }
    if (info.isDirectory()) {
      await walkWorkspace(root, rel, out);
    } else if (info.isFile() && !shouldIgnoreRel(rel)) {
      out.push(rel);
    }
  }
}

async function fingerprintFile(abs: string, size: number, mtimeMs: number): Promise<string> {
  if (size > MAX_HASH_BYTES) {
    return `large:${size}:${Math.round(mtimeMs)}`;
  }
  const buf = await readFile(abs);
  return createHash("sha256").update(buf).digest("hex");
}

function evaluateSuspicion(
  action: IntegrityEvent["action"],
  role: FileRole,
  actor: IntegrityActor,
): { severity: IntegrityEvent["severity"]; suspicious: boolean; flag?: IntegrityFlag; reason?: string } {
  // 1. Raw data must stay immutable
  if (role === "raw-data") {
    if (action === "modified") {
      return {
        severity: "critical",
        suspicious: true,
        flag: "raw-data-modified",
        reason: "原始数据文件被直接修改（原始数据应保持只读，清洗与变换应输出到派生文件）",
      };
    }
    if (action === "deleted") {
      return {
        severity: "critical",
        suspicious: true,
        flag: "raw-data-deleted",
        reason: "原始数据文件被删除",
      };
    }
  }

  // 2. Result tables edited directly by write/edit instead of generated by script
  if (role === "result") {
    if ((action === "modified" || action === "added") && (actor === "write" || actor === "edit")) {
      return {
        severity: "critical",
        suspicious: true,
        flag: "result-edited-without-script",
        reason: "统计结果表被直接写入/编辑而非由分析脚本运行产出，存在手改数值风险",
      };
    }
    if ((action === "modified" || action === "deleted") && (actor === "session_start" || actor === "external" || actor === "pack")) {
      return {
        severity: "warning",
        suspicious: true,
        flag: "external-modification",
        reason: "统计结果文件在 PsyClaw 会话之外被修改或删除",
      };
    }
  }

  // 3. Audit records tampered with directly via edit/write/bash/external
  if (role === "record" && (action === "modified" || action === "deleted")) {
    if (actor === "write" || actor === "edit" || actor === "bash" || actor === "session_start" || actor === "external") {
      return {
        severity: "critical",
        suspicious: true,
        flag: "audit-record-tampered",
        reason: "分析决策/意图/做法对照审计记录被绕过工具直接改动",
      };
    }
  }

  // 4. Out-of-band external edits to scripts or reports between sessions
  if ((role === "script" || role === "report") && action === "modified" && (actor === "session_start" || actor === "external")) {
    return {
      severity: "warning",
      suspicious: true,
      flag: "external-modification",
      reason: "分析脚本或报告在 PsyClaw 会话之外被修改",
    };
  }

  return { severity: "normal", suspicious: false };
}

async function readBaseline(root: string): Promise<IntegrityBaseline | null> {
  const abs = join(root, INTEGRITY_BASELINE_REL);
  if (!existsSync(abs)) return null;
  try {
    return JSON.parse(await readFile(abs, "utf8")) as IntegrityBaseline;
  } catch {
    return null;
  }
}

async function writeBaseline(root: string, baseline: IntegrityBaseline): Promise<void> {
  await mkdir(join(root, ".psyclaw"), { recursive: true });
  await writeFile(join(root, INTEGRITY_BASELINE_REL), JSON.stringify(baseline, null, 2) + "\n", "utf8");
}

/**
 * Scan workspace against `.psyclaw/integrity-baseline.json`, append detected changes to
 * `.psyclaw/integrity.jsonl`, and update the baseline snapshot.
 */
export async function scanWorkspaceIntegrity(
  root: string,
  options: { actor: IntegrityActor; commandHint?: string; now?: Date },
): Promise<IntegrityScanResult> {
  const nowIso = (options.now ?? new Date()).toISOString();
  const prev = await readBaseline(root);
  const rels: string[] = [];
  await walkWorkspace(root, "", rels);

  const nextFiles: Record<string, IntegrityFileRecord> = {};
  const events: IntegrityEvent[] = [];

  for (const rel of rels) {
    const abs = join(root, rel);
    let info;
    try {
      info = await stat(abs);
    } catch {
      continue;
    }
    const role = classifyFileRole(rel);
    const old = prev?.files[rel];

    let sha256: string;
    if (old && old.size === info.size && Math.abs(old.mtimeMs - info.mtimeMs) < 1) {
      sha256 = old.sha256;
    } else {
      sha256 = await fingerprintFile(abs, info.size, info.mtimeMs);
    }

    nextFiles[rel] = {
      sha256,
      size: info.size,
      mtimeMs: info.mtimeMs,
      role,
      firstSeenAt: old?.firstSeenAt ?? nowIso,
      initialSha256: old?.initialSha256 ?? sha256,
    };

    if (!prev) continue; // First snapshot establishes baseline without emitting noise

    if (!old) {
      const evalRes = evaluateSuspicion("added", role, options.actor);
      events.push({
        at: nowIso,
        path: rel,
        action: "added",
        role,
        actor: options.actor,
        ...(options.commandHint ? { commandHint: options.commandHint } : {}),
        sha256After: sha256,
        sizeAfter: info.size,
        ...evalRes,
      });
    } else if (old.sha256 !== sha256) {
      const evalRes = evaluateSuspicion("modified", role, options.actor);
      events.push({
        at: nowIso,
        path: rel,
        action: "modified",
        role,
        actor: options.actor,
        ...(options.commandHint ? { commandHint: options.commandHint } : {}),
        sha256Before: old.sha256,
        sha256After: sha256,
        sizeBefore: old.size,
        sizeAfter: info.size,
        ...evalRes,
      });
    }
  }

  if (prev) {
    for (const [rel, old] of Object.entries(prev.files)) {
      if (nextFiles[rel]) continue;
      if (shouldIgnoreRel(rel)) continue;
      const evalRes = evaluateSuspicion("deleted", old.role, options.actor);
      events.push({
        at: nowIso,
        path: rel,
        action: "deleted",
        role: old.role,
        actor: options.actor,
        ...(options.commandHint ? { commandHint: options.commandHint } : {}),
        sha256Before: old.sha256,
        sizeBefore: old.size,
        ...evalRes,
      });
    }
  }

  const baseline: IntegrityBaseline = {
    schemaVersion: "psyclaw/integrity-baseline/v1",
    initializedAt: prev?.initializedAt ?? nowIso,
    updatedAt: nowIso,
    files: nextFiles,
  };
  await writeBaseline(root, baseline);

  if (events.length > 0) {
    const lines = events.map((e) => JSON.stringify(e)).join("\n") + "\n";
    await appendFile(join(root, INTEGRITY_LOG_REL), lines, "utf8");
  }

  return {
    initialized: !prev,
    events,
    suspiciousEvents: events.filter((e) => e.suspicious),
    totalTracked: Object.keys(nextFiles).length,
  };
}

/** Read current baseline + full event ledger for reporting (HTML bundle & /pack). */
export async function readIntegritySummary(root: string): Promise<IntegritySummary> {
  const baseline = await readBaseline(root);
  const allEvents: IntegrityEvent[] = [];
  const logAbs = join(root, INTEGRITY_LOG_REL);
  if (existsSync(logAbs)) {
    try {
      const text = await readFile(logAbs, "utf8");
      for (const line of text.split(/\r?\n/)) {
        if (!line.trim().startsWith("{")) continue;
        try {
          allEvents.push(JSON.parse(line) as IntegrityEvent);
        } catch { /* skip malformed line */ }
      }
    } catch { /* ignore */ }
  }

  const rawDataFiles: IntegritySummary["rawDataFiles"] = [];
  if (baseline) {
    for (const [path, rec] of Object.entries(baseline.files).sort(([a], [b]) => a.localeCompare(b))) {
      if (rec.role !== "raw-data") continue;
      rawDataFiles.push({
        path,
        size: rec.size,
        initialSha256: rec.initialSha256,
        currentSha256: rec.sha256,
        intact: rec.initialSha256 === rec.sha256,
      });
    }
  }

  const suspiciousEvents = allEvents.filter((e) => e.suspicious);
  return {
    initialized: Boolean(baseline),
    ...(baseline?.initializedAt ? { initializedAt: baseline.initializedAt } : {}),
    totalTracked: baseline ? Object.keys(baseline.files).length : 0,
    rawDataFiles,
    allEvents,
    suspiciousEvents,
    criticalCount: suspiciousEvents.filter((e) => e.severity === "critical").length,
    warningCount: suspiciousEvents.filter((e) => e.severity === "warning").length,
  };
}

const shortHash = (h?: string) => (h ? (h.startsWith("large:") ? h : h.slice(0, 10)) : "—");

const ROLE_LABEL: Record<FileRole, string> = {
  "raw-data": "原始数据",
  script: "分析脚本",
  result: "结果表",
  report: "报告",
  record: "审计记录",
  other: "其他",
};

const ACTION_LABEL: Record<IntegrityEvent["action"], string> = {
  added: "新增",
  modified: "修改",
  deleted: "删除",
};

/** Render a human-readable Markdown integrity & change audit report for HTML bundle and /pack ZIP. */
export function formatIntegrityReportMarkdown(summary: IntegritySummary): string {
  const lines: string[] = [
    "## 目录改动记录与防篡改审计",
    "",
  ];

  if (!summary.initialized) {
    lines.push("尚未建立目录指纹基线（将在首次会话或打包时自动记录）。");
    return lines.join("\n");
  }

  const tamperedRaw = summary.rawDataFiles.filter((f) => !f.intact);
  if (summary.suspiciousEvents.length === 0 && tamperedRaw.length === 0) {
    lines.push(`> **审计结论：✅ 原始数据完整未改动，未检测到可疑篡改。**（基线建立于 ${summary.initializedAt?.slice(0, 19).replace("T", " ")} UTC，共追踪 ${summary.totalTracked} 个文件，记录 ${summary.allEvents.length} 条目录变更）`);
  } else {
    lines.push(`> **审计结论：⚠️ 检测到 ${summary.suspiciousEvents.length} 条可疑改动（高危 ${summary.criticalCount} 条 / 警示 ${summary.warningCount} 条），请逐项核查！**`);
  }
  lines.push("");

  if (summary.rawDataFiles.length > 0) {
    lines.push("### 原始数据指纹清单（SHA-256）", "");
    lines.push("| 文件路径 | 大小 (Bytes) | 初始指纹 | 当前指纹 | 状态 |");
    lines.push("|---|---|---|---|---|");
    for (const f of summary.rawDataFiles) {
      lines.push(`| \`${f.path}\` | ${f.size} | \`${shortHash(f.initialSha256)}\` | \`${shortHash(f.currentSha256)}\` | ${f.intact ? "✅ 未改动" : "🔴 已篡改"} |`);
    }
    lines.push("");
  }

  if (summary.suspiciousEvents.length > 0) {
    lines.push("### ⚠️ 可疑改动明细", "");
    lines.push("| 时间 (UTC) | 文件 | 类型 | 来源 | 风险 | 说明 |");
    lines.push("|---|---|---|---|---|---|");
    for (const e of summary.suspiciousEvents) {
      const badge = e.severity === "critical" ? "🔴 高危可疑" : "🟡 外部改动";
      lines.push(`| ${e.at.slice(0, 19).replace("T", " ")} | \`${e.path}\` | ${ROLE_LABEL[e.role]}·${ACTION_LABEL[e.action]} | \`${e.actor}\` | ${badge} | ${e.reason ?? "—"} |`);
    }
    lines.push("");
  }

  lines.push("### 目录变更轨迹（最近 80 条）", "");
  if (summary.allEvents.length === 0) {
    lines.push("自基线建立以来暂无文件变更记录。");
  } else {
    lines.push("| 时间 (UTC) | 文件 | 分类 | 操作 | 来源 | 指纹变化 | 标记 |");
    lines.push("|---|---|---|---|---|---|---|");
    const recent = summary.allEvents.slice(-80);
    for (const e of recent) {
      const mark = e.suspicious ? (e.severity === "critical" ? "🔴 可疑" : "🟡 外部") : "正常";
      const hashDelta = `${shortHash(e.sha256Before)} → ${shortHash(e.sha256After)}`;
      lines.push(`| ${e.at.slice(0, 19).replace("T", " ")} | \`${e.path}\` | ${ROLE_LABEL[e.role]} | ${ACTION_LABEL[e.action]} | \`${e.actor}\` | \`${hashDelta}\` | ${mark} |`);
    }
  }
  return lines.join("\n");
}
