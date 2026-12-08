/**
 * /pack (12-02, user): one zip of this round of analysis, to send to a collaborator, attach to a submission or
 * keep. It holds the scripts, result tables, report and figures, notes, the decision and intent records, the
 * study materials (brief, codebooks) and the Python environment, plus README_PACK.md on how to reproduce.
 * Data stay out unless the researcher asks; files marked script-only (/secret) never go in. Nothing in the
 * project is moved or deleted. The zip is written with Node's zlib (no new dependency).
 */
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { basename, join, relative, sep } from "node:path";
import { promisify } from "node:util";
import { crc32, deflateRawSync } from "node:zlib";
import { accessFor, loadDataAccess } from "../safety/data-access.js";
import { formatIntegrityReportMarkdown, readIntegritySummary, scanWorkspaceIntegrity, type IntegritySummary } from "../safety/integrity.js";

const run = promisify(execFile);

/** Folders of this round's work, as the workspace layout names them (older projects keep results/). */
export const PACK_DIRS = ["analysis/scripts", "analysis/results", "outputs", "notes", "paper", "results"];
/** The machine records that say what was decided and why, plus directory integrity audit logs. */
export const PACK_RECORDS = [
  ".psyclaw/intent.jsonl",
  ".psyclaw/decisions.jsonl",
  ".psyclaw/analysis-plans",
  ".psyclaw/integrity.jsonl",
  ".psyclaw/integrity-baseline.json",
];
const SKIP_NAMES = new Set([".git", "node_modules", "__pycache__", ".venv", "venv", "env", ".DS_Store", ".ipynb_checkpoints"]);
export const MAX_FILE_BYTES = 200 * 1024 * 1024;
const PACK_NAME = /-pack-\d{8}-\d{4}\.zip$/;

export interface PackEntry { name: string; abs: string; part: "work" | "records" | "materials" | "data" }
export interface PackPlan { entries: PackEntry[]; skippedSecret: string[]; skippedLarge: string[] }

const posix = (p: string) => p.split(sep).join("/");

async function walk(root: string, dir: string, out: string[]): Promise<void> {
  let names: string[];
  try { names = await readdir(join(root, dir)); } catch { return; }
  for (const name of names.sort()) {
    if (SKIP_NAMES.has(name) || name.endsWith(".pyc")) continue;
    const rel = dir ? `${dir}/${name}` : name;
    let info;
    try { info = await stat(join(root, rel)); } catch { continue; }
    if (info.isDirectory()) await walk(root, rel, out);
    else if (info.isFile()) out.push(rel);
  }
}

/** Which files go into the pack, and which are left out (script-only, too large). */
export async function planPack(root: string, options: { withData: boolean }): Promise<PackPlan> {
  const { entries: access } = await loadDataAccess(root);
  const entries: PackEntry[] = [];
  const skippedSecret: string[] = [];
  const skippedLarge: string[] = [];
  const add = async (rel: string, part: PackEntry["part"], name = rel) => {
    if (accessFor(rel, access) === "script-only") { skippedSecret.push(rel); return; }
    if (PACK_NAME.test(rel)) return; // an earlier pack
    if (rel === "outputs/reproducibility_bundle.html") return; // standalone web bundle stays out of /pack zip
    const size = (await stat(join(root, rel))).size;
    if (size > MAX_FILE_BYTES) { skippedLarge.push(rel); return; }
    entries.push({ name, abs: join(root, rel), part });
  };
  for (const dir of PACK_DIRS) {
    const files: string[] = [];
    await walk(root, dir, files);
    for (const rel of files) await add(rel, "work");
  }
  for (const record of PACK_RECORDS) {
    const files: string[] = [];
    if (existsSync(join(root, record)) && (await stat(join(root, record))).isDirectory()) await walk(root, record, files);
    else if (existsSync(join(root, record))) files.push(record);
    for (const rel of files) await add(rel, "records", `records/${rel.replace(/^\.psyclaw\//, "")}`);
  }
  // Study materials: top-level notes such as BRIEF.md, and optional top-level data files when withData is true.
  const TOP_DATA_RE = /\.(csv|tsv|xlsx|xls|sav|dta|rds|parquet|feather|mat)$/i;
  for (const name of (await readdir(root)).sort()) {
    const info = await stat(join(root, name)).catch(() => null);
    if (!info?.isFile()) continue;
    if (/\.(md|txt|rst)$/i.test(name)) await add(name, "materials");
    else if (options.withData && TOP_DATA_RE.test(name)) await add(name, "data");
  }
  const dataFiles: string[] = [];
  await walk(root, "data", dataFiles);
  for (const rel of dataFiles) {
    if (/(^|\/)(readme|codebook)[^/]*$/i.test(rel)) await add(rel, "materials");
    else if (options.withData) await add(rel, "data");
  }
  return { entries, skippedSecret, skippedLarge };
}

