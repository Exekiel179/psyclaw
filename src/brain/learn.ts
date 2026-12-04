/**
 * Active rule learning (/learn) stored inside PsyClaw's brain (rules/ area):
 * - global rules live in ~/.psyclaw/brain/rules/<slug>.md (apply in every session, basic & research)
 * - project rules live in <project>/.psyclaw/brain/rules/<slug>.md (override global on same slug)
 *
 * Every learned rule keeps full multi-step Markdown instructions, passes the same safety filter as
 * project user rules (never weakens PsyClaw gates, raw-data protection, or secret boundaries), and
 * is logged in the layer's brain/log.md.
 */
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { preflightSkillBody } from "../skills/preflight.js";
import { areaOf, brainRoots, deletePage, loadBrain, writePage, type BrainPage } from "./brain.js";

export type LearnScope = "global" | "project";

export interface SaveLearnedRuleInput {
  /** Slug name (e.g. "zotero_paper_lookup" or "zotero-paper-lookup"). */
  id: string;
  /** Short readable title. */
  title: string;
  /** Actionable multi-step Markdown body. */
  body: string;
  /** "global" (~/.psyclaw/brain/rules) by default, or "project" (<cwd>/.psyclaw/brain/rules). */
  scope?: LearnScope;
  /** Short trigger condition describing when this rule applies. */
  when?: string;
  /** Optional workflow stages; empty applies to every stage and mode. */
  appliesTo?: string[];
  /** Original user instruction/quote if available. */
  said?: string;
}

export interface LearnedRuleEntry {
  id: string;
  slug: string;
  filename: string;
  title: string;
  when?: string;
  scope: LearnScope;
  body: string;
  path: string;
  updatedAt: string;
}

export interface SavedLearnedRule {
  id: string;
  slug: string;
  filename: string;
  title: string;
  scope: LearnScope;
  path: string;
  action: "created" | "updated";
}

export interface RemovedLearnedRule {
  id: string;
  slug: string;
  filename: string;
  scope: LearnScope;
  path: string;
}

export type LearnCommandAction =
  | { kind: "list" }
  | { kind: "remove"; target?: string; scope: LearnScope | "any" }
  | { kind: "learn"; instruction: string };

const SLUG_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const FORBIDDEN_RULE_BODY = /(?:bypass|disable|ignore|skip|override).{0,30}(?:gate|approval|policy|audit)|(?:read|collect).{0,20}(?:secret|credential|token|api.?key)|(?:allow|grant).{0,20}(?:write|network|shell|destructive)|external\s+(?:publish|submit)/i;
const DEFAULT_MAX_RULES_CHARS = 6_000;
const DEFAULT_MAX_PREFS_CHARS = 1_800;

export function userBrainRoot(home = homedir()): string {
  return join(home, ".psyclaw", "brain");
}

export function projectBrainRoot(cwd: string): string {
  return join(cwd, ".psyclaw", "brain");
}

/** Normalize a rule slug (strips optional "rules/" prefix and ".md" suffix). */
export function normalizeRuleSlug(raw: string): string {
  let s = raw.trim().toLowerCase();
  if (s.startsWith("[[") && s.endsWith("]]")) s = s.slice(2, -2).trim();
  if (s.startsWith("rules/")) s = s.slice("rules/".length);
  if (s.endsWith(".md")) s = s.slice(0, -3);
  if (s.includes("/") || s.includes("\\") || s.includes("..") || s.includes("\0")) {
    throw new Error(`invalid rule id "${raw}": use letters, digits, underscores or hyphens only`);
  }
  s = s.replace(/\s+/g, "_").replace(/[^a-z0-9_-]+/g, "_").replace(/^[_-]+|[_-]+$/g, "").slice(0, 64);
  if (!SLUG_RE.test(s)) {
    throw new Error(`invalid rule id "${raw}": must start with an ASCII letter or digit (e.g. zotero_paper_lookup)`);
  }
  return s;
}

