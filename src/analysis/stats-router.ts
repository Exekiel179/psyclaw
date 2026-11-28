/**
 * Analysis-mode stats intent router.
 * When matched in analysis mode, soft-takeover into the analysis-plan skill.
 * Does not compete with academic ARS soft-routing.
 */
import { invokeSkill } from "../session/skill-invoke.js";
import { mentionsLoadedSkill, methodTopicsIn, type MethodTopic } from "./method-rules.js";

export interface StatsIntentMatch {
  kind: "stats-analysis";
  reason: string;
  topics: MethodTopic[];
}

const STATS_INTENT = /统计|分析数据|数据分析|跑(一下)?(检验|回归|方差|anova|相关)|t\s*检验|方差分析|回归分析|中介|调节|SEM|因子(分析)?|生存分析|功效|样本量|描述统计|探索性|EDA|analysis plan|统计方案|帮我分析|看一下(这个)?数据|dataset|csv|\.sav\b|独立样本|配对样本|重复测量|混合设计|多层(模型|线性)|meta[- ]?analysis|元分析|分析(一下)?(这|那)?(份|个|些|组)?(数据|结果|变量)|(做|跑)(个|一个|一下)?(正式|统计|数据)?分析|正式分析|(有没有|是否有|是否存在)(显著)?(的)?(差异|差别|区别|效应|关系|相关)|差异(是否|大不大)?显著|显著(性|吗|不显著)|(能不能|能否|是否)(显著)?预测|预测.{0,12}(吗|么)|比较.{0,16}(组|条件|被试)|(两|三|多|各)组.{0,10}(差异|差别|比较)|相关(性|分析|系数)|检验|效应量|回归|方差|\.xlsx\b|\.dta\b|\.rds\b|\.fif\b|\bstatistic|\bregression|\bANOVA\b|\bt-test\b|analy[sz]e (this|the|my) data|分析.{0,30}(数据|脑电|脑磁|信号|量表|问卷)|\b(EEG|MEG|ERP|fNIRS|MNE|fMRI)\b/i;

const EXPLICIT_SKIP = /^\/(?:skill:|plan\b|ars(?:-|\b)|init\b|check\b|create\b|secret\b|prefs\b|mcp\b|agents\b|provider\b|panel\b|help\b)/i;

const CONCEPT_QUESTION = /^(什么是|啥是|解释一下|讲讲|介绍一下|请问什么|what (is|are)|explain\b)|是什么意思|是什么[?？]?$|有什么区别[?？]?$/i;
const DATA_REFERENCE = /数据|data\b|\.(csv|sav|xlsx|dta|rds|fif)\b|这份|我的/i;

/** Academic writing intents should not steal analysis-plan takeover. */
const ACADEMIC_DOMINANT = /写论文|成稿|审稿|文献综述|润色终稿|\/ars-|academic-paper|同行评审/i;

export function resolveStatsIntent(
  text: string,
  options: { userSkillNames?: readonly string[] } = {},
): StatsIntentMatch | null {
  const trimmed = text.trim();
  if (!trimmed || EXPLICIT_SKIP.test(trimmed)) return null;
  if (mentionsLoadedSkill(trimmed, options.userSkillNames ?? [])) return null;
  if (ACADEMIC_DOMINANT.test(trimmed) && !/先分析|先跑|数据分析|统计方案/.test(trimmed)) return null;
  // A question about a concept ("什么是回归", "what is a t-test") is not a request to analyse data.
  if (CONCEPT_QUESTION.test(trimmed) && !DATA_REFERENCE.test(trimmed)) return null;
  if (!STATS_INTENT.test(trimmed)) return null;
  return { kind: "stats-analysis", reason: "statistical / data-analysis intent", topics: methodTopicsIn(trimmed) };
}

export function formatAnalysisPlanTakeover(userText: string, methodBlock?: string, options: { skillLoaded?: boolean } = {}): string {
  return invokeSkill("analysis-plan", [
    "Analysis-plan soft takeover. Follow the analysis-plan skill stages now; do not ask the user to retype /skill:analysis-plan.",
    "Do not start academic/ARS writing. Do not invent numerical results.",
    "Execution: check each step as you go in a session that keeps data in memory (use a configured MCP whenever one fits the data, e.g. MNE MCP for EEG/MEG; local scripts only when none fits), then collect the working steps into one reproducible script under analysis/scripts/ that saves and reuses step results; run it with psyclaw_run_analysis (args, interpreter) rather than bash.",
    "Per-analysis choice cards (psyclaw_ask) are mandatory; code records each answer. Soft「可以」settles only the current card.",
    "Running the confirmatory scripts needs the researcher's approval of the whole plan once every choice is settled; a plain yes (「可以」「批准」) is enough (unless /plan auto).",
    "Do not auto-start /check quick or /check full — ask first.",
    "Record the proposal with psyclaw_plan action=submit when it is ready; the researcher approves with a plain yes once no decision is open. The confirmatory run waits for that approval.",
    "When a method-skill block is present, follow that body for the topic. It is already in this turn; do not skip it because a skill file was not opened.",
    ...(methodBlock ? ["", methodBlock] : []),
    "User request:",
    userText.trim(),
  ].join("\n"), options.skillLoaded === true);
}

/** System-prompt contract for analysis sticky mode. */
export function analysisSoftRoutePrompt(): string {
  return [
    "## Analysis soft-route (stats plan)",
    "In research mode, clear statistical / data-analysis intents soft-takeover into `/skill:analysis-plan` without waiting for an explicit slash from the user.",
    "Stages: clarify + light EDA → **per-analysis choices** (first option = concrete new method; 「已经足够」only as last option) → each card settles its own choice → plan approval (a plain yes once all choices are settled) → execute → ask before /check quick|/check full → handoff.",
    "If the researcher ran `/plan auto`, the plan approval is skipped but every result must disclose 未经人审批.",
    "Do not merge this with academic/ARS planning. After an accepted/completed plan (and results), update `analysis/HANDOFF.md` before writing the paper.",
    "Explicit `/skill:` or `/plan` always wins over soft routing. A request that names a loaded user skill is not taken over. Academic writing intents go to the ARS routes instead.",
    "Never auto-initiate `/check quick` or `/check full`. Propose the block, wait for explicit user agreement, then run. Final human Panel/choice-card approval still gates completion.",
  ].join("\n");
}
