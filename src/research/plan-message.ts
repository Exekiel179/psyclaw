/**
 * The whole plan in one numbered message (research mode, 11-29).
 *
 * The old PsyClaw put every decision point into one text message (D1…Dn with options) and the
 * researcher settled all of them in one reply. The 11-29 runs showed this beat one choice card
 * per decision: fewer researcher turns, and the researcher's own words (including the analyses
 * the plan missed) reach the plan. Code numbers the points and writes the message, so it is the
 * same every time; the model posts it and waits. Cards are only for what the reply leaves unclear.
 */

export interface PlanPoint {
  rq?: string;
  question: string;
  options?: string[];
  /** 1-based index of the recommended option. */
  recommended?: number;
  /** Who already settled it; open (default) goes to the researcher. */
  by?: "open" | "brief" | "analyst";
  quote?: string;
  reason?: string;
}

export interface NumberedPoint extends PlanPoint {
  n: number;
  /** Decision-record id: <planId>:D<n>. */
  id: string;
  open: boolean;
}

export const pointId = (planId: string, n: number): string => `${planId}:D${n}`;
export const isPlanPointId = (id: string): boolean => /:D\d+$/.test(id);
export const pointLabel = (id: string): string => id.replace(/^.*:(D\d+)$/, "$1");

/**
 * Numbers the points. A point is open unless it is settled by the brief (with a quote) or by the
 * analyst (with a reason); an open point needs at least two options. Returns the problems found
 * instead when a point cannot be put to the researcher.
 */
export function numberPoints(planId: string, points: PlanPoint[]): { points: NumberedPoint[]; problems: string[] } {
  const problems: string[] = [];
  const out: NumberedPoint[] = [];
  points.forEach((p, i) => {
    const n = i + 1;
    const question = String(p.question ?? "").trim();
    if (!question) { problems.push(`D${n}: no question.`); return; }
    const options = (p.options ?? []).map((o) => String(o).trim()).filter(Boolean);
    const settled = (p.by === "brief" && !!p.quote?.trim()) || (p.by === "analyst" && !!p.reason?.trim());
    if (!settled && options.length < 2) problems.push(`D${n} (${question}): an open point needs at least two options, or by brief with the quote / by analyst with the reason.`);
    const recommended = Number.isInteger(p.recommended) && p.recommended! >= 1 && p.recommended! <= options.length ? p.recommended! : 1;
    out.push({ ...p, question, options, recommended, n, id: pointId(planId, n), open: !settled });
  });
  return { points: out, problems };
}

export interface PlanSummary {
  goal?: string;
  primaryOutcome?: string;
  primaryAnalysis?: string;
  proposedMethods?: string[];
  exploratoryAnalyses?: string[];
  missingDataPlan?: string;
  multiplicityPlan?: string;
  exclusionCriteria?: string;
}

/** The message for the researcher: the plan, every open point numbered with options, the settled ones, and how to reply. */
export function renderPlanMessage(plan: PlanSummary, points: NumberedPoint[]): string {
  const open = points.filter((p) => p.open);
  const settled = points.filter((p) => !p.open);
  const lines: string[] = [`## 分析方案（${open.length} 项待你定，回复一次即可）`, ""];
  const row = (label: string, value?: string) => { if (value?.trim()) lines.push(`- ${label}：${value.trim()}`); };
  row("目标", plan.goal);
  row("主要结果", plan.primaryOutcome);
  row("主分析", plan.primaryAnalysis);
  if (plan.proposedMethods?.length) row("其他分析", plan.proposedMethods.join("；"));
  if (plan.exploratoryAnalyses?.length) row("探索性分析", plan.exploratoryAnalyses.join("；"));
  row("排除标准", plan.exclusionCriteria);
  row("缺失值", plan.missingDataPlan);
  row("多重比较", plan.multiplicityPlan);
  if (open.length) {
    lines.push("", "### 待你定的决定");
    let rq: string | undefined;
    for (const p of open) {
      if (p.rq && p.rq !== rq) { rq = p.rq; lines.push("", `**${rq}**`); }
      lines.push(`- **D${p.n}** ${p.question}`);
      p.options!.forEach((o, i) => lines.push(`  ${i + 1}) ${o}${i + 1 === p.recommended ? "（推荐）" : ""}`));
    }
  }
  if (settled.length) {
    lines.push("", "### 已按材料或惯例定下（不同意可以改）");
    for (const p of settled) {
      const basis = p.by === "brief" ? `材料：「${p.quote!.trim()}」` : `惯例：${p.reason!.trim()}`;
      const choice = p.options?.[p.recommended! - 1];
      lines.push(`- **D${p.n}** ${p.question}${choice ? `：${choice}` : ""}（${basis}）`);
    }
  }
  lines.push(
    "",
    "### 怎么回复",
    "一条消息定下全部：同意推荐就写「全部按推荐」；要改的写编号和选项，比如「D2 选 2」「D5 改成……」。",
    "如果你原本的做法不一样，直接写你的做法。也请指出方案漏掉的分析（要补的检验、分组、要报告的量）。",
    "回复里写「批准」就按定下的方案开始分析。",
  );
  return lines.join("\n");
}

export interface PointAnswer {
  /** "D3" or the full id. */
  d: string;
  option?: number;
  text?: string;
}

export interface SettleStep {
  id: string;
  choice: string;
  /** Whether the researcher named this point; false = settled by their "all as recommended". */
  named: boolean;
}

/**
 * Turns the researcher's one reply (already read by the model into per-point answers) into
 * decisions. Points the reply does not name take the recommendation when `rest` is
 * "recommended"; otherwise they stay open. Returns the settlements and the points still open.
 */
export function settleFromReply(
  open: Array<{ id: string; question: string; options: Array<{ label: string }>; recommendation?: string }>,
  answers: PointAnswer[],
  rest: "recommended" | "open",
): { settle: SettleStep[]; left: string[]; problems: string[] } {
  const settle: SettleStep[] = [];
  const problems: string[] = [];
  const byLabel = new Map(open.map((d) => [pointLabel(d.id).toUpperCase(), d]));
  const named = new Set<string>();
  for (const a of answers) {
    const key = pointLabel(String(a.d ?? "").trim()).toUpperCase().replace(/^(\d+)$/, "D$1");
    const d = byLabel.get(key);
    if (!d) { problems.push(`${a.d}: not an open point.`); continue; }
    const text = a.text?.trim();
    let choice: string | undefined;
    if (text) choice = text;
    else if (Number.isInteger(a.option) && a.option! >= 1 && a.option! <= d.options.length) choice = d.options[a.option! - 1]!.label;
    if (!choice) { problems.push(`${key}: give option (1-${d.options.length}) or text.`); continue; }
    named.add(d.id);
    settle.push({ id: d.id, choice, named: true });
  }
  const left: string[] = [];
  for (const d of open) {
    if (named.has(d.id)) continue;
    if (rest === "recommended") {
      const choice = d.recommendation ?? d.options[0]?.label;
      if (choice) { settle.push({ id: d.id, choice, named: false }); continue; }
    }
    left.push(d.id);
  }
  return { settle, left, problems };
}
