---
type: catalog
id: catalog/predictors
title: "Alternatives catalog: which predictors enter and how"
applies_to: ["plan", "fork-check"]
fields: ["predictor.centring", "predictor.form", "predictor.terms", "predictor.entry", "covariates.set"]
sources:
  - ref: "Enders & Tofighi (2007). Centering predictor variables in cross-sectional multilevel models: A new look at an old issue. Psychological Methods, 12(2), 121-138"
  - ref: "Aiken & West (1991). Multiple regression: Testing and interpreting interactions. Sage"
  - ref: "Liddell & Kruschke (2018). Analyzing ordinal data with metric models: What could possibly go wrong? Journal of Experimental Social Psychology, 79, 328-348"
  - ref: "MacCallum, Zhang, Preacher & Rucker (2002). On the practice of dichotomization of quantitative variables. Psychological Methods, 7(1), 19-40"
  - ref: "Simmons, Nelson & Simonsohn (2011). False-positive psychology. Psychological Science, 22(11), 1359-1366"
  - ref: "Wysocki, Lawson & Rhemtulla (2022). Statistical control requires causal justification. Advances in Methods and Practices in Psychological Science, 5(2)"
status: draft
updated_at: 2026-12-06
---

## predictor.centring

- No centring; grand-mean centring on all available cases; centring on the cases that enter the model (complete cases); group-mean centring in multilevel data.
- Mean-centring vs standardizing (z-scores): standardizing rescales coefficients but leaves their p values and the interaction test unchanged in OLS.
- In a model with interactions, the centring point decides where lower-order effects are evaluated, so centring on a different sample can change their tests.
- Usually: technique.

## predictor.form

- An ordinal or discrete predictor entered as linear (one slope) vs as categorical (one contrast per level); dichotomizing a continuous predictor is a weak alternative and should not be preferred.
- Usually: technique; intent when the hypothesis names a dose-response or specific contrasts.

## predictor.terms

- With an interaction, include all lower-order terms (main effects and lower-order interactions) vs only the terms the materials list.
- Main effect of a moderator added or left out when the materials list only its interaction.
- Usually: technique.

## predictor.entry

- Several predictors entered together in one model (unique effects) vs in separate models (one at a time, total effects).
- Usually: technique; intent when the hypothesis is about unique contributions.

## covariates.set

- The covariate set the materials name; the same set plus or minus one covariate; no covariates as a robustness check.
- A covariate measured after the manipulation, or one that may be affected by the predictor, should not be added without a causal reason.
- Usually: technique when the materials are silent; intent when they name covariates.

Related: [[validity/post-treatment-conditioning]], [[validity/scale-dependent-interactions]].
