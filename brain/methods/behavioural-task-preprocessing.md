---
type: guideline
id: methods/behavioural-task-preprocessing
title: "Behavioural-task data (trial-level response times and accuracy): preprocessing order and defaults"
applies_to: ["plan", "analysis", "report"]
sources:
  - ref: "Ratcliff (1993). Methods for dealing with reaction time outliers. Psychological Bulletin, 114(3), 510-532"
  - ref: "Ulrich & Miller (1994). Effects of truncation on reaction time analysis. Journal of Experimental Psychology: General, 123(1), 34-80"
  - ref: "Van Selst & Jolicoeur (1994). A solution to the effect of sample size on outlier elimination. Quarterly Journal of Experimental Psychology, 47A(3), 631-650"
  - ref: "Baayen & Milin (2010). Analyzing reaction times. International Journal of Psychological Research, 3(2), 12-28"
  - ref: "Berger & Kiefer (2021). Comparison of different response time outlier exclusion methods: A simulation study. Frontiers in Psychology, 12, 675558"
  - ref: "André (2022). Outlier exclusion procedures must be blind to the researcher's hypothesis. Journal of Experimental Psychology: General, 151(1), 213-223"
  - ref: "Karch (2023). Outliers may not be automatically removed. Journal of Experimental Psychology: General, 152(6), 1735-1753"
  - ref: "Miller (2023). Outlier exclusion procedures for reaction time analysis: The cures are generally worse than the disease. Journal of Experimental Psychology: General, 152(11). https://doi.org/10.1037/xge0001450"
  - ref: "Miller (1988). A warning about median reaction time. Journal of Experimental Psychology: Human Perception and Performance, 14(3), 539-543"
  - ref: "Miller (2020). Another warning about median reaction time. Meta-Psychology, 4, MP.2020.2472"
  - ref: "Rousselet & Wilcox (2020). Reaction times and other skewed distributions: Problems with the mean and the median. Meta-Psychology, 4, MP.2019.1630"
  - ref: "Loftus (1978). On interpretation of interactions. Memory & Cognition, 6(3), 312-319"
  - ref: "Wagenmakers, Krypotos, Criss & Iverson (2012). On the interpretation of removable interactions: A survey of the field 33 years after Loftus. Memory & Cognition, 40(2), 145-160"
  - ref: "Lo & Andrews (2015). To transform or not to transform: Using generalized linear mixed models to analyse reaction time data. Frontiers in Psychology, 6, 1171"
  - ref: "Leys, Delacre, Mora, Lakens & Ley (2019). How to classify, detect, and manage univariate and multivariate outliers, with emphasis on pre-registration. International Review of Social Psychology, 32(1), 5"
status: confirmed
updated_at: 2026-12-07
---

For data from a computer task with one row per trial (response time, correct or not), for example Stroop, flanker, priming, Simon, go/no-go or two-step tasks. The study's own design (preregistration, methods text, codebook) always comes first; the defaults below are for a step the design does not settle, and each such step is reported as a default with the result of its alternative ([[methods/decision-principles]]).

With 决定核对 on, research mode asks these steps as fixed procedure points of the plan (tag 〔固定流程:behavioural_task.<key>〕) before the analysis. Leave out a step that cannot apply (no response-time analysis: skip the RT steps).

The usual order; each step works on what the previous ones left:

1. **Practice trials** (practice): leave out the trials or blocks the task or codebook marks as practice or warm-up; keep every experimental trial.
2. **Invalid data** (invalid): leave out technical failures, incomplete sessions and repeated participation that the data or codebook flag; report how many.
3. **Task performance** (performance): leave out participants whose accuracy on the experimental trials is not above chance (one-sided binomial test at .05 against the guessing rate given by the number of response options). Compute it before any response-time trimming, so trimming cannot change who is excluded. Chance-level accuracy means the task was not done, so this one applies in the main analysis.
4. **Error and no-response trials** (responses): response times from correct trials only; trials without a response leave both the response-time and the accuracy analyses, counted per condition; trials after an error stay.
5. **Fixed response-time bounds** (rt_bounds): responses under 200 ms are anticipations (100 ms in simple detection tasks); responses after the task's deadline go. No other fixed upper bound: fixed cut-offs shorten the long right tail and bias means (Ulrich & Miller, 1994).
6. **Relative trimming** (rt_outliers): none in the main analysis. Across 58 exclusion procedures on real response-time data, exclusion generally lowered power and added bias (Miller, 2023; also Karch, 2023). As the supplementary result: per participant, over all of that participant's remaining correct trials regardless of condition, drop response times more than 3 SD from the participant's mean, once. Rules computed within each condition can inflate false positives (André, 2022). Never median ± k × MAD or Tukey 1.5 × IQR on raw response times: they inflated Type I errors (Berger & Kiefer, 2021).
7. **Trial loss** (trial_loss): no participant leaves the main analysis for losing trials; report the share lost per participant and condition. A participant with no valid trial in a condition drops out only of analyses that need every condition, and this is said.
8. **Summary per participant** (aggregate): mean of the retained correct-trial response times and proportion correct per participant and condition. Medians are biased when conditions have different numbers of trials (Miller, 1988) and tests on them usually have less power (Miller, 2020); Rousselet & Wilcox (2020) argue the bias can be corrected. A model fitted to single trials needs no summary.
9. **Scale** (transform): raw response times in the main analysis, the same analysis on log response times as a supplementary result. An interaction can appear or disappear with the scale (Loftus, 1978; Wagenmakers et al., 2012).

When a mixed model is fitted to single trials, steps 1-7 still apply, step 8 is skipped, and step 9 becomes the model family: a linear mixed model on raw or log response times, or a generalized linear mixed model with a gamma or inverse-Gaussian family, which keeps the response-time scale (Lo & Andrews, 2015). Random effects follow the standing rule: the maximal structure the design justifies.

Report, per step and per condition: how many trials and participants each step removed, in this order, and which steps the design fixed and which followed a default. Every step that followed a default gets its supplementary result next to the main one; if the two disagree, say so (Leys et al., 2019).

Other rules a competent analyst uses, kept as alternatives rather than defaults: 2.5 SD instead of 3; SD rules within each condition (common, but see André, 2022); the sample-size-adjusted criterion when cells hold few trials (Van Selst & Jolicoeur, 1994); model criticism, refitting after dropping trials with standardized residuals beyond 2.5 (Baayen & Milin, 2010); median response times; signal-detection measures (d′) instead of proportion correct. Ratcliff (1993) gives the classic overview.
