/**
 * Message-level `@c,<dir>` / `@c <dir>` / `@<dir>:c` compilation triggers
 * (mirroring `@path:s` in `src/safety/secret-marks.ts`).
 *
 * Scans the target directory for papers (.pdf, .md, .txt), diffs against any
 * existing compiled knowledge graph to identify newly added documents, and
 * emits a structured directive telling the agent to run the `knowledge-compile` skill.
 */
import { readdir, readFile, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, extname, join, resolve } from "node:path";
import type { CompilationState } from "./compiler-contracts.js";

const SUFFIX_MARK = /(^|[\s(（,，;；])@([^\s@]+?):c(?=$|[\s,，。;；:：)）!?！？])/g;
const PREFIX_MARK = /(^|[\s(（;；])@c(?:[,，]\s*|\s+)([^\s@,;，；)）!?！？]+)/g;

const PAPER_EXTS = new Set([".pdf", ".md", ".txt"]);

export function parseCompileMarks(text: string): { text: string; dirs: string[] } {
  const dirs: string[] = [];
  const addDir = (raw: string) => {
    const clean = raw.trim().replace(/^@/, "");
    if (clean && !dirs.includes(clean)) dirs.push(clean);
  };

  let out = String(text ?? "").replace(SUFFIX_MARK, (_m, lead: string, dir: string) => {
    addDir(dir);
    return `${lead}@${dir}`;
  });
  out = out.replace(PREFIX_MARK, (_m, lead: string, dir: string) => {
    addDir(dir);
    return `${lead}@${dir}`;
  });

  return { text: out, dirs };
}

function expandTargetDir(raw: string, cwd: string): string {
  if (raw === "~") return homedir();
  if (raw.startsWith("~/")) return join(homedir(), raw.slice(2));
  return resolve(cwd, raw);
}

export interface DirectoryScanResult {
  requested: string;
  resolvedDir: string;
  exists: boolean;
  totalPapers: number;
  newPapers: string[];
  alreadyCompiledCount: number;
  error?: string;
  /** True when the researcher picked newPapers out of a larger set: compile exactly these. */
  picked?: boolean;
  /** New papers in the folder before picking. */
  availableNew?: number;
}

async function listPapersInDir(dir: string, depth = 0): Promise<string[]> {
  if (depth > 2) return [];
  const entries = await readdir(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    if (entry.name.startsWith(".")) continue;
    const full = join(dir, entry.name);
    if (entry.isFile() && PAPER_EXTS.has(extname(entry.name).toLowerCase())) {
      files.push(full);
    } else if (entry.isDirectory() && depth < 2) {
      files.push(...(await listPapersInDir(full, depth + 1)));
    }
  }
  return files.sort();
}

async function loadExistingLocators(cwd: string): Promise<Set<string>> {
  const locators = new Set<string>();
  for (const rel of ["psyclaw-knowledge/knowledge-graph.json", "knowledge-graph.json"]) {
    try {
      const raw = await readFile(join(cwd, rel), "utf8");
      const parsed = JSON.parse(raw) as CompilationState;
      for (const src of parsed.sources ?? []) {
        if (src.locator) locators.add(resolve(src.locator));
      }
      if (locators.size > 0) break;
    } catch {
      // no existing graph yet
    }
  }
  return locators;
}

