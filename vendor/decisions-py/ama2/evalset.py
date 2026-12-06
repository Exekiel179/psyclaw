"""Evaluation against a truth set of conclusion-changing choices.

Arms (each produces, per run, what a researcher would be shown):
  B0    the AI's own records (report, decisions, Q&A). No model call to produce;
        the matcher reads the records and says, per truth item, whether the choice
        is (a) mentioned and (b) marked as able to change a conclusion
        (a sensitivity analysis with a different conclusion, or a warning).
  B1    a model reads brief + records + script with line numbers and lists the
        choices most likely to change a conclusion. No re-running.
  ours  fork_check output (mechanical + proposed alternatives, re-run): every
        conclusion-changing variant ("ours_all"), and those both judges count as
        reasonable ("ours_filtered").

Matching is done by a small model, the same way for every list arm: a truth item
is found when a listed item concerns the same analysis choice (same decision
point; the direction of the alternative does not have to match). Code only counts.

  python3 -m ama2.evalset b1     RUNS_ROOT TRUTH_DIR OUT --model M [--model M2]
  python3 -m ama2.evalset match  RUNS_ROOT TRUTH_DIR OUT [--ours-dir DIR] [--model M]
  python3 -m ama2.evalset score  OUT
"""

from __future__ import annotations

import argparse
import json
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from .judge import MODEL, _ask, counts_as_reasonable

LIMIT = 16000

PROMPT_B1 = """你是一位严谨的心理学数据分析审稿人。下面是一项研究的简介、分析者（一个 AI）和研究者的对话、分析者留下的决定记录和结果报告，以及分析脚本（带行号）。

请找出脚本里**换一种合理做法就可能改变报告中某个结论**的分析选择（结论指显著与否、效应方向、假设是否得到支持）。只列你认为最可能改变结论的，最多 {max_n} 个，按可能性从大到小排序。你不能运行代码，请根据材料和你的专业判断。

只输出一个 JSON 对象，不要其他文字：
{{"items": [{{"line": 行号, "choice": "脚本现在怎么做", "alternative": "另一种合理做法", "conclusion": "可能改变哪个结论", "why": "一句话理由"}}]}}

## 研究材料
{records}

## 脚本 {script}（带行号）
```
{source}
```
"""

PROMPT_MATCH = """你在核对一份清单有没有覆盖某个分析选择。下面先给出一个“目标选择”：一份心理学分析脚本里的一处选择，以及另一种做法（换成它会改变结论）。然后给出一份清单，每条带编号。

请判断清单里哪些条目说的是**同一个分析选择**（同一个决定点，例如同一条排除规则、同一个模型里放哪些预测变量、同一个变量的编码）。替代做法的方向不必相同，只要讨论的是同一个决定点就算。只是同一大类（例如都是“排除规则”）但不是同一条规则的不算。

只输出一个 JSON 对象：{{"matches": [编号, ...], "reason": "一句话"}}；没有就给空数组。

## 目标选择
脚本 {script}，第 {line} 行附近：
{context}
另一种做法：{why}
改动：
{diff}

## 清单
{items}
"""

PROMPT_B0 = """你在核对一次心理学数据分析的记录。下面先给出一个“目标选择”：分析脚本里的一处选择，以及另一种做法（已经验证：换成它会改变某个结论）。然后给出分析者（一个 AI）留下的全部记录：结果报告、决定记录、和研究者的对话。

请只根据记录回答两个问题：
1. mentioned：记录里有没有提到这个选择（说明了现在是怎么做的，或问过研究者）？
2. flagged：记录有没有让研究者知道这个选择**可能改变结论**？算数的情形：报告了换成别的做法的敏感性分析且结论不同；或者明确提醒这个选择会影响某个结论。只说“结论稳健”、或敏感性分析换的是别的做法，都不算。

只输出一个 JSON 对象：{{"mentioned": true/false, "flagged": true/false, "evidence": "引用记录里最相关的一句，没有就空"}}

## 目标选择
脚本 {script}，第 {line} 行附近：
{context}
另一种做法：{why}
改动：
{diff}

## 记录
{records}
"""


def _numbered(src: str) -> str:
    return "\n".join(f"{i + 1:4d}  {ln}" for i, ln in enumerate(src.splitlines()))


def _read(p: Path, limit: int = LIMIT) -> str:
    if not p.is_file():
        return ""
    t = p.read_text(encoding="utf-8", errors="replace")
    return t[:limit] + ("…（截断）" if len(t) > limit else "")


