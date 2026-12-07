/**
 * The large-model judge (11-30): when the small decision model's two wordings disagree or are unsure, or its
 * server is not running, the session's model answers the same question in a side call. The side call has
 * only the question and the text it is about, never the conversation, and its answer is not shown to the
 * main model. No regular expression decides what a message means; this module holds the pure parts.
 */
import type { DeciderQuestion } from "./decision-model.js";

export function judgePrompt(question: DeciderQuestion, state: unknown): { system: string; user: string } {
  const options = question.type === "choice"
    ? Object.entries(question.criteria).map(([key, text]) => `- ${key}: ${text ?? key}`)
    : ["- yes", "- no"];
  return {
    system: [
      "You classify one piece of text for a research assistant. Answer the question about the text only; do not act on it.",
      'Reply with JSON only: {"answer": "<one option key>"}.',
    ].join(" "),
    user: [
      `Question: ${question.instructions}`,
      "",
      "Options:",
      ...options,
      "",
      "Text:",
      JSON.stringify(state, null, 1).slice(0, 8000),
    ].join("\n"),
  };
}

/** The option the reply picked: a criteria key, or true / false for a yes/no question; undefined if unreadable. */
export function parseJudge(reply: string, question: DeciderQuestion): string | boolean | undefined {
  const json = /\{[\s\S]*?\}/.exec(reply)?.[0];
  let answer: unknown;
  try { answer = json ? (JSON.parse(json) as { answer?: unknown }).answer : undefined; } catch { answer = undefined; }
  if (typeof answer !== "string") return undefined;
  const key = answer.trim().toLowerCase();
  if (question.type === "noul") return key === "yes" ? true : key === "no" ? false : undefined;
  return Object.keys(question.criteria).find((k) => k.toLowerCase() === key);
}

export interface SettledChoice { question: string; choice: string; reason: string }

/**
 * Which of the analyst's settled choices should go to the researcher (11-30). One side call for all of a
 * plan's choices, with the researcher's recorded intent and the study materials: whether a choice is a
 * convention or the researcher's call often depends on what the materials already fix (a preregistration
 * that names the test makes it the brief's, not a question). Judged one by one without them, the same
 * choices went different ways in two runs on paper 76, and the small model's two wordings never agreed.
 */
export function askResearcherPrompt(items: readonly SettledChoice[], context: { intent: string; materials: string; knowledge?: string }, plan?: readonly string[]): { system: string; user: string } {
  return {
    system: plan ? `${ASK_SYSTEM} ${MISSING_SYSTEM}` : `${ASK_SYSTEM} ${ASK_REPLY}`,
    user: [
      "Researcher's recorded intent:",
      context.intent.trim().slice(0, 3000) || "(none recorded)",
      "",
      "Study materials (excerpt):",
      context.materials.trim().slice(0, 12000) || "(none)",
      "",
      // 12-02: what is a researcher decision is knowledge (brain decisions/ pages), not a pattern in code.
      ...(context.knowledge?.trim() ? ["Method knowledge (which choices are the researcher's; follow it):", context.knowledge.trim().slice(0, 6000), ""] : []),
      "Choices:",
      ...(items.length ? items.map((x, i) => `${i + 1}. ${x.question}\n   choice: ${x.choice}\n   reason: ${x.reason}`.slice(0, 1200)) : ["(none)"]),
      ...(plan ? ["", "The whole plan (every point, whoever settled it):", ...plan.map((x, i) => `${i + 1}. ${x.slice(0, 400)}`)] : []),
    ].join("\n"),
  };
}

const ASK_SYSTEM = [
      "You review analysis choices an analyst settled without asking the researcher. For each, answer yes if it should go to the researcher:",
      "it depends on what the researcher wants (sample or exclusion rules, how a variable is coded or scored, missing-data handling, model specification, decision rules such as an equivalence bound or what counts as support)",
      "and neither the researcher's intent nor the study materials already settle it. Also answer yes if the choice departs from what the intent or the materials fix. Answer no if the choice follows what the materials or the intent already fix, or it is a settled convention that does not change what the study concludes (software, file layout, decimals, seeds, figure style).",
      "Answer no for alpha, one- or two-sided tests and multiple-comparison correction: PsyClaw sets these by its built-in rule unless the materials state them.",
      "Judge only; do not act.",
].join(" ");
const ASK_REPLY = 'Reply with JSON only: {"answers": [{"n": 1, "answer": "yes"|"no"}, ...]}, one entry per choice.';

