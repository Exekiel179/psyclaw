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
