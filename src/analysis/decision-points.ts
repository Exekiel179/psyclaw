/**
 * Decision check after a run: the analytic forks live in the project's one decision
 * record (`.psyclaw/decisions.jsonl`, see research/decisions.ts). This module only reads
 * that record and returns a short, non-blocking reminder; it never blocks a run.
 */
import { access } from "node:fs/promises";
import { resolve } from "node:path";
import { readDecisions, type Decision } from "../research/decisions.js";

const PLAN_PATH = "analysis/plans/plan.md";
const VERDICT_RULE = /\b(alpha|tails?|tailed|multiplicity|multiple[- ]comparisons?|equivalence|support)\b|α|单双尾|多重比较|显著性水平|支持/i;

/** Findings for the decision record; empty when nothing is missing or open. */
export function checkDecisions(decisions: Decision[]): string[] {
  const findings: string[] = [];
  if (decisions.length === 0) {
    findings.push("No decisions recorded: record each analytic fork with psyclaw_decide, or ask the researcher with psyclaw_ask.");
    findings.push("No verdict rules recorded: record alpha, the multiplicity family and what counts as support (by analyst) before running outcome models.");
    return findings;
  }
  const open = decisions.filter((d) => d.status === "open");
  if (open.length > 0) {
    findings.push(`${open.length} decision(s) still open: ${open.slice(0, 5).map((d) => `${d.id} (${d.question})`).join("; ")}. Results that depend on them are provisional.`);
  }
  if (!decisions.some((d) => VERDICT_RULE.test(`${d.id} ${d.question}`))) {
    findings.push("No verdict rules recorded: record alpha, the multiplicity family and what counts as support (by analyst) before running outcome models.");
  }
  return findings;
}

/** A short reminder for a tool result, only inside a workspace with an analysis plan. */
export async function decisionPointsNotice(root: string): Promise<string | undefined> {
  try {
    await access(resolve(root, PLAN_PATH));
  } catch {
    return undefined;
  }
  const findings = checkDecisions(await readDecisions(root).catch(() => []));
  if (findings.length === 0) return undefined;
  return ["Decision check (notes/decisions.md), not a blocker:", ...findings.map((finding) => `- ${finding}`)].join("\n");
}
