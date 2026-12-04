/**
 * PsyClaw brain (11-29): memory and learning kept as plain Markdown pages, one concept per page, organised
 * the way the design calls "brain-like":
 * - knowledge (semantic memory): writing/, figures/, reporting/ — reusable know-how compiled from skills,
 *   each page citing where it came from;
 * - preferences (the researcher's own way of working): preferences/ — learned from their words, kept as
 *   drafts until they confirm them (consolidation), each quoting what they said;
 * - the process (procedural memory) is not here: the workflow's state machine stays in code.
 *
 * Three layers, the later one winning for the same id: bundled (<package>/brain, compiled knowledge shipped
 * with PsyClaw), user (~/.psyclaw/brain), project (<project>/.psyclaw/brain).
 *
 * A page is YAML frontmatter (type, id, title, applies_to, sources, status, updated_at) and a Markdown body
 * that links other pages as [[id]]. Pages load step by step: an area's index (one line per page), then a
 * page, then the pages it links.
 */
import { existsSync } from "node:fs";
import { appendFile, lstat, mkdir, readdir, readFile, unlink } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import { atomicWriteFile } from "../project/jsonl.js";

export const BRAIN_TYPES = ["guideline", "checklist", "template", "preference", "example", "rule"] as const;
export type BrainType = (typeof BRAIN_TYPES)[number];
/** Where in the workflow a page is used. */
export const BRAIN_STAGES = ["plan", "analysis", "report", "write", "figure", "review"] as const;
export type BrainLayer = "bundled" | "user" | "project";

export interface BrainSource {
  /** A skill file and section the knowledge was compiled from, e.g. "nature-figure#Typography". */
  skill?: string;
  /** The researcher's words, unchanged (for preferences). */
  said?: string;
  at?: string;
  /** Hash of the source text when compiled: a changed source marks the page for recompiling. */
  hash?: string;
  /** A published source (book or article) for method knowledge, e.g. decisions/ pages (12-02). */
  ref?: string;
}

export interface BrainPage {
  id: string;
  type: BrainType;
  title: string;
  /** Optional short trigger description for learned rules (e.g. "when reading academic papers"). */
  when?: string;
  applies_to: string[];
  sources: BrainSource[];
  status: "confirmed" | "draft";
  updated_at: string;
  body: string;
  layer: BrainLayer;
  path: string;
}

/** The bundled brain directory (<package>/brain), from src/ (tests) or dist/src/ (build). */
export function bundledBrainDir(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  for (const candidate of [resolve(here, "..", "..", "brain"), resolve(here, "..", "..", "..", "brain")]) {
    if (existsSync(candidate)) return candidate;
  }
  return resolve(here, "..", "..", "brain");
}

export function brainRoots(cwd: string, home = homedir(), bundled = bundledBrainDir()): Array<{ layer: BrainLayer; dir: string }> {
  // PSYCLAW_BRAIN=off: no page loads (for comparison runs and for turning the brain off).
  if (process.env.PSYCLAW_BRAIN === "off") return [];
  const user = join(home, ".psyclaw", "brain");
  const project = join(cwd, ".psyclaw", "brain");
  return [
    { layer: "bundled", dir: bundled },
    { layer: "user", dir: user },
    ...(resolve(project) === resolve(user) ? [] : [{ layer: "project" as const, dir: project }]),
  ];
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : typeof v === "string" ? [v] : []);

