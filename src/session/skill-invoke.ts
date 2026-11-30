import { readFileSync } from "node:fs";
import { dirname } from "node:path";
/**
 * Invoking a skill from code. Pi expands `/skill:<name> <args>` only when the name is
 * followed by a space (a newline right after the name makes the whole block the "name",
 * so nothing loads), and `sendUserMessage` expands only with `expandPromptTemplates`.
 *
 * A skill body is loaded once per conversation: later turns get a one-line reminder
 * instead of the full body again, so the context does not grow by a copy each turn.
 */

type BranchEntry = { type?: string; content?: unknown; message?: { role?: string; content?: unknown } };

function textOf(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((part) => (part && typeof part === "object" && typeof (part as { text?: unknown }).text === "string" ? (part as { text: string }).text : ""))
    .join("\n");
}

/** Whether the skill body is already in this conversation (Pi wraps it in `<skill name="...">`). */
export function skillLoaded(branch: readonly unknown[] | undefined, name: string): boolean {
  if (!branch) return false;
  // The whole skill (<skill …>) or its index (<skill-index …>) earlier in the conversation.
  const markers = [`<skill name="${name}"`, `<skill-index name="${name}"`];
  return branch.some((entry) => {
    const row = entry as BranchEntry;
    // A user message, or the hidden per-turn note PsyClaw now sends instead of rewriting the user's message.
    const content = row?.type === "custom_message" ? row.content : row?.message?.role === "user" || row?.message?.role === "custom" ? row.message.content : undefined;
    if (content === undefined) return false;
    const text = textOf(content);
    return markers.some((marker) => text.includes(marker));
  });
}

/**
 * Text that loads `name` and then carries `rest`. When the body is already loaded,
 * a reminder replaces it.
 */
export function invokeSkill(name: string, rest: string, loaded: boolean): string {
  const body = rest.trim();
  if (loaded) return `[The ${name} skill is loaded earlier in this conversation (whole or as its index; load a section with psyclaw_skill name=${name} section="<heading>" when you reach it); keep following it.]\n\n${body}`;
  const path = skillPathResolver?.(name);
  if (path) {
    // Large skills go in as an index; the model loads sections as the task reaches them.
    const index = skillIndexBlock(name, path);
    if (index) return `${index}\n\n${body}`;
  }
  return `/skill:${name} ${body}`;
}

/**
 * Expand a leading `/skill:<name> <args>` the way Pi does for a typed message. Text PsyClaw sends as a
 * hidden note does not pass through Pi's expansion, so it is expanded here; unknown names pass through.
 */
export function expandSkillCommand(text: string): string {
  if (!text.startsWith("/skill:")) return text;
  const space = text.indexOf(" ");
  const name = space === -1 ? text.slice(7) : text.slice(7, space);
  const args = space === -1 ? "" : text.slice(space + 1).trim();
  const path = skillPathResolver?.(name);
  if (!path) return text;
  try {
    const body = stripFrontmatter(readFileSync(path, "utf8")).trim();
    const block = `<skill name="${name}" location="${path}">\nReferences are relative to ${dirname(path)}.\n\n${body}\n</skill>`;
    return args ? `${block}\n\n${args}` : block;
  } catch {
    return text;
  }
}

/** Where a skill's SKILL.md is, for skills big enough to load as a digest. Set by the extension. */
let skillPathResolver: ((name: string) => string | undefined) | undefined;
export function setSkillPathResolver(resolver: ((name: string) => string | undefined) | undefined): void {
  skillPathResolver = resolver;
}

/** Skill files above this size are loaded as a digest; their specialised sections load on demand. */
export const SKILL_DIGEST_MIN_CHARS = 20_000;
/** Sections only some runs need (multi-agent protocols, release notes, mode-specific protocols). */
const ON_DEMAND_SECTION = /version history|version info|model tiering|generator-evaluator contract|known limitations|file structure|cross-model reviewer|cross-run adjudication|collaboration depth observer|sprint contract hard gate|rebuttal-audit mode|revision mode patch protocol|phase-by-phase invocation contract/i;

