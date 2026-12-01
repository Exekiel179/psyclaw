/**
 * One record of every research decision in a project: `.psyclaw/decisions.jsonl`.
 *
 * Each line is an event. "asked" puts a question to the researcher; "settled" records
 * what was decided and who settled it. A later "settled" line for the same id replaces
 * the earlier one (a changed decision keeps its history). A question is open while it
 * has an "asked" line and no "settled" line after it.
 *
 * Who settled a decision uses the same four sources as the estimand specification:
 * - brief: the research brief or materials say so (quote them);
 * - researcher: the researcher's own words or the option they picked (quote them);
 * - analyst: the analyst settled it by a stated convention (give the reason);
 * - open: the researcher should decide and has not yet;
 * - added: an analysis the analyst adds beyond the request (give the reason); shown to the researcher as
 *   「我补的」, never mixed with what they asked for.
 *
 * A change of a decision the researcher or the brief settled is a deviation: it carries what it replaces
 * (`deviatesFrom`) and stays listed as「我改的」until the researcher settles that decision again.
 *
 * `notes/decisions.md` is written from this record by code. Older stores
 * (`.psyclaw/choices.jsonl`) are read once and folded in, so nothing is lost.
 */
import { randomUUID } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { dirname } from "node:path";
import { appendJsonl, atomicWriteFile, readJsonl } from "../project/jsonl.js";
import { assertSafeProjectPath } from "../project/paths.js";

export const DECISION_SCHEMA = "psyclaw/decision/v1" as const;
export const DECISIONS_PATH = ".psyclaw/decisions.jsonl" as const;
export const DECISIONS_MARKDOWN_PATH = "notes/decisions.md" as const;
const LEGACY_CHOICES_PATH = ".psyclaw/choices.jsonl";

export const DECISION_SOURCES = ["brief", "researcher", "analyst", "open", "added"] as const;
export type DecisionSource = (typeof DECISION_SOURCES)[number];

export interface DecisionOption {
  id: string;
  label: string;
  description?: string;
}

export interface DecisionEvent {
  schemaVersion: typeof DECISION_SCHEMA;
  event: "asked" | "settled";
  id: string;
  at: string;
  question: string;
  options?: DecisionOption[];
  recommendation?: string;
  by?: DecisionSource;
  choice?: string;
  selectedIds?: string[];
  quote?: string;
  reason?: string;
  via?: "terminal" | "panel" | "text" | "legacy";
  planId?: string;
  context?: string;
  /** Research-question label of a plan point (RQ2, H1 …), for grouping in the review panel. */
  rq?: string;
  /** A change of a researcher or brief decision: what it replaces. */
  deviatesFrom?: { choice: string; by: DecisionSource };
}

export interface Deviation {
  from: string;
  fromBy: DecisionSource;
  to: string;
  reason: string;
  at: string;
  /** The researcher settled the decision again after the change. */
  confirmed: boolean;
}

export interface Decision {
  id: string;
  question: string;
  options: DecisionOption[];
  recommendation?: string;
  status: "open" | "settled";
  by: DecisionSource;
  choice?: string;
  quote?: string;
  reason?: string;
  via?: DecisionEvent["via"];
  askedAt?: string;
  settledAt?: string;
  history: Array<{ at: string; by: DecisionSource; choice: string }>;
  planId?: string;
  context?: string;
  /** Research-question label of a plan point (RQ2, H1 …), for grouping in the review panel. */
  rq?: string;
  deviation?: Deviation;
}

const clean = (value: string | undefined): string | undefined => {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
};

export function newDecisionId(): string {
  return `d_${randomUUID().replaceAll("-", "").slice(0, 12)}`;
}

async function recordPath(root: string): Promise<string> {
  return assertSafeProjectPath(root, DECISIONS_PATH);
}

