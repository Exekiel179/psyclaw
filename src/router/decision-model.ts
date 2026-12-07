/**
 * Small local decision model for PsyClaw's routing and other natural-language judgments.
 *
 * Talks to a StartLux-Decision server (`startlux-decide serve --backend mlx --port 8090`,
 * POST /v1/systemone). On by default at http://127.0.0.1:8090; PSYCLAW_DECIDER_URL points it at another
 * loopback address, or turns it off with "off". 12-07 (user): or a hosted System One service with an API key
 * (/settings → 小模型, default TypeSafe Jev), so nothing is downloaded; a hosted endpoint must be https. Every caller keeps its regex rule as the fallback: when the
 * server is not running, slow or failing, the old rule decides (after a failure the client rests for a
 * minute, so a machine without the server pays one refused connection, not one per message).
 * Gate: the model's own pick (0.5), set from the 11-30 offline check, where StartLux got 56/58 against
 * the regex rules' 36/58 and the old 0.9 gate let it decide only 20 times.
 * The StartLux weights are CC BY-NC 4.0 (non-commercial).
 */
import type { HostedDecider } from "./model-keys.js";

export type DeciderQuestion =
  | { type: "choice"; instructions: string; criteria: Record<string, string | null> }
  | { type: "noul"; instructions: string };

export type DeciderAnswer =
  | { type: "choice"; choice: string; confidence: number; probabilities?: Record<string, number>; none_probability?: number }
  | { type: "noul"; noul: number };

export interface DeciderCheck {
  value: string | boolean | undefined;
  status: "off" | "resting" | "failed" | "answered";
  ms: number;
  error?: string | undefined;
  a?: Record<string, unknown> | null;
  b?: Record<string, unknown> | null;
}
const round = (x: number) => Math.round(x * 1000) / 1000;
export type DeciderTransport = (url: string, body: unknown, timeoutMs: number, headers?: Record<string, string>) => Promise<unknown>;

export interface DeciderLogEntry {
  at: string;
  purpose: string;
  answers: Record<string, DeciderAnswer> | null;
  ms: number;
  error?: string;
}

const DEFAULT_TIMEOUT_MS = 2_000; // a cold first call took ~1.5 s in the 11-30 check
const HOSTED_TIMEOUT_MS = 8_000; // hosted Jev answered in 0.5-1.9 s in the 12-07 check
const DEFAULT_URL = "http://127.0.0.1:8090";
const REST_MS = 60_000;
export const DECIDER_GATE = 0.5;

/**
 * Gates by judgment and by answer (12-01). An answer whose wrong use costs little (one more question to the
 * researcher, or the large model deciding instead) passes at a lower mean confidence; an answer whose wrong
 * use loses something (a plan approved over the researcher's corrections) keeps the 0.5 gate.
 * From the 12-01 framework-comparison logs (121 PsyClaw runs), measured against the large model's answer:
 *   plan-approval: 384 of 445 fell through with both wordings agreeing at mean confidence 0.4-0.5; at 0.4,
 *     338 of 339 matched the large model, the one miss a reply asking for changes read as "approve"
 *     (run psyclaw_77_coop_t50, mean 0.47). So "approve" stays at 0.5; "revise" and "other" pass at 0.4.
 *   has-question: "yes" matched 5 of 5 below the gate, "no" 0 of 4 (a wrong "no" sends the researcher
 *     to academic-grill). So "yes" passes at 0.4; "no" stays at 0.5. Few cases: directional only.
 *   route, writing-skill: unchanged; their misses were the two wordings disagreeing, not low confidence.
 */
export const DECIDER_GATES: Record<string, { byValue: Record<string, number> }> = {
  "plan-approval": { byValue: { revise: 0.4, other: 0.4 } },
  "has-question": { byValue: { true: 0.4 } },
  route: { byValue: { other: 0.4, concept: 0.4, named_skill: 0.4 } },
  "human-verify": { byValue: { other: 0.4 } },
};

