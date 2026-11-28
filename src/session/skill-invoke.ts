/**
 * Invoking a skill from code. Pi expands `/skill:<name> <args>` only when the name is
 * followed by a space (a newline right after the name makes the whole block the "name",
 * so nothing loads), and `sendUserMessage` expands only with `expandPromptTemplates`.
 *
 * A skill body is loaded once per conversation: later turns get a one-line reminder
 * instead of the full body again, so the context does not grow by a copy each turn.
 */

type BranchEntry = { type?: string; message?: { role?: string; content?: unknown } };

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
  const marker = `<skill name="${name}"`;
  return branch.some((entry) => {
    const message = (entry as BranchEntry)?.message;
    return message?.role === "user" && textOf(message.content).includes(marker);
  });
}

/**
 * Text that loads `name` and then carries `rest`. When the body is already loaded,
 * a reminder replaces it.
 */
export function invokeSkill(name: string, rest: string, loaded: boolean): string {
  const body = rest.trim();
  if (loaded) return `[The ${name} skill is loaded earlier in this conversation; keep following it.]\n\n${body}`;
  return `/skill:${name} ${body}`;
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
  group: "PsyClaw" | "Writing" | "Yours";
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

/**
 * Skill registry: the system prompt names each skill (grouped, sorted, no descriptions or paths),
 * and psyclaw_skill finds or loads one when the task needs it. The text depends only on the set
 * of skills, so it stays the same across turns (prompt cache).
 */
export function registrySkillListing(systemPrompt: string): { systemPrompt: string; skills: RegisteredSkill[] } {
  const start = systemPrompt.indexOf("<available_skills>");
  const end = systemPrompt.indexOf("</available_skills>");
  if (start < 0 || end < start) return { systemPrompt, skills: [] };
  const skills = parseSkillListing(systemPrompt.slice(start, end + "</available_skills>".length));
  if (skills.length === 0) return { systemPrompt, skills };
  const groups = (["PsyClaw", "Writing", "Yours"] as const)
    .map((group) => [group, skills.filter((s) => s.group === group).map((s) => s.name).sort()] as const)
    .filter(([, names]) => names.length > 0)
    .map(([group, names]) => `${group}: ${names.join(", ")}`);
  const block = [
    "<available_skills>",
    "Skill names only. Load a skill only when the task needs it: psyclaw_skill action=find with a few words about the task shows the skills that fit and what each does; psyclaw_skill name=<skill> loads one.",
    ...groups,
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
