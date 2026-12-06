---
type: catalog
id: catalog/model
title: "Alternatives catalog: which model is fitted and how"
applies_to: ["plan", "fork-check"]
fields: ["model.family", "model.level", "model.pooling", "model.random", "model.estimator"]
sources:
  - ref: "Liddell & Kruschke (2018). Analyzing ordinal data with metric models: What could possibly go wrong? Journal of Experimental Social Psychology, 79, 328-348"
  - ref: "Bürkner & Vuorre (2019). Ordinal regression models in psychology: A tutorial. Advances in Methods and Practices in Psychological Science, 2(1), 77-101"
  - ref: "Judd, Westfall & Kenny (2012). Treating stimuli as a random factor in social psychology. Journal of Personality and Social Psychology, 103(1), 54-69"
  - ref: "Barr, Levy, Scheepers & Tily (2013). Random effects structure for confirmatory hypothesis testing: Keep it maximal. Journal of Memory and Language, 68(3), 255-278"
  - ref: "Matuschek, Kliegl, Vasishth, Baayen & Bates (2017). Balancing Type I error and power in linear mixed models. Journal of Memory and Language, 94, 305-315"
  - ref: "Firth (1993). Bias reduction of maximum likelihood estimates. Biometrika, 80(1), 27-38"
  - ref: "Heinze & Schemper (2002). A solution to the problem of separation in logistic regression. Statistics in Medicine, 21(16), 2409-2419"
  - ref: "Hubbard et al. (2010). To GEE or not to GEE. Epidemiology, 21(4), 467-474"
  - ref: "Gelman & Hill (2007). Data analysis using regression and multilevel/hierarchical models. Cambridge University Press"
status: draft
updated_at: 2026-12-06
---

## model.family

- Ordinal outcome: cumulative-link (ordinal logistic) model vs linear model on the scores; multinomial vs ordinal for unordered categories.
- Binary outcome: logistic vs linear probability model.
- Counts: Poisson vs negative binomial.
- Usually: technique.

## model.level

- Aggregate trials to one score per participant and condition vs fit trial-level data with a mixed model.
- Usually: technique.

## model.pooling

- Fit each group separately vs one pooled model with group interactions or shared parameters (a pooled model shares the residual variance and covariate slopes across groups).
- Usually: technique; design when the hypothesis is stated within one group.

## model.random

- Random intercepts only vs adding random slopes for the within-unit predictors that are tested; maximal structure reduced only when the fit fails.
- Software defaults: statsmodels `mixedlm(...).fit()` and R `lmer` use REML unless told otherwise; compare fixed effects across models with ML.
- Usually: technique.

## model.estimator

- Logistic regression with separation or few events: ordinary maximum likelihood vs Firth's penalized likelihood vs L2-penalized (ridge) regression.
- Software defaults: statsmodels `Logit` is unpenalized ML and fails or gives huge estimates under separation; scikit-learn `LogisticRegression` applies an L2 penalty with C = 1 unless told otherwise.
- Repeated measures: GEE (population-averaged, robust standard errors by default in statsmodels) vs GLMM (subject-specific).
- Mixed models: REML vs ML.
- Usually: technique.

Related: [[decisions/computational-model-fitting]], [[decisions/reaction-time-analysis]], [[validity/nonindependence-and-aggregation]].
