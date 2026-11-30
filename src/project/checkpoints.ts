/**
 * File rewind (12-01): rewinding the conversation can rewind the project's files too.
 *
 * PsyClaw keeps its own hidden git store at `.psyclaw/checkpoints.git` (work tree = the project root),
 * so the researcher's own git, if any, is never touched. A snapshot is taken before each run the
 * researcher starts and when it ends; each is keyed by the conversation position (session entry id)
 * it belongs to, in `.psyclaw/checkpoints/index.jsonl`. /fork and /tree look the target position up
 * and, if the files differ, offer to restore them. A restore first snapshots the current files under
 * the position being left, so going back there restores them again.
 *
 * Never stored: `.psyclaw/`, `data/raw/` (read-only, can be large), environments and caches, files
 * the project's .gitignore leaves out, and any file over 20 MB.
 */
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, appendFileSync, writeFileSync, statSync, rmSync, readdirSync, rmdirSync } from "node:fs";
import { dirname, join } from "node:path";

export const CHECKPOINT_GIT_DIR = ".psyclaw/checkpoints.git";
export const CHECKPOINT_INDEX = ".psyclaw/checkpoints/index.jsonl";
/** Key for the start of a conversation (no entry yet). */
export const ROOT_KEY = "root";
export const MAX_FILE_BYTES = 20 * 1024 * 1024;
/** Above this many new or changed files in one snapshot, it is skipped (a folder that is not a project). */
export const MAX_NEW_FILES = 20_000;

const BASE_EXCLUDES = [
  "/.psyclaw/",
  "/data/raw/",
  ".git/",
  "node_modules/",
  ".venv/",
  "venv/",
  "__pycache__/",
  ".ipynb_checkpoints/",
  ".Rproj.user/",
  "renv/library/",
  ".DS_Store",
];

export interface CheckpointRecord {
  key: string;
  commit: string;
  at: string;
  reason: "before-run" | "after-run" | "before-restore";
}

export interface RestorePreview {
  /** Files that will go back to the earlier content. */
  changed: string[];
  /** Files made after that point, which will be removed. */
  added: string[];
  /** Files that were deleted since, which come back. */
  removed: string[];
}

export class CheckpointSkipped extends Error {}

function git(root: string, args: string[], input?: string): Promise<string> {
  const gitDir = join(root, CHECKPOINT_GIT_DIR);
  const full = [
    "--git-dir", gitDir, "--work-tree", root,
    "-c", "core.autocrlf=false", "-c", "core.quotepath=false", "-c", "core.fsmonitor=false",
    "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", "-c", `core.excludesFile=${join(gitDir, "info", "exclude")}`,
    ...args,
  ];
  return new Promise((resolve, reject) => {
    const child = execFile("git", full, {
      cwd: root,
      maxBuffer: 256 * 1024 * 1024,
      env: {
        ...process.env,
        GIT_AUTHOR_NAME: "PsyClaw", GIT_AUTHOR_EMAIL: "checkpoints@psyclaw.local",
        GIT_COMMITTER_NAME: "PsyClaw", GIT_COMMITTER_EMAIL: "checkpoints@psyclaw.local",
        GIT_INDEX_FILE: join(gitDir, "index"),
        GIT_OPTIONAL_LOCKS: "0",
      },
    }, (error, stdout, stderr) => {
      if (error) reject(new Error(`git ${args[0]}: ${String(stderr || error.message).trim()}`));
      else resolve(String(stdout));
    });
    if (input !== undefined) child.stdin?.end(input);
  });
}

function nulList(out: string): string[] {
  return out.split("\0").filter(Boolean);
}

async function ensureStore(root: string): Promise<void> {
  const gitDir = join(root, CHECKPOINT_GIT_DIR);
  if (existsSync(join(gitDir, "HEAD"))) return;
  mkdirSync(gitDir, { recursive: true });
  await new Promise<void>((resolve, reject) => {
    execFile("git", ["init", "-q", "--bare", gitDir], (error, _o, stderr) => error ? reject(new Error(String(stderr || error.message))) : resolve());
  });
  await git(root, ["config", "core.bare", "false"]);
  await git(root, ["config", "gc.auto", "0"]);
}

