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

const run = promisify(execFile);

/** Folders of this round's work, as the workspace layout names them (older projects keep results/). */
export const PACK_DIRS = ["analysis/scripts", "analysis/results", "outputs", "notes", "paper", "results"];
/** The machine records that say what was decided and why. */
export const PACK_RECORDS = [".psyclaw/intent.jsonl", ".psyclaw/decisions.jsonl", ".psyclaw/analysis-plans"];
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
  // Study materials: top-level notes such as BRIEF.md, and codebooks/READMEs next to the data.
  for (const name of (await readdir(root)).sort()) {
    if (/\.(md|txt|rst)$/i.test(name) && (await stat(join(root, name))).isFile()) await add(name, "materials");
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

export function packReadme(input: { project: string; at: Date; version: string; plan: PackPlan; withData: boolean }): string {
  const count = (part: PackEntry["part"]) => input.plan.entries.filter((e) => e.part === part).length;
  const scripts = input.plan.entries.map((e) => e.name).filter((n) => /^analysis\/scripts\/.+\.(py|r|R|jl|sh)$/.test(n)).sort();
  return [
    `# ${input.project}：分析打包`,
    "",
    `打包时间：${input.at.toISOString().slice(0, 16).replace("T", " ")} UTC · PsyClaw ${input.version}`,
    "",
    "## 里面有什么",
    "",
    `- 分析产物（脚本、结果表、报告、图、笔记）：${count("work")} 个文件，保持项目里的原位置`,
    `- 决定与意图记录（records/）：${count("records")} 个文件。decisions.jsonl 记着每个分析决定、谁定的、依据；intent.jsonl 记着研究者的原话和确认过的研究意图`,
    `- 研究材料（研究说明、数据说明和编码表）：${count("materials")} 个文件`,
    `- 数据：${input.withData ? `${count("data")} 个文件（按研究者选择放入）` : "没有放入（打包时选择不放数据）"}`,
    "- environment.txt：Python 版本和安装的包",
    "",
    "## 怎么重现",
    "",
    "1. 按 environment.txt 装好 Python 和包。",
    input.withData ? "2. 数据已在 data/ 下。" : "2. 把原始数据放回 data/ 下原来的位置（本包没有数据）。",
    scripts.length ? `3. 按顺序运行：\n${scripts.map((s) => `   - ${s}`).join("\n")}` : "3. 本包里没有 analysis/scripts/ 下的脚本，见 notes/ 或报告里写的做法。",
    "4. 结果应与 analysis/results/ 和 outputs/ 里的一致。做法对照（报告开头或 notes/）列了研究者要的每一项和实际做法。",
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

/** Writes outputs/<project>-pack-<YYYYMMDD-HHMM>.zip and returns what went in. */
export async function writePack(root: string, options: { withData: boolean; version: string; now?: Date }): Promise<PackPlan & { zipPath: string; bytes: number }> {
  const at = options.now ?? new Date();
  const plan = await planPack(root, { withData: options.withData });
  const project = basename(root);
  const files: Array<{ name: string; data: Buffer; mtime?: Date }> = [];
  for (const entry of plan.entries) files.push({ name: entry.name, data: await readFile(entry.abs), mtime: (await stat(entry.abs)).mtime });
  files.push({ name: "README_PACK.md", data: Buffer.from(packReadme({ project, at, version: options.version, plan, withData: options.withData }), "utf8"), mtime: at });
  files.push({ name: "environment.txt", data: Buffer.from(await pythonEnvironment(root), "utf8"), mtime: at });
  const stamp = `${at.getFullYear()}${String(at.getMonth() + 1).padStart(2, "0")}${String(at.getDate()).padStart(2, "0")}-${String(at.getHours()).padStart(2, "0")}${String(at.getMinutes()).padStart(2, "0")}`;
  await mkdir(join(root, "outputs"), { recursive: true });
  const zipPath = join(root, "outputs", `${project}-pack-${stamp}.zip`);
  const zip = zipBuffer(files);
  await writeFile(zipPath, zip);
  return { ...plan, zipPath: posix(zipPath), bytes: zip.length };
}
