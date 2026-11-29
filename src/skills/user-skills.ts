import { cp, lstat, mkdir, readFile, readdir, realpath, rm, open, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, delimiter, isAbsolute, join, relative, resolve, sep } from "node:path";
import { getAgentDir } from "@earendil-works/pi-coding-agent";
import { parse as parseYaml } from "yaml";
import { atomicWriteFile } from "../project/jsonl.js";

/**
 * User-installed (non-catalog) skills live in a broader set of host agent
 * directories than the original hardcoded list.  These roots are used both by
 * the Pi `resources_discover` handler (which skill directories get loaded) and
 * by the `/skill` management page (which skill rows are shown and can be
 * toggled on/off individually).
 */

export interface LocalSkillInfo {
  /** Stable key for the management page, derived from the SKILL.md name. */
  id: string;
  name: string;
  description: string;
  /** Directory that directly contains SKILL.md. */
  path: string;
  /** The discovery root this skill was found under. */
  root: string;
  scope: "user" | "project";
  duplicatePaths: string[];
  topics: string[];
}

/**
 * Local skills are opt-in (11-29): the skills from every folder are one set, deduplicated by name, and only
 * the ones the researcher chose load. Until they choose (`chosen` unset), no local skill loads; core and
 * enabled recommended skills always do. They choose on the /skill page, or describe their work with
 * /skill pick and the model picks (`by: "auto"`); turning one on later adds it.
 */
export interface UserSkillState {
  schemaVersion: "psyclaw/user-skill-state/v1";
  /** Skill ids the user explicitly turned off. */
  disabled: string[];
  /** Whether a selection was made; without one no local skill loads. */
  chosen?: boolean;
  /** The local skills that load (by name). */
  enabled?: string[];
  by?: "user" | "auto";
  /** For by auto: what the researcher said they work on. */
  intent?: string;
  at?: string;
  /**
   * The background pick for the current task (skill-pick.ts): used while the researcher has not chosen
   * themselves. Replaced by the next pick; never replaces their own choice.
   */
  auto?: { names: string[]; task?: string; at: string; by: "decider" | "model" | "words" };
}

/** Whether the model sees a local skill: the researcher's own choice, else the background pick. */
export function localSkillOn(state: UserSkillState, name: string): boolean {
  if (state.disabled.includes(name)) return false;
  if (state.chosen === true) return (state.enabled ?? []).includes(name);
  return (state.auto?.names ?? []).includes(name);
}

/** Record a background pick (only used while the researcher has not chosen their skills). */
export async function recordAutoPick(root: string, names: readonly string[], by: "decider" | "model" | "words", task?: string): Promise<void> {
  const state = await readUserSkillState(root);
  await saveUserSkillState(root, { ...state, auto: { names: [...new Set(names)], ...(task?.trim() ? { task: task.trim().slice(0, 200) } : {}), at: new Date().toISOString(), by } });
}

const USER_SKILL_STATE = "psyclaw/user-skill-state/v1" as const;
const INSTALL_MANIFEST = "psyclaw-install.json";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function expandConfiguredPath(value: string, cwd: string, home: string): string {
  const expanded = value === "~"
    ? home
    : value.startsWith("~/") || value.startsWith("~\\")
      ? join(home, value.slice(2))
      : value;
  return isAbsolute(expanded) ? resolve(expanded) : resolve(cwd, expanded);
}

export function localSkillRoots(cwd: string): string[] {
  const home = homedir();
  const envPaths = (process.env.PSYCLAW_SKILLS_PATH ?? "")
    .split(delimiter)
    .map((path) => path.trim())
    .filter(Boolean)
    .map((path) => expandConfiguredPath(path, cwd, home));
  return [
    // Fixed precedence: explicit project roots, other project roots, then
    // user-level PsyClaw/Pi and other host agents.
    join(cwd, ".psyclaw", "skills"),
    join(cwd, "skills"),
    join(cwd, ".claude", "skills"),
    join(cwd, ".claude", "commands"),
    join(cwd, ".codex", "skills"),
    join(cwd, ".agents", "skills"),
    join(cwd, ".opencode", "skills"),
    join(cwd, ".cc-switch", "skills"),
    join(home, ".psyclaw", "skills"),
    join(home, ".claude", "skills"),
    join(home, ".claude", "commands"),
    join(home, ".codex", "skills"),
    join(home, ".agents", "skills"),
    join(home, ".opencode", "skills"),
    join(home, ".cc-switch", "skills"),
    ...envPaths,
  ];
}

