---
name: analysis-plan
description: Research-mode analysis process — the researcher's intent first, the hypotheses-to-models table, the whole plan in one numbered message, the researcher's one reply, execution step by step, and 做法对照 before the report. Method detail comes from the method skills.
license: MIT
---

# Analysis Plan

Use this skill only in **analysis** mode. Do not start academic/ARS writing from here.

## Stage 1. The researcher's intent first (required)

Before profiling in depth or planning, ask the researcher openly, with no options: what they want to find out, which outcome matters most, and how they themselves planned to analyse it. Several questions in one message are fine; asking more here is better than guessing later.
- Restate it with `psyclaw_intent` action=restate: one item per point (field `question`, `outcome`, `approach`, `hypothesis`, `data` or `scope`; label such as RQ1), each with the researcher's or the materials' words as the quote; leave the quote out for what you infer, and code lists those apart for the researcher to check. Give `flow`: `theory` (hypotheses and predictions first, then data) or `data` (explore first, then literature, written up as exploratory).
- Post the message it returns and wait. Record the reply with `psyclaw_intent` action=confirm; restate again if they correct something substantial. `psyclaw_plan` action=submit waits for the confirmed intent.
- Then inspect `data/clean` once and write a compact profile.
- No clear research question (no stated question, hypothesis, outcome or comparison)? Do not build a plan yet. Ask with `psyclaw_ask`: brainstorm 2-4 answerable questions from the data (recommended when there is none yet), grill a rough idea one point at a time, or a short exploratory profile only. For the first two, load `academic-grill` with `psyclaw_skill` and follow it; come back to stage 2 once a question is chosen.

## Stage 2. From hypotheses to models (required table)

Before submitting the plan, fill in the table under "Hypotheses to models" in `notes/plan.md` (the workspace template already has its header; keep the columns), one row per hypothesis and one per exploratory variable:

| ID | Scope as worded | Outcome | Focal term | Implied tests | Status |
| --- | --- | --- | --- | --- | --- |

- **Scope as worded**: `whole sample`, `restricted to <group>` (wording such as "among X" or "no specific prediction for Y"), `moderation`, or `exploratory, no direction`.
- **Implied tests** follow the standing method rules in the plan template. Detail for change scores, interactions, mediation, multilevel models, SEM, and reporting is injected from the matching method skill. Do not treat this process skill as that reference.
- **Status**: `confirmatory` or `exploratory`; every implied test enters the multiplicity plan.

Re-read the table before writing the report and state, for each implied test, the result or why it was not run. These tests belong in the plan message, and the table goes into the plan you submit.

## Stage 2b. Decision points and verdict rules (required, before any outcome model)

Every analytic fork is one decision in the project's decision record. Code writes `notes/decisions.md` and the plan's Decisions section from it; do not write decision tables by hand.
- One decision per analytic fork: sample and exclusion rules, coding and scoring keys, unit of analysis, groups analysed separately or pooled, model family and estimator, random effects and covariates, missing data, alpha, multiplicity family and method, criteria for support.
- Who settles it: the brief (by `brief`, with the quote), a convention almost any competent analyst would choose (by `analyst`, with the reason), or the researcher when the brief and data leave it open and reasonable analysts differ (open, with options and your recommendation). A standing method rule or an injected method skill is a default, not a settlement: when the brief does not settle a fork that such a rule covers, leave it open. Alpha, tails, multiplicity, and support rules are declarations, not questions: settle them by `analyst`. Alpha, tails and multiplicity are built in (12-07): two-sided tests at alpha = .05; Holm correction within each family of tests that answer one research question (for example the cells or outcomes of one hypothesis), none across separate research questions; corrected and uncorrected p both reported; when the materials state otherwise, follow them (by `brief`).
- With no one to ask (unattended), make the option closest to the brief's wording primary, run the main alternative as a labelled sensitivity analysis, and report both when their conclusions differ.
- Verdict rules are locked before the first outcome model. A later change is a deviation: record it with `psyclaw_decide` (same id) and its reason.

## Stage 3. The whole plan in one message (required)

Give every point its `impact`: `key` when the choice changes the answer to a research question or the conclusion, with `why` (one line on what changes; at most 4 key points are shown in full), `intent` when it depends on what the researcher wants, `convention` when the field settles it. Open points get 2-3 options. Only a convention can be settled by `analyst`; code puts a research-intent decision (sample, coding including reference categories, primary outcome, model, covariates, missing data, decision rules; not alpha, tails or multiplicity, which are built in) to the researcher with your choice as the recommendation. Analyses you add beyond the request go into `agentAdditions` with the reason; the message lists them as 我打算补的分析. Submit the plan with `psyclaw_plan` action=submit, every decision point in `decisions` (with its `rq` label). Ask each choice once: a decision shared by several research questions is one point with rq `全部`; one choice is one point (do not ask sample and missing data separately when both only decide who is analysed); what the data already fix (no missing values, an outcome already coded 0/1) is stated, not asked. The plan review sends back points that ask the same choice, once. Code numbers them D1…Dn and returns one message: post it as your whole reply, unchanged, and stop. Do not ask cards before the researcher's reply.
- For each research question, offer the analyses a reviewer would expect (the tests the hypotheses-to-models table implies, standard breakdowns and sensitivity analyses) as points or as listed analyses; the message asks the researcher to name what is missing.

