import { decisionMark, MARK_CONVENTION, MARK_LEGEND, MARK_PSYCLAW, MARK_YOU, shownQuestion } from "./marks.js";
/**
 * The whole plan in one numbered message (research mode, 11-29).
 *
 * The old PsyClaw put every decision point into one text message (D1…Dn with options) and the
 * researcher settled all of them in one reply. The 11-29 runs showed this beat one choice card
 * per decision: fewer researcher turns, and the researcher's own words (including the analyses
 * the plan missed) reach the plan. Code numbers the points and writes the message, so it is the
 * same every time; the model posts it and waits. Cards are only for what the reply leaves unclear.
 */

export type PointImpact = "key" | "intent" | "convention";

export interface PlanPoint {
  rq?: string;
  question: string;
  options?: string[];
  /** 1-based index of the recommended option. */
  recommended?: number;
  /** Who already settled it; open (default) goes to the researcher. researcher: they already said it (quote them). */
  by?: "open" | "brief" | "analyst" | "researcher";
  quote?: string;
  reason?: string;
  /**
   * key: the choice changes the answer to a research question or the conclusion; intent: it depends on
   * what the researcher wants; convention: the field settles it. Default: open → intent, else convention.
   */
  impact?: PointImpact;
  /** key points: one line on what changes depending on the choice. */
  why?: string;
}

export interface NumberedPoint extends PlanPoint {
  n: number;
  /** Decision-record id: <planId>:D<n>. */
  id: string;
  open: boolean;
  impact: PointImpact;
  /** Submitted as settled by the analyst, but it is a research-intent decision: put to the researcher. */
  promoted?: boolean;
}

export const pointId = (planId: string, n: number): string => `${planId}:D${n}`;
export const isPlanPointId = (id: string): boolean => /:D\d+$/.test(id);
export const pointLabel = (id: string): string => id.replace(/^.*:(D\d+)$/, "$1");

/** Strip any trailing "(推荐)" / "（推荐）" / "(recommended)" the model wrote into an option, so UI never prints it twice. */
export function stripRecommendTag(text: string): string {
  return text.replace(/(?:\s*[（(]\s*(?:推荐|recommended)\s*[）)])+\s*$/iu, "").trim();
}

const SHARED_RQ_RE = /^(?:全部|共用|共同|通用|all|all\s*rqs?|every\s*rq|shared|common|global|所有研究问题|全部研究问题)$/iu;
export const isSharedRq = (rq?: string): boolean => Boolean(rq && SHARED_RQ_RE.test(rq.trim()));