/** Route options that all mean "not analysis and not writing" (no special skill routing). */
const ROUTE_NON_ROUTED = new Set(["concept", "named_skill", "other"]);

/** The gate for one answer of one judgment: its own entry in DECIDER_GATES, else DECIDER_GATE. */
export function gateFor(purpose: string, value: string | boolean): number {
  return DECIDER_GATES[purpose]?.byValue[String(value)] ?? DECIDER_GATE;
}

function loopbackUrl(raw: string | undefined): string | undefined {
  if (raw?.trim().toLowerCase() === "off") return undefined;
  if (!raw?.trim()) raw = DEFAULT_URL;
  try {
    const url = new URL(raw.trim());
    if (url.protocol !== "http:" && url.protocol !== "https:") return undefined;
    if (!["127.0.0.1", "localhost", "[::1]", "::1"].includes(url.hostname)) return undefined;
    return `${url.origin}/v1/systemone`;
  } catch {
    return undefined;
  }
}

const fetchTransport: DeciderTransport = async (url, body, timeoutMs, headers) => {
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...(headers ?? {}) },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) throw new Error(`decider HTTP ${response.status}`);
  return response.json();
};

function hostedUrl(raw: string): string | undefined {
  try {
    const url = new URL(raw.trim());
    if (url.protocol !== "https:") return undefined;
    return `${url.origin}${url.pathname.replace(/\/+$/, "").replace(/\/v1(\/systemone)?$/, "")}/v1/systemone`;
  } catch {
    return undefined;
  }
}

export class DecisionModel {
  private endpoint: string | undefined;
  private hostedModel: string | undefined;
  private key: string | undefined;
  private timeoutMs: number;
  readonly log: DeciderLogEntry[] = [];
  private restUntil = 0;

  /**
   * `url`: a loopback StartLux server, "off", or empty for the default local one. `hosted`: a hosted System One
   * service with a key, used when no url was given (a url, including "off", always wins).
   */
  constructor(
    private readonly url: string | undefined = process.env.PSYCLAW_DECIDER_URL,
    private readonly transport: DeciderTransport = fetchTransport,
    timeoutMs?: number,
    hosted?: HostedDecider,
  ) {
    this.endpoint = undefined;
    this.timeoutMs = 0;
    this.configure(hosted, timeoutMs);
  }

  /** Re-read the endpoint (after the researcher changed the small model in /settings). */
  configure(hosted?: HostedDecider, timeoutMs?: number): void {
    const fixed = Number(process.env.PSYCLAW_DECIDER_TIMEOUT_MS) || timeoutMs;
    const useHosted = hosted && !this.url?.trim() ? hostedUrl(hosted.url) : undefined;
    if (useHosted && hosted) {
      this.endpoint = useHosted;
      this.hostedModel = hosted.model;
      this.key = hosted.key;
      this.timeoutMs = fixed || HOSTED_TIMEOUT_MS;
    } else {
      this.endpoint = loopbackUrl(this.url);
      this.hostedModel = undefined;
      this.key = undefined;
      this.timeoutMs = fixed || DEFAULT_TIMEOUT_MS;
    }
    this.restUntil = 0;
  }

  get enabled(): boolean {
    return this.endpoint !== undefined;
  }

  /** A hosted service (no local server to install or start). */
  get hosted(): boolean {
    return this.hostedModel !== undefined;
  }

  /** All answers, or null when the server is off or the call failed (callers then use their rule). */
  async ask(purpose: string, state: unknown, questions: Record<string, DeciderQuestion>, timeoutMs = this.timeoutMs): Promise<Record<string, DeciderAnswer> | null> {
    if (!this.endpoint) return null;
    const started = Date.now();
    if (started < this.restUntil) return null;
    try {
      // Hosted Jev rejects StartLux's none_check field (HTTP 400 in the 12-07 check) and needs the model name.
      const body = this.hostedModel ? { model: this.hostedModel, state, questions } : { state, questions, none_check: false };
      const headers = this.key ? { authorization: `Bearer ${this.key}` } : undefined;
      const raw = (await this.transport(this.endpoint, body, timeoutMs, headers)) as { answers?: Record<string, DeciderAnswer> };
      const answers = raw?.answers && typeof raw.answers === "object" ? raw.answers : null;
      this.record({ at: new Date().toISOString(), purpose, answers, ms: Date.now() - started });
      return answers;
    } catch (error) {
      this.restUntil = Date.now() + REST_MS;
      this.record({ at: new Date().toISOString(), purpose, answers: null, ms: Date.now() - started, error: error instanceof Error ? error.message : String(error) });
      return null;
    }
  }

