---
type: catalog
id: catalog/trials
title: "Alternatives catalog: which trials enter a behavioural-task analysis"
applies_to: ["plan", "fork-check"]
fields: ["trials.selection", "trials.rt_trimming"]
sources:
  - ref: "Ratcliff (1993). Methods for dealing with reaction time outliers. Psychological Bulletin, 114(3), 510-532"
  - ref: "Ulrich & Miller (1994). Effects of truncation on reaction time analysis. Journal of Experimental Psychology: General, 123(1), 34-80"
  - ref: "Van Selst & Jolicoeur (1994). A solution to the effect of sample size on outlier elimination. Quarterly Journal of Experimental Psychology, 47A(3), 631-650"
  - ref: "Baayen & Milin (2010). Analyzing reaction times. International Journal of Psychological Research, 3(2), 12-28"
  - ref: "Berger & Kiefer (2021). Comparison of different response time outlier exclusion methods: A simulation study. Frontiers in Psychology, 12, 675558"
  - ref: "André (2022). Outlier exclusion procedures must be blind to the researcher's hypothesis. Journal of Experimental Psychology: General, 151(1), 213-223"
  - ref: "Karch (2023). Outliers may not be automatically removed. Journal of Experimental Psychology: General, 152(6), 1735-1753"
  - ref: "Miller (2023). Outlier exclusion procedures for reaction time analysis: The cures are generally worse than the disease. Journal of Experimental Psychology: General, 152(11). https://doi.org/10.1037/xge0001450"
status: draft
updated_at: 2026-12-07
---

Each section lists approaches a competent analyst would seriously use. They are alternatives to re-run, not recommendations. On behavioural-task data the main forms of these choices are asked through the fixed template in step 1 (templates/behavioural_task.json) and are not searched for afterwards; the sections here cover what the template does not ask.

## trials.selection

- Practice and warm-up trials: leave out vs keep; also the first trials of each block, fillers and catch trials.
- Response-time analyses on correct trials only vs on all trials.
- Trials without a response (time-outs): left out vs counted as errors in the accuracy analysis.
- Trials right after an error: kept vs excluded (post-error slowing).
- Usually: design (how the task was built); asked through the fixed template.

## trials.rt_trimming

- Fixed bounds: a lower bound for anticipations (100, 150 or 200 ms) and an upper bound (the response deadline, or a fixed value such as 2000 or 3000 ms). Fixed upper bounds shorten the long right tail and bias means and variances (Ulrich & Miller, 1994).
- Relative rules per participant: mean ± 2, 2.5 or 3 SD; computed over all of the participant's trials vs within each condition; applied once vs repeated until no value is left out.
- Sample-size-adjusted (moving) criterion when cells hold few trials (Van Selst & Jolicoeur, 1994).
- Model criticism instead of a priori trimming: fit the model, leave out trials whose standardized residual exceeds 2.5, refit (Baayen & Milin, 2010).
- No relative trimming: across 58 exclusion procedures applied to real response-time data, exclusion generally lowered power and added bias, and the advice is not to apply any of them automatically (Miller, 2023). No trimming can go with a model for skewed data.
- Not for raw response times: median ± k × MAD and Tukey's 1.5 × IQR rules, which produced many Type I errors in simulations of response-time data (Berger & Kiefer, 2021).
- Rules computed within each condition can inflate false positives (André, 2022); Karch (2023) disputes the hypothesis-blind fix. When both are defensible, report both.
- Usually: design when preregistered; otherwise technique, asked through the fixed template with a default.
