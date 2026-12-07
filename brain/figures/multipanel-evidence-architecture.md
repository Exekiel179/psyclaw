---
type: guideline
id: figures/multipanel-evidence-architecture
title: "Multi-panel architecture: one question, complementary panel roles"
applies_to: ["figure"]
sources:
  - skill: "nature-skills/skills/nature-figure/SKILL.md"
    hash: cf441e634da4b266
status: confirmed
updated_at: 2026-11-29
---

This page explains how to structure a multi-panel figure so that the panels build one scientific argument rather than displaying a collection of metrics. A labelled multi-panel figure should answer a single Results-level question. Give each panel a distinct inferential job: for example, an overview or hero panel, a primary effect estimate, a mechanism or mediation panel, a robustness or negative-control panel, and a boundary-condition panel. Panels that differ only by metric or subgroup styling are usually redundant unless they test a separate part of the claim. Order panels so the argument escalates: context first, main claim next, then support, then limits. The hero panel should be the most visually salient and usually the largest, but salience must follow evidential weight, not aesthetic preference. A practical test is removal: if deleting a panel does not weaken the claim, that panel needs a clearer role or should be moved to Extended Data. Keep figure order consistent with the manuscript's Results sequence.

Grid balance and zero orphan panels: avoid leaving a single orphan subplot on the last row (for example, placing 13 subplots in a 4×4 grid leaves 3 empty cells on the bottom right). When the panel count does not divide evenly into a clean grid, prefer (1) splitting into two logically grouped figures (e.g. 6 + 7 or primary + supplementary), (2) choosing a column count that avoids a 1-panel tail (e.g. 5×3 instead of 4×4 for 13 panels), (3) filling the remaining bottom-row cells with a shared legend, sample-size/method summary box, or overview panel, or (4) centering the final row with GridSpec. Always inspect the rendered PNG with `read` to verify balanced spacing, alignment, and zero orphan panels before including it in the report.

Related pages: [[figures/figure-contract-and-evidence-logic]], [[figures/panel-alignment-tolerances]], [[figures/caption-claim-integrity]], [[writing/section-so-what-hierarchy]].
