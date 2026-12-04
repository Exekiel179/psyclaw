---
name: knowledge-compile
description: Compile a directory of academic papers (triggered via @c,<dir>, @c <dir>, or @<dir>:c) into an incremental, source-traceable ASKS knowledge graph (Wiki + controlled bilingual triples + theory critiques + common statistical practices) viewable in both terminal and PsyClaw Panel.
license: MIT
---

# Knowledge Compile (ASKS 科学知识编译技能)

When the researcher invokes `@c,<dir>`, `@c <dir>`, or `@<dir>:c` (or asks to compile a literature directory):

Papers come from the researcher's own folder. Never download papers yourself; if the researcher wants more, give them search or DOI links to download with their own access into the folder, then compile again.

## 1. Incremental Scan (支持增量新增文献)
- Check `<project>/psyclaw-knowledge/knowledge-graph.json` if it exists.
- Skip papers whose `source.locator` is already compiled unless the user explicitly asks for re-ingest.
- Process only newly added `.pdf` / `.md` / `.txt` papers in the target directory (read-only; never modify original files).

## 2. Phase L: Single-Paper Extraction (单篇局部编译)
For each new paper, extract a `DocumentBundle` JSON object containing:
- `source`: `{ id, title, year, authors, venue?, locator, textPath? }` (`locator` = the exact local file path; `year` a number). If you read the paper through some other route than its file (e.g. a PDF that `pdftotext` cannot read), save the text you read to `.psyclaw/compile-text/<id>.txt` and give it as `textPath`.
- `wikiSummary`: 2–4 sentence readable Chinese summary.
- `slots`: 3–12 controlled Subject–Predicate–Object triples with `evidenceLocator` (exact section/table/page), `quote` (the sentence from the paper that supports it, copied word for word, at least a few words) and `qualifiers` (sample size, effect size, statistical method, boundary condition).
- `methods`: the paper's methods record, one entry per analytic step it reports: `{ aspect, practice, routine?, evidenceLocator, quote }`.
  - `aspect` is one of `design`, `sample`, `measure`, `scoring`, `data_cleaning`, `missing_data`, `assumption_check`, `model`, `inference`, `effect_size`, `multiple_comparison`, `robustness`, `software`, `reporting`, `other`.
  - `practice` says concretely what was done ("items 3 and 7 reverse-scored; scale score = mean of 10 items", "participants failing 2 of 3 attention checks excluded", "listwise deletion", "predictors grand-mean centred", "two-tailed, α = .05", "Holm correction across 6 tests", "lme4 1.1-35, random intercepts for participants").
  - Record the steps the paper treats as obvious too, and set `"routine": true` when the paper does something without giving a reason. These are the choices an analysis of new data most easily makes silently, so they matter as much as the headline method.
  - Prefer the Method and Results sections, table notes and supplements; usually 5–20 entries per empirical paper, none for a purely theoretical one.
- Code checks every `quote` (in `slots` and in `methods`) against the paper's text: a quote not found word for word is rejected, and a slot without a quote, or from a paper whose text cannot be read, is shown as 未核对原文. Never paraphrase inside `quote`.

**Mandatory focus areas (必须重点提取两类知识):**
1. **理论的缺点与争议 (Theory Critiques & Limitations)**:
   - Use `critiques_theory` (指出理论缺点), `challenges` (挑战/质疑), `rebuts_methodologically` (从方法学上反驳), `limited_by` (局限在于).
   - Record *which* theory is critiqued, *what* specific flaw or boundary failure is exposed, and the exact evidence locator.
2. **通用的统计做法与测量规范 (Common Statistical Practices)**:
   - Use `uses_statistical_practice` (采用通用统计做法), `uses_method` (采用方法), `measures` (测量工具为).
   - Record concrete reusable practices in `qualifiers` (e.g., multicollinearity VIF check, Holm-Bonferroni correction, item-clustered bootstrap, multilevel modeling with random intercepts, CLPM, SEM, sample size & software).

Allowed predicates (built in, `PREDICATE_REGISTRY`):
`underpins`, `signals`, `predicts`, `mediates`, `moderates`, `extends_with`, `supports`, `challenges`, `rebuts_methodologically`, `critiques_theory`, `antecedes`, `uses_method`, `uses_statistical_practice`, `measures`, `controls_for`, `limited_by`.

- For `predicts` (and any slot that reports an effect), put the sign in `qualifiers.direction`: `positive`, `negative`, `null` or `mixed`; any other value is rejected. Put the effect itself in `qualifiers.effect` (e.g. `r = .32`, `β = -0.18, 95% CI [-0.30, -0.06]`).
- Use `controls_for` for the covariates a study adjusted for (object = the covariate).
- **Project predicates.** When a paper states a relation none of these fit, do not force it. Propose a new predicate to the researcher; once they agree, add it to `psyclaw-knowledge/predicates.json` and recompile:
  ```json
  { "predicates": [ { "code": "buffers", "labelZh": "缓冲……的影响", "category": "mechanism" } ] }
  ```
  `code` is snake_case, `category` is one of `mechanism`, `empirical`, `theoretical`, `methodological`, and `"isConflict": true` marks a disagreeing relation. Built-in predicates cannot be redefined. The compile summary lists `projectPredicates.added` and any `errors`.

During analysis the model reads this graph through `psyclaw_literature` (research mode).

## 3. Phase G: Incremental Fusion & Dual-Surface Viewing (终端 + 工作台同步查看)
1. Save the new bundles JSON to `.psyclaw/compile-bundles.json` (or a temporary bundle file inside the project).
2. Run incremental compilation so new papers merge into the persistent graph with hysteresis and provenance preservation:
   ```bash
   psyclaw compile --bundle .psyclaw/compile-bundles.json --append --out ./psyclaw-knowledge
   ```
3. Display the terminal view right away:
   ```bash
   psyclaw compile --view ./psyclaw-knowledge/knowledge-graph.json
   ```
4. Tell the researcher they can also inspect the updated graph, filter **「理论缺点」** and **「通用统计做法」**, and run natural-language queries inside **PsyClaw Panel → 知识图谱** (which automatically reads `./psyclaw-knowledge/knowledge-graph.json`).
