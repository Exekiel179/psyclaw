---
type: catalog
id: catalog/coding
title: "Alternatives catalog: how categorical predictors are coded"
applies_to: ["plan", "fork-check"]
fields: ["coding.reference", "coding.contrast"]
sources:
  - ref: "Schad, Vasishth, Hohenstein & Kliegl (2020). How to capitalize on a priori contrasts in linear (mixed) models: A tutorial. Journal of Memory and Language, 110, 104038"
  - ref: "Aiken & West (1991). Multiple regression: Testing and interpreting interactions. Sage"
status: draft
updated_at: 2026-12-06
---

## coding.reference

- Each level in turn as the reference level. In a model with interactions, every lower-order coefficient is a simple effect inside the reference level, so the reference decides which simple effect a hypothesis test reads.
- Software defaults: statsmodels and patsy `C(x)` and R factors use the first level in sorted order as the reference unless told otherwise.
- When both references are defensible and the hypothesis names a group, test the effect inside that group directly, or report both.
- Usually: intent: ask the researcher (12-07, user); design when the materials name a baseline group.

## coding.contrast

- Dummy (treatment) coding vs effect (sum) coding. With interactions, dummy coding gives simple effects and effect coding gives effects averaged over the other factor's levels.
- Type III sums of squares are only meaningful with sum-to-zero contrasts.
- Usually: technique.

Related: [[validity/scale-dependent-interactions]].