/**
 * Roots whose contents are fully governed by the recommended Skill manager
 * (`.psyclaw/imports/recommended` and `getAgentDir()/skills`).  These are
 * excluded from the local *load* path so a disabled recommended Skill is not
 * silently re-enabled by the user-skill scan; the management page still shows
 * them through their recommended rows.
 */
export function managedSkillRoots(cwd: string): string[] {
  return [
    join(getAgentDir(), "skills"),
    join(cwd, ".psyclaw", "imports", "recommended"),
  ];
}

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string").map((item) => item.trim()).filter(Boolean);
}

export interface SkillDocument {
  name: string;
  description: string;
  topics: string[];
  body: string;
}

export function parseSkillFrontmatter(text: string): { name?: string; description?: string; topics: string[] } | null {
  const normalized = text.replace(/^\uFEFF/, "");
  const match = normalized.match(/^---[ \t]*\r?\n([\s\S]*?)\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/);
  if (!match?.[1]) return null;
  try {
    const metadata = parseYaml(match[1]) as unknown;
    if (!isRecord(metadata)) return null;
    const name = typeof metadata.name === "string" ? metadata.name.trim() : undefined;
    const description = typeof metadata.description === "string" ? metadata.description.trim() : undefined;
    if (!name) return null;
    return { name, topics: stringList(metadata.topics), ...(description === undefined ? {} : { description }) };
  } catch {
    return null;
  }
}

export interface SkillHeader {
  name: string;
  description: string;
  topics: string[];
}

const headerCache = new Map<string, { mtimeMs: number; header: SkillHeader | null }>();

/**
 * Stage 1 of skill use (11-29): discovery reads only a skill's header (its YAML frontmatter: name, one-line
 * description, declared topics), never the body. Only the first 16 KB of SKILL.md are read, and the result
 * is cached by file time; the body is read later, for a skill that matched the task.
 */
export async function readSkillHeader(dir: string): Promise<SkillHeader | null> {
  const file = join(dir, "SKILL.md");
  try {
    const { mtimeMs } = await stat(file);
    const cached = headerCache.get(file);
    if (cached && cached.mtimeMs === mtimeMs) return cached.header;
    const handle = await open(file, "r");
    let head: string;
    try {
      const buffer = Buffer.alloc(16_384);
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
      head = buffer.subarray(0, bytesRead).toString("utf8");
    } finally {
      await handle.close();
    }
    const meta = parseSkillFrontmatter(head);
    const header = meta?.name ? { name: meta.name, description: meta.description ?? "", topics: meta.topics } : null;
    headerCache.set(file, { mtimeMs, header });
    return header;
  } catch {
    return null;
  }
}

export async function readSkillDocument(dir: string): Promise<SkillDocument | null> {
  try {
    const text = await readFile(join(dir, "SKILL.md"), "utf8");
    const meta = parseSkillFrontmatter(text);
    if (!meta?.name) return null;
    const body = (text.replace(/^\uFEFF/, "").match(/^---[ \t]*\r?\n[\s\S]*?\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/)?.[0]);
    return {
      name: meta.name,
      description: meta.description ?? "",
      topics: meta.topics,
      body: (body ? text.replace(/^\uFEFF/, "").slice(body.length) : text).trim(),
    };
  } catch {
    return null;
  }
}

async function readLocalSkill(dir: string, root: string, scope: "user" | "project"): Promise<LocalSkillInfo | null> {
  try {
    const text = await readFile(join(dir, "SKILL.md"), "utf8");
    const meta = parseSkillFrontmatter(text);
    if (!meta) return null;
    return {
      id: meta.name!,
      name: meta.name!,
      description: meta.description ?? "",
      topics: meta.topics,
      path: dir,
      root,
      scope,
      duplicatePaths: [],
    };
  } catch {
    return null;
  }
}

/**
 * A skill directory that carries a `psyclaw-install.json` manifest is a
 * managed recommended install and must not be double-listed as a local skill.
 */
async function hasInstallManifest(directory: string): Promise<boolean> {
  try {
    await readFile(join(directory, INSTALL_MANIFEST), "utf8");
    return true;
  } catch {
    return false;
  }
}