  /**
   * Ask one question in two wordings in the same request. The answer counts only when both wordings give
   * the same answer and their mean confidence is above the gate (`min` if given, else gateFor(purpose, answer);
   * for a yes/no question, confidence is the distance from 0.5, doubled). Otherwise undefined: the caller asks the large model in a side call.
   * In the 11-30 check on 58 labelled cases, above 0.5 let 41 answers through, all right; 17 went to the side call.
   */
  async decide(purpose: string, state: unknown, a: DeciderQuestion, b: DeciderQuestion, min?: number): Promise<string | boolean | undefined> {
    return (await this.check(purpose, state, a, b, min)).value;
  }

  /** decide(), plus what each wording answered (for the judge log): status "off" | "resting" | "failed" | "answered". */
  async check(purpose: string, state: unknown, a: DeciderQuestion, b: DeciderQuestion, min?: number): Promise<DeciderCheck> {
    if (!this.endpoint) return { value: undefined, status: "off", ms: 0 };
    if (Date.now() < this.restUntil) return { value: undefined, status: "resting", ms: 0 };
    const started = Date.now();
    const answers = await this.ask(purpose, state, { a, b });
    const ms = Date.now() - started;
    if (!answers) return { value: undefined, status: "failed", ms, error: this.log.at(-1)?.error };
    const read = (x: DeciderAnswer | undefined) => !x ? null
      : x.type === "choice" ? { value: x.choice, confidence: round(x.confidence) }
        : { value: x.noul > 0.5, p_yes: round(x.noul), confidence: round(Math.abs(x.noul - 0.5) * 2) };
    const gate = min ?? ((v: string | boolean) => gateFor(purpose, v));
    let value = DecisionModel.agreed(answers.a, answers.b, gate);
    // For route, concept / named_skill / other are all non-routed (no-op). When both wordings agree
    // it is neither analysis nor writing, skip the 2+ s large-model fallback and return "other".
    if (
      value === undefined
      && purpose === "route"
      && answers.a?.type === "choice"
      && answers.b?.type === "choice"
      && ROUTE_NON_ROUTED.has(answers.a.choice)
      && ROUTE_NON_ROUTED.has(answers.b.choice)
    ) {
      const nonRoutedGate = typeof gate === "function" ? gate("other") : gate;
      if ((answers.a.confidence + answers.b.confidence) / 2 > nonRoutedGate) value = "other";
    }
    return { value, status: "answered", ms, a: read(answers.a), b: read(answers.b) };
  }

  /**
   * One throwaway question at session start, with a long timeout, so the server's first (slow) answer is not a
   * real judgment's: a cold first call took about 1.5 s and could pass the 2 s limit, which also rests the server.
   */
  async warm(timeoutMs = 15_000): Promise<{ ok: boolean; ms: number }> {
    const started = Date.now();
    const answers = await this.ask("warm-up", { message: "warm up" }, { a: HAS_QUESTION_QUESTION }, timeoutMs);
    return { ok: answers !== null, ms: Date.now() - started };
  }

  /** Both wordings' answer when they agree and their mean confidence is above the gate (a number, or one per answer). */
  static agreed(a: DeciderAnswer | undefined, b: DeciderAnswer | undefined, min: number | ((value: string | boolean) => number) = 0.5): string | boolean | undefined {
    const read = (x: DeciderAnswer | undefined) => !x ? undefined
      : x.type === "choice" ? { v: x.choice as string | boolean, c: x.confidence }
        : { v: x.noul > 0.5, c: Math.abs(x.noul - 0.5) * 2 };
    const ra = read(a), rb = read(b);
    if (!ra || !rb || ra.v !== rb.v) return undefined;
    const gate = typeof min === "function" ? min(ra.v) : min;
    if ((ra.c + rb.c) / 2 <= gate) return undefined;
    return ra.v;
  }

