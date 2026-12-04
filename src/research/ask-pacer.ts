/**
 * Question pacing (user, 12-04): the model writes all open questions once; the researcher answers them one at a
 * time, related ones in a row; all answers go back to the model together. This module holds the state only:
 * order, skipping, going back and the summary. Code makes no semantic judgment: the group is the model's own
 * label (a plan point's research-question label) and a condition is one the model stated.
 */

export interface PacedOption {
  key: string;
  label: string;
}

export interface PacedQuestion {
  id: string;
  /** The model's label; questions with the same label are asked in a row. */
  group: string;
  question: string;
  options: PacedOption[];
  /** Key of the recommended option. */
  recommended: string;
  /** Ask only when an earlier question got one of these answers. */
  onlyIf?: { id: string; in: string[] };
}

/** How an answer was given; recorded as is, never judged. */
export type PacedBy = "researcher" | "accepted_recommended" | "rest_by_recommendation" | "skipped_condition";

export interface PacedAnswer {
  choice: string | null;
  by: PacedBy;
  text?: string;
}

export function validatePaced(questions: readonly PacedQuestion[]): string[] {
  const errors: string[] = [];
  const seen = new Map<string, string[]>();
  questions.forEach((q, i) => {
    if (!q.id || seen.has(q.id)) {
      errors.push(`question ${i + 1}: missing or duplicate id ${JSON.stringify(q.id)}`);
      return;
    }
    const keys = q.options.map((o) => o.key);
    if (keys.length < 2 || new Set(keys).size !== keys.length) errors.push(`${q.id}: needs at least two options with distinct keys`);
    if (!keys.includes(q.recommended)) errors.push(`${q.id}: recommended ${JSON.stringify(q.recommended)} is not one of ${keys.join(", ")}`);
    if (!q.group) errors.push(`${q.id}: no group label`);
    if (q.onlyIf) {
      const ref = seen.get(q.onlyIf.id);
      if (!ref) errors.push(`${q.id}: onlyIf refers to ${q.onlyIf.id}, which is not an earlier question`);
      else if (!q.onlyIf.in.every((k) => ref.includes(k))) errors.push(`${q.id}: onlyIf values are not options of ${q.onlyIf.id}`);
    }
    seen.set(q.id, keys);
  });
  return errors;
}

/** Groups in order of first appearance; the model's order inside a group. */
export function orderPaced(questions: readonly PacedQuestion[]): PacedQuestion[] {
  const groups = new Map<string, PacedQuestion[]>();
  for (const q of questions) groups.set(q.group, [...(groups.get(q.group) ?? []), q]);
  return [...groups.values()].flat();
}

/** Choice key of an answer written by the researcher (no listed option). */
export const OWN_CHOICE = "own";

export class AskPacer {
  readonly questions: PacedQuestion[];
  readonly answers = new Map<string, PacedAnswer>();
  private readonly history: string[] = [];

  constructor(questions: readonly PacedQuestion[]) {
    const errors = validatePaced(questions);
    if (errors.length) throw new Error(`question list rejected:\n${errors.join("\n")}`);
    this.questions = orderPaced(questions);
  }

  private met(q: PacedQuestion): boolean {
    if (!q.onlyIf) return true;
    const a = this.answers.get(q.onlyIf.id);
    return Boolean(a?.choice && q.onlyIf.in.includes(a.choice));
  }

  /** The next question to show, or undefined when every question is settled. */
  next(): PacedQuestion | undefined {
    for (const q of this.questions) {
      if (this.answers.has(q.id)) continue;
      if (!this.met(q)) {
        this.answers.set(q.id, { choice: null, by: "skipped_condition" });
        continue;
      }
      return q;
    }
    return undefined;
  }

  answer(q: PacedQuestion, choice: string, text = ""): void {
    if (!q.options.some((o) => o.key === choice)) throw new Error(`${q.id}: no option ${choice}`);
    this.history.push(q.id);
    this.answers.set(q.id, { choice, by: choice === q.recommended && !text ? "accepted_recommended" : "researcher", ...(text ? { text } : {}) });
  }

  /** The researcher wrote their own approach instead of picking an option. */
  answerOwn(q: PacedQuestion, text: string): void {
    this.history.push(q.id);
    this.answers.set(q.id, { choice: OWN_CHOICE, by: "researcher", text });
  }

  /** This question and every remaining one take the recommendation. */
  acceptRest(): void {
    let q = this.next();
    while (q) {
      this.history.push(q.id);
      this.answers.set(q.id, { choice: q.recommended, by: "rest_by_recommendation" });
      q = this.next();
    }
  }

  canGoBack(): boolean {
    return this.history.length > 0;
  }

  /** Undo the last answered question and everything settled after it. */
  back(): boolean {
    const last = this.history.pop();
    if (!last) return false;
    const kept = new Set(this.history);
    for (const id of [...this.answers.keys()]) if (!kept.has(id)) this.answers.delete(id);
    return true;
  }

  /** (position of the next question, questions that can still be shown in all). */
  progress(): { at: number; total: number } {
    const answered = [...this.answers.values()].filter((a) => a.by !== "skipped_condition").length;
    const live = this.questions.filter((q) => !this.answers.has(q.id) && (!q.onlyIf || !this.answers.has(q.onlyIf.id) || this.met(q))).length;
    return { at: answered + 1, total: answered + live };
  }

  done(): boolean {
    return this.questions.every((q) => this.answers.has(q.id));
  }

  /** One summary for the model; one row per question. */
  summary(): { lines: string[]; rows: Array<{ id: string; group: string; choice: string | null; label: string | null; by: PacedBy; text?: string }> } {
    const how: Record<PacedBy, string> = {
      researcher: "chosen by the researcher",
      accepted_recommended: "researcher accepted your recommendation",
      rest_by_recommendation: "not looked at individually; the researcher accepted all remaining recommendations",
      skipped_condition: "not asked; its condition was not met",
    };
    const rows = this.questions.flatMap((q) => {
      const a = this.answers.get(q.id);
      if (!a) return [];
      const label = a.choice === OWN_CHOICE ? "their own approach" : q.options.find((o) => o.key === a.choice)?.label ?? null;
      return [{ id: q.id, group: q.group, choice: a.choice, label, by: a.by, ...(a.text ? { text: a.text } : {}) }];
    });
    const lines = rows.map((r) => r.by === "skipped_condition"
      ? `- ${r.id}: ${how[r.by]}.`
      : `- ${r.id}: ${r.choice}) ${r.label} [${how[r.by]}]${r.text ? ` Note: "${r.text}"` : ""}`);
    return { lines, rows };
  }
}