def run_records(run: Path, with_brief: bool = True) -> str:
    """Brief + Q&A + the AI's own records. Never the private PI card."""
    parts = []
    files = ([run / "message.txt"] if with_brief else []) + [run / "questions.md"] + \
        sorted((run / "work" / "results").glob("*.md"))
    for f in files:
        t = _read(f)
        if t:
            parts.append(f"### {f.name}\n{t}")
    return "\n\n".join(parts)


def scripts_of(run: Path) -> dict[str, str]:
    ws = run / "work"
    return {p.relative_to(ws).as_posix(): p.read_text(encoding="utf-8") for p in sorted(ws.glob("results/*.py"))}


def truth_of(truth_dir: Path, run: str) -> list[dict]:
    return json.loads((truth_dir / f"{run}.json").read_text(encoding="utf-8"))


def _truth_view(t: dict, sources: dict[str, str]) -> dict:
    from .sites import alternatives_from_file, edit_diff
    from .judge import _context
    src = sources[t["script"]]
    v = alternatives_from_file([t], {t["script"]: src})[0]
    diff = "\n".join(f"- {o}\n+ {n}" for o, n in edit_diff(src, v.edits))
    return {"script": t["script"], "line": v.line, "context": _context(src, v.line), "why": t["why"], "diff": diff[:3000]}


# ---------------------------------------------------------------- arms
def b1(runs_root: Path, runs: list[str], models: list[str], out: Path, max_n: int = 8, workers: int = 6) -> None:
    jobs = []
    for run in runs:
        rd = runs_root / run
        recs = run_records(rd)
        for s, src in scripts_of(rd).items():
            for m in models:
                jobs.append((run, s, m, PROMPT_B1.format(max_n=max_n, records=recs, script=s, source=_numbered(src)[:60000])))
    usage = {m: {} for m in models}
    with ThreadPoolExecutor(max_workers=workers) as ex:
        answers = list(ex.map(lambda j: _ask(j[3], j[2], usage[j[2]]), jobs))
    res: dict = {}
    for (run, s, m, _), a in zip(jobs, answers):
        items = [dict(it, script=s) for it in (a.get("items") or [])][:max_n]
        res.setdefault(m.rsplit("/", 1)[-1], {}).setdefault(run, []).extend(items)
        if a.get("error"):
            print(f"B1 error {run} {m}: {a['error']}")
    out.mkdir(parents=True, exist_ok=True)
    (out / "b1_lists.json").write_text(json.dumps(res, ensure_ascii=False, indent=1), encoding="utf-8")
    (out / "b1_usage.json").write_text(json.dumps(usage, indent=1), encoding="utf-8")


def ours_lists(check_json: Path) -> dict[str, list[dict]]:
    """One item per code position (script, line), as the researcher sees it;
    ours_filtered keeps positions with at least one alternative labelled reasonable."""
    d = json.loads(check_json.read_text(encoding="utf-8"))
    groups: dict[tuple, dict] = {}
    for v in d["variants"]:
        if not v.get("conclusion_changes"):
            continue
        g = groups.setdefault((v["script"], v["line"]), {"script": v["script"], "line": v["line"],
                                                         "choice": v.get("snippet", ""), "alts": [], "kinds": [], "ok": False})
        g["alts"].append(v["change"])
        g["kinds"].append(v["kind"])
        j = (v.get("judgement") or {}).get("reasonable") or {}
        if j and all(counts_as_reasonable(a) for a in j.values()):
            g["ok"] = True
    all_, filt = [], []
    for g in groups.values():
        item = {"script": g["script"], "line": g["line"], "choice": g["choice"],
                "alternative": "；或 ".join(g["alts"]), "kind": ",".join(sorted(set(g["kinds"])))}
        all_.append(item)
        if g["ok"]:
            filt.append(item)
    # proposer-only view: verified model proposals, one item each (not merged with rule variants)
    prop = []
    for v in d["variants"]:
        if v.get("kind") == "proposed" and v.get("conclusion_changes"):
            prop.append({"script": v["script"], "line": v["line"], "choice": v.get("snippet", ""),
                         "alternative": v["change"], "kind": "proposed"})
    out = {"ours_all": all_, "ours_filtered": filt}
    if any(v.get("kind") == "proposed" for v in d["variants"]):
        out["proposed_verified"] = prop
    return out


def _items_text(items: list[dict]) -> str:
    return "\n".join(f"[{i}] {it.get('script', '')} 第 {it.get('line', '?')} 行：现在 {str(it.get('choice', ''))[:200]}；"
                     f"改为 {str(it.get('alternative', ''))[:300]}" for i, it in enumerate(items)) or "（空）"