## Stage 4. The researcher's reply (required unless plan approval is off in /prefs)

Record it with one `psyclaw_plan` action=answers call: the reply as `quote`, one answer per point it names (option number, or their own approach as text), `rest` = recommended when it accepts the recommendations for the rest, `approved` when it approves, `additions` for the analyses it says are missing. Code records each decision and approves the plan once nothing is open.
- Ask a `psyclaw_ask` card only for a point the reply leaves unclear, one card per point, the same id. If they answer in text, record it with `psyclaw_decide` (by `researcher`, their words as the quote, the same id).
- Once every point is settled, a plain yes (可以 / 批准 / ok) approves the plan.

## Stage 5. Auto mode

If the researcher turned plan approval off in /prefs, proceed without ritual, but every report/script summary must state **「未经人审批」**.

## Stage 6. Crosscheck / verify (human-gated)

Do **not** start `psyclaw_check mode=quick` or `psyclaw_check mode=full` automatically. After scripts (or before a costly pass), ask whether to open that block; only run it after an explicit yes. Skipping must mark **「未经核对」**.
- 决定核对 is separate: when it is on in /settings (the researcher's standing consent), code starts it after the practice comparison and posts the decision table when it ends. It needs no question and no tool call; do not wait for it.

## Stage 7. Execute: decoupled steps, checked as you go

- If the researcher named a tool ("用 MNE MCP", a package, a backend), use it.
- If an MCP server is configured that can run this analysis (its tools are named `mcp__<server>__<tool>`; find them with `tool_search`, e.g. MNE for EEG/MEG/fNIRS, a stats backend), use it: work in its session, which keeps data in memory between calls. Fall back to local scripts only when no configured MCP fits or it fails.
- Without a fitting MCP, still work one step at a time and look at each result before the next step: run short exploration scripts on saved intermediate files.
- Check each step, not only whether it ran: which criterion removed trials, whether projections are active, whether the whitened baseline is near 1 and why not, whether a peak sits where the modality predicts, whether an effect is large enough to matter.
- Keep the pipeline decoupled: one module per step (load, prepare, each analysis, figures, export) under `analysis/scripts/` (or the path the researcher named), plus a thin entrypoint that runs them in order. Do not put everything in one script.
- Every module runs on its own: it reads its inputs from the files the previous step saved (`.fif`, `.npy`, `.csv`, `.parquet`, `.json`) and writes its outputs to disk. No state passes in memory between modules, so a module can be run, checked and fixed by itself (for example `python analysis/scripts/s06_roi.py`).
- When a step has a problem, fix that module and rerun only that module (and the modules after it that read its output). Never rerun from step 1 to test a fix.
- Run the whole pipeline through the entrypoint once at the end to confirm it reproduces (twice at most).

## Stage 8. 做法对照 (required before the report)

An analysis added during execution: `psyclaw_decide` action=add with the reason. A change to what the researcher or the brief settled: `psyclaw_decide` action=change (id, what instead, why), and tell the researcher in your next message. Before the final report, call `psyclaw_plan` action=compare with one check per item the researcher asked for (`done` + the file that shows it + `evidence` copied verbatim from that file, `changed` + `to` and `note`, `not-done` + `note`); if the file does not do what was decided, the item is `changed`, not `done` and write the report's 附录A from what it returns (the report-checklist skill gives the report's structure and style).

## Stage 9. Handoff

Update `notes/HANDOFF.md` before academic mode. Final Panel「核实」remains required for completion.

## Volume rule

While building the plan, never tell the user “分析方法已经足够了” as a closing statement; the plan message itself asks the researcher what is missing.

Once the deliverables the request names are done, do not open cards for further analyses or checks. If a time budget is set and time is left, complete the analysis in the same deliverables first (standard sensitivity analyses, every model term, the usual breakdowns), without asking; then name the most useful extension in one sentence and stop.

## Persistence

Keep state with `psyclaw_plan` (submit / status); whether the plan needs the researcher's approval is set in /prefs. Soft「可以」acknowledges a node; the typed ritual authorizes run when `approvalMode=human`.

## Boundaries

- Never overwrite `data/raw`.
- No novel stats algorithms in PsyClaw core.
- Do not merge with ARS planning.
- Model **proposes** crosschecks after asking; humans mark items — do not expect users to invent `psyclaw_check mode=full` ids themselves.