/**
 * Collect every directory under `root` that directly contains SKILL.md,
 * mirroring Pi's loader semantics (a directory with SKILL.md is a skill and
 * its children are not scanned separately).  Hidden dirs and dependency
 * folders are skipped.  When `skipManaged` is set, skill directories that are
 * managed recommended installs (carrying a manifest) are excluded.
 */
/** A host app's synced skill mirror: a `synced/` folder at the top of a skills root, or a folder with a `.bucket-*` marker. */
function isHostSyncedMirror(name: string, depth: number, entries: { name: string }[]): boolean {
  return (depth === 0 && name === "synced") || entries.some((entry) => entry.name.startsWith(".bucket-"));
}

async function collectSkillDirs(
  directory: string,
  root: string,
  scope: "user" | "project",
  depth: number,
  out: LocalSkillInfo[],
  skipManaged = false,
): Promise<void> {
  if (depth > 5) return;
  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch {
    return;
  }
  if (depth > 0 && isHostSyncedMirror("", depth, entries)) return;
  if (entries.some((entry) => entry.isFile() && entry.name === "SKILL.md")) {
    if (skipManaged && (await hasInstallManifest(directory))) return;
    const info = await readLocalSkill(directory, root, scope);
    if (info) out.push(info);
    return;
  }
  for (const entry of entries) {
    if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
    if (!entry.isDirectory() || entry.isSymbolicLink()) continue;
    // <skills root>/synced/<session>/… holds a host app's own per-session copies (the Claude
    // desktop app: browser, computer use, Office connectors). They need that app's tools, so a
    // PsyClaw model that picks one fails, and each copy repeats a skill already listed.
    if (depth === 0 && entry.name === "synced") continue;
    await collectSkillDirs(join(directory, entry.name), root, scope, depth + 1, out, skipManaged);
  }
}

/** Scan all discovery roots for user-installed skills (used by the manager). */
export async function scanLocalSkills(cwd: string, options: { includeManaged?: boolean } = {}): Promise<LocalSkillInfo[]> {
  const roots = options.includeManaged === false
    ? localSkillRoots(cwd)
    : [...localSkillRoots(cwd), ...managedSkillRoots(cwd)];
  const out: LocalSkillInfo[] = [];
  for (const root of roots) {
    const scope: "user" | "project" = root.includes(cwd) && !root.startsWith(homedir()) ? "project" : "user";
    // Managed roots carry manifests; skip them so a managed recommended
    // install is not double-listed as a local skill.
    const skipManaged = options.includeManaged !== false && managedSkillRoots(cwd).includes(root);
    await collectSkillDirs(root, root, scope, 0, out, skipManaged);
  }
  const selected = new Map<string, LocalSkillInfo>();
  for (const skill of out) {
    const key = skill.name.trim().toLocaleLowerCase();
    const existing = selected.get(key);
    if (existing) {
      if (existing.path !== skill.path && !existing.duplicatePaths.includes(skill.path)) {
        existing.duplicatePaths.push(skill.path);
      }
      continue;
    }
    selected.set(key, skill);
  }
  return [...selected.values()];
}

/** Read only descriptors from already-selected roots, including collections. */
export async function skillNamesInPaths(paths: readonly string[]): Promise<string[]> {
  const names = new Set<string>();
  for (const root of paths) {
    const skills: LocalSkillInfo[] = [];
    await collectSkillDirs(root, root, "project", 0, skills);
    for (const skill of skills) names.add(skill.name.trim().toLocaleLowerCase());
  }
  return [...names];
}