/** Put a question to the researcher. Returns the event written. */
export async function recordAsked(root: string, input: {
  id?: string;
  question: string;
  options?: DecisionOption[];
  recommendation?: string;
  planId?: string;
  context?: string;
  /** Research-question label of a plan point (RQ2, H1 …), for grouping in the review panel. */
  rq?: string;
}): Promise<DecisionEvent> {
  const question = clean(input.question);
  if (!question) throw new Error("a decision needs a question");
  const event: DecisionEvent = {
    schemaVersion: DECISION_SCHEMA,
    event: "asked",
    id: clean(input.id) ?? newDecisionId(),
    at: new Date().toISOString(),
    question,
    ...(input.options?.length ? { options: input.options.map((o) => ({ ...o })) } : {}),
    ...(clean(input.recommendation) ? { recommendation: clean(input.recommendation)! } : {}),
    by: "open",
    ...(clean(input.planId) ? { planId: clean(input.planId)! } : {}),
    ...(clean(input.context) ? { context: clean(input.context)! } : {}),
    ...(clean(input.rq) ? { rq: clean(input.rq)! } : {}),
  };
  await appendJsonl(await recordPath(root), event);
  await writeDecisionsMarkdown(root).catch(() => undefined);
  return event;
}

/**
 * Record what was decided. A researcher decision needs the researcher's words or the
 * picked option (quote); an analyst decision needs a reason; a brief decision needs the
 * quote from the materials.
 */
export async function recordSettled(root: string, input: {
  id?: string;
  question?: string;
  by: DecisionSource;
  choice: string;
  selectedIds?: string[];
  quote?: string;
  reason?: string;
  via?: DecisionEvent["via"];
  options?: DecisionOption[];
  planId?: string;
  context?: string;
  /** Research-question label of a plan point (RQ2, H1 …), for grouping in the review panel. */
  rq?: string;
  deviatesFrom?: { choice: string; by: DecisionSource };
}): Promise<DecisionEvent> {
  if (!DECISION_SOURCES.includes(input.by) || input.by === "open") {
    throw new Error(`by must be one of brief, researcher, analyst, added (got ${String(input.by)})`);
  }
  const choice = clean(input.choice);
  if (!choice) throw new Error("a settled decision needs the choice");
  if ((input.by === "researcher" || input.by === "brief") && !clean(input.quote)) {
    throw new Error(`by "${input.by}" needs a quote: the ${input.by === "brief" ? "words in the materials" : "researcher's words or the option they picked"}`);
  }
  if (input.by === "analyst" && !clean(input.reason)) throw new Error('by "analyst" needs a reason (the convention followed)');
  if (input.by === "added" && !clean(input.reason)) throw new Error('by "added" needs a reason (why this analysis is added)');
  const existing = input.id ? (await readDecisions(root)).find((d) => d.id === input.id) : undefined;
  const question = clean(input.question) ?? existing?.question;
  if (!question) throw new Error(input.id ? `no decision with id ${input.id}; give the question` : "a decision needs a question");
  const event: DecisionEvent = {
    schemaVersion: DECISION_SCHEMA,
    event: "settled",
    id: clean(input.id) ?? newDecisionId(),
    at: new Date().toISOString(),
    question,
    by: input.by,
    choice,
    ...(input.selectedIds?.length ? { selectedIds: [...input.selectedIds] } : {}),
    ...(clean(input.quote) ? { quote: clean(input.quote)! } : {}),
    ...(clean(input.reason) ? { reason: clean(input.reason)! } : {}),
    ...(input.via ? { via: input.via } : {}),
    ...(input.options?.length ? { options: input.options.map((o) => ({ ...o })) } : {}),
    ...(clean(input.planId) ? { planId: clean(input.planId)! } : {}),
    ...(clean(input.context) ? { context: clean(input.context)! } : {}),
    ...(clean(input.rq) ? { rq: clean(input.rq)! } : {}),
    ...(input.deviatesFrom ? { deviatesFrom: { ...input.deviatesFrom } } : {}),
  };
  await appendJsonl(await recordPath(root), event);
  await writeDecisionsMarkdown(root).catch(() => undefined);
  return event;
}