  /** The chosen option when the model is at least `min` confident, else undefined. */
  static confident(answer: DeciderAnswer | undefined, min = DECIDER_GATE): string | undefined {
    if (!answer || answer.type !== "choice") return undefined;
    return answer.confidence >= min ? answer.choice : undefined;
  }

  /** true / false when P(yes) is above `min` / below 1 - `min`, else undefined (a tie at 0.5 decides nothing). */
  static yesNo(answer: DeciderAnswer | undefined, min = DECIDER_GATE): boolean | undefined {
    if (!answer || answer.type !== "noul") return undefined;
    const strict = min <= 0.5; // at the 0.5 gate, 0.5 itself is a tie
    if (strict ? answer.noul > min : answer.noul >= min) return true;
    if (strict ? answer.noul < 1 - min : answer.noul <= 1 - min) return false;
    return undefined;
  }

  private record(entry: DeciderLogEntry): void {
    this.log.push(entry);
    if (this.log.length > 200) this.log.shift();
  }
}

// --- The questions PsyClaw asks -----------------------------------------------------------
// Route wordings (12-01): in the 12-01 logs wording A read "Use what you recommend." as named_skill (36 of 134
// fall-throughs) and both wordings read plan corrections ("D2 departs from my plan…") as writing (17); the
// criteria now say where those replies belong. Not yet re-checked against labelled cases.

export const ROUTE_QUESTION: DeciderQuestion = {
  type: "choice",
  instructions: "What does this message from a researcher ask the assistant to do?",
  criteria: {
    analysis: "analyse data: run statistics, models, tests or a data pipeline on the researcher's data, including a task brief that asks for an analysis and a reply that approves, corrects or comments on an analysis plan or its decisions",
    writing: "academic writing work: literature search or review, drafting or revising a manuscript, peer review, citations, figures for a paper, polishing prose (not comments on an analysis plan)",
    concept: "a question about a concept or method, with no request to analyse their data",
    named_skill: "the message names a specific skill or slash command and asks for it to be used (deferring to the assistant's recommendation is not naming a skill)",
    other: "anything else: greetings, setup, file housekeeping, translation, general chat, or a short reply that leaves the choice to the assistant (\"use what you recommend\")",
  },
};

export const WRITING_SKILL_QUESTION: DeciderQuestion = {
  type: "choice",
  instructions: "Which kind of writing task is this?",
  criteria: {
    "deep-research": "literature search, systematic review, evidence synthesis, fact-check",
    "academic-paper": "write or revise a paper section, abstract, outline, literature review chapter, citation check",
    "academic-paper-reviewer": "peer review, referee report, rebuttal, revision response",
    "academic-pipeline": "the whole pipeline from research to finished paper",
    "nature-figure": "publication-quality figures",
    "nature-ref-verifier": "verify reference fields (DOI, authors, year)",
    "nature-polishing": "final language polish of finished prose",
  },
};

export const APPROVAL_QUESTION: DeciderQuestion = {
  type: "choice",
  instructions: "An analysis plan was put up for the researcher's approval. What does their reply mean?",
  criteria: {
    approve: "approves the plan as it is and lets the analysis run",
    revise: "wants something in the plan changed first",
    other: "asks a question or talks about something else",
  },
};

export const HUMAN_VERIFY_QUESTION: DeciderQuestion = {
  type: "choice",
  instructions: "An analysis report is waiting for the researcher's human verification. Is this reply explicitly confirming that they have verified / approved the report?",
  criteria: {
    verify: "explicitly confirms they have checked, verified, or approved the analysis report (e.g. 已核实, 核验通过, 报告确认无误, verified and approved)",
    other: "anything else: asks a question, requests a change, says a casual acknowledgement without confirming verification, or talks about another topic",
  },
};