/** Normalize a question for cross-RQ deduplication (ignore leading RQ label, whitespace, and punctuation). */
function dedupeQuestionKey(question: string): string {
  return question
    .replace(/^(?:RQ\d+[a-z]?|H\d+[a-z]?)(?:\s*[（(][^）)]*[）)])?\s*[:：\-—]\s*/iu, "")
    .replace(/[\s？?。！!，,、：:；;（）()\[\]「」"'`]/g, "")
    .toLowerCase();
}

/** Key decisions shown in full at once: working memory holds about four chunks (Cowan, 2001). */
export const MAX_KEY = 4;
/** Options per open decision: decision time grows with the number of options (Hick–Hyman). */
export const MAX_OPTIONS = 3;

/**
 * Decisions settled by the researcher's intent, not by convention (the 11-28 list: sample rules, coding
 * and scoring, missing data, model specification, inference and decision rules, plus the primary outcome).
 * Alpha, sidedness and multiplicity are not in it: PsyClaw sets them by its built-in rule (11-09; multiplicity 12-07, user).
 * The 11-29 run on paper 72 settled 13 of 17 points "by analyst", among them which outcome is primary,
 * the sign coding and the verdict rules. Only ever promotes a point to the researcher.
 */
export const INTENT_PATTERN = /\b(primary|exclu|inclu|sample|respondents?|participants? (?:enter|included)|cod(?:e|es|ing)\b|scor(?:e|es|ing)|sign\b|direction|revers|covariat|control(?:s|ling)? for|adjust|model|estimator|missing|imput|threshold|verdict|counts? as support|subgroup|moderat|reference (?:group|category|level)|operationali[sz])|主要结果|主结果|排除|纳入|样本|计分|编码|方向|反向|协变量|控制|调整|模型|缺失|插补|阈值|判定|亚组|调节|参照|操作化/i;

const TIER: Record<PointImpact, number> = { key: 0, intent: 1, convention: 2 };

/**
 * Numbers the points. A point is open unless the brief settles it (with a quote) or it is a convention the
 * analyst settles (with a reason). The analyst cannot settle a research-intent decision: one marked key or
 * intent, one that matches INTENT_PATTERN, or one in `promote` (the decision model's judgement, by index)
 * is put to the researcher with the analyst's choice as the recommendation. Open points need 2–3 options;
 * key points need `why`. Points are numbered key first, then the other open ones, then the settled ones.
 */
export function numberPoints(planId: string, points: PlanPoint[], promote: ReadonlySet<number> = new Set()): { points: NumberedPoint[]; problems: string[]; promoted: string[] } {
  const problems: string[] = [];
  const staged: Array<Omit<NumberedPoint, "n" | "id">> = [];
  points.forEach((p, i) => {
    const at = `point ${i + 1}`;
    const question = String(p.question ?? "").trim();
    if (!question) { problems.push(`${at}: no question.`); return; }
    let options = (p.options ?? []).map((o) => stripRecommendTag(String(o).trim())).filter(Boolean);
    let recommended = Number.isInteger(p.recommended) && p.recommended! >= 1 && p.recommended! <= options.length ? p.recommended! : 1;
    // Settled by words already on record: the materials' (brief) or the researcher's own (researcher).
    const brief = (p.by === "brief" || p.by === "researcher") && !!p.quote?.trim();
    const analyst = p.by === "analyst" && !!p.reason?.trim();
    const impact0: PointImpact = p.impact === "key" || p.impact === "intent" || p.impact === "convention" ? p.impact : (brief || analyst ? "convention" : "intent");
    const promoted = analyst && (impact0 !== "convention" || INTENT_PATTERN.test(question) || promote.has(i));
    const open = !brief && !(analyst && !promoted);
    const impact: PointImpact = open ? (impact0 === "key" ? "key" : "intent") : "convention";
    if (open && options.length < 2) {
      problems.push(promoted
        ? `${at} (${question}): this depends on the researcher's intent, so the analyst cannot settle it; give 2-${MAX_OPTIONS} options with your choice as the recommendation.`
        : `${at} (${question}): an open point needs 2-${MAX_OPTIONS} options, or by brief / by researcher with the quote, or by analyst with the reason for a convention.`);
    }
    if (open && options.length > MAX_OPTIONS) {
      if (promoted) {
        // Keep the recommended option and the first others.
        const keep = [options[recommended - 1]!, ...options.filter((_o, k) => k !== recommended - 1)].slice(0, MAX_OPTIONS);
        options = keep; recommended = 1;
      } else problems.push(`${at} (${question}): at most ${MAX_OPTIONS} options; keep the ones used in the field (the researcher can still write their own).`);
    }
    if (impact === "key" && !p.why?.trim()) problems.push(`${at} (${question}): a key point needs why: one line on what changes in the result depending on the choice.`);
    staged.push({ ...p, question, options, recommended, open, impact, ...(p.why?.trim() ? { why: p.why.trim() } : {}), ...(promoted ? { promoted: true } : {}) });
  });
  // Deduplicate identical questions repeated across sub-RQs (e.g. same outcome-coding question under RQ1a/RQ1b/RQ1c):
  // merge them into a single shared ("全部") point so the researcher is never asked the same question twice.
  const deduped: Array<Omit<NumberedPoint, "n" | "id">> = [];
  const byKey = new Map<string, number>();
  for (const item of staged) {
    const key = dedupeQuestionKey(item.question);
    const prevIdx = key ? byKey.get(key) : undefined;
    if (prevIdx !== undefined) {
      const prev = deduped[prevIdx]!;
      if (prev.rq && item.rq && prev.rq !== item.rq) {
        prev.rq = "全部";
        // Strip sub-RQ prefix if the merged question had one
        prev.question = prev.question.replace(/^(?:RQ\d+[a-z]?|H\d+[a-z]?)(?:\s*[（(][^）)]*[）)])?\s*[:：\-—]\s*/iu, "").trim() || prev.question;
      }
      if (TIER[item.impact] < TIER[prev.impact]) {
        prev.impact = item.impact;
        if (item.why && !prev.why) prev.why = item.why;
      }
      if (item.open && !prev.open && item.options && item.options.length >= 2) {
        prev.open = true;
        prev.options = item.options;
        if (item.recommended !== undefined) prev.recommended = item.recommended;
      }
      continue;
    }
    if (key) byKey.set(key, deduped.length);
    deduped.push({ ...item });
  }
  const rqOrder = new Map<string, number>();
  for (const item of deduped) {
    const g = item.rq?.trim() ?? "";
    if (!rqOrder.has(g)) rqOrder.set(g, isSharedRq(g) || !g ? -1 : rqOrder.size);
  }
  const ordered = deduped
    .map((x, i) => ({ x, i }))
    .sort((a, b) =>
      TIER[a.x.impact] - TIER[b.x.impact]
      || (rqOrder.get(a.x.rq?.trim() ?? "") ?? 0) - (rqOrder.get(b.x.rq?.trim() ?? "") ?? 0)
      || a.i - b.i)
    .map(({ x }) => x);
  const out: NumberedPoint[] = ordered.map((x, k) => ({ ...x, n: k + 1, id: pointId(planId, k + 1) }));
  return { points: out, problems, promoted: out.filter((x) => x.promoted).map((x) => `D${x.n}`) };
}