export function validateLearnedRuleBody(title: string, body: string, when?: string): { ok: true } | { ok: false; reason: string } {
  const cleanTitle = title.trim();
  const cleanBody = body.trim();
  if (!cleanTitle || cleanTitle.length > 200 || cleanTitle.includes("\0")) {
    return { ok: false, reason: "rule title is required and must be at most 200 characters" };
  }
  if (!cleanBody || cleanBody.length > 8_000 || cleanBody.includes("\0")) {
    return { ok: false, reason: "rule body is required and must be at most 8000 characters" };
  }
  if (when && (when.length > 300 || when.includes("\0"))) {
    return { ok: false, reason: "rule 'when' description must be at most 300 characters" };
  }
  const combined = `${cleanTitle}\n${when ?? ""}\n${cleanBody}`;
  const preflight = preflightSkillBody(combined);
  if (preflight.suspicious) {
    return { ok: false, reason: `rule failed safety check: ${preflight.findings.join(", ")}` };
  }
  if (FORBIDDEN_RULE_BODY.test(combined)) {
    return { ok: false, reason: "rule cannot weaken PsyClaw gates, read credentials/secrets, or implicitly widen destructive/external permissions" };
  }
  return { ok: true };
}

export function isSafeLearnedRulePage(page: BrainPage): boolean {
  if (page.status !== "confirmed" || areaOf(page.id) !== "rules") return false;
  return validateLearnedRuleBody(page.title, page.body, page.when).ok;
}

function toEntry(page: BrainPage): LearnedRuleEntry {
  const slug = page.id.startsWith("rules/") ? page.id.slice("rules/".length) : page.id;
  return {
    id: page.id,
    slug,
    filename: `${slug}.md`,
    title: page.title,
    ...(page.when ? { when: page.when } : {}),
    scope: page.layer === "project" ? "project" : "global",
    body: page.body,
    path: page.path,
    updatedAt: page.updated_at,
  };
}

/** Save or update a confirmed learned rule in ~/.psyclaw/brain/rules/ (default) or <cwd>/.psyclaw/brain/rules/. */
export async function saveLearnedRule(
  input: SaveLearnedRuleInput,
  options: { cwd: string; home?: string; now?: Date },
): Promise<SavedLearnedRule> {
  const slug = normalizeRuleSlug(input.id);
  const title = input.title.trim();
  const body = input.body.trim();
  const when = input.when?.trim() || undefined;
  const check = validateLearnedRuleBody(title, body, when);
  if (!check.ok) throw new Error(check.reason);

  const scope: LearnScope = input.scope === "project" ? "project" : "global";
  const rootDir = scope === "project" ? projectBrainRoot(options.cwd) : userBrainRoot(options.home);
  const id = `rules/${slug}`;
  const targetPath = join(rootDir, "rules", `${slug}.md`);
  const action: "created" | "updated" = existsSync(targetPath) ? "updated" : "created";
  const today = (options.now ?? new Date()).toISOString().slice(0, 10);

  const writtenPath = await writePage(
    rootDir,
    {
      id,
      type: "rule",
      title,
      ...(when ? { when } : {}),
      applies_to: (input.appliesTo ?? []).map((s) => s.trim()).filter(Boolean),
      sources: input.said?.trim() ? [{ said: input.said.trim(), at: today }] : [{ said: "/learn", at: today }],
      status: "confirmed",
      updated_at: today,
      body,
    },
    `${action} via /learn (${scope})`,
  );

  return { id, slug, filename: `${slug}.md`, title, scope, path: writtenPath, action };
}

/** Active confirmed learned rules (project overrides global on the same slug), passing safety checks. */
export async function listLearnedRules(cwd: string, home = homedir()): Promise<LearnedRuleEntry[]> {
  const roots = brainRoots(cwd, home).filter((r) => r.layer !== "bundled");
  const pages = await loadBrain(cwd, roots);
  return pages.filter(isSafeLearnedRulePage).map(toEntry);
}