/** Claude command markdown is a prompt resource, not a Skill directory. */
export async function enabledLocalPromptPaths(cwd: string): Promise<string[]> {
  const roots = [join(cwd, ".claude", "commands"), join(homedir(), ".claude", "commands")];
  const selected = new Set<string>();
  const paths: string[] = [];
  for (const root of roots) {
    let entries;
    try {
      entries = await readdir(root, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries.sort((left, right) => left.name.localeCompare(right.name))) {
      if (!entry.isFile() || !entry.name.toLocaleLowerCase().endsWith(".md")) continue;
      const key = entry.name.slice(0, -3).toLocaleLowerCase();
      if (selected.has(key)) continue;
      selected.add(key);
      paths.push(resolve(root, entry.name));
    }
  }
  return paths;
}

function userSkillStatePath(root: string): string {
  return join(root, ".psyclaw", "user-skills.json");
}

export async function readUserSkillState(root: string): Promise<UserSkillState> {
  try {
    const value = JSON.parse(await readFile(userSkillStatePath(root), "utf8")) as unknown;
    if (!isRecord(value) || value.schemaVersion !== USER_SKILL_STATE) throw new Error("invalid state");
    const strings = (v: unknown) => (Array.isArray(v) ? v.filter((id): id is string => typeof id === "string") : []);
    return {
      schemaVersion: USER_SKILL_STATE,
      disabled: [...new Set(strings(value.disabled))].sort(),
      ...(value.chosen === true ? { chosen: true, enabled: [...new Set(strings(value.enabled))].sort() } : {}),
      ...(value.by === "user" || value.by === "auto" ? { by: value.by } : {}),
      ...(typeof value.intent === "string" ? { intent: value.intent } : {}),
      ...(typeof value.at === "string" ? { at: value.at } : {}),
      ...(isRecord(value.auto) && Array.isArray(value.auto.names) ? { auto: {
        names: strings(value.auto.names),
        ...(typeof value.auto.task === "string" ? { task: value.auto.task } : {}),
        at: typeof value.auto.at === "string" ? value.auto.at : "",
        by: value.auto.by === "decider" || value.auto.by === "words" ? value.auto.by : "model",
      } } : {}),
    };
  } catch {
    return { schemaVersion: USER_SKILL_STATE, disabled: [] };
  }
}

async function saveUserSkillState(root: string, state: UserSkillState): Promise<void> {
  await atomicWriteFile(userSkillStatePath(root), `${JSON.stringify({
    schemaVersion: USER_SKILL_STATE,
    disabled: [...new Set(state.disabled)].sort(),
    ...(state.chosen ? { chosen: true, enabled: [...new Set(state.enabled ?? [])].sort() } : {}),
    ...(state.by ? { by: state.by } : {}),
    ...(state.intent ? { intent: state.intent } : {}),
    ...(state.at ? { at: state.at } : {}),
    ...(state.auto ? { auto: state.auto } : {}),
  }, null, 2)}\n`);
}

/** Turn one local skill on or off (this is a choice: from now on only chosen skills load). */
export async function setLocalSkillEnabled(root: string, id: string, enabled: boolean): Promise<void> {
  await setLocalSkillsEnabled(root, [id], enabled);
}

export async function setLocalSkillsEnabled(root: string, ids: readonly string[], enabled: boolean): Promise<void> {
  const state = await readUserSkillState(root);
  const on = new Set(state.enabled ?? []);
  const off = new Set(state.disabled);
  for (const id of ids) {
    if (enabled) { on.add(id); off.delete(id); } else { on.delete(id); off.add(id); }
  }
  await saveUserSkillState(root, { ...state, chosen: true, enabled: [...on], disabled: [...off], by: state.by ?? "user", at: new Date().toISOString() });
}

/** Replace the selection with exactly these local skills (by the researcher, or picked from their intent). */
export async function chooseLocalSkills(root: string, names: readonly string[], by: "user" | "auto", intent?: string): Promise<void> {
  await saveUserSkillState(root, {
    schemaVersion: USER_SKILL_STATE, disabled: [], chosen: true, enabled: [...new Set(names)], by,
    ...(intent?.trim() ? { intent: intent.trim() } : {}), at: new Date().toISOString(),
  });
}

export interface SkippedLocalSkill {
  name: string;
  path: string;
  reason: "core-name" | "recommended-name" | "duplicate";
}

export interface EnabledLocalSkillPaths {
  paths: string[];
  warnings: string[];
  loaded: LocalSkillInfo[];
  skipped: SkippedLocalSkill[];
  /** Local skills found but not selected (one per name). */
  notSelected: LocalSkillInfo[];
  /** Whether the researcher has chosen their local skills. */
  chosen: boolean;
}

/**
 * Return existing, absolute Skill directories for Pi. Same-name skills are
 * selected once by the root order above; loose markdown commands are not
 * treated as Skills.
 */
export async function enabledLocalSkillPaths(
  cwd: string,
  /** everything: every local skill (deduplicated, minus those switched off), for Pi to know them; the model's list is filtered by localSkillOn. */
  options: { excludedNames?: Iterable<string>; everything?: boolean } = {},
): Promise<EnabledLocalSkillPaths> {
  const state = await readUserSkillState(cwd);
  const excluded = new Set(
    [...(options.excludedNames ?? [])].map((name) => name.trim().toLocaleLowerCase()),
  );
  const selectedNames = new Set(excluded);
  const paths: string[] = [];
  const warnings: string[] = [];
  const loaded: LocalSkillInfo[] = [];
  const skipped: SkippedLocalSkill[] = [];
  const notSelected: LocalSkillInfo[] = [];
  const seen = new Set<string>();
  for (const root of localSkillRoots(cwd)) {
    const exists = await lstat(root).then((stat) => stat.isDirectory()).catch(() => false);
    if (!exists) continue;
    const skills: LocalSkillInfo[] = [];
    const scope: "user" | "project" = root.includes(cwd) && !root.startsWith(homedir()) ? "project" : "user";
    await collectSkillDirs(root, root, scope, 0, skills);
    if (skills.length === 0) continue;
    for (const skill of skills) {
      const nameKey = skill.name.trim().toLocaleLowerCase();
      if (selectedNames.has(nameKey)) {
        skipped.push({ name: skill.name, path: skill.path, reason: excluded.has(nameKey) ? "core-name" : "duplicate" });
        continue;
      }
      if (options.everything ? state.disabled.includes(skill.name) : !localSkillOn(state, skill.name)) {
        // Not chosen: listed once per name for the /skill page, not loaded.
        if (!notSelected.some((other) => other.name.toLocaleLowerCase() === nameKey)) notSelected.push(skill);
        selectedNames.add(nameKey);
        continue;
      }
      const key = process.platform === "win32" ? skill.path.toLocaleLowerCase() : skill.path;
      if (!seen.has(key)) {
        seen.add(key);
        selectedNames.add(nameKey);
        paths.push(skill.path);
        loaded.push(skill);
      }
    }
  }
  return { paths, warnings, loaded, skipped, notSelected, chosen: state.chosen === true };
}

export function userSkillId(name: string): string {
  return `local:${name}`;
}

async function assertNoSymlinks(directory: string): Promise<void> {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (entry.name === ".git" || entry.name === "node_modules" || entry.name === ".venv" || entry.name === "venv") continue;
    const path = join(directory, entry.name);
    if (entry.isSymbolicLink()) throw new Error(`Local Skill contains a symbolic link: ${path}`);
    if (entry.isDirectory()) await assertNoSymlinks(path);
  }
}

