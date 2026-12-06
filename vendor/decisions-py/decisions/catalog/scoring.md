---
type: catalog
id: catalog/scoring
title: "Alternatives catalog: how scores are built"
applies_to: ["plan", "fork-check"]
fields: ["scoring.items", "scoring.aggregate", "scoring.reverse", "scoring.reliability", "scoring.derived", "scoring.transform"]
sources:
  - ref: "Flake & Fried (2020). Measurement schmeasurement: Questionable measurement practices and how to avoid them. Advances in Methods and Practices in Psychological Science, 3(4), 456-465"
  - ref: "McNeish (2018). Thanks coefficient alpha, we'll take it from here. Psychological Methods, 23(3), 412-433"
  - ref: "Van Breukelen (2006). ANCOVA versus change from baseline had more power in randomized studies and more bias in nonrandomized studies. Journal of Clinical Epidemiology, 59(9), 920-925"
  - ref: "Miller (1988). A warning about median reaction time. Journal of Experimental Psychology: Human Perception and Performance, 14(3), 539-543"
  - ref: "Rousselet & Wilcox (2020). Reaction times and other skewed distributions: Problems with the mean and the median. Meta-Psychology, 4, MP.2019.1630"
  - ref: "Miller (2020). Another warning about median reaction time. Meta-Psychology, 4, MP.2020.2472"
  - ref: "Loftus (1978). On interpretation of interactions. Memory & Cognition, 6(3), 312-319"
  - ref: "Wagenmakers, Krypotos, Criss & Iverson (2012). On the interpretation of removable interactions: A survey of the field 33 years after Loftus. Memory & Cognition, 40(2), 145-160"
  - ref: "Lo & Andrews (2015). To transform or not to transform: Using generalized linear mixed models to analyse reaction time data. Frontiers in Psychology, 6, 1171"
status: draft
updated_at: 2026-12-07
---

## scoring.items

- All items of the published scale.
- Only the items present at every wave, so that scores are comparable across waves.
- A short form or subscale named in the materials.
- Usually: technique when the materials name the scale; design when items were added or dropped on purpose.

## scoring.aggregate

- Mean of items vs sum of items (identical inference when no item is missing).
- Missing items: score when no more than 20% of items are missing (prorated mean); score when at least half are answered; score complete responses only.
- Trial data summarised per participant and condition: mean vs median of response times (medians are biased when conditions have different numbers of trials, Miller, 1988, and tests on medians usually have less power, Miller, 2020; Rousselet & Wilcox, 2020, argue the bias can be corrected and that neither summary should be a default); proportion correct vs a signal-detection measure. No summary when the model is fitted to single trials.
- On questionnaire and behavioural-task data this is asked through the fixed templates in step 1.

## scoring.reverse

- Reverse-key the items the codebook marks; if the codebook is silent, ask.
- On questionnaire data this is asked through the fixed template in step 1.

## scoring.reliability

- Report Cronbach's alpha, McDonald's omega, or both. This changes what is reported, not the test of a hypothesis.

## scoring.derived

- Change: later minus earlier vs earlier minus later (a sign convention, check it against the materials); change score as outcome vs later score with the baseline as covariate (ANCOVA).
- Proportions vs percentage points vs counts; a composite as mean of z-scores vs mean of raw items.
- Binary item sets: sum of endorsed items vs proportion of answered items endorsed.
- Standardizing: pandas `Series.std()` uses ddof = 1, `numpy.std` uses ddof = 0.
- Usually: technique, unless the materials define the quantity.

## scoring.transform

- Raw values vs log vs inverse (reciprocal) transformation of response times or other skewed outcomes; or a generalized (mixed) model for skewed data, such as gamma or inverse Gaussian, on the raw scale.
- A transformation changes what is tested: interactions that are not crossovers can appear or disappear with the scale (Loftus, 1978; Wagenmakers, Krypotos, Criss & Iverson, 2012; Lo & Andrews, 2015).
- When both scales are used in the literature, report both.
- Usually: technique; on behavioural-task data asked through the fixed template in step 1.

Related: [[decisions/scale-structure-and-reliability]], [[validity/change-in-bounded-measures]], [[validity/measurement-error-and-attenuation]].
