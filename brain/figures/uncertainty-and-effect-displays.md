---
type: guideline
id: figures/uncertainty-and-effect-displays
title: "Displaying uncertainty and effect estimates"
applies_to: ["figure"]
sources:
  - skill: "ars/academic-paper/references/statistical_visualization_standards.md"
    hash: 8de7783763d00cee
status: confirmed
updated_at: 2026-11-29
---

This page is for showing uncertainty and effect estimates honestly in figures.

- For group means, add error bars for SD, SE, or 95% CI and state which measure the bars represent in the caption.
- For distributions with two to five groups, prefer boxplots or violin plots over bars of means alone; boxplots show median, interquartile range, and outliers.
- For meta-analysis, use a forest plot: each study shows its effect size and confidence interval, with an overall estimate marked distinctly (often a diamond) and a vertical null-effect line.
- To inspect publication bias, use a funnel plot with effect size on the x-axis and standard error on the y-axis, plus a 95% pseudo-confidence region around the mean effect.
- For scatterplots with a fitted relationship, show the regression line and its confidence band; report the fitted equation and correlation where useful.
- For correlation matrices, annotate coefficients and keep the color scale centered at zero.
- Never hide uncertainty to make differences look larger; if uncertainty cannot be estimated, say so.

See [[figures/apa7-figure-design-principles]] and [[figures/chart-type-selection]].
