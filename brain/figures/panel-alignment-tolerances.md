---
type: checklist
id: figures/panel-alignment-tolerances
title: "Panel alignment tolerances for comparable multi-panel figures"
applies_to: ["figure"]
sources:
  - skill: "nature-skills/skills/nature-figure/SKILL.md"
    hash: cf441e634da4b266
status: confirmed
updated_at: 2026-11-29
---

This checklist defines when panels in a multi-panel figure are aligned closely enough for submission. Measure the final rendered plot-area rectangles, not the nominal layout values. Use a default physical tolerance of 1.5 pt for shared edges, panel widths, panel heights, panel-label anchors, and repeated gutters. Comparable panels arranged in a horizontal row of equal grid span must have equal final plot-area widths as well as equal heights and gutters; visual approximation is not sufficient. Structured unequal-span grids—such as two stacked panels beside one panel spanning both rows, in either column—should be inferred from shared grid start and stop boundaries and checked automatically. Intentional unequal widths require a recorded exemption with a reason; do not loosen the global tolerance to hide one design exception. Nested grids, free-positioned hero panels, insets, and colorbars may be excluded only through explicit comparable groups or a recorded exemption. If alignment cannot be measured, do not claim that it passed. Block delivery when shared edges or gutters fail the tolerance, then re-export and re-check. Related pages: [[figures/rendered-figure-verification-checklist]], [[figures/multipanel-evidence-architecture]], [[figures/figure-contract-and-evidence-logic]].
