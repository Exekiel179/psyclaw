---
type: guideline
id: methods/decision-principles
title: "Analysis decisions: decide before results, who decides, and how to report the rest"
applies_to: ["plan", "analysis", "report"]
sources:
  - ref: "Simmons, Nelson & Simonsohn (2011). False-positive psychology: Undisclosed flexibility in data collection and analysis allows presenting anything as significant. Psychological Science, 22(11), 1359-1366"
  - ref: "Gelman & Loken (2014). The statistical crisis in science. American Scientist, 102(6), 460-465"
  - ref: "Wicherts, Veldkamp, Augusteijn, Bakker, van Aert & van Assen (2016). Degrees of freedom in planning, running, analyzing, and reporting psychological studies: A checklist to avoid p-hacking. Frontiers in Psychology, 7, 1832"
  - ref: "Steegen, Tuerlinckx, Gelman & Vanpaemel (2016). Increasing transparency through a multiverse analysis. Perspectives on Psychological Science, 11(5), 702-712"
  - ref: "Leys, Delacre, Mora, Lakens & Ley (2019). How to classify, detect, and manage univariate and multivariate outliers, with emphasis on pre-registration. International Review of Social Psychology, 32(1), 5"
  - ref: "André (2022). Outlier exclusion procedures must be blind to the researcher's hypothesis. Journal of Experimental Psychology: General, 151(1), 213-223"
  - ref: "Karch (2023). Outliers may not be automatically removed. Journal of Experimental Psychology: General, 152(6), 1735-1753"
  - ref: "Miller (2023). Outlier exclusion procedures for reaction time analysis: The cures are generally worse than the disease. Journal of Experimental Psychology: General, 152(11). https://doi.org/10.1037/xge0001450"
status: confirmed
updated_at: 2026-12-07
---

Every analysis passes through many choices, and the same data can support different conclusions depending on them (Simmons et al., 2011; Gelman & Loken, 2014; Wicherts et al., 2016 list the choices). These principles keep the researcher aware of each one that matters.

1. **Decide before results.** Every choice that can change a conclusion is written into the plan before any outcome model is run. A choice made after seeing results is a deviation (principle 8).
2. **Who decides.** The researcher decides what the study asks (questions, hypotheses, variables, design, what counts as support) and every choice that can change a conclusion, unless the materials (preregistration, methods text, codebook) already fix it: exclusion rules, scoring, coding such as reference categories ([[decisions/reference-categories]]), missing-data handling, model specification. The analyst settles what cannot change a conclusion (software, file layout, decimals, seeds, figure style). Alpha, sidedness and multiplicity are built in, not asked: two-sided tests at alpha = .05; Holm correction within each family of tests that answer one research question (for example the cells or outcomes of one hypothesis), none across separate research questions; corrected and uncorrected p both reported; the materials win when they state otherwise. A point the researcher leaves unanswered follows the recommended default and is recorded as the analyst's choice; with 决定核对 on, its alternatives are re-run after the analysis and the decision table shows whether the conclusion changes (not for the fixed procedure questions, principle 3, whose defaults already carry their supplementary result).
3. **Fixed procedure questions come first.** Each kind of data has a fixed list of preprocessing questions ([[methods/questionnaire-preprocessing]], [[methods/behavioural-task-preprocessing]]). They are asked before the analysis every time, except a step that cannot apply, and are not searched for again afterwards. Attention checks belong here: a question asked up front, not a fork found later.
4. **No planned rule: keep the data.** Leave out only what is not data: practice trials, technical failures, impossible values such as anticipatory responses, participants who did not do the task. Keep everything else in the main analysis and report the common exclusion rule as a supplementary result. A rule that was not preregistered is reported with and without it (Leys et al., 2019); automatic outlier exclusion often costs power and adds bias (Miller, 2023; Karch, 2023).
5. **Rules blind to the hypothesis.** An exclusion rule is computed without reference to condition or group where it can be, since rules applied within conditions can create false positives (André, 2022; Karch, 2023 argues this alone does not settle when to exclude).
6. **Report every exclusion.** For each criterion, in the order applied: how many participants and trials it removed, per condition or group.
7. **Two defensible options: report both.** When the literature uses both, the planned (or default) one is the main result and the other sits next to it; if they disagree, say so plainly. Never pick the option because of the result it gives. Showing which choices change a conclusion is the point of a multiverse analysis (Steegen et al., 2016).
8. **Changes after results are deviations.** If a choice changes after results are seen, record the planned and the changed version and the reason, and report both.
9. **Not alternatives.** Swapping outcome and predictor changes the question, not the analysis. An added analysis adds a result; it does not change one. Software, formatting and random seeds do not change a conclusion.
