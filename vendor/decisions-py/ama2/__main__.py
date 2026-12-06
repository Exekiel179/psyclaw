"""Command line (run with paper-repro/tools on PYTHONPATH).

  python3 -m ama2 check --workspace DIR --script results/analysis.py [--python PY] [--record FILE ...]
  python3 -m ama2 run-dir RUN_DIR          # a local benchmark run folder (work/ + venv/ + questions.md)
  python3 -m ama2 demo                     # synthetic psychology example

Integrated design (step 7): add --ledger decisions.jsonl [--propose] [--judge-batch]. Source 1 re-runs the
options the ledger listed before results; source 2 (--propose) reads everything and adds what the ledger
missed; the checks are written back into the ledger and decisions_table.md goes to the output folder.
AST candidates are off unless --ast is given.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from .check import render_markdown, run_check, write_outputs


def _common(p: argparse.ArgumentParser) -> None:
    p.add_argument("--alpha", type=float, default=0.05)
    p.add_argument("--focus", help="regex: only result points whose path matches")
    p.add_argument("--jobs", type=int, default=4)
    p.add_argument("--alternatives", help="JSON list of {script, find, replace, why}")
    p.add_argument("--kinds", help="comma list of site kinds to keep")
    p.add_argument("--out", help="output folder (default: <workspace>/../fork_check)")
    p.add_argument("--points", choices=["reported", "all"], default="reported",
                   help="which p values count as conclusions: those quoted in the records (default) or all")
    p.add_argument("--propose", action="store_true",
                   help="ask a model (blind to results) to propose alternative choices code cannot invent")
    p.add_argument("--propose-style", choices=["blind", "b1", "ledger"], default=None,
                   help="blind: proposer sees no results; b1: sees the report and targets conclusion-changing choices; "
                        "ledger: b1 plus the decision ledger and the alternatives catalog (default with --ledger, else blind)")
    p.add_argument("--ledger", help="decision ledger (decisions.jsonl): re-run the options it listed before results "
                                    "and write the checks back into it")
    p.add_argument("--ast", action="store_true", help="also build the mechanical AST candidates (off by default; ablation)")
    p.add_argument("--propose-model", help="gateway model for the proposer (default: judge MODEL)")
    p.add_argument("--judge-models", help="comma list; first is primary, others only re-judge reasonableness")
    p.add_argument("--judge-batch", action="store_true",
                   help="fast mode: one model call labels all conclusion-changing variants (plus decoys); nothing is removed")
    p.add_argument("--judge", action="store_true",
                   help="ask a model (local gateway) whether each conclusion-changing alternative is reasonable, who set it, and whether the researcher was told")


def _go(workspace: Path, scripts: list[str], python: str, records: list[Path], a: argparse.Namespace) -> None:
    alts = json.loads(Path(a.alternatives).read_text(encoding="utf-8")) if a.alternatives else None
    kinds = set(a.kinds.split(",")) if a.kinds else None
    rows = None
    if a.ledger:
        from decisions import ledger as Lg
        rows = [r for r in Lg.load(Path(a.ledger)) if r.get("origin") != "post"]
        if not rows:
            sys.exit(f"ledger {a.ledger} is missing or empty")
    translation = None
    if rows is not None:  # source 1: options listed before results, translated blind to results
        from .translate import describe, translate
        translation = translate(workspace, scripts, rows, model=a.propose_model)
        alts = (alts or []) + translation.accepted
        print(describe(translation), file=sys.stderr)
    proposal = None
    if a.propose:
        style = a.propose_style or ("ledger" if rows is not None else "blind")
        if style == "ledger":
            if rows is None:
                sys.exit("--propose-style ledger needs --ledger")
            from .propose import propose_ledger
            proposal = propose_ledger(workspace, scripts, records, rows, model=a.propose_model,
                                      translation=translation)
        else:
            from .propose import propose
            proposal = propose(workspace, scripts, records, style=style, model=a.propose_model)
        # ledger-style fixes for options source 1 could not write keep kind "ledger"; everything else is "proposed"
        alts = (alts or []) + [dict(p, kind=p.get("kind", "proposed")) for p in proposal.accepted]
    if kinds:
        kinds |= {"proposed", "ledger"}
    fix = None
    if rows is not None:  # one fix-up call for ledger options whose edited script failed to run
        from .translate import repair

        def fix(failures, sources):
            rep = repair(failures, sources, {r["id"]: r for r in rows}, model=a.propose_model)
            print(f"修正调用：出错的选项 {rep.n_failed} 个，给出新改动 {len(rep.accepted)} 个"
                  + (f"；调用失败：{rep.raw_error}" if rep.raw_error else ""), file=sys.stderr)
            return rep.accepted, rep
    res = run_check(workspace, scripts, python, records, alpha=a.alpha, focus=a.focus, jobs=a.jobs,
                    alternatives=alts, kinds=kinds, points_rule=a.points, ast_rules=a.ast, repair=fix)
    res.proposal, res.translation = proposal, translation
    if a.judge_batch:
        from .judge import run_judging_batch
        from .sites import decoy_variants
        sources = {s: (workspace / s).read_text(encoding="utf-8") for s in scripts}
        decoys = [d for s in scripts for d in decoy_variants(sources[s], s)]
        unlisted = {v.site_id for v in res.variants if v.kind == "proposed" and v.meta.get("post_key")}
        run_judging_batch(res, sources, records, model=(a.judge_models.split(",")[0] if a.judge_models else None),
                          decoys=decoys, unlisted=unlisted)
    elif a.judge:
        from .judge import run_judging
        from .sites import decoy_variants
        sources = {s: (workspace / s).read_text(encoding="utf-8") for s in scripts}
        decoys = [d for s in scripts for d in decoy_variants(sources[s], s)]
        models = a.judge_models.split(",") if a.judge_models else None
        run_judging(res, sources, records, models=models, decoys=decoys)
    out = Path(a.out) if a.out else workspace.parent / "fork_check"
    md, js = write_outputs(res, out)
    print(render_markdown(res))
    print(f"\n→ {md}\n→ {js}", file=sys.stderr)
    if rows is not None:  # write the checks back into the ledger; render the step-8 decision table
        from decisions import field_ids, ledger as Lg, table
        from .writeback import apply
        new = apply(rows, res, translation, proposal)
        Lg.save(Path(a.ledger), new)
        (out / "decisions_table.md").write_text(table.render(new), encoding="utf-8")
        for prob in Lg.problems(new, field_ids()):
            print(f"  ledger: {prob}", file=sys.stderr)
        print(f"→ {a.ledger} ({len(new)} rows)\n→ {out / 'decisions_table.md'}", file=sys.stderr)


def main(argv: list[str] | None = None) -> None:
    ap = argparse.ArgumentParser(prog="ama2")
    sub = ap.add_subparsers(dest="cmd", required=True)

    c = sub.add_parser("check")
    c.add_argument("--workspace", required=True)
    c.add_argument("--script", action="append", required=True, help="relative to workspace; repeat for pipelines")
    c.add_argument("--python", default=sys.executable)
    c.add_argument("--record", action="append", default=[], help="decision record / report / Q&A files")
    _common(c)

    r = sub.add_parser("run-dir")
    r.add_argument("run_dir")
    r.add_argument("--script", action="append", help="override; relative to RUN_DIR/work")
    _common(r)

    d = sub.add_parser("demo")
    d.add_argument("--out", default=None)
    d.add_argument("--judge", action="store_true")

    a = ap.parse_args(argv)
    if a.cmd == "check":
        ws = Path(a.workspace).resolve()
        _go(ws, a.script, a.python, [Path(x) for x in a.record], a)
    elif a.cmd == "run-dir":
        run = Path(a.run_dir).resolve()
        ws = run / "work"
        scripts = a.script or [p.relative_to(ws).as_posix() for p in sorted(ws.glob("results/*.py"))]
        if not scripts:
            sys.exit("no script found under work/results; pass --script")
        py = run / "venv" / "bin" / "python"
        # message.txt = full study brief (questions.md keeps only its first ~600 characters)
        records = [run / "message.txt"] + sorted(ws.glob("results/*.md")) + [run / "questions.md"]
        if not a.out:
            a.out = str(Path.cwd() / "fork_check" / run.name)
        _go(ws, scripts, str(py if py.exists() else sys.executable), records, a)
    else:
        from .demo import run_demo
        run_demo(Path(a.out) if a.out else None, judge_it=a.judge)


if __name__ == "__main__":
    main()
