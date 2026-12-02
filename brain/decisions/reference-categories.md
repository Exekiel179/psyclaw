---
type: guideline
id: decisions/reference-categories
title: "Reference categories of categorical predictors and moderators: ask the researcher"
applies_to: ["plan"]
sources:
  - ref: "Cohen, Cohen, West & Aiken (2003). Applied Multiple Regression/Correlation Analysis for the Behavioral Sciences, 3rd ed., ch. 8 (coding categorical predictors)"
  - ref: "Aiken & West (1991). Multiple Regression: Testing and Interpreting Interactions"
status: confirmed
updated_at: 2026-12-02
---

Which level of a categorical predictor or moderator is the reference (dummy coding) is a researcher decision whenever coefficients, odds ratios or group contrasts against the reference are reported: each reported coefficient is a comparison with the reference, so changing it changes the reported values and can flip their sign. Ask the researcher, with the analyst's choice as the recommendation.

It does not change the omnibus test of the predictor (joint Wald or likelihood-ratio test over all its dummies), so it can stay a convention only when nothing but those joint tests is reported.

Common options:
- The groups the researcher or the materials name (often a majority, a control or a theoretically meaningful group).
- The most frequent level in the sample.
- The first or last level of an ordered variable (lowest or highest category).
- Effect (sum) coding, where each level is compared with the grand mean instead of one group.

Case: paper 72, run res72 r3 (12-01): the analyst took the most frequent level as a convention; the plan named male, 18–24, highest education, highest income and others. The income interaction came out with the opposite sign (+0.29 against −0.83).