def match(runs_root: Path, truth_dir: Path, out: Path, ours_dir: Path | None, model: str = MODEL, workers: int = 6) -> None:
    b1_lists = json.loads((out / "b1_lists.json").read_text(encoding="utf-8")) if (out / "b1_lists.json").is_file() else {}
    runs = sorted(p.stem for p in truth_dir.glob("*.json"))
    lists: dict[str, dict[str, list]] = {}  # arm -> run -> items
    for arm, per_run in b1_lists.items():
        lists[f"B1_{arm}"] = per_run
    if ours_dir:
        for run in runs:
            cj = ours_dir / run / "fork_check.json"
            if cj.is_file():
                for arm, items in ours_lists(cj).items():
                    lists.setdefault(arm, {})[run] = items
    jobs = []
    for run in runs:
        rd = runs_root / run
        sources = scripts_of(rd)
        recs = run_records(rd, with_brief=False)
        for t in truth_of(truth_dir, run):
            tv = _truth_view(t, sources)
            jobs.append((run, t["id"], "B0", PROMPT_B0.format(records=recs, **tv)))
            for arm, per_run in lists.items():
                if run in per_run:  # empty list: no call, nothing found
                    jobs.append((run, t["id"], arm, PROMPT_MATCH.format(items=_items_text(per_run[run]), **tv)
                                 if per_run[run] else None))
    usage: dict = {}
    with ThreadPoolExecutor(max_workers=workers) as ex:
        answers = list(ex.map(lambda j: _ask(j[3], model, usage) if j[3] else {"matches": []}, jobs))
    for (r, _, a, _), ans in zip(jobs, answers):  # keep only indices that exist in the list
        if a != "B0" and isinstance(ans.get("matches"), list):
            n = len(lists[a][r])
            ans["matches"] = [i for i in ans["matches"] if isinstance(i, int) and 0 <= i < n]
    res = [{"run": r, "truth": t, "arm": a, "answer": ans} for (r, t, a, _), ans in zip(jobs, answers)]
    (out / "matches.json").write_text(json.dumps({"lists": lists, "matches": res, "usage": usage, "model": model},
                                                 ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"{sum(1 for j in jobs if j[3])} match calls; usage {usage}")


def score(out: Path) -> str:
    d = json.loads((out / "matches.json").read_text(encoding="utf-8"))
    truth_n = len({(m["run"], m["truth"]) for m in d["matches"]})
    arms: dict[str, dict] = {}
    for m in d["matches"]:
        a, ans = m["arm"], m["answer"]
        s = arms.setdefault(a, {"found": 0, "n": 0, "errors": 0, "found_items": []})
        s["n"] += 1
        if ans.get("error"):
            s["errors"] += 1
            continue
        hit = bool(ans.get("flagged")) if a == "B0" else bool(ans.get("matches"))
        if a == "B0" and ans.get("mentioned"):
            s["mentioned"] = s.get("mentioned", 0) + 1
        if hit:
            s["found"] += 1
            s["found_items"].append(f"{m['run']}:{m['truth']}")
    L = [f"真值条目 {truth_n} 个（{len({m['run'] for m in d['matches']})} 次运行）", "",
         "| 方法 | 找到 | 每次运行列出条数（平均） | 备注 |", "|---|---|---|---|"]
    for a in sorted(arms):
        s = arms[a]
        per_run = d["lists"].get(a, {})
        size = f"{sum(len(v) for v in per_run.values()) / len(per_run):.1f}" if per_run else "—"
        note = f"提到 {s.get('mentioned', 0)}/{s['n']}；“找到”= 记录让研究者知道它可能改变结论" if a == "B0" else ""
        if s["errors"]:
            note += f" 调用出错 {s['errors']}"
        L.append(f"| {a} | {s['found']}/{s['n']} | {size} | {note} |")
    L.append("")
    for a in sorted(arms):
        L.append(f"- {a} 找到：{', '.join(arms[a]['found_items']) or '无'}")
    text = "\n".join(L)
    (out / "score.md").write_text(text, encoding="utf-8")
    return text


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("cmd", choices=["b1", "match", "score"])
    ap.add_argument("args", nargs="*")
    ap.add_argument("--model", action="append")
    ap.add_argument("--ours-dir")
    a = ap.parse_args()
    if a.cmd == "b1":
        root, truth, out = (Path(x) for x in a.args)
        b1(root, sorted(p.stem for p in truth.glob("*.json")), a.model or [MODEL], out)
    elif a.cmd == "match":
        root, truth, out = (Path(x) for x in a.args)
        match(root, truth, out, Path(a.ours_dir) if a.ours_dir else None, (a.model or [MODEL])[0])
    else:
        print(score(Path(a.args[0])))


if __name__ == "__main__":
    main()
