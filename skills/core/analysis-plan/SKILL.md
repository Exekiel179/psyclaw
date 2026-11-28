---
name: analysis-plan
description: Analysis-mode process skill — light EDA, the hypotheses-to-models table, per-analysis choices, and typed ritual approval before scripts. Method detail is injected from the method skills; this skill is the process, not the method reference.
license: MIT
---

# Analysis Plan

Use this skill only in **analysis** mode. Do not start academic/ARS writing from here.

## Stages

1. **Clarify + light EDA** — Inspect `data/clean` once; write a compact profile. Ask only high-value clarifying questions.
   - No clear research question (no stated question, hypothesis, outcome or comparison)? Do not build a plan yet. Ask with `psyclaw_ask`: brainstorm 2-4 answerable questions from the data (recommended when there is none yet), grill a rough idea one point at a time, or a short exploratory profile only. For the first two, load `academic-grill` with `psyclaw_skill` and follow it; come back to stage 2 once a question is chosen.
2. **From hypotheses to models (required table)** — Before the cards, fill in the table under "Hypotheses to models" in `analysis/plans/plan.md` (the workspace template already has its header; keep the columns), one row per hypothesis and one per exploratory variable:

   | ID | Scope as worded | Outcome | Focal term | Implied tests | Status |
   | --- | --- | --- | --- | --- | --- |

   - **Scope as worded**: `whole sample`, `restricted to <group>` (wording such as "among X" or "no specific prediction for Y"), `moderation`, or `exploratory, no direction`.
   - **Implied tests** follow the standing method rules in the plan template. Detail for change scores, interactions, mediation, multilevel models, SEM, and reporting is injected from the matching method skill. Do not treat this process skill as that reference.
   - **Status**: `confirmatory` or `exploratory`; every implied test enters the multiplicity plan.

   Re-read the table before writing the report and state, for each implied test, the result or why it was not run. These tests are the first candidates for the "concrete new method" option on the cards below, and the table goes into the plan you submit for approval.
2b. **Decision points and verdict rules (required, before any outcome model)** — Every analytic fork is one decision in the project's decision record. Code writes `notes/decisions.md` and the plan's Decisions section from it; do not write decision tables by hand.
   - One decision per analytic fork: sample and exclusion rules, coding and scoring keys, unit of analysis, groups analysed separately or pooled, model family and estimator, random effects and covariates, missing data, alpha, multiplicity family and method, criteria for support.
   - Who settles it: the brief (`psyclaw_decide` by `brief`, with the quote), a convention almost any competent analyst would choose (`psyclaw_decide` by `analyst`, with the reason), or the researcher when the brief and data leave it open and reasonable analysts differ (`psyclaw_ask`). A standing method rule or an injected method skill is a default, not a settlement: when the brief does not settle a fork that such a rule covers, ask. Alpha, tails, multiplicity, and support rules are declarations, not questions: record them by `analyst`.
   - With no one to ask (unattended), make the option closest to the brief's wording primary, run the main alternative as a labelled sensitivity analysis, and report both when their conclusions differ.
   - Verdict rules are locked before the first outcome model. A later change is a deviation: record it with `psyclaw_decide` (same id) and its reason.
3. **Per-analysis choices (required)** — Do **not** dump one mega-plan and stop. For **each** analysis you propose, put one question with `psyclaw_ask` (code records the question and the answer):
   - Question (what this analysis answers)
   - Options: **first option must be a concrete new method**; you may add alternatives; put「已经足够，先执行已选」**last**, never as the default recommendation
   - Your recommendation with rationale
   - Wait for the user to pick (or say「可以」to accept the recommendation) before adding the next analysis. If they answer in text, record it with `psyclaw_decide` (by `researcher`, their words as the quote, the same id)
   - Soft「可以 / 确认」only settles the current card — it does **not** authorize scripts
4. **Overall plan approval (required unless `/plan auto`)** — Submit the plan with `psyclaw_plan` action=submit. After every decision is settled (none open in the record), ask the user to approve the whole plan, preferably on an approval card (approve / revise one element). Once every choice is settled, a plain yes (可以 / 批准 / ok) approves the plan; while a choice is still open, a yes settles only the current card.

   When the approver can only pick from options (no free text), a two-option approve/revise card leaves you guessing what to change. Submit the plan, including the hypotheses-to-models table, as:
   - `approve` — approve the plan as written
   - `revise_<element>` — one option per element a reviewer might change (for example `revise_outcome`, `revise_covariates`, `revise_h2a_scope`), each stating the concrete alternative you would adopt

   If a revise option is chosen, apply that alternative and resubmit the same card once. Do not ask open follow-up questions about what to change.
5. **Auto mode** — If the researcher ran `/plan auto`, proceed without ritual, but every report/script summary must state **「未经人审批」**.
6. **Crosscheck / verify (human-gated)** — Do **not** start `/check quick` or `/check full` automatically. After scripts (or before a costly pass), ask whether to open that block; only run it after an explicit yes. Skipping must mark **「未经核对」**.
7. **Execute: decoupled steps, checked as you go**
   - If the researcher named a tool ("用 MNE MCP", a package, a backend), use it.
   - If an MCP server is configured that can run this analysis (`psyclaw_mcp action=list`: e.g. MNE for EEG/MEG/fNIRS, a stats backend), use it: work in its session, which keeps data in memory between calls. Fall back to local scripts only when no configured MCP fits or it fails.
   - Without a fitting MCP, still work one step at a time and look at each result before the next step: run short exploration scripts on saved intermediate files.
   - Check each step, not only whether it ran: which criterion removed trials, whether projections are active, whether the whitened baseline is near 1 and why not, whether a peak sits where the modality predicts, whether an effect is large enough to matter.
   - Keep the pipeline decoupled: one module per step (load, prepare, each analysis, figures, export) under `analysis/scripts/` (or the path the researcher named), plus a thin entrypoint that runs them in order. Do not put everything in one script.
   - Every module runs on its own: it reads its inputs from the files the previous step saved (`.fif`, `.npy`, `.csv`, `.parquet`, `.json`) and writes its outputs to disk. No state passes in memory between modules, so a module can be run, checked and fixed by itself (for example `python analysis/scripts/s06_roi.py`).
   - When a step has a problem, fix that module and rerun only that module (and the modules after it that read its output). Never rerun from step 1 to test a fix.
   - Run the whole pipeline through the entrypoint once at the end to confirm it reproduces (twice at most).
8. **Handoff** — Update `analysis/HANDOFF.md` before academic mode. Final Panel「核实」remains required for completion.

## Volume rule

While building the plan, never tell the user “分析方法已经足够了” as a closing statement. If the plan is getting long, still offer **another concrete method as option 1**, and only then offer「已经足够」as an explicit selectable option.

This applies before approval only. Once the deliverables the request names are done, do not open cards for further analyses or checks. If a time budget is set and time is left, complete the analysis in the same deliverables first (standard sensitivity analyses, every model term, the usual breakdowns), without asking; then name the most useful extension in one sentence and stop.

## Persistence

Keep state with `psyclaw_plan` (submit / status); the researcher can type `/plan auto` or `/plan human`. Soft「可以」acknowledges a node; the typed ritual authorizes run when `approvalMode=human`.

## Boundaries

- Never overwrite `data/raw`.
- No novel stats algorithms in PsyClaw core.
- Do not merge with ARS planning.
- Model **proposes** crosschecks after asking; humans mark items — do not expect users to invent `/check full` ids themselves.
