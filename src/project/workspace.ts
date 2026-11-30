import { RESIDENT_METHOD_RULES } from "../analysis/method-rules.js";
import { ensureProjectDirectories } from "../project/paths.js";

export const PSYCLAW_MD = "psyclaw.md" as const;
export const ANALYSIS_HANDOFF = "notes/HANDOFF.md" as const;
export const ANALYSIS_PLAN_TEMPLATE = "notes/plan.md" as const;

/** Starting plan with the analysis-plan hypotheses-to-models table already laid out. */
export function defaultAnalysisPlan(): string {
  return [
    "# Analysis plan",
    "",
    "## Hypotheses to models",
    "",
    "One row per hypothesis and one per exploratory variable. Scope as worded: whole sample, restricted to <group>, moderation, or exploratory, no direction.",
    `Standing method rules: ${RESIDENT_METHOD_RULES}`,
    "Topic detail (change scores, interactions, mediation, multilevel models, SEM, reporting) is injected with the matching method skill. Do not re-derive it when that block is present.",
    "",
    "| ID | Scope as worded | Outcome | Focal term | Implied tests | Status |",
    "| --- | --- | --- | --- | --- | --- |",
    "",
    "## Decisions",
    "",
    "Every analytic fork is one decision in the project's decision record (.psyclaw/decisions.jsonl); code writes notes/decisions.md and the plan's Decisions section from it. Settle each before running any outcome model: sample and exclusion rules, coding and scoring keys, unit of analysis, groups analysed separately or pooled, model family and estimator, random effects and covariates, missing data, alpha, multiplicity family and method, criteria for support.",
    "Ask the researcher with psyclaw_ask when the brief and data leave a fork open and reasonable analysts differ; a framework default does not settle it. Record what the brief settles (by brief, with the quote) and what a convention settles (by analyst, with the reason) with psyclaw_decide. Alpha, tails, multiplicity and support rules are declarations: record them by analyst, do not ask.",
    "Without a researcher to ask, make the option closest to the brief's wording primary, run the main alternative as a labelled sensitivity analysis, and report both when their conclusions differ. A later change is a deviation: record it with psyclaw_decide (same id) and its reason.",
    "",
    "## Variables and coding",
    "",
    "## Multiplicity and robustness",
    "",
  ].join("\n");
}

/**
 * Does not run academic-grill or force a separate run command.
 */
export async function scaffoldWorkspace(root: string, options?: { label?: string }): Promise<{
  root: string;
  psyclawMd: string;
  handoff: string;
}> {
  // No psyclaw.md (11-30): nothing read it. The workspace is .psyclaw/project.json; long-standing project
  // requirements are project rules (.psyclaw/rules/). notes/HANDOFF.md is written when a plan completes; notes/plan.md when the first analysis plan opens.
  await ensureProjectDirectories(root);
  return { root, psyclawMd: PSYCLAW_MD, handoff: ANALYSIS_HANDOFF };
}