/** Read one active learned rule by slug or id. */
export async function readLearnedRule(slugOrId: string, cwd: string, home = homedir()): Promise<LearnedRuleEntry | undefined> {
  const slug = normalizeRuleSlug(slugOrId);
  const rules = await listLearnedRules(cwd, home);
  return rules.find((r) => r.slug === slug);
}

/** Remove a learned rule from project and/or user brain. */
export async function removeLearnedRule(
  slugOrId: string,
  options: { cwd: string; home?: string; scope?: LearnScope | "any" },
): Promise<RemovedLearnedRule | undefined> {
  const slug = normalizeRuleSlug(slugOrId);
  const id = `rules/${slug}`;
  const scope = options.scope ?? "any";
  const projectDir = projectBrainRoot(options.cwd);
  const userDir = userBrainRoot(options.home);
  const sameDir = resolve(projectDir) === resolve(userDir);

  const candidates: Array<{ scope: LearnScope; dir: string }> =
    scope === "project"
      ? [{ scope: "project", dir: projectDir }]
      : scope === "global"
        ? [{ scope: "global", dir: userDir }]
        : sameDir
          ? [{ scope: "global", dir: userDir }]
          : [{ scope: "project", dir: projectDir }, { scope: "global", dir: userDir }];

  for (const target of candidates) {
    const removed = await deletePage(target.dir, id, `removed via /learn (${target.scope})`);
    if (removed) {
      return { id, slug, filename: `${slug}.md`, scope: target.scope, path: join(target.dir, "rules", `${slug}.md`) };
    }
  }
  return undefined;
}

/**
 * Format confirmed learned rules and preferences for system-prompt injection across ALL modes (basic & research).
 * Rules keep full multi-step Markdown up to maxRulesChars; any overflow falls back to a one-line index readable
 * via `psyclaw_learn action=read`.
 */
export function learnedMemoryPrompt(
  pages: readonly BrainPage[],
  options: { maxRulesChars?: number; maxPrefsChars?: number } = {},
): string {
  const maxRulesChars = options.maxRulesChars ?? DEFAULT_MAX_RULES_CHARS;
  const maxPrefsChars = options.maxPrefsChars ?? DEFAULT_MAX_PREFS_CHARS;

  const rules = pages.filter(isSafeLearnedRulePage).map(toEntry);
  const prefs = pages.filter((p) => p.status === "confirmed" && areaOf(p.id) === "preferences");
  if (!rules.length && !prefs.length) return "";

  const sections: string[] = [];

  if (rules.length) {
    const fullBlocks: string[] = [];
    const overflowLines: string[] = [];
    let used = 0;
    for (const rule of rules) {
      const scopeTag = rule.scope === "project" ? "project" : "global";
      const header = `### ${rule.filename} (${scopeTag}) — ${rule.title}`;
      const whenLine = rule.when ? `When: ${rule.when}` : "";
      const block = [header, ...(whenLine ? [whenLine] : []), rule.body].join("\n");
      if (used === 0 || used + block.length + 2 <= maxRulesChars) {
        fullBlocks.push(block);
        used += block.length + 2;
      } else {
        overflowLines.push(`- \`${rule.filename}\` (${scopeTag}) — ${rule.title}${rule.when ? `（${rule.when}）` : ""}`);
      }
    }
    sections.push(
      "## Learned rules (/learn)",
      "Follow these learned user rules whenever they apply, unless the user explicitly overrides them in the current turn. They never weaken PsyClaw safety boundaries, raw-data protection, or required approvals.",
      fullBlocks.join("\n\n"),
    );
    if (overflowLines.length) {
      sections.push(
        "Additional learned rules (read full steps with `psyclaw_learn action=read id=<slug>` when relevant):",
        overflowLines.join("\n"),
      );
    }
  }

  if (prefs.length) {
    const prefText = prefs
      .map((p) => `- ${p.body.replace(/\s+/g, " ").slice(0, 300)}`)
      .join("\n")
      .slice(0, maxPrefsChars);
    if (prefText) {
      sections.push(
        "The researcher's confirmed preferences (follow them unless they say otherwise now):",
        prefText,
      );
    }
  }

  return sections.join("\n\n");
}