/** Parse a page; `id` defaults to its path without .md. Returns undefined for a file that is not a page. */
export function parsePage(text: string, fallbackId: string, layer: BrainLayer, path: string): BrainPage | undefined {
  const match = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(text.replace(/^﻿/, ""));
  if (!match) return undefined;
  let meta: unknown;
  try { meta = parseYaml(match[1]!); } catch { return undefined; }
  if (!isRecord(meta) || !BRAIN_TYPES.includes(meta.type as BrainType)) return undefined;
  const sources = Array.isArray(meta.sources) ? meta.sources.filter(isRecord).map((s) => ({
    ...(typeof s.skill === "string" ? { skill: s.skill } : {}),
    ...(typeof s.said === "string" ? { said: s.said } : {}),
    ...(s.at !== undefined ? { at: String(s.at) } : {}),
    ...(typeof s.hash === "string" ? { hash: s.hash } : {}),
    ...(typeof s.ref === "string" ? { ref: s.ref } : {}),
  })) : [];
  return {
    id: typeof meta.id === "string" && meta.id.trim() ? meta.id.trim() : fallbackId,
    type: meta.type as BrainType,
    title: typeof meta.title === "string" ? meta.title : fallbackId,
    ...(typeof meta.when === "string" && meta.when.trim() ? { when: meta.when.trim() } : {}),
    applies_to: strings(meta.applies_to),
    sources,
    status: meta.status === "draft" ? "draft" : "confirmed",
    updated_at: meta.updated_at !== undefined ? String(meta.updated_at) : "",
    body: text.replace(/^﻿/, "").slice(match[0].length).trim(),
    layer,
    path,
  };
}

export function renderPage(page: Omit<BrainPage, "layer" | "path">): string {
  const meta: Record<string, unknown> = {
    type: page.type, id: page.id, title: page.title,
    ...(page.when ? { when: page.when } : {}),
    applies_to: page.applies_to,
    sources: page.sources, status: page.status, updated_at: page.updated_at,
  };
  return `---\n${stringifyYaml(meta).trim()}\n---\n\n${page.body.trim()}\n`;
}

