/**
 * The researcher's intent, kept in the project: `.psyclaw/intent.jsonl` (design 11-29, A1–A2).
 *
 * Three kinds of line:
 * - "said": a message the researcher wrote, word for word (recorded by the input hook in research mode);
 * - "restated": the analyst's reading of that intent, item by item, each item quoting the researcher or
 *   the materials, or marked as inferred; code renders it into one message for the researcher;
 * - "confirmed": the researcher's reply that confirms (or corrects) a restated version.
 *
 * The plan is checked against this record, not against a summary of the conversation, and the record
 * outlives the conversation (a new session reads it back).
 */
import { appendJsonl, readJsonl } from "../project/jsonl.js";
import { assertSafeProjectPath } from "../project/paths.js";
import { norm, quoteFound } from "./materials.js";

export const INTENT_SCHEMA = "psyclaw/intent/v1" as const;
export const INTENT_PATH = ".psyclaw/intent.jsonl" as const;

export const INTENT_FIELDS = ["question", "outcome", "approach", "hypothesis", "data", "scope"] as const;
export type IntentField = (typeof INTENT_FIELDS)[number];

export const FIELD_ZH: Record<IntentField, string> = {
  question: "研究问题",
  outcome: "主要看的结果",
  approach: "你原本打算怎么分析",
  hypothesis: "假设与预测",
  data: "数据与样本",
  scope: "范围（要做和不做的）",
};

export type IntentFlow = "theory" | "data";
export const FLOW_ZH: Record<IntentFlow, string> = {
  theory: "理论驱动（研究 → 分析 → 写作）：先定假设和预测，再用数据检验",
  data: "数据驱动（分析 → 研究 → 写作）：先探索数据，再用文献解释，写成探索性研究",
};

export interface IntentItem {
  field: IntentField;
  /** RQ1, H2 … when the item belongs to one research question. */
  label?: string;
  text: string;
  /** The researcher's or the materials' words, unchanged. Without a quote the item is the analyst's inference. */
  quote?: string;
  source: "researcher" | "brief" | "inferred";
}

export type IntentEvent =
  | { schemaVersion: typeof INTENT_SCHEMA; event: "said"; at: string; text: string }
  | { schemaVersion: typeof INTENT_SCHEMA; event: "restated"; at: string; version: number; items: IntentItem[]; flow?: IntentFlow }
  | { schemaVersion: typeof INTENT_SCHEMA; event: "confirmed"; at: string; version: number; quote: string; corrections?: string };

export interface IntentState {
  said: Array<{ at: string; text: string }>;
  /** The latest restated version, with its confirmation when there is one. */
  current?: { version: number; at: string; items: IntentItem[]; flow?: IntentFlow; confirmed?: { at: string; quote: string; corrections?: string } };
  versions: number;
}

/**
 * A quote is the researcher's or the materials' words unchanged. Chinese phrases are short, so an exact
 * match of at least 4 characters counts here, besides the estimand rule (longer fragments, ellipses).
 */
export function quoted(quote: string, source: string): boolean {
  const q = norm(quote);
  return (q.length >= 4 && norm(source).includes(q)) || quoteFound(quote, source);
}

async function intentPath(root: string): Promise<string> {
  return assertSafeProjectPath(root, INTENT_PATH);
}

export async function readIntentEvents(root: string): Promise<IntentEvent[]> {
  try {
    return (await readJsonl<IntentEvent>(await intentPath(root))).filter((e) => e?.schemaVersion === INTENT_SCHEMA);
  } catch {
    return [];
  }
}

export function foldIntent(events: IntentEvent[]): IntentState {
  const state: IntentState = { said: [], versions: 0 };
  for (const e of events) {
    if (e.event === "said") state.said.push({ at: e.at, text: e.text });
    else if (e.event === "restated") {
      state.current = { version: e.version, at: e.at, items: e.items, ...(e.flow ? { flow: e.flow } : {}) };
      state.versions = Math.max(state.versions, e.version);
    } else if (e.event === "confirmed" && state.current?.version === e.version) {
      state.current.confirmed = { at: e.at, quote: e.quote, ...(e.corrections ? { corrections: e.corrections } : {}) };
    }
  }
  return state;
}

export async function readIntent(root: string): Promise<IntentState> {
  return foldIntent(await readIntentEvents(root));
}

/** Record one message of the researcher, unchanged. Empty, slash commands and PsyClaw's own notes are skipped. */
export async function recordSaid(root: string, text: string, at = new Date().toISOString()): Promise<boolean> {
  const t = text.trim();
  if (!t || t.startsWith("/") || t.startsWith("[psyclaw]")) return false;
  const events = await readIntentEvents(root);
  const last = [...events].reverse().find((e) => e.event === "said");
  if (last && last.event === "said" && last.text === t) return false;
  await appendJsonl(await intentPath(root), { schemaVersion: INTENT_SCHEMA, event: "said", at, text: t });
  return true;
}

/**
 * Check and record a restated intent. An item with a quote must be found word for word in the
 * researcher's messages (source researcher) or the materials (source brief); an item without one is
 * the analyst's inference and is shown apart. At least one research question is needed.
 */