function stripFrontmatter(text: string): string {
  return text.startsWith("---") ? text.replace(/^---[\s\S]*?\n---\s*\n?/, "") : text;
}

/** The "## " sections of a skill body: heading line plus text. */
export function skillSections(body: string): { heading: string; text: string }[] {
  return body.split(/^(?=## )/m).map((text) => ({ heading: text.startsWith("## ") ? text.slice(3, text.indexOf("\n") < 0 ? undefined : text.indexOf("\n")).trim() : "", text }));
}

/**
 * The skill in Pi's <skill> block format with its on-demand sections left out and listed by name,
 * or undefined when the file is small (Pi then expands it whole). The skill's own text is not changed.
 */
export function skillDigestBlock(name: string, path: string): string | undefined {
  let content: string;
  try {
    content = readFileSync(path, "utf8");
  } catch {
    return undefined;
  }
  if (content.length < SKILL_DIGEST_MIN_CHARS) return undefined;
  const sections = skillSections(stripFrontmatter(content).trim());
  const kept = sections.filter((section) => !ON_DEMAND_SECTION.test(section.heading));
  const dropped = sections.filter((section) => ON_DEMAND_SECTION.test(section.heading)).map((section) => section.heading);
  if (dropped.length === 0) return undefined;
  const note = `\n## Sections loaded on demand\nNot included here: ${dropped.map((h) => `"${h}"`).join(", ")}. When the task needs one, load it with psyclaw_skill name=${name} section="<heading>".`;
  return `<skill name="${name}" location="${path}">\nReferences are relative to ${dirname(path)}.\n\n${kept.map((section) => section.text).join("").trim()}\n${note}\n</skill>`;
}

/** A skill of this size or more is put into a message as an index; smaller ones go in whole. */
export const SKILL_INDEX_MIN_CHARS = 3_000;

function frontmatterDescription(text: string): string {
  const m = /^---[\s\S]*?\n---/.exec(text);
  const d = m ? /^description:\s*(.+)$/m.exec(m[0]) : null;
  return d ? d[1]!.replace(/^["']|["']$/g, "").trim() : "";
}

/** The first sentence of a section, without markdown, for its index line. */
function sectionGist(text: string): string {
  const line = text.split("\n").slice(1).map((l) => l.trim()).find((l) => l && !l.startsWith("#") && !l.startsWith("|") && !/^[-:| ]+$/.test(l)) ?? "";
  return firstSentence(line.replace(/^[-*>\d.)\s]+/, "").replace(/\*\*|`/g, ""), 160);
}

/**
 * Progressive disclosure (11-29): a skill goes into a message as an index (what it is for, the text before
 * its first section, one line per section), and the model loads a section with psyclaw_skill section=… when
 * the task reaches it. Returns undefined for a small skill, which goes in whole.
 */
export function skillIndexFromText(name: string, text: string, location?: string): string | undefined {
  if (text.length < SKILL_INDEX_MIN_CHARS) return undefined;
  const description = frontmatterDescription(text);
  const sections = skillSections(stripFrontmatter(text).trim());
  const preamble = sections[0] && !sections[0].heading ? sections[0].text.trim() : "";
  const listed = sections.filter((section) => section.heading);
  if (listed.length < 2) return undefined;
  return [
    `<skill-index name="${name}"${location ? ` location="${location}"` : ""}>`,
    ...(description ? [`What it is for: ${firstSentence(description, 300)}`] : []),
    ...(preamble ? ["", preamble.length > 800 ? `${preamble.slice(0, 799)}…` : preamble] : []),
    "",
    "Sections (load the one the task needs now with psyclaw_skill name=" + name + ' section="<heading>"; follow it, then load the next when you get there):',
    ...listed.map((section) => `- ${section.heading}${sectionGist(section.text) ? ` — ${sectionGist(section.text)}` : ""}`),
    `</skill-index>`,
  ].join("\n");
}

/** The index of a skill file on disk, or undefined when it is small or unreadable. */
export function skillIndexBlock(name: string, path: string): string | undefined {
  try {
    return skillIndexFromText(name, readFileSync(path, "utf8"), path);
  } catch {
    return undefined;
  }
}

/** One "## " section of a skill file, by heading (case-insensitive prefix match). */
export function readSkillSection(path: string, heading: string): string | undefined {
  const wanted = heading.trim().toLocaleLowerCase();
  if (!wanted) return undefined;
  const sections = skillSections(stripFrontmatter(readFileSync(path, "utf8")));
  return sections.find((section) => section.heading.toLocaleLowerCase().startsWith(wanted))?.text;
}

export function branchOf(ctx: { sessionManager?: { getBranch?: () => unknown[] } }): unknown[] | undefined {
  try {
    return ctx.sessionManager?.getBranch?.();
  } catch {
    return undefined;
  }
}

const DESCRIPTION = /(<description>)([\s\S]*?)(<\/description>)/g;

/** First sentence of a description, at most `max` characters. */
export function firstSentence(text: string, max = 200): string {
  const flat = text.replace(/\s+/g, " ").trim();
  const end = flat.search(/(?<=[.!?。！？])\s|(?<=[。！？])/);
  const sentence = end > 0 ? flat.slice(0, end).trim() : flat;
  return sentence.length <= max ? sentence : `${sentence.slice(0, max - 1).trimEnd()}…`;
}

/**
 * Research mode lists every enabled skill by its first sentence only; the model reads
 * SKILL.md (at the listed location) for the full description when it picks one. The rule
 * is deterministic, so the system prompt stays the same across turns (prompt cache).
 */
export function compactSkillListing(systemPrompt: string, max = 200): string {
  const start = systemPrompt.indexOf("<available_skills>");
  const end = systemPrompt.indexOf("</available_skills>");
  if (start < 0 || end < start) return systemPrompt;
  const block = systemPrompt.slice(start, end);
  const compact = block.replace(DESCRIPTION, (_all, open: string, text: string, close: string) => `${open}${firstSentence(text, max)}${close}`);
  return `${systemPrompt.slice(0, start)}${compact}${systemPrompt.slice(end)}`;
}

export interface RegisteredSkill {
  name: string;
  description: string;
  location: string;
  group: "PsyClaw" | "Writing" | "Yours" | "MCP";
}

const SKILL_ENTRY = /<skill>\s*<name>([\s\S]*?)<\/name>\s*<description>([\s\S]*?)<\/description>\s*<location>([\s\S]*?)<\/location>\s*<\/skill>/g;
const PI_SKILL_HINT = "Use the read tool to load a skill's file when the task matches its description.";

function unescape(text: string): string {
  return text.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&").trim();
}

function groupOf(location: string): RegisteredSkill["group"] {
  if (/[\\/]skills[\\/]core[\\/]/.test(location)) return "PsyClaw";
  if (/[\\/]vendor[\\/]/.test(location)) return "Writing";
  return "Yours";
}

/** Skills listed in Pi's <available_skills> block. */
export function parseSkillListing(systemPrompt: string): RegisteredSkill[] {
  const out: RegisteredSkill[] = [];
  for (const m of systemPrompt.matchAll(SKILL_ENTRY)) {
    const location = unescape(m[3]!);
    out.push({ name: unescape(m[1]!), description: unescape(m[2]!), location, group: groupOf(location) });
  }
  return out;
}

/** Budget for the skill list in the system prompt; past it, a group falls back to names only. */
export const SKILL_LISTING_BUDGET = 5_000;

/**
 * Skill registry, stage 2 of skill use (11-29: discover headers → match → inject): the system prompt lists
 * each loaded skill with its header (name and the first sentence of its description), grouped and sorted,
 * so the model matches the task against what each skill is for. Local skills are opt-in, so the list is
 * short; past SKILL_LISTING_BUDGET the largest groups fall back to names. psyclaw_skill then loads a matched
 * skill as its index and a section at a time (stage 3). The text depends only on the set of skills, so it
 * stays the same across turns (prompt cache).
 */
export function registrySkillListing(
  systemPrompt: string,
  /** Which of the user's own skills ("Yours") the model sees: the background pick or the researcher's choice. */
  visibleLocal?: (skill: RegisteredSkill) => boolean,
  /** Skills MCP servers serve (group "MCP"); a local copy of the same name is dropped in their favor. */
  served: readonly RegisteredSkill[] = [],
): { systemPrompt: string; skills: RegisteredSkill[] } {
  const start = systemPrompt.indexOf("<available_skills>");
  const end = systemPrompt.indexOf("</available_skills>");
  if (start < 0 || end < start) return { systemPrompt, skills: [] };
  const servedNames = new Set(served.map((s) => s.name.toLowerCase()));
  const skills = [
    ...parseSkillListing(systemPrompt.slice(start, end + "</available_skills>".length))
      .filter((s) => !(s.group === "Yours" && servedNames.has(s.name.toLowerCase()))),
    ...served,
  ];
  if (skills.length === 0) return { systemPrompt, skills };
  const shown = visibleLocal ? skills.filter((s) => s.group !== "Yours" || visibleLocal(s)) : skills;
  const byGroup = (["PsyClaw", "Writing", "MCP", "Yours"] as const)
    .map((group) => [group, shown.filter((s) => s.group === group).sort((x, y) => x.name.localeCompare(y.name))] as const)
    .filter(([, list]) => list.length > 0);
  const detailed = (list: readonly RegisteredSkill[]) => list.map((s) => `- ${s.name}: ${firstSentence(s.description, 110)}`).join("\n");
  const names = (list: readonly RegisteredSkill[]) => list.map((s) => s.name).join(", ");
  const rendered = new Map<string, string>(byGroup.map(([group, list]) => [group, `${group}:\n${detailed(list)}`]));
  const size = () => [...rendered.values()].join("\n").length;
  // Over budget: the largest groups go to names only first.
  for (const [group, list] of [...byGroup].sort((x, y) => y[1].length - x[1].length)) {
    if (size() <= SKILL_LISTING_BUDGET) break;
    rendered.set(group, `${group} (names only): ${names(list)}`);
  }
  const block = [
    "<available_skills>",
    "Each skill with what it is for. When the task matches a line, load that skill: psyclaw_skill name=<skill> gives its index (a short skill comes whole), and psyclaw_skill name=<skill> section=\"<heading>\" gives one part when you reach it. psyclaw_skill action=find looks skills up by a few words.",
    ...byGroup.map(([group]) => rendered.get(group)!),
    "</available_skills>",
  ].join("\n");
  const before = systemPrompt.slice(0, start).replace(PI_SKILL_HINT, "Load a skill with psyclaw_skill (do not read skill files directly).");
  return { systemPrompt: `${before}${block}${systemPrompt.slice(end + "</available_skills>".length)}`, skills };
}

/** Skills whose name or description match the query words, best first. */
export function findSkills(skills: readonly RegisteredSkill[], query: string, limit = 6): RegisteredSkill[] {
  const words = query.toLocaleLowerCase().split(/[\s,，、;；]+/).filter((w) => w.length >= 2);
  if (words.length === 0) return [];
  return skills
    .map((skill) => {
      const hay = `${skill.name} ${skill.description}`.toLocaleLowerCase();
      const score = words.reduce((n, w) => n + (hay.includes(w) ? (skill.name.toLocaleLowerCase().includes(w) ? 3 : 1) : 0), 0);
      return { skill, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.skill.name.localeCompare(b.skill.name))
    .slice(0, limit)
    .map((x) => x.skill);
}
