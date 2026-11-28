/**
 * Analysis-mode stats intent router.
 * When matched in analysis mode, soft-takeover into the analysis-plan skill.
 * Does not compete with academic ARS soft-routing.
 */
import { mentionsLoadedSkill, methodTopicsIn, type MethodTopic } from "./method-rules.js";

export interface StatsIntentMatch {
  kind: "stats-analysis";
  reason: string;
  topics: MethodTopic[];
}

const STATS_INTENT = /统计|分析数据|数据分析|跑(一下)?(检验|回归|方差|anova|相关)|t\s*检验|方差分析|回归分析|中介|调节|SEM|因子(分析)?|生存分析|功效|样本量|描述统计|探索性|EDA|analysis plan|统计方案|帮我分析|看一下(这个)?数据|dataset|csv|\.sav\b|独立样本|配对样本|重复测量|混合设计|多层(模型|线性)|meta[- ]?analysis|元分析/i;

const EXPLICIT_SKIP = /^\/(?:skill:|plan\b|ars(?:-|\b)|init\b|check\b|create\b|secret\b|prefs\b|mcp\b|agents\b|provider\b|panel\b|help\b)/i;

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
  if (!STATS_INTENT.test(trimmed)) return null;
  return { kind: "stats-analysis", reason: "statistical / data-analysis intent", topics: methodTopicsIn(trimmed) };
}

export function formatAnalysisPlanTakeover(userText: string, methodBlock?: string): string {
  return [
    "/skill:analysis-plan",
    "",
    "Analysis-plan soft takeover. Follow the analysis-plan skill stages now; do not ask the user to retype /skill:analysis-plan.",
    "Do not start academic/ARS writing. Do not invent numerical results.",
    "Default execution backend: write reproducible scripts under analysis/scripts/ using mature libraries (pandas/pingouin/statsmodels/scipy or R equivalents).",
    "Use MCP only when the user needs a special backend (SPSS/Mplus/MNE/Stata) or explicitly asks.",
    "Per-analysis choice cards (psyclaw_ask) are mandatory; code records each answer. Soft「可以」settles only the current card.",
    "Running the confirmatory scripts needs the researcher's approval of the whole plan once every choice is settled; a plain yes (「可以」「批准」) is enough (unless /plan auto).",
    "Do not auto-start /check quick or /check full — ask first.",
    "Persist structured state with /plan (new|status|confirm|review|run|defer|handoff).",
    "When a method-skill block is present, follow that body for the topic. It is already in this turn; do not skip it because a skill file was not opened.",
    ...(methodBlock ? ["", methodBlock] : []),
    "User request:",
    userText.trim(),
  ].join("\n");
}

/** System-prompt contract for analysis sticky mode. */
export function analysisSoftRoutePrompt(): string {
  return [
    "## Analysis soft-route (stats plan)",
    "In research mode, clear statistical / data-analysis intents soft-takeover into `/skill:analysis-plan` without waiting for an explicit slash from the user.",
    "Stages: clarify + light EDA → **per-analysis choices** (first option = concrete new method; 「已经足够」only as last option) → each card settles its own choice → plan approval (a plain yes once all choices are settled) → execute → ask before /check quick|/check full → handoff.",
    "Optional `/plan auto` skips the plan approval but every result must disclose 未经人审批.",
    "Do not merge this with academic/ARS planning. After an accepted/completed plan (and results), update `analysis/HANDOFF.md` before writing the paper.",
    "Explicit `/skill:` or `/plan` always wins over soft routing. A request that names a loaded user skill is not taken over. Academic writing intents go to the ARS routes instead.",
    "Never auto-initiate `/check quick` or `/check full`. Propose the block, wait for explicit user agreement, then run. Final human Panel/choice-card approval still gates completion.",
  ].join("\n");
}