export const ASK_RESEARCHER_QUESTION: DeciderQuestion = {
  type: "noul",
  instructions:
    "The analyst settled this analysis decision without asking the researcher. Does it depend on the researcher's intent (sample or exclusion rules, how a variable is coded or scored, missing-data handling, model specification, inference or decision rules such as alpha or an equivalence bound), rather than following from the materials or from a settled convention?",
};

export const HAS_QUESTION_QUESTION: DeciderQuestion = {
  type: "noul",
  instructions: "Does this message state a specific research question, hypothesis, outcome or comparison to study (not just a dataset or a wish to write a paper)?",
};

// --- Second wordings (11-30) ---------------------------------------------------------------
// Each question is asked in two wordings in the same request; the model's answer counts only when both
// wordings agree (see DecisionModel.decide). Same options, worded differently.

export const ROUTE_QUESTION_B: DeciderQuestion = {
  type: "choice",
  instructions: "A researcher sent this message to their research assistant. Which kind of help are they asking for?",
  criteria: {
    analysis: "work on their own data: statistical tests, models, data cleaning or an analysis pipeline, a task brief that asks for such work, or feedback on an analysis plan (approving it, changing a decision in it)",
    writing: "work on a paper or the literature: finding or reviewing studies, writing or editing a manuscript, reviewing a paper, references, paper figures, language polishing; feedback on an analysis plan is not writing",
    concept: "an explanation of a statistical or research concept, without asking for their data to be analysed",
    named_skill: "they name a particular skill or slash command to be used; leaving the choice to the assistant does not count",
    other: "something else, such as a greeting, configuration, managing files, translating text, casual talk, or a short reply that lets the assistant decide",
  },
};

export const WRITING_SKILL_QUESTION_B: DeciderQuestion = {
  type: "choice",
  instructions: "What part of academic writing does this request concern?",
  criteria: {
    "deep-research": "searching, reviewing or synthesising the research literature, or checking facts",
    "academic-paper": "drafting or revising sections of a paper: abstract, outline, introduction, literature review, citations",
    "academic-paper-reviewer": "reviewing a manuscript, writing a referee report, answering reviewers",
    "academic-pipeline": "going all the way from the research question to a finished paper",
    "nature-figure": "making figures for publication",
    "nature-ref-verifier": "checking the details of references such as DOI, authors and year",
    "nature-polishing": "polishing the language of text that is already written",
  },
};

export const APPROVAL_QUESTION_B: DeciderQuestion = {
  type: "choice",
  instructions: "The researcher was asked whether the proposed analysis plan can go ahead. How did they answer?",
  criteria: {
    approve: "yes: the plan can run as proposed, with no change requested",
    revise: "not yet: they ask for at least one change to the plan, even if they agree with the rest",
    other: "neither: they ask something, postpone, or talk about another topic",
  },
};

export const HUMAN_VERIFY_QUESTION_B: DeciderQuestion = {
  type: "choice",
  instructions: "The analysis report needs the researcher to confirm they have reviewed and verified it. Does this message state that they have verified and passed the report?",
  criteria: {
    verify: "yes: they clearly confirm the report is verified / approved as is, with no further revisions requested",
    other: "no: they ask for changes, ask a question, or do not clearly confirm human verification of the report",
  },
};

export const ASK_RESEARCHER_QUESTION_B: DeciderQuestion = {
  type: "noul",
  instructions:
    "Could two careful researchers with different aims reasonably make this analysis choice differently, so that the choice should come from the researcher who owns the study (for example who is included or excluded, how a measure is coded or scored, how missing data are handled, how the model is specified, or which alpha or decision rule applies), rather than being fixed by the study materials or by a standard convention?",
};

export const HAS_QUESTION_QUESTION_B: DeciderQuestion = {
  type: "noul",
  instructions: "Does the message name what the researcher wants to find out, such as a research question, a hypothesis, an outcome to explain or a comparison to make? A dataset alone or a wish to write a paper does not count.",
};