async function pagesIn(dir: string, layer: BrainLayer): Promise<BrainPage[]> {
  const out: BrainPage[] = [];
  const walk = async (current: string, depth: number) => {
    if (depth > 4) return;
    let entries: import("node:fs").Dirent[];
    try { entries = await readdir(current, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      if (entry.name.startsWith(".") || entry.name.startsWith("_") || entry.isSymbolicLink()) continue;
      const path = join(current, entry.name);
      if (entry.isDirectory()) await walk(path, depth + 1);
      else if (entry.isFile() && entry.name.endsWith(".md") && entry.name !== "index.md" && entry.name !== "log.md") {
        const id = relative(dir, path).slice(0, -3).split(sep).join("/");
        try {
          const st = await lstat(path);
          if (!st.isFile() || st.isSymbolicLink() || st.size > 32_768) continue;
          const page = parsePage(await readFile(path, "utf8"), id, layer, path);
          if (page) out.push(page);
        } catch { /* unreadable page: skipped */ }
      }
    }
  };
  await walk(dir, 0);
  return out;
}

/** Every page, merged by id: project over user over bundled. */
export async function loadBrain(cwd: string, roots = brainRoots(cwd)): Promise<BrainPage[]> {
  const byId = new Map<string, BrainPage>();
  for (const root of roots) for (const page of await pagesIn(root.dir, root.layer)) byId.set(page.id, page);
  return [...byId.values()].sort((a, b) => a.id.localeCompare(b.id));
}

export const areaOf = (id: string) => id.split("/")[0] ?? "";

function gist(body: string): string {
  const line = body.split("\n").map((l) => l.trim()).find((l) => l && !l.startsWith("#") && !l.startsWith("|") && !l.startsWith("---")) ?? "";
  const plain = line.replace(/^[-*>\d.)\s]+/, "").replace(/\*\*|`|\[\[|\]\]/g, "");
  const cut = plain.search(/(?<=[.!?。！？])\s|(?<=[。！？])/);
  const s = cut > 0 ? plain.slice(0, cut) : plain;
  return s.length > 140 ? `${s.slice(0, 139)}…` : s;
}

/**
 * The index the model sees first: one line per confirmed page ([[id]] title — first sentence), grouped by
 * area; optionally only some areas or pages used at a stage. Drafts are not listed.
 */
export function brainIndex(pages: readonly BrainPage[], options: { areas?: readonly string[]; stage?: string; titlesOnly?: boolean } = {}): string {
  const shown = pages.filter((p) => p.status === "confirmed"
    && (!options.areas || options.areas.includes(areaOf(p.id)))
    && (!options.stage || p.applies_to.length === 0 || p.applies_to.includes(options.stage)));
  const areas = [...new Set(shown.map((p) => areaOf(p.id)))].sort();
  if (options.titlesOnly) {
    // Compact form: one line per area, each page as its id (the title is in the id's slug).
    return areas.map((area) => `${area}: ${shown.filter((p) => areaOf(p.id) === area).map((p) => p.id.slice(area.length + 1)).join(", ")}`).join("\n");
  }
  return areas.map((area) => [`${area}:`, ...shown.filter((p) => areaOf(p.id) === area).map((p) => `- [[${p.id}]] ${p.title}${gist(p.body) ? ` — ${gist(p.body)}` : ""}`)].join("\n")).join("\n");
}

export function linksIn(body: string): string[] {
  return [...new Set([...body.matchAll(/\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]/g)].map((m) => m[1]!.trim()))];
}

/** Links to pages that do not exist, and for each page the pages that link to it. */
export function checkLinks(pages: readonly BrainPage[]): { broken: Array<{ from: string; to: string }>; backlinks: Map<string, string[]> } {
  const ids = new Set(pages.map((p) => p.id));
  const broken: Array<{ from: string; to: string }> = [];
  const backlinks = new Map<string, string[]>();
  for (const page of pages) {
    for (const to of linksIn(page.body)) {
      if (!ids.has(to)) broken.push({ from: page.id, to });
      else backlinks.set(to, [...(backlinks.get(to) ?? []), page.id]);
    }
  }
  return { broken, backlinks };
}

/** Pages whose words overlap the query most (title counts more than body). */
export function searchBrain(pages: readonly BrainPage[], query: string, limit = 6): BrainPage[] {
  const words = (t: string) => {
    const lower = t.toLocaleLowerCase();
    const out = new Set<string>(lower.match(/[a-z][a-z0-9-]{2,}/g) ?? []);
    for (const run of lower.match(/[一-鿿]+/g) ?? []) for (let i = 0; i + 1 < run.length; i += 1) out.add(run.slice(i, i + 2));
    return out;
  };
  const q = [...words(query)];
  return pages
    .filter((p) => p.status === "confirmed")
    .map((p) => {
      const title = words(`${p.id} ${p.title}`);
      const body = words(p.body);
      return { p, score: q.reduce((n, w) => n + (title.has(w) ? 3 : body.has(w) ? 1 : 0), 0) };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.p.id.localeCompare(b.p.id))
    .slice(0, limit)
    .map((x) => x.p);
}

function safePagePath(dir: string, id: string): string {
  const parts = id.split("/").filter(Boolean);
  if (parts.length === 0 || parts.some((p) => p === "." || p === ".." || p.includes("\\") || p.includes("\0"))) {
    throw new Error(`invalid brain page id: ${id}`);
  }
  const root = resolve(dir);
  const path = resolve(root, ...parts) + ".md";
  if (!path.startsWith(`${root}${sep}`)) throw new Error(`brain page escapes directory: ${id}`);
  return path;
}

/** Write a page under a layer's directory (id = its path) and note it in that layer's log.md. */
export async function writePage(dir: string, page: Omit<BrainPage, "layer" | "path">, note: string): Promise<string> {
  const path = safePagePath(dir, page.id);
  await mkdir(dirname(path), { recursive: true });
  await atomicWriteFile(path, renderPage(page));
  await appendBrainLog(dir, `${page.id}: ${note}`);
  return path;
}

/** Delete a page under a layer's directory (never follows symlinks) and note it in log.md. */
export async function deletePage(dir: string, id: string, note: string): Promise<boolean> {
  const path = safePagePath(dir, id);
  let st: import("node:fs").Stats;
  try { st = await lstat(path); } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
  if (!st.isFile() || st.isSymbolicLink()) throw new Error(`refusing to remove non-regular brain page: ${id}`);
  await unlink(path);
  await appendBrainLog(dir, `${id}: ${note}`);
  return true;
}

export async function appendBrainLog(dir: string, line: string): Promise<void> {
  await mkdir(dir, { recursive: true });
  await appendFile(join(dir, "log.md"), `- ${new Date().toISOString()} ${line}\n`, "utf8");
}