/**
 * Change a decision the researcher or the brief settled (a deviation). Needs the reason; the decision
 * then shows as「我改的」until the researcher settles it again. Tell the researcher in the next message.
 */
export async function recordDeviation(root: string, input: { id: string; choice: string; reason: string; planId?: string }): Promise<DecisionEvent> {
  const existing = (await readDecisions(root)).find((d) => d.id === input.id);
  if (!existing || existing.status !== "settled") throw new Error(`no settled decision with id ${input.id}`);
  if (existing.by !== "researcher" && existing.by !== "brief") throw new Error(`${input.id} was settled by ${existing.by}, not by the researcher or the brief: record the new choice with by analyst instead`);
  if (!clean(input.reason)) throw new Error("a deviation needs the reason");
  return recordSettled(root, {
    id: input.id, by: "analyst", choice: input.choice, reason: input.reason, context: "deviation",
    deviatesFrom: { choice: existing.choice ?? "", by: existing.by },
    ...(input.planId ? { planId: input.planId } : {}),
  });
}

interface LegacyChoice {
  id?: string;
  prompt?: string;
  originalResponse?: string;
  selectedIds?: string[];
  selectedLabels?: string[];
  source?: string;
  context?: string;
  recordedAt?: string;
}

async function legacyEvents(root: string): Promise<DecisionEvent[]> {
  let rows: LegacyChoice[];
  try {
    rows = await readJsonl<LegacyChoice>(await assertSafeProjectPath(root, LEGACY_CHOICES_PATH));
  } catch {
    return [];
  }
  return rows.filter((row) => row.prompt && row.originalResponse).map((row) => ({
    schemaVersion: DECISION_SCHEMA,
    event: "settled" as const,
    id: row.id ?? newDecisionId(),
    at: row.recordedAt ?? new Date(0).toISOString(),
    question: row.prompt!,
    by: "researcher" as const,
    choice: row.selectedLabels?.join("; ") || row.originalResponse!,
    ...(row.selectedIds?.length ? { selectedIds: row.selectedIds } : {}),
    quote: row.originalResponse!,
    via: "legacy" as const,
    ...(row.context ? { context: row.context } : {}),
  }));
}

/** Every event, oldest first: the record plus older choice logs. */
export async function readDecisionEvents(root: string): Promise<DecisionEvent[]> {
  let events: DecisionEvent[] = [];
  try {
    events = (await readJsonl<DecisionEvent>(await recordPath(root))).filter((e) => e?.schemaVersion === DECISION_SCHEMA);
  } catch {
    events = [];
  }
  const legacy = await legacyEvents(root);
  const seen = new Set(events.map((e) => e.id));
  return [...legacy.filter((e) => !seen.has(e.id)), ...events].sort((a, b) => a.at.localeCompare(b.at));
}

/** Current state of every decision, in the order first raised. */
export function foldDecisions(events: DecisionEvent[]): Decision[] {
  const byId = new Map<string, Decision>();
  for (const event of events) {
    const prev = byId.get(event.id);
    const base: Decision = prev ?? {
      id: event.id,
      question: event.question,
      options: [],
      status: "open",
      by: "open",
      history: [],
    };
    if (event.options?.length) base.options = event.options;
    if (event.recommendation) base.recommendation = event.recommendation;
    if (event.planId) base.planId = event.planId;
    if (event.context) base.context = event.context;
    if (event.rq) base.rq = event.rq;
    if (event.event === "asked") {
      base.question = event.question;
      base.askedAt ??= event.at;
      if (base.status === "settled" && base.settledAt && base.settledAt < event.at) {
        // Asked again after it was settled: open again until a new answer arrives.
        base.status = "open";
      }
      if (base.status === "open") base.by = "open";
    } else {
      base.status = "settled";
      base.by = event.by ?? "researcher";
      base.choice = event.choice ?? "";
      if (event.quote) base.quote = event.quote; else delete base.quote;
      if (event.reason) base.reason = event.reason; else delete base.reason;
      if (event.via) base.via = event.via;
      base.settledAt = event.at;
      base.history.push({ at: event.at, by: base.by, choice: base.choice });
      if (event.deviatesFrom) {
        base.deviation = { from: event.deviatesFrom.choice, fromBy: event.deviatesFrom.by, to: base.choice, reason: event.reason ?? "", at: event.at, confirmed: false };
      } else if (base.deviation && base.by === "researcher") {
        base.deviation = { ...base.deviation, to: base.choice, confirmed: true };
      }
    }
    byId.set(event.id, base);
  }
  return [...byId.values()];
}

