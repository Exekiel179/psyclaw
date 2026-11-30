/**
 * Where files go in a research workspace (user, 11-30). After a run the demo project had outputs in four
 * places, logs mixed into analysis/results and plan records next to the plan. This is the one rule code
 * uses to say where a new file belongs:
 *
 *   data/clean/         cleaned data
 *   analysis/scripts/   scripts
 *   analysis/results/   tables and model output (csv, json, rds…)
 *   outputs/            what the researcher reads: report.md, figures/, tables/
 *   notes/              plan.md, decisions.md, 做法对照
 *   paper/, literature/ manuscripts and papers
 *   .psyclaw/           machine files (logs/, tmp/, plan records, caches)
 */
import { existsSync } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import { basename, extname, isAbsolute, join, relative, resolve } from "node:path";

type Kind = "figure" | "log" | "table" | "script" | "document" | "other";

const KINDS: Record<string, Kind> = {
  ".png": "figure", ".svg": "figure", ".pdf": "figure", ".jpg": "figure", ".jpeg": "figure", ".tif": "figure", ".tiff": "figure", ".eps": "figure",
  ".log": "log", ".out": "log", ".err": "log",
  ".csv": "table", ".tsv": "table", ".json": "table", ".rds": "table", ".rdata": "table", ".pkl": "table", ".pickle": "table", ".parquet": "table", ".feather": "table", ".npy": "table", ".npz": "table", ".xlsx": "table", ".sav": "table", ".dta": "table", ".fif": "table",
  ".py": "script", ".r": "script", ".jl": "script", ".sh": "script", ".do": "script", ".sps": "script", ".m": "script", ".ipynb": "script",
  ".md": "document", ".docx": "document", ".html": "document", ".txt": "document", ".tex": "document",
};

function kindOf(path: string): Kind {
  return KINDS[extname(path).toLowerCase()] ?? "other";
}

function home(kind: Kind, name: string): string {
  switch (kind) {
    case "figure": return `outputs/figures/${name}`;
    case "log": return `.psyclaw/logs/${name}`;
    case "table": return `analysis/results/${name}`;
    case "script": return `analysis/scripts/${name}`;
    default: return `outputs/${name}`;
  }
}

/**
 * Where a new file at `rel` (project-relative, forward slashes) should go instead, or undefined when it is
 * already in its place. Files outside the project are not this rule's business (undefined).
 */
export function layoutTarget(rel: string): string | undefined {
  const path = rel.replaceAll("\\", "/").replace(/^\.\//, "");
  if (!path || path.startsWith("../") || isAbsolute(path)) return undefined;
  const name = basename(path);
  const kind = kindOf(path);
  if (path === "psyclaw.md" || path.startsWith(".psyclaw/") || path.startsWith(".git/")) return undefined;
  if (name.startsWith(".")) return undefined; // dotfiles (.gitignore, editor temp files)
  if (kind === "log") return home("log", name);
  if (path.startsWith("data/clean/")) return undefined;
  if (path.startsWith("data/")) return undefined; // raw and secret data are guarded elsewhere
  if (path.startsWith("analysis/scripts/")) return kind === "figure" || kind === "document" ? home(kind, name) : undefined;
  if (path.startsWith("analysis/results/")) return kind === "figure" || kind === "document" ? home(kind, name) : undefined;
  if (path.startsWith("outputs/")) {
    const inside = path.slice("outputs/".length);
    if (inside.includes("/")) return undefined; // outputs/figures/, outputs/tables/ and other subfolders
    if (kind === "figure") return `outputs/figures/${name}`;
    if (kind === "table") return `outputs/tables/${name}`;
    if (kind === "script") return home("script", name);
    return undefined;
  }
  if (path.startsWith("notes/") || path.startsWith("paper/") || path.startsWith("literature/")) return undefined;
  return home(kind, name);
}

/** Project-relative path for a tool's path argument, or undefined when it leaves the project. */
export function projectRelative(root: string, path: string): string | undefined {
  const rel = relative(resolve(root), resolve(root, path));
  return rel.startsWith("..") || isAbsolute(rel) ? undefined : rel.replaceAll("\\", "/");
}

const SKIP_DIRS = new Set([".psyclaw", ".git", "node_modules", "__pycache__", ".venv", "venv", "renv", ".Rproj.user"]);

/** New files (created at or after `since`) that are not where the layout puts them, with where they belong. */
export async function misplacedSince(root: string, since: number, limit = 20): Promise<Array<{ path: string; target: string }>> {
  const found: Array<{ path: string; target: string }> = [];
  const walk = async (dir: string, depth: number): Promise<void> => {
    if (depth > 4 || found.length >= limit) return;
    let entries;
    try { entries = await readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      if (found.length >= limit) return;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name)) await walk(full, depth + 1);
        continue;
      }
      if (!entry.isFile()) continue;
      const rel = relative(root, full).replaceAll("\\", "/");
      const target = layoutTarget(rel);
      if (!target) continue;
      try {
        const info = await stat(full);
        const born = info.birthtimeMs > 0 ? info.birthtimeMs : info.mtimeMs;
        if (born >= since) found.push({ path: rel, target });
      } catch { /* vanished */ }
    }
  };
  if (existsSync(root)) await walk(root, 0);
  return found;
}

/** Data files a researcher left outside data/ (for the one-time "move them into data/raw?" question). */
export async function strayDataFiles(root: string, limit = 50): Promise<string[]> {
  const DATA = /\.(csv|tsv|xlsx|xls|sav|dta|sas7bdat|rds|rdata|parquet|feather|edf|bdf|fif|set|vhdr|vmrk|eeg|cnt|snirf)$/i;
  const found: string[] = [];
  const walk = async (dir: string, depth: number): Promise<void> => {
    if (depth > 2 || found.length >= limit) return;
    let entries;
    try { entries = await readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      const full = join(dir, entry.name);
      const rel = relative(root, full).replaceAll("\\", "/");
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name) || entry.name.startsWith(".")) continue;
        if (["data", "analysis", "outputs", "notes", "paper", "literature"].includes(rel)) continue;
        await walk(full, depth + 1);
      } else if (entry.isFile() && DATA.test(entry.name) && !entry.name.startsWith(".")) {
        found.push(rel);
      }
    }
  };
  await walk(root, 0);
  return found;
}