/** The project's Python and its packages (best effort): the project venv if there is one, else python3. */
export async function pythonEnvironment(root: string): Promise<string> {
  const candidates = [join(root, ".venv", "bin", "python"), join(root, "venv", "bin", "python"), join(root, ".venv", "Scripts", "python.exe"), "python3"];
  const python = candidates.find((c) => c === "python3" || existsSync(c))!;
  try {
    const version = (await run(python, ["--version"], { timeout: 15_000 })).stdout.trim();
    const freeze = (await run(python, ["-m", "pip", "freeze"], { timeout: 30_000, maxBuffer: 4 * 1024 * 1024 })).stdout.trim();
    return `${version}\n(${python === "python3" ? "python3 on PATH" : relative(root, python)})\n\n${freeze}\n`;
  } catch (error) {
    return `Python environment could not be read (${error instanceof Error ? error.message : String(error)}).\n`;
  }
}

export function packReadme(input: { project: string; at: Date; version: string; plan: PackPlan; withData: boolean; integrity?: IntegritySummary }): string {
  const count = (part: PackEntry["part"]) => input.plan.entries.filter((e) => e.part === part).length;
  const scripts = input.plan.entries.map((e) => e.name).filter((n) => /^analysis\/scripts\/.+\.(py|r|R|jl|sh)$/.test(n)).sort();
  const integrityLine = !input.integrity?.initialized
    ? "目录指纹基线已于本次打包时建立（见 integrity_audit.md）。"
    : input.integrity.suspiciousEvents.length === 0
      ? `✅ 原始数据完整未改动，未检测到可疑篡改（共追踪 ${input.integrity.totalTracked} 个文件，详见 integrity_audit.md）。`
      : `⚠️ 检测到 ${input.integrity.suspiciousEvents.length} 条可疑改动（高危 ${input.integrity.criticalCount} / 警示 ${input.integrity.warningCount}），请务必核查 integrity_audit.md！`;
  return [
    `# ${input.project}：可复现分析包`,
    "",
    `打包时间：${input.at.toISOString().slice(0, 16).replace("T", " ")} UTC · PsyClaw ${input.version}`,
    "",
    `> **数据完整性审计**：${integrityLine}`,
    "",
    "## 里面有什么",
    "",
    `- 分析产物（脚本、结果表、报告、图、笔记）：${count("work")} 个文件，保持项目里的原位置`,
    `- 决定、意图与改动审计记录（records/）：${count("records")} 个文件（含 decisions.jsonl、intent.jsonl、integrity.jsonl）`,
    `- 研究材料（研究说明、数据说明和编码表）：${count("materials")} 个文件`,
    `- 原始数据：${input.withData ? `${count("data")} 个文件（可直接运行复现；/secret 受保护文件已排除）` : "没有放入（打包时选择不放数据）"}`,
    "- integrity_audit.md：目录全量改动轨迹与可疑篡改审计报告",
    "- environment.txt：Python 版本和安装的包",
    "",
    "## 怎么直接复现",
    "",
    "1. 按 `environment.txt` 装好 Python 和依赖包。",
    input.withData ? "2. 原始数据已在原路径就绪，直接运行脚本即可复现。" : "2. 把原始数据放回 `data/` 下原来的位置（本包未含数据）。",
    scripts.length ? `3. 按顺序运行：\n${scripts.map((s) => `   - ${s}`).join("\n")}` : "3. 本包里没有 analysis/scripts/ 下的脚本，见 notes/ 或报告里写的做法。",
    "4. 核对结果与 `analysis/results/`、`outputs/` 一致，并在 `integrity_audit.md` 核查原始数据指纹与改动记录。",
    "",
    ...(input.plan.skippedSecret.length ? ["## 没有放入的受保护文件", "", "这些文件被标成只许脚本读（/secret），不随包分发：", "", ...input.plan.skippedSecret.map((f) => `- ${f}`), ""] : []),
    ...(input.plan.skippedLarge.length ? ["## 太大没有放入的文件（超过 200 MB）", "", ...input.plan.skippedLarge.map((f) => `- ${f}`), ""] : []),
  ].join("\n");
}

