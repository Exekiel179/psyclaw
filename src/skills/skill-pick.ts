/**
 * Background skill pick (11-29). When a task arrives, PsyClaw reads every local skill's header (name and
 * one-line description) out of the model's sight, keeps the ones the task is likely to use, and only those
 * appear in the model's skill list; the rest do not even have their descriptions loaded. The researcher
 * can add more on the /skill page at any time, and their own choices are never replaced.
 *
 * The pick is one side call (the session's model, or the local decision model when it runs); without a
 * model it falls back to word overlap. This module holds the pure parts: the prompt, reading the reply,
 * and the fallback.
 */

export interface PickRow {
  name: string;
  description: string;
}

/** At most this many skills are kept by a pick. */
export const PICK_LIMIT = 8;

const firstSentence = (text: string, max: number) => {
  const t = text.replace(/\s+/g, " ").trim();
  const cut = t.search(/(?<=[.!?。！？])\s/);
  const s = cut > 0 ? t.slice(0, cut) : t;
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
};

/** The side-call prompt: the task, then one line per skill; the reply is a JSON array of names. */
export function pickPrompt(task: string, rows: readonly PickRow[]): { system: string; user: string } {
  return {
    system: [
      "You choose which skills an AI research assistant should keep at hand for one task.",
      `Keep only skills the task is likely to use (at most ${PICK_LIMIT}); leave out skills for other data types, other fields, or other tools.`,
      'Reply with a JSON array of skill names and nothing else, e.g. ["a", "b"]. Reply [] when none fits.',
    ].join(" "),
    user: [
      "Task:",
      task.trim().slice(0, 3000),
      "",
      "Skills:",
      ...rows.map((row) => `- ${row.name}: ${firstSentence(row.description, 200)}`),
    ].join("\n"),
  };
}

/** The names in the model's reply that are real skills, in the reply's order, at most PICK_LIMIT. */
export function parsePick(reply: string, names: readonly string[]): string[] {
  const known = new Map(names.map((name) => [name.toLocaleLowerCase(), name]));
  const match = /\[[\s\S]*?\]/.exec(reply);
  let items: unknown[] = [];
  if (match) {
    try { items = JSON.parse(match[0]) as unknown[]; } catch { items = []; }
  }
  const out: string[] = [];
  for (const item of Array.isArray(items) ? items : []) {
    const name = typeof item === "string" ? known.get(item.trim().toLocaleLowerCase()) : undefined;
    if (name && !out.includes(name)) out.push(name);
  }
  return out.slice(0, PICK_LIMIT);
}

/** Words of a text: Latin words of 3+ letters and Chinese character pairs. */
function words(text: string): Set<string> {
  const lower = text.toLocaleLowerCase();
  const out = new Set<string>(lower.match(/[a-z][a-z0-9-]{2,}/g) ?? []);
  for (const run of lower.match(/[一-鿿]+/g) ?? []) {
    for (let i = 0; i + 1 < run.length; i += 1) out.add(run.slice(i, i + 2));
  }
  return out;
}

const STOP = new Set(["the", "and", "for", "with", "use", "using", "this", "that", "from", "data", "analysis", "skill", "when", "into", "your", "you", "are", "via"]);

/** Without a model: skills whose name or description shares the most words with the task. */
export function keywordPick(task: string, rows: readonly PickRow[], limit = PICK_LIMIT): string[] {
  const taskWords = [...words(task)].filter((w) => !STOP.has(w));
  return rows
    .map((row) => {
      const name = words(row.name.replace(/[-_]/g, " "));
      const hay = words(`${row.name.replace(/[-_]/g, " ")} ${row.description}`);
      const score = taskWords.reduce((n, w) => n + (name.has(w) ? 3 : hay.has(w) ? 1 : 0), 0);
      return { row, score };
    })
    .filter((x) => x.score >= 2)
    .sort((a, b) => b.score - a.score || a.row.name.localeCompare(b.row.name))
    .slice(0, limit)
    .map((x) => x.row.name);
}