export async function readDecisions(root: string): Promise<Decision[]> {
  return foldDecisions(await readDecisionEvents(root));
}

export async function openDecisions(root: string, planId?: string): Promise<Decision[]> {
  return (await readDecisions(root)).filter((d) => d.status === "open" && (!planId || !d.planId || d.planId === planId));
}

const SOURCE_LABEL: Record<DecisionSource, string> = {
  brief: "材料",
  researcher: "研究者",
  analyst: "分析者按惯例",
  open: "待研究者定",
  added: "分析者补充",
};

const cell = (value: string | undefined): string => (value ?? "").replace(/\|/g, "\\|").replace(/\r?\n/g, " ").trim();

export function renderDecisionsMarkdown(decisions: Decision[]): string {
  const lines = [
    "<!-- psyclaw/research-decisions/v2 -->",
    "# Research Decisions",
    "",
    `由代码根据 \`${DECISIONS_PATH}\` 生成，不要手改；要改一项决定，请直接告诉 PsyClaw。`,
    "",
  ];
  if (decisions.length === 0) {
    lines.push("还没有记录任何决定。", "");
    return lines.join("\n");
  }
  const open = decisions.filter((d) => d.status === "open");
  lines.push(`共 ${decisions.length} 项，其中待定 ${open.length} 项。`, "");
  lines.push("| 编号 | 问题 | 决定 | 谁定的 | 依据 |", "|---|---|---|---|---|");
  for (const d of decisions) {
    const basis = d.status === "open"
      ? (d.recommendation ? `推荐：${d.recommendation}` : "")
      : d.by === "analyst" ? d.reason : d.quote ? `「${d.quote}」` : "";
    const changed = d.history.length > 1 ? `（改过 ${d.history.length - 1} 次）` : "";
    lines.push(`| ${cell(d.id)} | ${cell(d.question)} | ${cell(d.status === "open" ? "（待定）" : d.choice)}${changed} | ${SOURCE_LABEL[d.by]} | ${cell(basis)} |`);
  }
  lines.push("");
  return lines.join("\n");
}

/** Rewrite notes/decisions.md from the record. Only inside a workspace that has notes/. */
export async function writeDecisionsMarkdown(root: string): Promise<string | undefined> {
  const path = await assertSafeProjectPath(root, DECISIONS_MARKDOWN_PATH);
  try {
    await readFile(path, "utf8");
  } catch {
    // No workspace notes yet: create it only when the folder exists.
    try {
      if (!(await stat(dirname(path))).isDirectory()) return undefined;
    } catch {
      return undefined;
    }
  }
  await atomicWriteFile(path, renderDecisionsMarkdown(await readDecisions(root)));
  return DECISIONS_MARKDOWN_PATH;
}

export function formatDecisionsBrief(decisions: Decision[]): string {
  if (decisions.length === 0) return "还没有记录任何决定。";
  return decisions.map((d) => d.status === "open"
    ? `- ${d.id} 待定：${d.question}${d.recommendation ? `（推荐：${d.recommendation}）` : ""}`
    : `- ${d.id}：${d.question} → ${d.choice}（${SOURCE_LABEL[d.by]}）`).join("\n");
}
