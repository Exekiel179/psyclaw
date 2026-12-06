---
type: guideline
id: methods/questionnaire-preprocessing
title: "Questionnaire (survey, scale) data: preprocessing order and defaults"
applies_to: ["plan", "analysis", "report"]
sources:
  - ref: "Meade & Craig (2012). Identifying careless responses in survey data. Psychological Methods, 17(3), 437-455"
  - ref: "Curran (2016). Methods for the detection of carelessly invalid responses in survey data. Journal of Experimental Social Psychology, 66, 4-19"
  - ref: "McNeish (2018). Thanks coefficient alpha, we'll take it from here. Psychological Methods, 23(3), 412-433"
  - ref: "Flake & Fried (2020). Measurement schmeasurement: Questionable measurement practices and how to avoid them. Advances in Methods and Practices in Psychological Science, 3(4), 456-465"
  - ref: "Schafer & Graham (2002). Missing data: Our view of the state of the art. Psychological Methods, 7(2), 147-177"
  - ref: "Aguinis, Gottfredson & Joo (2013). Best-practice recommendations for defining, identifying, and handling outliers. Organizational Research Methods, 16(2), 270-301"
  - ref: "Leys, Ley, Klein, Bernard & Licata (2013). Detecting outliers: Do not use standard deviation around the mean, use absolute deviation around the median. Journal of Experimental Social Psychology, 49(4), 764-766"
  - ref: "Leys, Delacre, Mora, Lakens & Ley (2019). How to classify, detect, and manage univariate and multivariate outliers, with emphasis on pre-registration. International Review of Social Psychology, 32(1), 5"
status: confirmed
updated_at: 2026-12-07
---

For survey and scale data, one row per respondent (or per respondent and wave). The study's own design (preregistration, methods text, codebook) always comes first; the defaults below are for a step the design does not settle, and each such step is reported as a default with the result of its alternative ([[methods/decision-principles]]).

With 决定核对 on, research mode asks these steps as fixed procedure points of the plan (tag 〔固定流程:questionnaire.<key>〕) before the analysis. Leave out a step that cannot apply (no attention items in the survey: skip that step).

The usual order; each step works on what the previous ones left:

1. **Invalid responses** (invalid): leave out technical failures, incomplete and repeated submissions that the data or codebook flag; report how many; the analysis with them as a supplementary result.
2. **Attention checks** (attention): when the survey has instructed-response or bogus items, the main analysis keeps everyone and the analysis without those who failed is the supplementary result, unless the design says to exclude them. Attention checks are a question asked before the analysis, not a choice to search for afterwards.
3. **Completion time** (response_time): no one is excluded for answering fast, unless the design sets a threshold.
4. **Straightlining** (straightlining): no one is excluded for identical answers across items, unless the design says so. Careless-responding indices (long-string, even-odd consistency, Mahalanobis distance) are screening tools whose cut-offs vary (Meade & Craig, 2012; Curran, 2016).
5. **Reverse-keyed items** (reverse): reverse-score as the codebook says; ask about any scale the codebook does not cover.
6. **Scale scores** (aggregate): the mean of the items, computed when no more than 20% of a scale's items are missing.
7. **Reliability** (reliability): report both coefficient alpha and omega; alpha assumes equal loadings, omega does not (McNeish, 2018). Report how each scale was scored and any change to a published scale (Flake & Fried, 2020).
8. **Missing data** (missing): complete-case analysis as the main result, multiple imputation as a sensitivity analysis. Say how much is missing per variable. Multiple imputation and full-information maximum likelihood are the principled methods when data are missing at random (Schafer & Graham, 2002).
9. **Outliers** (outliers): the main analysis keeps them; the analysis after the outlier rule is the sensitivity result (Leys et al., 2019: a rule that was not preregistered is reported with and without it). For roughly symmetric scores, the rule is median ± 2.5 × MAD (Leys et al., 2013), not mean ± SD; it is not for response times ([[methods/behavioural-task-preprocessing]]). Define, identify and handle outliers in that order, and say which kind each is (Aguinis et al., 2013).

Report, per step: how many respondents each step removed, in this order, and which steps the design fixed and which followed a default. Every step that followed a default gets its supplementary result next to the main one; if the two disagree, say so.
