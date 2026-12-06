---
type: catalog
id: catalog/inference
title: "Alternatives catalog: how a result is tested"
applies_to: ["plan", "fork-check"]
fields: ["inference.se", "inference.test", "inference.sidedness", "inference.multiplicity", "inference.rule"]
sources:
  - ref: "Long & Ervin (2000). Using heteroscedasticity consistent standard errors in the linear regression model. The American Statistician, 54(3), 217-224"
  - ref: "Cameron & Miller (2015). A practitioner's guide to cluster-robust inference. Journal of Human Resources, 50(2), 317-372"
  - ref: "Delacre, Lakens & Leys (2017). Why psychologists should by default use Welch's t-test instead of Student's t-test. International Review of Social Psychology, 30(1), 92-101"
  - ref: "Langsrud (2003). ANOVA for unbalanced data: Use Type II instead of Type III sums of squares. Statistics and Computing, 13, 163-167"
  - ref: "Cho & Abe (2013). Is two-tailed testing for directional research hypotheses tests legitimate? Journal of Business Research, 66(9), 1261-1266"
  - ref: "Holm (1979). A simple sequentially rejective multiple test procedure. Scandinavian Journal of Statistics, 6(2), 65-70"
  - ref: "Benjamini & Hochberg (1995). Controlling the false discovery rate. Journal of the Royal Statistical Society: Series B, 57(1), 289-300"
status: draft
updated_at: 2026-12-06
---

## inference.se

- Conventional OLS standard errors vs heteroscedasticity-consistent ones (HC3 for small samples; HC1 matches Stata's `robust`) vs cluster-robust ones when observations are nested.
- Software defaults: statsmodels `ols(...).fit()` uses conventional (nonrobust) standard errors unless `cov_type` is given.
- Usually: technique.

## inference.test

- Two groups: Welch's vs Student's t-test. Software defaults: scipy `ttest_ind` is Student's (equal variances) unless `equal_var=False`; R `t.test` is Welch's unless `var.equal = TRUE`.
- Association: Pearson vs Spearman correlation.
- Parametric vs rank-based test (t-test vs Mann-Whitney or Wilcoxon).
- Unbalanced ANOVA: Type I vs II vs III sums of squares. Software defaults: statsmodels `anova_lm` uses Type I (sequential) unless `typ` is given.
- Usually: technique.

## inference.sidedness

- Two-sided vs one-sided in the predicted direction. A one-sided test is defensible only when the direction was stated before seeing the data.
- Software defaults: scipy tests are two-sided unless `alternative` is given.
- Usually: technique, built in (12-07, user): two-sided at alpha = .05 unless the materials state a direction; the other side is re-run afterwards.

## inference.multiplicity

- No correction vs Holm vs Bonferroni vs Benjamini-Hochberg (false discovery rate).
- The family: all tests of one hypothesis, all cells of one comparison, or all tests in the study.
- Software defaults: statsmodels `multipletests` uses Holm-Sidak (`method="hs"`) unless `method` is given.
- Usually: technique, built in (12-07, user): Holm within each family of tests that answer one research question, none across separate research questions, corrected and uncorrected p both reported, unless the materials state otherwise.

## inference.rule

- What counts as support: p below alpha; an equivalence or minimum-effect bound; a later step tested only if an earlier one is significant (gatekeeping); all of several tests significant vs any.
- Usually: intent; follow the materials when they state the rule.

Related: [[validity/comparing-variability]], [[validity/guards-main-or-alongside]].