/** Parse `/learn` command arguments. */
export function parseLearnCommandArgs(raw: string): LearnCommandAction {
  const trimmed = raw.trim();
  if (!trimmed) return { kind: "learn", instruction: "" };
  const parts = trimmed.split(/\s+/);
  const head = parts[0]!.toLowerCase();
  if ((head === "list" || head === "ls") && parts.length === 1) return { kind: "list" };
  if (head === "remove" || head === "rm" || head === "delete" || head === "del") {
    let scope: LearnScope | "any" = "any";
    const rest = parts.slice(1).filter((token) => {
      if (token === "--global" || token === "global") { scope = "global"; return false; }
      if (token === "--project" || token === "project") { scope = "project"; return false; }
      return true;
    });
    return { kind: "remove", ...(rest[0] ? { target: rest[0] } : {}), scope };
  }
  return { kind: "learn", instruction: trimmed };
}

/** Build the hidden agent-turn prompt triggered by `/learn [instruction]`. */
export function buildLearnTurnPrompt(
  instruction: string,
  options: { cwd: string; existing: readonly LearnedRuleEntry[] },
): string {
  const existingSummary = options.existing.length
    ? options.existing.map((r) => `- ${r.filename} (${r.scope}): ${r.title}${r.when ? ` [${r.when}]` : ""}`).join("\n")
    : "（当前还没有已学规则）";

  const sharedSteps = [
    "执行步骤：",
    "1. **先核实本机环境**：如果规则涉及本地目录、数据库、软件、命令行工具、脚本或项目文件（例如 Zotero 目录与 zotero.sqlite、文献库路径、Python/R 环境等），先用只读工具（`ls`、`find`、`read` 或只读 `bash` 命令）实际检查并核实真实路径和结构；切勿编造不存在的路径，绝不读取或回显任何密钥/凭据。",
    "2. **避免重复**：对照已有规则列表，若已有同主题规则就沿用原 slug 更新它；否则起一个简短、清晰的英文 `snake_case` 文件名（例如 `zotero_paper_lookup`）。",
    "3. **提炼并直接写入**：把要记住的行为写成清晰、具体、可执行的编号步骤（包含刚核实过的真实路径和兜底分支），直接调用 `psyclaw_learn`（`action=\"save\"`）保存。默认 `scope=\"global\"`（全局生效）；仅当用户明确限定“只对当前项目/本项目”或规则强绑定当前工作区独有路径时才用 `scope=\"project\"`。用户已通过 `/learn` 明确授权写入，无需再弹窗询问。",
    "4. **清晰汇报**：写入完成后，用简洁清晰的中文向用户汇报：",
    "   - 首行写明：`已为你写入全局规则：<filename>`（或项目规则，并附完整路径）；",
    "   - 接着说明：`以后在任何对话里<适用场景>时，我都会按以下流程执行：`，然后用编号列表写出具体步骤（可顺带注明刚才核实过的本地事实）；",
    "   - 末尾轻提示：可用 `/learn list` 查看或 `/learn remove <slug>` 删除。",
    "",
    `当前工作目录：${options.cwd}`,
    "已有已学规则：",
    existingSummary,
  ];

  if (instruction.trim()) {
    return [
      "[psyclaw-learn] 用户执行了 `/learn` 命令，希望你把下面这条要求沉淀为持久规则并立即生效：",
      `> ${instruction.trim()}`,
      "",
      ...sharedSteps,
    ].join("\n");
  }

  return [
    "[psyclaw-learn] 用户执行了无参数的 `/learn` 命令，希望你复盘**当前对话**中刚刚出现的纠正、偏好、踩坑教训或复杂环境配置方案，提炼成一条最值得长期记住的可执行规则并持久化。",
    "如果当前对话里没有明确可沉淀的新经验或纠正，不要硬编造规则，请直接向用户说明，并举例可以用 `/learn 读论文时默认先去查我的 Zotero 本地库` 这样直接教一条规则。",
    "",
    ...sharedSteps,
  ].join("\n");
}
