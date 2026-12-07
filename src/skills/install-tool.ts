/**
 * Deterministic Skill installer helper backing the `psyclaw_install_skill` tool.
 *
 * Uses shallow sparse git clone (`--depth 1 --filter=blob:none --sparse`) so installing
 * one leaf from a 45 MB monorepo takes a few seconds and skips demo images/git history.
 * When a requested subpath is missing, returns the available skill subdirectories so the
 * LLM can recover in one retry instead of writing ad-hoc Python scripts.
 */
import { execFile } from "node:child_process";
import { cp, lstat, mkdir, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { shouldSkipSkillInstallAsset } from "./install-guidance.js";

const execFileAsync = promisify(execFile);

export interface InstallSkillInput {
  sourceUrl: string;
  targetDir: string;
  /** Optional relative subdirectory inside the repo (e.g. "skills/nature-figure" or "strategist"). */
  subpath?: string;
  /** Skip demo/asset directories and >1MiB media files (default: true). */
  skipAssets?: boolean;
}

export interface InstallSkillResult {
  ok: boolean;
  targetDir: string;
  filesCopied: number;
  skippedAssets: number;
  hasSkillMd: boolean;
  error?: string;
  availableSubpaths?: string[];
}

function normalizeGitUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, "");
  if (/^https:\/\/github\.com\/[^/]+\/[^/]+$/i.test(trimmed)) return `${trimmed}.git`;
  return trimmed;
}

function normalizeSubpath(raw: string | undefined): string | undefined {
  const s = (raw ?? "").trim().replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
  if (!s || s === ".") return undefined;
  if (s.includes("..")) throw new Error(`Invalid subpath: ${raw}`);
  return s;
}

async function copyFilteredTree(
  srcDir: string,
  destDir: string,
  skipAssets: boolean,
  relPrefix = "",
): Promise<{ files: number; skipped: number }> {
  await mkdir(destDir, { recursive: true });
  let files = 0;
  let skipped = 0;
  const entries = await readdir(srcDir);
  for (const name of entries) {
    if (name === ".git" || name === ".github") {
      skipped += 1;
      continue;
    }
    const srcPath = join(srcDir, name);
    const destPath = join(destDir, name);
    const rel = relPrefix ? `${relPrefix}/${name}` : name;
    const st = await lstat(srcPath);
    if (st.isSymbolicLink()) {
      skipped += 1;
      continue;
    }
    if (st.isDirectory()) {
      if (skipAssets && /^(?:assets|demos?|gallery|examples?|output|outputs|tests?)$/i.test(name)) {
        skipped += 1;
        continue;
      }
      const sub = await copyFilteredTree(srcPath, destPath, skipAssets, rel);
      files += sub.files;
      skipped += sub.skipped;
    } else if (st.isFile()) {
      if (skipAssets && shouldSkipSkillInstallAsset(rel, name, st.size)) {
        skipped += 1;
        continue;
      }
      await cp(srcPath, destPath);
      files += 1;
    }
  }
  return { files, skipped };
}

async function hasAnySkillMd(dir: string, depth = 0): Promise<boolean> {
  if (depth > 2) return false;
  const entries = await readdir(dir).catch((): string[] => []);
  if (entries.includes("SKILL.md")) return true;
  for (const name of entries) {
    const p = join(dir, name);
    const st = await lstat(p).catch(() => undefined);
    if (st?.isDirectory() && await hasAnySkillMd(p, depth + 1)) return true;
  }
  return false;
}

export async function installSkillFromGit(input: InstallSkillInput): Promise<InstallSkillResult> {
  const url = normalizeGitUrl(input.sourceUrl);
  const targetDir = resolve(input.targetDir);
  const subpath = normalizeSubpath(input.subpath);
  const skipAssets = input.skipAssets !== false;
  const tmp = await mkdtemp(join(tmpdir(), "psyclaw-skill-install-"));

  try {
    const cloneDir = join(tmp, "repo");
    const cloneArgs = subpath
      ? ["clone", "--depth", "1", "--filter=blob:none", "--sparse", url, cloneDir]
      : ["clone", "--depth", "1", "--filter=blob:none", url, cloneDir];

    await execFileAsync("git", cloneArgs, { timeout: 60_000, maxBuffer: 4 * 1024 * 1024 });

    if (subpath) {
      await execFileAsync("git", ["-C", cloneDir, "sparse-checkout", "set", subpath], {
        timeout: 30_000,
        maxBuffer: 4 * 1024 * 1024,
      });
    }

    const srcDir = subpath ? join(cloneDir, subpath) : cloneDir;
    const srcStat = await lstat(srcDir).catch(() => undefined);
    if (!srcStat?.isDirectory()) {
      const top = await readdir(cloneDir).catch((): string[] => []);
      const skillsSub = top.includes("skills")
        ? (await readdir(join(cloneDir, "skills")).catch((): string[] => [])).map((s) => `skills/${s}`)
        : [];
      return {
        ok: false,
        targetDir,
        filesCopied: 0,
        skippedAssets: 0,
        hasSkillMd: false,
        error: `Subpath "${subpath}" not found in ${url}.`,
        availableSubpaths: [...skillsSub.slice(0, 20), ...top.filter((x) => !x.startsWith(".")).slice(0, 10)],
      };
    }

    await rm(targetDir, { recursive: true, force: true });
    const { files, skipped } = await copyFilteredTree(srcDir, targetDir, skipAssets);
    const hasSkillMd = await hasAnySkillMd(targetDir);
    if (files === 0 || !hasSkillMd) {
      return {
        ok: false,
        targetDir,
        filesCopied: files,
        skippedAssets: skipped,
        hasSkillMd,
        error: files === 0 ? "No files were copied." : "Installed directory does not contain SKILL.md.",
      };
    }
    return { ok: true, targetDir, filesCopied: files, skippedAssets: skipped, hasSkillMd };
  } catch (error) {
    return {
      ok: false,
      targetDir,
      filesCopied: 0,
      skippedAssets: 0,
      hasSkillMd: false,
      error: error instanceof Error ? error.message : String(error),
    };
  } finally {
    await rm(tmp, { recursive: true, force: true }).catch(() => undefined);
  }
}
