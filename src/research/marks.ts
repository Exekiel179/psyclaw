/**
 * Decision marks (visual identity, 11-30): one glyph says who settled a decision, everywhere it appears —
 * the plan message, the review panel before a run, 做法对照, the Panel. Solid = you (your words or your
 * materials), hollow = PsyClaw (a proposal, or an analysis it added), half = a field convention.
 */
export type MarkSource = "researcher" | "brief" | "analyst" | "added" | "open" | string | undefined;

export const MARK_YOU = "●";
export const MARK_PSYCLAW = "○";
export const MARK_CONVENTION = "◐";

export function decisionMark(by: MarkSource): string {
  if (by === "researcher" || by === "brief") return MARK_YOU;
  if (by === "analyst") return MARK_CONVENTION;
  return MARK_PSYCLAW;
}

export const MARK_LEGEND = `${MARK_YOU} 你定的　${MARK_PSYCLAW} PsyClaw 提的或补的　${MARK_CONVENTION} 惯例`;