function dosTime(d: Date): { time: number; date: number } {
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
    date: ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

/** A plain zip (deflate, UTF-8 names) from in-memory files. */
export function zipBuffer(files: Array<{ name: string; data: Buffer; mtime?: Date }>): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const file of files) {
    const name = Buffer.from(file.name, "utf8");
    const packed = deflateRawSync(file.data);
    const crc = crc32(file.data) >>> 0;
    const { time, date } = dosTime(file.mtime ?? new Date());
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6); local.writeUInt16LE(8, 8);
    local.writeUInt16LE(time, 10); local.writeUInt16LE(date, 12); local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(packed.length, 18); local.writeUInt32LE(file.data.length, 22); local.writeUInt16LE(name.length, 26); local.writeUInt16LE(0, 28);
    locals.push(local, name, packed);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(0x0800, 8); central.writeUInt16LE(8, 10);
    central.writeUInt16LE(time, 12); central.writeUInt16LE(date, 14); central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(packed.length, 20); central.writeUInt32LE(file.data.length, 24); central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, name);
    offset += 30 + name.length + packed.length;
  }
  const centralSize = centrals.reduce((n, b) => n + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(centralSize, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, ...centrals, end]);
}

/** Writes outputs/<project>-pack-<YYYYMMDD-HHMM>.zip and returns what went in (with integrity audit). */
export async function writePack(root: string, options: { withData: boolean; version: string; now?: Date }): Promise<PackPlan & { zipPath: string; bytes: number; suspiciousCount: number }> {
  const at = options.now ?? new Date();
  await scanWorkspaceIntegrity(root, { actor: "pack", now: at }).catch(() => undefined);
  const integrity = await readIntegritySummary(root).catch(() => undefined);
  const plan = await planPack(root, { withData: options.withData });
  const project = basename(root);
  const files: Array<{ name: string; data: Buffer; mtime?: Date }> = [];
  for (const entry of plan.entries) files.push({ name: entry.name, data: await readFile(entry.abs), mtime: (await stat(entry.abs)).mtime });
  files.push({ name: "README_PACK.md", data: Buffer.from(packReadme({ project, at, version: options.version, plan, withData: options.withData, ...(integrity ? { integrity } : {}) }), "utf8"), mtime: at });
  if (integrity) {
    files.push({ name: "integrity_audit.md", data: Buffer.from(formatIntegrityReportMarkdown(integrity), "utf8"), mtime: at });
  }
  files.push({ name: "environment.txt", data: Buffer.from(await pythonEnvironment(root), "utf8"), mtime: at });
  const stamp = `${at.getFullYear()}${String(at.getMonth() + 1).padStart(2, "0")}${String(at.getDate()).padStart(2, "0")}-${String(at.getHours()).padStart(2, "0")}${String(at.getMinutes()).padStart(2, "0")}`;
  await mkdir(join(root, "outputs"), { recursive: true });
  const zipPath = join(root, "outputs", `${project}-pack-${stamp}.zip`);
  const zip = zipBuffer(files);
  await writeFile(zipPath, zip);
  return { ...plan, zipPath: posix(zipPath), bytes: zip.length, suspiciousCount: integrity?.suspiciousEvents.length ?? 0 };
}