/** The first sentence or line of a long text, at most `max` characters (the goal row, not the whole brief). */
export function oneLine(text: string, max = 100): string {
  const first = text.trim().split(/\r?\n|(?<=[。！？])|(?<=[.!?])\s/)[0]!.replace(/^#+\s*/, "").trim();
  return first.length > max ? `${first.slice(0, max - 1)}…` : first;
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

export interface AgentAddition {
  analysis: string;
  reason: string;
}

/**
 * The message for the researcher, in four blocks by what they need to do (design 11-29, A3–A4):
 * 1. key decisions (at most MAX_KEY, in full, each with what changes);
 * 2. the other open decisions, one line each with the recommendation;
 * 3. analyses the analyst adds beyond the request, with the reason;
 * 4. what the materials or conventions settle: counts and numbers only; each point is shown in the review
 *    panel (src/tui/plan-review.ts) with its basis and alternatives (12-01).
 */
export function renderPlanMessage(plan: PlanSummary, points: NumberedPoint[], additions: AgentAddition[] = []): string {
  const open = points.filter((p) => p.open);
  const key = open.filter((p) => p.impact === "key").slice(0, MAX_KEY);
  const rest = open.filter((p) => !key.includes(p));
  const settled = points.filter((p) => !p.open);
  const lines: string[] = [`## 分析方案（${open.length} 项待你定${key.length ? `，其中 ${key.length} 项关键` : ""}；回复一次即可）`, "", MARK_LEGEND, ""];
  const row = (label: string, value?: string) => { if (value?.trim()) lines.push(`- ${label}：${value.trim()}`); };
  row("目标", plan.goal ? oneLine(plan.goal) : undefined);
  row("主要结果", plan.primaryOutcome);
  row("主分析", plan.primaryAnalysis);
  if (plan.proposedMethods?.length) row("其他分析", plan.proposedMethods.join("；"));
  // "待澄清后声明" is the new plan's placeholder, not an analysis.
  const exploratory = (plan.exploratoryAnalyses ?? []).filter((x) => x.trim() && x.trim() !== "待澄清后声明");
  if (exploratory.length) row("探索性分析", exploratory.join("；"));
  row("排除标准", plan.exclusionCriteria);
  row("缺失值", plan.missingDataPlan);
  row("多重比较", plan.multiplicityPlan);
  const tag = (p: NumberedPoint) => (p.rq ? `（${p.rq}）` : "");
  let block = 0;
  const heading = (text: string) => { block += 1; lines.push("", `### ${"一二三四"[block - 1]}、${text}`); };
  if (key.length) {
    heading("关键决定（会改变结论，请逐项看）");
    for (const p of key) {
      lines.push("", `${MARK_PSYCLAW} **D${p.n}**${tag(p)} ${shownQuestion(p.question)}`);
      if (p.why) lines.push(`选哪个会改变：${p.why}`);
      p.options!.forEach((o, i) => lines.push(`${i + 1}) ${o}${i + 1 === p.recommended ? "（推荐）" : ""}`));
    }
  }
  if (rest.length) {
    heading(key.length ? "其余待你定的（不写就按推荐）" : "待你定的（不写就按推荐）");
    for (const p of rest) {
      const others = p.options!.map((o, i) => ({ o, i })).filter(({ i }) => i + 1 !== p.recommended).map(({ o, i }) => `${i + 1}) ${o}`);
      lines.push(`- ${MARK_PSYCLAW} **D${p.n}**${tag(p)} ${shownQuestion(p.question)}：推荐 ${p.recommended}) ${p.options![p.recommended! - 1]}${others.length ? `；也可以 ${others.join("；")}` : ""}`);
    }
  }
  if (additions.length) {
    heading("我打算补的分析（不需要的说一声）");
    for (const a of additions) lines.push(`- ${MARK_PSYCLAW} ${a.analysis}：${a.reason}`);
  }
  if (settled.length) {
    // 12-01: the settled points are not listed here any more. A long list was retold by the model as one line
    // ("◐ D7–D27：…，不再问你") and approved unread; the review panel shows each point with its basis and
    // alternatives, read from the decision record, before the analysis starts (and on /review at any time).
    heading("已定下的（你批准方案时会打开审阅面板，每条都能看依据、同意或改选）");
    const yours = settled.filter((p) => decisionMark(p.by) === MARK_YOU);
    const conv = settled.filter((p) => decisionMark(p.by) === MARK_CONVENTION);
    const span = (ps: NumberedPoint[]) => ps.map((p) => `D${p.n}`).join("、");
    if (yours.length) lines.push(`- ${MARK_YOU} 按你说过的或材料定下的 ${yours.length} 条：${span(yours)}`);
    if (conv.length) lines.push(`- ${MARK_CONVENTION} 按惯例定下的 ${conv.length} 条：${span(conv)}`);
    lines.push("- 随时输入 /review 打开审阅面板。");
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
