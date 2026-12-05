/**
 * PsyClaw marks in Pi's ↑↓ list (user, 12-04/05):
 * - `@c` lists folders that hold papers (.pdf/.md/.txt); picking one gives `@c <folder>` (compile those papers).
 * - `@s` lists data files; picking one gives `@<file>:s` (script-only: the model never sees its contents).
 * - `@path:` offers `:s` for a file or `:c` for a folder.
 * Lists appear only while the token is exactly `@c`, `@s` or ends in a bare ":", so Enter on a finished mark
 * still sends the message. Code only lists files by extension; it judges nothing about them.
 */
import { readdir, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { extname, join, relative, resolve } from "node:path";

const COLON_TOKEN = /(?:^|[\s(（,，;；])(@([^\s@":]+):)$/u;
const MODE_TOKEN = /(?:^|[\s(（,，;；])(@([cs]))$/u;

const PAPER_EXTS = new Set([".pdf", ".md", ".txt"]);
const DATA_EXTS = new Set([".csv", ".tsv", ".txt", ".xlsx", ".xls", ".sav", ".dta", ".sas7bdat", ".rds", ".rdata", ".parquet", ".feather", ".json", ".xpt"]);
const SKIP_DIRS = new Set(["node_modules", "venv", ".venv", "__pycache__", "dist", "build", "psyclaw-knowledge"]);
const MAX_DEPTH = 3;
const MAX_ITEMS = 30;

export interface AtMarkItem { value: string; label: string; description: string }

interface Entry { rel: string; isDir: boolean; children: string[] }

/** Folders and files under cwd, a few levels deep, without hidden or build folders. */
async function walk(cwd: string): Promise<Entry[]> {
  const out: Entry[] = [];
  const visit = async (dir: string, depth: number) => {
    let names: import("node:fs").Dirent[];
    try { names = await readdir(dir, { withFileTypes: true }); } catch { return; }
    const files = names.filter((n) => n.isFile() && !n.name.startsWith(".")).map((n) => n.name);
    out.push({ rel: relative(cwd, dir) || ".", isDir: true, children: files });
    for (const f of files) out.push({ rel: relative(cwd, join(dir, f)), isDir: false, children: [] });
    if (depth >= MAX_DEPTH) return;
    for (const n of names) {
      if (n.isDirectory() && !n.name.startsWith(".") && !SKIP_DIRS.has(n.name)) await visit(join(dir, n.name), depth + 1);
    }
  };
  await visit(cwd, 0);
  return out;
}

export async function paperFolderItems(cwd: string, prefix: string, home = homedir()): Promise<AtMarkItem[]> {
  const entries = await walk(cwd);
  // papers anywhere below a folder (up to the walk depth) count for that folder
  const counts = new Map<string, number>();
  for (const e of entries) {
    if (e.isDir) continue;
    if (!PAPER_EXTS.has(extname(e.rel).toLowerCase())) continue;
    const parts = e.rel.split("/").slice(0, -1);
    for (let i = parts.length; i >= 1; i--) {
      const key = parts.slice(0, i).join("/");
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }
  const items = [...counts.entries()]
    .sort((a, b) => a[0].split("/").length - b[0].split("/").length || b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, MAX_ITEMS)
    .map(([dir, n]) => ({ value: `${prefix} ${dir}`, label: `${dir}/`, description: `${n} 篇论文 · 整理成文献图谱` }));
  // The researcher's Zotero library, when there is one (local; nothing leaves the machine).
  const zotero = join(home, "Zotero", "storage");
  try {
    if ((await stat(zotero)).isDirectory()) items.push({ value: `${prefix} ~/Zotero/storage`, label: "~/Zotero/storage/", description: "Zotero 文献库 · 整理成文献图谱" });
  } catch { /* none */ }
  if (!items.length) items.push({ value: `${prefix} papers`, label: "papers/", description: "还没有论文：把下载的 PDF 放进项目的 papers/ 文件夹" });
  return items;
}

export async function dataFileItems(cwd: string): Promise<AtMarkItem[]> {
  const entries = await walk(cwd);
  return entries
    .filter((e) => !e.isDir && DATA_EXTS.has(extname(e.rel).toLowerCase()))
    .sort((a, b) => a.rel.split("/").length - b.rel.split("/").length || a.rel.localeCompare(b.rel))
    .slice(0, MAX_ITEMS)
    .map((e) => ({ value: `@${e.rel}:s`, label: e.rel, description: "只让分析脚本读，模型看不到内容" }));
}

export async function atMarkSuggestions(
  textBeforeCursor: string,
  cwd: string,
  kindOf: (path: string) => Promise<"file" | "dir" | undefined> = defaultKindOf,
): Promise<{ items: AtMarkItem[]; prefix: string } | undefined> {
  const mode = MODE_TOKEN.exec(textBeforeCursor);
  if (mode) {
    const prefix = mode[1]!;
    const items = mode[2] === "c" ? await paperFolderItems(cwd, prefix) : await dataFileItems(cwd);
    return items.length ? { items, prefix } : undefined;
  }
  const m = COLON_TOKEN.exec(textBeforeCursor);
  if (!m) return undefined;
  const prefix = m[1]!;
  const path = m[2]!;
  const full = path === "~" ? homedir() : path.startsWith("~/") ? join(homedir(), path.slice(2)) : resolve(cwd, path);
  const kind = await kindOf(full);
  if (!kind) return undefined;
  const items = kind === "dir"
    ? [{ value: `${prefix}c`, label: ":c", description: "整理这个文件夹里的论文，生成文献图谱" }]
    : [{ value: `${prefix}s`, label: ":s", description: "只让分析脚本读，模型看不到内容" }];
  return { items, prefix };
}

async function defaultKindOf(path: string): Promise<"file" | "dir" | undefined> {
  try {
    const s = await stat(path);
    return s.isDirectory() ? "dir" : s.isFile() ? "file" : undefined;
  } catch {
    return undefined;
  }
}
