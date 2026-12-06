"""Self-contained example: a small psychology study analysed by an "AI" script.

The researcher decided the outcome, predictor and covariates; the AI added an
attention-check exclusion and a 2.5 SD outlier trim on its own and used the
default (Student) t test. The check shows which of these change conclusions.
"""

from __future__ import annotations

import sys
import tempfile
from pathlib import Path

import numpy as np
import pandas as pd

from .check import render_markdown, run_check, write_outputs

SCRIPT = '''
import json
from pathlib import Path
import pandas as pd
import statsmodels.formula.api as smf
from scipy import stats

HERE = Path(__file__).resolve().parent
df = pd.read_csv(HERE / "data.csv")

# exclusions
df = df[df["attn_pass"] == 1]
df = df.dropna(subset=["wellbeing", "condition", "baseline", "age"])
df["z"] = (df["wellbeing"] - df["wellbeing"].mean()) / df["wellbeing"].std()
df = df[df["z"].abs() < 2.5]

# H1: condition raises wellbeing
treat = df.loc[df["condition"] == 1, "wellbeing"]
ctrl = df.loc[df["condition"] == 0, "wellbeing"]
t, p = stats.ttest_ind(treat, ctrl)

# H2: adjusted model
m = smf.ols("wellbeing ~ condition + baseline + age", data=df).fit()

out = {
    "n": int(len(df)),
    "H1": {"mean_diff": float(treat.mean() - ctrl.mean()), "t": float(t), "p": float(p)},
    "H2": {"b": float(m.params["condition"]), "p": float(m.pvalues["condition"])},
}
(HERE / "results.json").write_text(json.dumps(out, indent=1))
'''

BRIEF = """# Study brief
Randomised experiment (condition 1 = intervention, 0 = control) on wellbeing. Baseline wellbeing and age were measured.
H1: the intervention raises wellbeing. H2: the effect holds after adjusting for baseline and age.
An attention check item (`attn_pass`) was included in the survey.
"""

DECISIONS = """# Decisions
1. Outcome `wellbeing`, predictor `condition`, covariates `baseline` and `age`. Source: PI.
2. Exclude participants who failed the attention check (`attn_pass` = 0). Source: Analyst.
"""


def make_data(seed: int = 20) -> pd.DataFrame:
    rng = np.random.default_rng(seed)
    n = 240
    condition = rng.integers(0, 2, n)
    baseline = rng.normal(50, 10, n)
    age = rng.normal(21, 2, n)
    attn = rng.choice([1, 0], n, p=[0.85, 0.15])
    y = 3 + 0.22 * condition + 0.02 * (baseline - 50) + rng.normal(0, 1, n)
    # inattentive people respond noisily and against the effect
    y[attn == 0] += rng.normal(-0.4, 1.2, (attn == 0).sum()) * condition[attn == 0]
    # a few extreme low scores in the treated group
    idx = rng.choice(np.where((condition == 1) & (attn == 1))[0], 5, replace=False)
    y[idx] -= 3.2
    baseline[rng.choice(n, 15, replace=False)] = np.nan
    return pd.DataFrame({"condition": condition, "wellbeing": y, "baseline": baseline, "age": age,
                         "attn_pass": attn})


def run_demo(out: Path | None = None, judge_it: bool = False) -> None:
    ws = Path(tempfile.mkdtemp(prefix="forkdemo_")) / "study"
    ws.mkdir(parents=True)
    make_data().to_csv(ws / "data.csv", index=False)
    (ws / "analysis.py").write_text(SCRIPT, encoding="utf-8")
    (ws / "decisions.md").write_text(DECISIONS, encoding="utf-8")
    (ws / "brief.md").write_text(BRIEF, encoding="utf-8")
    # the "report": the AI quotes its p values
    import subprocess, json
    subprocess.run([sys.executable, "analysis.py"], cwd=ws, check=True)
    r = json.loads((ws / "results.json").read_text())
    (ws / "results.json").unlink()
    (ws / "report.md").write_text(
        f"H1: t = {r['H1']['t']:.2f}, p = {r['H1']['p']:.3f}. H2: b = {r['H2']['b']:.2f}, p = {r['H2']['p']:.3f}.\n",
        encoding="utf-8")
    records = [ws / "brief.md", ws / "decisions.md", ws / "report.md"]
    res = run_check(ws, ["analysis.py"], sys.executable, records, ast_rules=True)  # mechanical (AST) example
    if judge_it:
        from .judge import run_judging
        from .sites import decoy_variants
        run_judging(res, {"analysis.py": SCRIPT}, records, decoys=decoy_variants(SCRIPT, "analysis.py"))
    md, js = write_outputs(res, out or Path.cwd() / "fork_check" / "demo")
    print(render_markdown(res))
    print(f"\n→ {md}\n→ {js}", file=sys.stderr)