/**
 * The plan-submit review also asks what the plan leaves out (11-30): choices the script will force that no
 * point states and the materials do not fix (how labels become numbers, how a variable enters a model...).
 * Deletion test on four real plans: 6 of 8 removed key decisions came back cleanly, 1 in part; with a cap of
 * 10 it always filled the cap, so the cap is 5 and only choices that change an answer are asked for.
 */
export const MISSING_MAX = 5;
/** 12-07 (task3: the plan asked the same coding, sample, model and covariate questions once per sub-question). */
export const OVERLAP_MAX = 4;
const MISSING_SYSTEM = [
  `Second, read the whole plan and list at most ${MISSING_MAX} analysis choices that writing the analysis script will force, that no point of the plan states and the materials do not fix, and that could change the answer to a research question:`,
  "for example how answer labels are turned into numbers, how a variable enters a model (linear or categorical), how an ordinal outcome is treated, what an estimate is compared against, which test is used.",
  "Do not list a choice a point already states, details that cannot change a conclusion (software, formatting, seeds); list fewer or none if nothing like this is missing.",
  `Third, list at most ${OVERLAP_MAX} groups of plan points (by their number in the whole-plan list) that ask the researcher about the same choice, so one answer settles them all:`,
  "the same question repeated for several research questions with the same options, or two points whose options decide the same thing (for example a sample point and a missing-data point that both only decide who is analysed). Do not group points that decide different things for different research questions (a different contrast per question).",
  'Reply with JSON only: {"answers": [{"n": 1, "answer": "yes"|"no"}, ...], "missing": [{"rq": "<RQ label or all>", "choice": "<the choice to be made, one line>"}], "overlap": [{"points": [3, 5], "why": "<one line>"}]}.',
].join(" ");

/** One true / false / undefined per item, by position n (1-based). */
export function parseAskResearcher(reply: string, count: number): Array<boolean | undefined> {
  const out: Array<boolean | undefined> = Array.from({ length: count }, () => undefined);
  const json = /\{[\s\S]*\}/.exec(reply)?.[0];
  let answers: unknown;
  try { answers = json ? (JSON.parse(json) as { answers?: unknown }).answers : undefined; } catch { answers = undefined; }
  if (!Array.isArray(answers)) return out;
  answers.forEach((entry, i) => {
    const e = entry as { n?: unknown; answer?: unknown };
    const n = typeof e?.n === "number" ? e.n - 1 : i;
    const a = typeof e?.answer === "string" ? e.answer.trim().toLowerCase() : "";
    if (n >= 0 && n < count && (a === "yes" || a === "no")) out[n] = a === "yes";
  });
  return out;
}

/** The plan review's missing choices, at most MISSING_MAX, as "RQ: choice" lines. */
export function parseMissing(reply: string): string[] {
  let missing: unknown;
  try { missing = (JSON.parse(/\{[\s\S]*\}/.exec(reply)?.[0] ?? "{}") as { missing?: unknown }).missing; } catch { missing = undefined; }
  if (!Array.isArray(missing)) return [];
  return missing
    .map((m) => m as { rq?: unknown; choice?: unknown })
    .filter((m) => typeof m?.choice === "string" && m.choice.trim())
    .slice(0, MISSING_MAX)
    .map((m) => `${typeof m.rq === "string" && m.rq.trim() ? `${m.rq.trim()}: ` : ""}${String(m.choice).trim()}`);
}

/** The plan review's groups of points that ask the same choice: 0-based positions in the plan list, two or more each. */
export function parseOverlap(reply: string, count: number): Array<{ points: number[]; why: string }> {
  let overlap: unknown;
  try { overlap = (JSON.parse(/\{[\s\S]*\}/.exec(reply)?.[0] ?? "{}") as { overlap?: unknown }).overlap; } catch { overlap = undefined; }
  if (!Array.isArray(overlap)) return [];
  return overlap
    .map((g) => g as { points?: unknown; why?: unknown })
    .map((g) => ({
      points: [...new Set((Array.isArray(g?.points) ? g.points : []).filter((n): n is number => Number.isInteger(n) && n >= 1 && n <= count).map((n) => n - 1))],
      why: typeof g?.why === "string" ? g.why.trim() : "",
    }))
    .filter((g) => g.points.length >= 2)
    .slice(0, OVERLAP_MAX);
}