export async function restateIntent(root: string, input: {
  items: Array<Partial<IntentItem> & { text?: string }>;
  flow?: IntentFlow;
  materials: string;
  said: string;
}): Promise<{ version: number; items: IntentItem[]; problems: string[] }> {
  const problems: string[] = [];
  const items: IntentItem[] = [];
  input.items.forEach((raw, i) => {
    const field = raw.field as IntentField;
    const text = String(raw.text ?? "").trim();
    const at = `item ${i + 1}${raw.label ? ` (${raw.label})` : ""}`;
    if (!INTENT_FIELDS.includes(field)) { problems.push(`${at}: field must be one of ${INTENT_FIELDS.join(", ")}.`); return; }
    if (!text) { problems.push(`${at}: text is empty.`); return; }
    let quote = raw.quote?.trim();
    let source: IntentItem["source"] = "inferred";
    if (quote) {
      if (quoted(quote, input.said)) source = "researcher";
      else if (quoted(quote, input.materials)) source = "brief";
      else if (norm(quote).length < 4 && norm(input.said).includes(norm(quote))) {
        // Bare option numbers or ultra-short replies (e.g. "3", "对") are not substantive wording:
        // downgrade to inferred instead of rejecting the entire restate call.
        quote = undefined;
      } else {
        problems.push(`${at}: the quote is not found word for word in the researcher's messages or the materials. Quote them exactly, or leave quote out (the item is then shown as your inference).`);
        return;
      }
    }
    items.push({ field, ...(raw.label?.trim() ? { label: raw.label.trim() } : {}), text, ...(quote ? { quote } : {}), source });
  });
  if (!problems.length && !items.some((x) => x.field === "question")) problems.push("Give at least one research question (field question), in the researcher's words where they said it.");
  if (input.flow && input.flow !== "theory" && input.flow !== "data") problems.push("flow must be theory or data.");
  if (problems.length) return { version: 0, items, problems };
  const state = await readIntent(root);
  const version = state.versions + 1;
  await appendJsonl(await intentPath(root), { schemaVersion: INTENT_SCHEMA, event: "restated", at: new Date().toISOString(), version, items, ...(input.flow ? { flow: input.flow } : {}) });
  return { version, items, problems };
}

/** Record the researcher's reply that confirms the latest restated version (corrections, if any, in their words). */
export async function confirmIntent(root: string, quote: string, corrections?: string): Promise<{ version: number }> {
  const q = quote.trim();
  if (!q) throw new Error("confirm needs quote: the researcher's reply, unchanged");
  const state = await readIntent(root);
  if (!state.current) throw new Error("nothing to confirm: restate the intent first (psyclaw_intent action=restate)");
  // A reply such as「对」is short: any part of a later message, word for word, is enough.
  if (!state.said.some((s) => s.at >= state.current!.at && norm(s.text).includes(norm(q)))) {
    throw new Error("the quote is not found in a researcher message after the restated intent; quote their reply exactly");
  }
  await appendJsonl(await intentPath(root), {
    schemaVersion: INTENT_SCHEMA, event: "confirmed", at: new Date().toISOString(), version: state.current.version, quote: q,
    ...(corrections?.trim() ? { corrections: corrections.trim() } : {}),
  });
  return { version: state.current.version };
}

/** The restated intent as one message for the researcher. Inferred items are listed apart, so they get a look. */
export function renderIntent(items: IntentItem[], flow?: IntentFlow): string {
  const lines = ["## 我理解的研究意图（请确认或改正）", ""];
  const stated = items.filter((x) => x.source !== "inferred");
  const inferred = items.filter((x) => x.source === "inferred");
  const show = (x: IntentItem) => {
    const label = x.label ? `${x.label}：` : "";
    const basis = x.source === "researcher" ? `（你说：「${x.quote}」）` : x.source === "brief" ? `（材料：「${x.quote}」）` : "";
    return `- ${label}${x.text}${basis}`;
  };
  for (const field of INTENT_FIELDS) {
    const rows = stated.filter((x) => x.field === field);
    if (!rows.length) continue;
    lines.push(`**${FIELD_ZH[field]}**`, ...rows.map(show), "");
  }
  if (inferred.length) {
    lines.push("**这些是我推断的，你没有明说，请特别看一下**", ...inferred.map((x) => `- ${FIELD_ZH[x.field]}${x.label ? `（${x.label}）` : ""}：${x.text}`), "");
  }
  if (flow) lines.push(`**走的流程**：${FLOW_ZH[flow]}`, "");
  lines.push("对就回复「对」；有不对或漏掉的，直接写出来。确认之后我再出分析方案。");
  return lines.join("\n");
}

/** A short version for the system prompt and the start-of-session brief. */
export function intentBrief(state: IntentState): string {
  if (!state.current) return "";
  const c = state.current;
  const rows = c.items.map((x) => `- ${FIELD_ZH[x.field]}${x.label ? ` ${x.label}` : ""}：${x.text}${x.source === "inferred" ? "（推断）" : ""}`);
  return [`研究意图 v${c.version}${c.confirmed ? "（研究者已确认）" : "（待研究者确认）"}${c.flow ? `，${c.flow === "theory" ? "理论驱动" : "数据驱动"}` : ""}：`, ...rows].join("\n");
}