function writeExcludes(root: string, large: string[]): void {
  const file = join(root, CHECKPOINT_GIT_DIR, "info", "exclude");
  mkdirSync(dirname(file), { recursive: true });
  const escaped = large.map((p) => "/" + p.replace(/([*?[\]\\!#])/g, "\\$1"));
  writeFileSync(file, ["# PsyClaw file checkpoints: never stored", ...BASE_EXCLUDES, "# over 20 MB", ...escaped, ""].join("\n"));
}

function largeFiles(root: string, paths: string[]): string[] {
  const out: string[] = [];
  for (const p of paths) {
    try { if (statSync(join(root, p)).size > MAX_FILE_BYTES) out.push(p); } catch { /* gone */ }
  }
  return out;
}

async function headCommit(root: string): Promise<string | undefined> {
  try { return (await git(root, ["rev-parse", "-q", "--verify", "refs/heads/main^{commit}"])).trim() || undefined; } catch { return undefined; }
}

/** Snapshot the project's files now; returns the commit (unchanged files reuse the last one). */
export async function snapshot(root: string, message = "checkpoint"): Promise<string> {
  await ensureStore(root);
  writeExcludes(root, []);
  // New or changed files, to keep big ones out before they are hashed.
  const pending = nulList(await git(root, ["ls-files", "-z", "-o", "-m", "--exclude-standard"]));
  if (pending.length > MAX_NEW_FILES) throw new CheckpointSkipped(`${pending.length} files changed`);
  const large = largeFiles(root, pending);
  writeExcludes(root, large);
  if (large.length) await git(root, ["rm", "-q", "--cached", "--ignore-unmatch", "--pathspec-from-file=-", "--pathspec-file-nul"], large.join("\0") + "\0");
  await git(root, ["add", "-A", "--", "."]);
  const tree = (await git(root, ["write-tree"])).trim();
  const parent = await headCommit(root);
  if (parent) {
    const parentTree = (await git(root, ["rev-parse", `${parent}^{tree}`])).trim();
    if (parentTree === tree) return parent;
  }
  const commit = (await git(root, ["commit-tree", tree, ...(parent ? ["-p", parent] : []), "-m", message])).trim();
  await git(root, ["update-ref", "refs/heads/main", commit]);
  return commit;
}

export function recordCheckpoint(root: string, key: string, commit: string, reason: CheckpointRecord["reason"]): void {
  const file = join(root, CHECKPOINT_INDEX);
  mkdirSync(dirname(file), { recursive: true });
  const record: CheckpointRecord = { key, commit, at: new Date().toISOString(), reason };
  appendFileSync(file, JSON.stringify(record) + "\n");
}

export function readCheckpoints(root: string): CheckpointRecord[] {
  try {
    return readFileSync(join(root, CHECKPOINT_INDEX), "utf8").split("\n").filter(Boolean).flatMap((line) => {
      try { return [JSON.parse(line) as CheckpointRecord]; } catch { return []; }
    });
  } catch { return []; }
}

/** The latest snapshot recorded for a conversation position. */
export function checkpointFor(root: string, key: string): CheckpointRecord | undefined {
  const all = readCheckpoints(root);
  for (let i = all.length - 1; i >= 0; i--) if (all[i]!.key === key) return all[i];
  return undefined;
}

/**
 * The snapshot for a target position: its own, or else the nearest earlier position that has one
 * (a point in the middle of a run maps to the start of that run). `parentOf` walks the session tree.
 */
export function checkpointForPosition(root: string, target: string | null, parentOf: (id: string) => string | null | undefined): CheckpointRecord | undefined {
  let id: string | null | undefined = target;
  const seen = new Set<string>();
  while (id && !seen.has(id)) {
    seen.add(id);
    const hit = checkpointFor(root, id);
    if (hit) return hit;
    id = parentOf(id);
  }
  return checkpointFor(root, ROOT_KEY);
}

/** What restoring `target` over the snapshot `current` would do. */
export async function previewRestore(root: string, target: string, current: string): Promise<RestorePreview> {
  const out = nulList(await git(root, ["diff-tree", "-r", "-z", "--no-renames", "--name-status", target, current]));
  const preview: RestorePreview = { changed: [], added: [], removed: [] };
  for (let i = 0; i + 1 < out.length; i += 2) {
    const status = out[i]!;
    const path = out[i + 1]!;
    if (status === "A") preview.added.push(path);
    else if (status === "D") preview.removed.push(path);
    else preview.changed.push(path);
  }
  return preview;
}

export function isEmptyPreview(p: RestorePreview): boolean {
  return !p.changed.length && !p.added.length && !p.removed.length;
}

/** Put the files back as they were in `target`; `current` is a snapshot of the files right now. */
export async function restore(root: string, target: string, current: string): Promise<RestorePreview> {
  const preview = await previewRestore(root, target, current);
  for (const path of preview.added) {
    try { rmSync(join(root, path), { force: true }); } catch { /* already gone */ }
    removeEmptyParents(root, dirname(path));
  }
  const back = [...preview.changed, ...preview.removed];
  if (back.length) await git(root, ["checkout", target, "--pathspec-from-file=-", "--pathspec-file-nul"], back.join("\0") + "\0");
  await git(root, ["read-tree", target]);
  return preview;
}

function removeEmptyParents(root: string, dir: string): void {
  while (dir && dir !== "." && dir !== "/") {
    const full = join(root, dir);
    try {
      if (readdirSync(full).length) return;
      rmdirSync(full);
    } catch { return; }
    dir = dirname(dir);
  }
}

/** A short Chinese summary of a restore, e.g. "改回 3 个、删掉之后新建的 2 个、找回 1 个". */
export function describeRestore(p: RestorePreview): string {
  const parts: string[] = [];
  if (p.changed.length) parts.push(`改回 ${p.changed.length} 个`);
  if (p.added.length) parts.push(`删掉之后新建的 ${p.added.length} 个`);
  if (p.removed.length) parts.push(`找回 ${p.removed.length} 个`);
  return parts.join("、") || "没有变化";
}

/** Up to `max` file names for the question, then "等 N 个". */
export function listFiles(p: RestorePreview, max = 6): string {
  const all = [...p.changed, ...p.added, ...p.removed];
  const shown = all.slice(0, max).join("、");
  return all.length > max ? `${shown} 等 ${all.length} 个` : shown;
}