export async function scanCompileDirectories(
  cwd: string,
  dirs: readonly string[],
): Promise<DirectoryScanResult[]> {
  const existingLocators = await loadExistingLocators(cwd);
  const results: DirectoryScanResult[] = [];
  for (const raw of dirs) {
    const resolvedDir = expandTargetDir(raw, cwd);
    try {
      const info = await stat(resolvedDir);
      if (!info.isDirectory()) {
        results.push({
          requested: raw,
          resolvedDir,
          exists: false,
          totalPapers: 0,
          newPapers: [],
          alreadyCompiledCount: 0,
          error: "目标不是目录",
        });
        continue;
      }
      const papers = await listPapersInDir(resolvedDir);
      const newPapers = papers.filter((p) => !existingLocators.has(resolve(p)));
      results.push({
        requested: raw,
        resolvedDir,
        exists: true,
        totalPapers: papers.length,
        newPapers,
        alreadyCompiledCount: papers.length - newPapers.length,
      });
    } catch (error) {
      results.push({
        requested: raw,
        resolvedDir,
        exists: false,
        totalPapers: 0,
        newPapers: [],
        alreadyCompiledCount: 0,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
  return results;
}

/** Above this many new papers, the researcher picks which ones to compile first. */
export const PAPER_PICK_THRESHOLD = 20;

/**
 * Papers whose file name holds every word of the query (case-insensitive). Zotero names files
 * "Author 等 - Year - Title.pdf", so this matches authors, years and title words. Plain text match only.
 */
export function filterPapersByWords(paths: readonly string[], query: string): string[] {
  const words = query.toLowerCase().split(/[\s,，、]+/).filter(Boolean);
  if (!words.length) return [];
  return paths.filter((p) => {
    const name = basename(p).toLowerCase();
    return words.every((w) => name.includes(w));
  });
}

/** The n papers added most recently (file modification time). */
export async function mostRecentPapers(paths: readonly string[], n: number): Promise<string[]> {
  const withTime = await Promise.all(paths.map(async (p) => ({ p, t: (await stat(p).catch(() => undefined))?.mtimeMs ?? 0 })));
  return withTime.sort((a, b) => b.t - a.t).slice(0, n).map((x) => x.p);
}

/** A scan narrowed to the papers the researcher picked. */
export function narrowScan(scan: DirectoryScanResult, picked: readonly string[]): DirectoryScanResult {
  return { ...scan, newPapers: [...picked], picked: true, availableNew: scan.newPapers.length };
}

export function compileNote(scans: readonly DirectoryScanResult[]): string {
  const lines = [
    "[PsyClaw] The researcher triggered `@c` scientific knowledge compilation. Load and follow the `knowledge-compile` skill.",
  ];
  for (const s of scans) {
    if (!s.exists) {
      lines.push(`- Target \`${s.requested}\` (${s.resolvedDir}) failed: ${s.error ?? "not found"}`);
      continue;
    }
    lines.push(
      `- Target directory \`${s.resolvedDir}\`: ${s.totalPapers} papers found (${s.alreadyCompiledCount} already compiled, ${s.availableNew ?? s.newPapers.length} new).`,
    );
    if (s.picked) {
      lines.push(`  The researcher picked ${s.newPapers.length} of them. Compile exactly these and no others (do not scan the folder again): ${s.newPapers.map((p) => `\`${p}\``).join(", ")}`);
    } else if (s.newPapers.length > 0) {
      lines.push(`  New papers to compile (first 15): ${s.newPapers.slice(0, 15).map((p) => `\`${p}\``).join(", ")}`);
    }
  }
  lines.push(
    "Every slot needs a `quote` copied word for word from the paper (code checks it against the paper's text and rejects quotes it cannot find). Focus on extracting: (1) core empirical Subject-Predicate-Object triples, (2) theory critiques/limitations (`critiques_theory`, `challenges`, `rebuts_methodologically`, `limited_by`), (3) common statistical practices (`uses_statistical_practice`, `uses_method`, `measures`, `controls_for`), and (4) each paper's `methods` record: every analytic step it reports, including the ones it treats as obvious (`routine: true`). Never download papers. Run `psyclaw compile --bundle <file> --append --out ./psyclaw-knowledge` and then `psyclaw compile --view` so the result is visible in both terminal and the Panel's 知识图谱 tab.",
  );
  return lines.join("\n");
}

/** Default folder for papers the researcher downloads (the no-literature tip points here). */
export const DEFAULT_PAPERS_DIR = "papers";

/** New (not yet compiled) papers in the project's papers/ folder; empty when there is no such folder. */
export async function newPapersInDefaultDir(cwd: string): Promise<DirectoryScanResult | undefined> {
  const [scan] = await scanCompileDirectories(cwd, [DEFAULT_PAPERS_DIR]);
  return scan?.exists && scan.newPapers.length > 0 ? scan : undefined;
}

/** The question the researcher sees; code only counts files. */
export function newPapersQuestion(scan: DirectoryScanResult): string {
  return `${DEFAULT_PAPERS_DIR}/ 里有 ${scan.newPapers.length} 篇新论文还没整理，现在整理吗？（整理成文献图谱，并记下每篇的研究方法）`;
}
