---
type: template
id: figures/figure-table-trace
title: "Figure–table trace record"
applies_to: ["figure", "write"]
sources:
  - skill: "ars/academic-paper/references/vlm_figure_verification.md"
    hash: 46bba9f1e866714f
status: confirmed
updated_at: 2026-11-29
---

This page gives the record that ties each figure or manuscript table to its underlying data and to the claims it is used to support, so no plotted artifact is untraceable or over-claimed.

One entry per visual artifact, all six keys present:

```yaml
- artifact_id: "fig-3"
  source_data: {dataset_id: "abl-n128", file: "results/abl_n128.csv"}
  transformation: {script: "scripts/plot_fig3.py", hash: "a1b2c3d"}
  caption_claim: "Accuracy improves with N up to 256."
  supported_manuscript_claims:
    - {claim: "Accuracy scales with model size up to N=256.", locator: "Results 4.2, para 3"}
  limitations: ["Only N=128, 256, 512 tested; monotonicity between them is interpolation."]
```

Rules:
- `source_data` must name a real dataset and file; an artifact with no stated data origin is untraceable.
- `transformation` is either a script plus hash, or a precise manual pointer giving section, paragraph and operation (e.g. "mean over 3 seeds, SE bars"). "Computed manually" or "see paper" does not qualify.
- `supported_manuscript_claims` holds claim text plus an optional locator, not a bare claim ID: figures are often produced before any claim list exists and the ID would dangle. Add a manifest or claim id only when one exists.
- A compound `caption_claim` is allowed, but it is split into atomic sub-claims when judged.
- `limitations` may be an empty list; emptiness is surfaced as an advisory, never a silent pass. A limitation the author knows and the manuscript drops is blocking.
- Omitting any key, including `artifact_id` or `limitations`, makes the entry malformed and it fails.

Manuscript tables use the same entry form.

Related: [[figures/caption-claim-integrity]] [[figures/rendered-figure-verification-checklist]]
