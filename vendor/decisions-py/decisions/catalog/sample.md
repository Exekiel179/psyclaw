---
type: catalog
id: catalog/sample
title: "Alternatives catalog: who is in the sample"
applies_to: ["plan", "fork-check"]
fields: ["sample.quality_exclusion", "sample.outliers", "sample.missing", "sample.other_exclusion", "sample.subgroup", "sample.scope"]
sources:
  - ref: "Meade & Craig (2012). Identifying careless responses in survey data. Psychological Methods, 17(3), 437-455"
  - ref: "Curran (2016). Methods for the detection of carelessly invalid responses in survey data. Journal of Experimental Social Psychology, 66, 4-19"
  - ref: "Leys, Ley, Klein, Bernard & Licata (2013). Detecting outliers: Do not use standard deviation around the mean, use absolute deviation around the median. Journal of Experimental Social Psychology, 49(4), 764-766"
  - ref: "Aguinis, Gottfredson & Joo (2013). Best-practice recommendations for defining, identifying, and handling outliers. Organizational Research Methods, 16(2), 270-301"
  - ref: "Schafer & Graham (2002). Missing data: Our view of the state of the art. Psychological Methods, 7(2), 147-177"
  - ref: "Ratcliff (1993). Methods for dealing with reaction time outliers. Psychological Bulletin, 114(3), 510-532"
  - ref: "Leys, Delacre, Mora, Lakens & Ley (2019). How to classify, detect, and manage univariate and multivariate outliers, with emphasis on pre-registration. International Review of Social Psychology, 32(1), 5"
  - ref: "Berger & Kiefer (2021). Comparison of different response time outlier exclusion methods: A simulation study. Frontiers in Psychology, 12, 675558"
status: draft
updated_at: 2026-12-07
---

Each section lists approaches a competent analyst would seriously use. They are alternatives to re-run, not recommendations. "Usually" says who normally decides: the researcher (design or intent) or the analyst (technique).

## sample.quality_exclusion

- Follow the rule designed before data collection (which checks, how many failures exclude).
- No design: exclude no one in the main analysis; report the analysis with the exclusion as a supplementary result.
- Common variants: exclude on any failed attention check vs on all failed; minimum completion time; straightlining across a full page; technical failures flagged in the data.
- Behavioural tasks: participants whose accuracy is not above chance; technical failures and incomplete sessions; participants who lost too many trials after trimming.
- Usually: design. On questionnaire and behavioural-task data this is asked through the fixed templates in step 1 and not searched for afterwards.

## sample.outliers

- No treatment.
- Winsorize or trim at a stated rule: median ± k × MAD (k = 2.5 or 3), mean ± 3 SD, fixed percentiles.
- Exclude cases beyond the rule instead of winsorizing.
- Robust z based on the MAD is preferable to SD-based rules when the outliers inflate the SD, for roughly symmetric scores (Leys et al., 2013). Not for raw response times: there MAD and IQR rules inflated Type I errors (Berger & Kiefer, 2021); see trials.rt_trimming.
- When the rule was not preregistered, report the analysis with and without the outliers (Leys et al., 2019).
- Usually: technique, unless the materials or a preregistration fix the rule.

## sample.missing

- Complete cases (listwise deletion), per model or once for all models.
- Available-case scale scores (mean of answered items) before listwise deletion.
- Multiple imputation; full-information maximum likelihood.
- Single mean imputation is not an accepted approach for inference; use it only as a contrast.
- Usually: technique; complete cases with imputation as a sensitivity analysis is a common pairing.

## sample.other_exclusion

- Exclusions by task performance (accuracy below chance, no variance in responses), payment status, or study phase: exclude vs keep.
- Trial-level trimming of response times is its own field: trials.rt_trimming. Chance-level task performance and excessive trial loss are data quality: sample.quality_exclusion.
- Usually: technique, unless the materials state the rule.

## sample.subgroup

- A small or ambiguous subgroup (for example a third category of a grouping variable) can be merged with a neighbouring group, excluded, or analysed separately.
- When both merging and excluding are used in the literature, report both.
- Usually: design (who counts as a group is decided by how the study was built).

## sample.scope

- Which units, states, waves or phases enter the analysis, listed one by one from the materials' definitions.
- Usually: design.

Related: [[validity/careless-responding-and-exclusions]], [[validity/post-treatment-conditioning]].
