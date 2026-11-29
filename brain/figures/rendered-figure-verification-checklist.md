---
type: checklist
id: figures/rendered-figure-verification-checklist
title: "Rendered-figure verification checklist"
applies_to: ["figure"]
sources:
  - skill: "ars/academic-paper/references/vlm_figure_verification.md"
    hash: 46bba9f1e866714f
status: confirmed
updated_at: 2026-11-29
---

This page lists what to inspect in a rendered figure image, catching faults that source-code review cannot reveal: clipped labels, colliding text, plotted values that disagree with the data, misleading axis ranges.

**Data fidelity**
- A mark labelled 45% sits at roughly 45% of the axis range.
- Every series, category and group in the data appears; none silently dropped.
- Error bars and confidence intervals look plausible in scale, neither flattened nor inflated.

**APA 7 elements**
- Both axes carry descriptive labels that include units.
- Multi-series figures have a readable legend.
- Figure number in bold, title in italic title case, placed above the image.
- No text smaller than 8 pt at the size the figure will be printed.

**Visual quality**
- Nothing truncated, overlapping or cut off at the edges.
- No two series in visually identical colours.
- No chart junk: 3D effects, redundant gridlines, decorative shading.

Match effort to complexity: multi-panel, many-category and statistical plots deserve a full pass; a single simple bar or line chart can be spot-checked. Allow at most two repair rounds. If a fault survives them, flag it for author review and record the caveat in the caption note rather than iterating further.

Related: [[figures/apa7-figure-design-principles]] [[figures/accessible-color-and-encoding]] [[figures/common-figure-pitfalls]] [[figures/uncertainty-and-effect-displays]]
