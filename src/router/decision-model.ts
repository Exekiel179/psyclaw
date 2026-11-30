/**
 * Small local decision model for PsyClaw's routing and other natural-language judgments.
 *
 * Talks to a StartLux-Decision server (`startlux-decide serve --backend mlx --port 8090`,
 * POST /v1/systemone). On by default at http://127.0.0.1:8090; PSYCLAW_DECIDER_URL points it at another
 * loopback address, or turns it off with "off". Every caller keeps its regex rule as the fallback: when the
 * server is not running, slow or failing, the old rule decides (after a failure the client rests for a
 * minute, so a machine without the server pays one refused connection, not one per message).
 * Gate: the model's own pick (0.5), set from the 11-30 offline check, where StartLux got 56/58 against
 * the regex rules' 36/58 and the old 0.9 gate let it decide only 20 times.
 * The StartLux weights are CC BY-NC 4.0 (non-commercial).
 */

export type DeciderQuestion =
  | { type: "choice"; instructions: string; criteria: Record<string, string | null> }
  | { type: "noul"; instructions: string };

export type DeciderAnswer =
  | { type: "choice"; choice: string; confidence: number; probabilities?: Record<string, number>; none_probability?: number }
  | { type: "noul"; noul: number };

export type DeciderTransport = (url: string, body: unknown, timeoutMs: number) => Promise<unknown>;

export interface DeciderLogEntry {
  at: string;
  purpose: string;
  answers: Record<string, DeciderAnswer> | null;
  ms: number;
  error?: string;
}

const DEFAULT_TIMEOUT_MS = 2_000; // a cold first call took ~1.5 s in the 11-30 check
const DEFAULT_URL = "http://127.0.0.1:8090";
const REST_MS = 60_000;
export const DECIDER_GATE = 0.5;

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

const fetchTransport: DeciderTransport = async (url, body, timeoutMs) => {
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) throw new Error(`decider HTTP ${response.status}`);
  return response.json();
};

export class DecisionModel {
  private readonly endpoint: string | undefined;
  readonly log: DeciderLogEntry[] = [];
  private restUntil = 0;

  constructor(
    url: string | undefined = process.env.PSYCLAW_DECIDER_URL,
    private readonly transport: DeciderTransport = fetchTransport,
    private readonly timeoutMs = Number(process.env.PSYCLAW_DECIDER_TIMEOUT_MS) || DEFAULT_TIMEOUT_MS,
  ) {
    this.endpoint = loopbackUrl(url);
  }

  get enabled(): boolean {
    return this.endpoint !== undefined;
  }

  /** All answers, or null when the server is off or the call failed (callers then use their rule). */
  async ask(purpose: string, state: unknown, questions: Record<string, DeciderQuestion>): Promise<Record<string, DeciderAnswer> | null> {
    if (!this.endpoint) return null;
    const started = Date.now();
    if (started < this.restUntil) return null;
    try {
      const raw = (await this.transport(this.endpoint, { state, questions, none_check: false }, this.timeoutMs)) as { answers?: Record<string, DeciderAnswer> };
      const answers = raw?.answers && typeof raw.answers === "object" ? raw.answers : null;
      this.record({ at: new Date().toISOString(), purpose, answers, ms: Date.now() - started });
      return answers;
    } catch (error) {
      this.restUntil = Date.now() + REST_MS;
      this.record({ at: new Date().toISOString(), purpose, answers: null, ms: Date.now() - started, error: error instanceof Error ? error.message : String(error) });
      return null;
    }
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

export const ROUTE_QUESTION: DeciderQuestion = {
  type: "choice",
  instructions: "What does this message from a researcher ask the assistant to do?",
  criteria: {
    analysis: "analyse data: run statistics, models, tests or a data pipeline on the researcher's data, including a task brief that asks for an analysis",
    writing: "academic writing work: literature search or review, drafting or revising a manuscript, peer review, citations, figures for a paper, polishing prose",
    concept: "a question about a concept or method, with no request to analyse their data",
    named_skill: "the message explicitly asks to use a specific named skill or slash command",
    other: "anything else: greetings, setup, file housekeeping, translation, general chat",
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

export const ASK_RESEARCHER_QUESTION: DeciderQuestion = {
  type: "noul",
  instructions:
    "The analyst settled this analysis decision without asking the researcher. Does it depend on the researcher's intent (sample or exclusion rules, how a variable is coded or scored, missing-data handling, model specification, inference or decision rules such as alpha or an equivalence bound), rather than following from the materials or from a settled convention?",
};

export const HAS_QUESTION_QUESTION: DeciderQuestion = {
  type: "noul",
  instructions: "Does this message state a specific research question, hypothesis, outcome or comparison to study (not just a dataset or a wish to write a paper)?",
};
