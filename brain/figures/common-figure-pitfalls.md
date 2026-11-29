---
type: checklist
id: figures/common-figure-pitfalls
title: "Figure pitfalls checklist"
applies_to: ["figure", "review"]
sources:
  - skill: "ars/academic-paper/references/statistical_visualization_standards.md"
    hash: 8de7783763d00cee
status: confirmed
updated_at: 2026-11-29
---

This page is for reviewing a figure before submission and catching errors that weaken or misstate the evidence.

Critical checks:
- [ ] No pie charts; use bars instead.
- [ ] No 3D charts or 3D bars; perspective distorts values.
- [ ] No dual y-axes; split into panels instead.
- [ ] No rainbow colormap; use viridis, cividis, or a qualitative palette.
- [ ] No unmarked truncated y-axis; start at zero or mark a break clearly.
- [ ] Mean comparisons show SD, SE, or 95% CI bars, defined in the caption.
- [ ] Decorative chartjunk is removed; data ink is maximized.

Subtle checks:
- [ ] Histogram bins are equal width.
- [ ] Labels do not overlap at print size; rotate, abbreviate, or reduce categories.
- [ ] No more than eight categorical colors; group or facet instead.
- [ ] The legend sits close to the data or direct labels are used.
- [ ] Aspect ratio is deliberate: 4:3 by default, 16:9 for time series; avoid distortion.

Link to [[figures/chart-type-selection]] and [[figures/accessible-color-and-encoding]].
