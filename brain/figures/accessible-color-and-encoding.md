---
type: guideline
id: figures/accessible-color-and-encoding
title: "Accessible color palettes and visual encoding"
applies_to: ["figure"]
sources:
  - skill: "ars/academic-paper/references/statistical_visualization_standards.md"
    hash: 8de7783763d00cee
status: confirmed
updated_at: 2026-11-29
---

This page is for choosing figure colors that remain readable in print, on screen, and for colorblind readers.

- Use a perceptually uniform sequential palette for ordered values. Viridis runs from dark purple #440154 through green #1FA187 to yellow #FDE725; cividis runs from #00204D to #FFE945 and is optimized for deuteranopia and protanopia.
- Use a qualitative palette for categories, capped at eight groups. Tol's set is blue #0077BB, cyan #33BBEE, teal #009988, orange #EE7733, red #CC3311, magenta #EE3377, grey #BBBBBB, and black #000000.
- Use a blue–white–red diverging scale for signed differences or correlations, for example #2166AC, #F7F7F7, and #B2182B; keep zero at the light center.
- Do not encode meaning by hue alone; add shape, line style, pattern, or direct labels.
- Keep non-text contrast at least 3:1 (WCAG AA); check a grayscale proof and a colorblind simulation before finalizing.
- Avoid rainbow scales, more than eight categorical colors, and legends that sit far from the data.

See [[figures/apa7-figure-design-principles]] for caption and typography rules, and [[figures/common-figure-pitfalls]] for review checks.