/** Copy one local Skill directory into PsyClaw's user-level Skill directory. */
export async function installLocalSkill(
  source: string,
  cwd: string,
  options: { targetRoot?: string } = {},
): Promise<{ name: string; source: string; target: string }> {
  const requested = resolve(cwd, source);
  const sourcePath = await realpath(requested);
  const stat = await lstat(sourcePath);
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error("Local Skill source must be a real directory");
  const skill = await readLocalSkill(sourcePath, sourcePath, "user");
  if (!skill) throw new Error("Local Skill directory must contain a valid SKILL.md with name frontmatter");
  if (!/^[a-z0-9][a-z0-9-]{0,127}$/.test(skill.name)) throw new Error(`Invalid local Skill name: ${skill.name}`);
  await assertNoSymlinks(sourcePath);
  const targetRoot = options.targetRoot ?? join(homedir(), ".psyclaw", "skills");
  const target = join(targetRoot, skill.name);
  const rel = relative(targetRoot, target);
  if (!rel || rel.startsWith(`..${sep}`) || isAbsolute(rel)) throw new Error("Local Skill target escapes the user Skill directory");
  const exists = await lstat(target).then(() => true).catch(() => false);
  if (exists) throw new Error(`Skill '${skill.name}' is already installed at ${target}`);
  await mkdir(targetRoot, { recursive: true });
  try {
    await cp(sourcePath, target, {
      recursive: true,
      errorOnExist: true,
      filter: (path) => {
        const name = basename(path);
        return name !== ".git" && name !== "node_modules" && name !== ".venv" && name !== "venv";
      },
    });
  } catch (error) {
    await rm(target, { recursive: true, force: true }).catch(() => undefined);
    throw error;
  }
  return { name: skill.name, source: sourcePath, target };
}
