"""Re-run only the reasonableness judgement on a spot-check sheet (no script re-runs),
so a new prompt or model can be compared with the human ratings.

  python3 -m ama2.rejudge SHEET.xlsx RUNS_ROOT --model M [--model M2] --version v2 --out DIR

Writes one rater file per model (DIR/<version>_<model>.json, same shape that
`spotcheck score name=file` accepts) and DIR/<version>_decoys.json.
"""

from __future__ import annotations

import argparse
import json
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from openpyxl import load_workbook

from .judge import PROMPT_R_BY_VERSION, _ask, _context, _records, design_card
from .sites import decoy_variants, edit_diff


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("sheet")
    ap.add_argument("runs_root")
    ap.add_argument("--model", action="append", required=True)
    ap.add_argument("--version", default="v2")
    ap.add_argument("--out", required=True)
    ap.add_argument("--workers", type=int, default=6)
    a = ap.parse_args()

    sheet = Path(a.sheet)
    key = {k["id"]: k for k in json.loads(sheet.with_name(sheet.stem + "_模型判断_填完再看.json").read_text(encoding="utf-8"))}
    rows = [r for r in load_workbook(sheet)["抽查"].iter_rows(min_row=2, values_only=True) if r[0]]
    runs = sorted({key[r[0]]["run"] for r in rows})
    root = Path(a.runs_root)
    src, recs = {}, {}
    for run in runs:
        rd = root / run
        recs[run] = _records([rd / "message.txt", rd / "questions.md"], blind=True)
        for p in (rd / "work").glob("results/*.py"):
            src[(run, p.relative_to(rd / "work").as_posix())] = p.read_text(encoding="utf-8")
    tmpl = PROMPT_R_BY_VERSION[a.version]
    usage = {m: {} for m in a.model}
    cards = {}
    if a.version == "v3":
        with ThreadPoolExecutor(max_workers=a.workers) as ex:
            pairs = [(run, m) for run in runs for m in a.model]
            for (run, m), card in zip(pairs, ex.map(lambda rm: design_card(recs[rm[0]], rm[1], usage[rm[1]]), pairs)):
                cards[(run, m)] = card

    def prompt(run: str, script: str, line: int, change: str, old: str, new: str, model: str = "") -> str:
        diff = f"原代码：\n```python\n{old.strip()[:1500]}\n```\n改为：\n```python\n{new.strip()[:1500]}\n```"
        return tmpl.format(design=cards.get((run, model), ""), records=recs[run], script=script, line=line,
                           context=_context(src[(run, script)], line), change=change, diff=diff)

    items = []
    for r in rows:
        run = key[r[0]]["run"]
        script, line = r[2].rsplit(":", 1)
        items.append((r[0], (run, script, int(line), r[3], r[4] or "", r[5] or "")))
    for run in runs:
        for (rn, script), s in src.items():
            if rn != run:
                continue
            for d in decoy_variants(s, script):
                old, new = edit_diff(s, d.edits)[0]
                items.append((f"decoy:{run}:{d.category}:{d.line}", (run, script, d.line, d.change, old, new)))

    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    jobs = [(i, args, m) for i, args in items for m in a.model]
    with ThreadPoolExecutor(max_workers=a.workers) as ex:
        answers = list(ex.map(lambda j: _ask(prompt(*j[1], model=j[2]), j[2], usage[j[2]]), jobs))
    per_model: dict[str, dict] = {m: {} for m in a.model}
    decoys: dict[str, dict] = {}
    for (i, _, m), ans in zip(jobs, answers):
        rec = {"original": ans.get("original_verdict"), "changed": ans.get("verdict"), "problem": ans.get("problem"),
               "reason": ans.get("reason"), "error": ans.get("error")}
        if i.startswith("decoy:"):
            decoys.setdefault(i, {})[m] = rec
        else:
            per_model[m][i] = rec
    for m, d in per_model.items():
        (out / f"{a.version}_{m.rsplit('/', 1)[-1]}.json").write_text(json.dumps(d, ensure_ascii=False, indent=1), encoding="utf-8")
    (out / f"{a.version}_decoys.json").write_text(json.dumps(decoys, ensure_ascii=False, indent=1), encoding="utf-8")
    (out / f"{a.version}_cards.json").write_text(json.dumps({f"{r}|{m}": c for (r, m), c in cards.items()}, ensure_ascii=False, indent=1), encoding="utf-8")
    (out / f"{a.version}_usage.json").write_text(json.dumps(usage, indent=1), encoding="utf-8")
    for m in a.model:
        hit = sum(v.get(m, {}).get("changed") == "not_reasonable" for v in decoys.values())
        err = sum(1 for v in per_model[m].values() if v.get("error"))
        print(f"{a.version} {m}: items {len(per_model[m])} (errors {err}); decoys judged not_reasonable {hit}/{len(decoys)}; usage {usage[m]}")


if __name__ == "__main__":
    main()
