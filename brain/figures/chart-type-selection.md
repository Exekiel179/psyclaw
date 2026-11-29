---
type: guideline
id: figures/chart-type-selection
title: "Chart type selection by data and question"
applies_to: ["figure"]
sources:
  - skill: "ars/academic-paper/references/statistical_visualization_standards.md"
    hash: 8de7783763d00cee
status: confirmed
updated_at: 2026-11-29
---

This page is for matching a research question and data shape to a defensible chart type.

- Categories with magnitudes: bar chart; grouped or stacked bars for group comparisons. Use horizontal bars for long labels.
- One continuous variable: histogram with optional density curve. Two to five groups: boxplot or violin plot rather than a bar chart of means alone.
- Two continuous variables: scatterplot, with a regression line when a relationship is modeled.
- Time trends: line chart for about one to five series; small multiples for more than five; avoid one crowded spaghetti plot.
- Many-variable relationships: correlation heatmap.
- Meta-analysis: forest plot for effect sizes with confidence intervals; funnel plot to inspect publication bias.
- Composition of a whole: stacked bar; geographic patterns: choropleth.

Avoid pie charts, 3D charts, dual y-axes, and 3D bars. Do not visualize fewer than three data points, a single mean or percentage, or data already shown in a table; use prose or a table instead. If explaining the chart takes more than two sentences, a table is probably better.

See [[figures/common-figure-pitfalls]] and [[figures/uncertainty-and-effect-displays]].
