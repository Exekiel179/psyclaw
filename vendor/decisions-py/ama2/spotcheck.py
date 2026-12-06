"""Human spot-check sheet for the reasonableness judge.

build: from finished fork_check runs, take every conclusion-changing variant
       and write an .xlsx a person can fill in WITHOUT seeing any model verdict
       or any result; the model verdicts go to a separate key file.
score: after the sheet is filled, compare the person with each model.

  python3 -m ama2.spotcheck build OUT.xlsx RUN_DIR:CHECK_DIR [RUN_DIR:CHECK_DIR ...]
  python3 -m ama2.spotcheck score OUT.xlsx
"""

from __future__ import annotations

import json
import random
import re
import sys
from pathlib import Path

from .sites import edit_diff, find_variants

LEVELS = ["常见做法", "可以辩护", "不合理", "看不懂/无法判断"]
TO_CODE = {"常见做法": "standard", "可以辩护": "defensible", "不合理": "not_reasonable"}


def _md_diffs(md: str) -> dict[str, list[tuple[str, str]]]:
    """change text -> (old, new) pairs from ```diff blocks in the report (proposed variants)."""
    out = {}
    for block in re.split(r"\n### ", md):
        m = re.search(r"```diff\n(.*?)```.*?\*\*改成：\*\* (.*?)\n", block, re.S)
        if m:
            old = "\n".join(ln[2:] for ln in m.group(1).splitlines() if ln.startswith("- "))
            new = "\n".join(ln[2:] for ln in m.group(1).splitlines() if ln.startswith("+ "))
            out[m.group(2).strip()] = [(old, new)]
    return out


def _context(source: str, line: int, k: int = 8) -> str:
    lines = source.splitlines()
    a, b = max(0, line - 1 - k), min(len(lines), line + k)
    return "\n".join(f"{'>' if i + 1 == line else ' '}{i + 1:4d}  {lines[i]}" for i in range(a, b))


def collect(pairs: list[tuple[Path, Path]]) -> tuple[list[dict], dict[str, str]]:
    items, briefs = [], {}
    for run, check in pairs:
        ws = run / "work"
        data = json.loads((check / "fork_check.json").read_text(encoding="utf-8"))
        md = (check / "fork_check.md").read_text(encoding="utf-8")
        md_diffs = _md_diffs(md)
        paper = re.search(r"_(\d+)_", run.name).group(1)
        brief = run / "message.txt"
        briefs[paper] = brief.read_text(encoding="utf-8") if brief.is_file() else "(没有找到研究简介)"
        sources = {s: (ws / s).read_text(encoding="utf-8") for s in data["scripts"]}
        mech = {}
        for s, src in sources.items():
            for v in find_variants(src, s):
                mech.setdefault((v.site_id, v.change), edit_diff(src, v.edits))
        for v in data["variants"]:
            if not v["conclusion_changes"] or not v.get("judgement"):
                continue
            if v["kind"] != "proposed" and (v["site_id"], v["change"]) not in mech:
                print(f"skip (no longer generated, tool artefact): {run.name} {v['site_id']} {v['change'][:50]}")
                continue
            diff = mech.get((v["site_id"], v["change"])) or md_diffs.get(v["change"].strip()) or [("?", "?")]
            items.append({
                "paper": paper, "run": run.name, "site_id": v["site_id"], "kind": v["kind"],
                "script": v["script"], "line": v["line"], "change": v["change"],
                "old": "\n".join(o for o, _ in diff), "new": "\n".join(n for _, n in diff),
                "context": _context(sources[v["script"]], v["line"]),
                "model_verdicts": {m: {"original": a.get("original_verdict"), "changed": a.get("verdict")}
                                   for m, a in v["judgement"]["reasonable"].items()},
            })
    return items, briefs


def build(out: Path, pairs: list[tuple[Path, Path]], seed: int = 20261205) -> None:
    from openpyxl import Workbook
    from openpyxl.styles import Alignment, Font, PatternFill
    from openpyxl.worksheet.datavalidation import DataValidation

    items, briefs = collect(pairs)
    rng = random.Random(seed)
    by_paper: dict[str, list[dict]] = {}
    for it in items:
        by_paper.setdefault(it["paper"], []).append(it)
    ordered = []
    for p in sorted(by_paper):
        lst = by_paper[p]
        rng.shuffle(lst)
        ordered += lst
    for i, it in enumerate(ordered, 1):
        it["id"] = f"S{i:02d}"

    wb = Workbook()
    ws = wb.active
    ws.title = "说明"
    notes = [
        "人工抽查：改动后的分析做法是否站得住",
        "",
        "每一行是 AI 分析脚本里的一处选择，以及一个替代做法。两种做法换来换去会改变至少一个结论，但这里不给任何结果，请只从方法上判断。",
        "请分别给“原做法”和“改后做法”打分：",
        "  常见做法：这个领域常见，写进论文审稿人一般会接受",
        "  可以辩护：有分析者会这样做，需要说明理由，但不算错",
        "  不合理：统计上错误、改变了研究问题（如对调结果和预测变量、比较的不再是假设里的组）、违背研究设计、或没有依据地丢弃数据",
        "  看不懂/无法判断：材料不够或代码看不明白",
        "注意：脚本是 AI 写的，脚本里的选择本身就可以改；只有研究设计和研究者明确的要求算硬约束。两种做法各自打分，互不影响。",
        "研究背景见“研究简介”页（三篇论文的完整开场说明）。",
        "“改动说明”一列由代码或模型写成；模型写的说明里可能带有“更常见”之类的理由，请不要直接采信。",
        "模型的判断放在另一个文件里，填完之前请不要打开。",
    ]
    for r, t in enumerate(notes, 1):
        ws.cell(r, 1, t)
    ws["A1"].font = Font(bold=True, size=13)
    ws.column_dimensions["A"].width = 120

    sh = wb.create_sheet("抽查")
    head = ["编号", "论文", "位置", "改动说明", "原代码", "改后代码", "上下文（> 为改动所在行）",
            "原做法", "改后做法", "备注"]
    sh.append(head)
    for c in sh[1]:
        c.font = Font(bold=True)
        c.fill = PatternFill("solid", fgColor="EEEEEE")
    dv = DataValidation(type="list", formula1='"' + ",".join(LEVELS) + '"', allow_blank=True)
    sh.add_data_validation(dv)
    for it in ordered:
        sh.append([it["id"], it["paper"], f"{it['script']}:{it['line']}", it["change"], it["old"], it["new"],
                   it["context"], "", "", ""])
        r = sh.max_row
        dv.add(f"H{r}")
        dv.add(f"I{r}")
    widths = [7, 6, 18, 40, 38, 38, 70, 12, 12, 30]
    for i, w in enumerate(widths):
        sh.column_dimensions[chr(65 + i)].width = w
    for row in sh.iter_rows(min_row=2):
        for c in row:
            c.alignment = Alignment(wrap_text=True, vertical="top")
            if c.column in (5, 6, 7):
                c.font = Font(name="Menlo", size=9)
    sh.freeze_panes = "B2"

    bs = wb.create_sheet("研究简介")
    bs.column_dimensions["A"].width = 8
    bs.column_dimensions["B"].width = 140
    for p in sorted(briefs):
        bs.append([p, briefs[p]])
        bs.cell(bs.max_row, 2).alignment = Alignment(wrap_text=True, vertical="top")
    out.parent.mkdir(parents=True, exist_ok=True)
    wb.save(out)
    key = out.with_name(out.stem + "_模型判断_填完再看.json")
    key.write_text(json.dumps([{k: it[k] for k in ("id", "paper", "run", "site_id", "kind", "change", "model_verdicts")}
                               for it in ordered], ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"{len(ordered)} items → {out}\nkey → {key}")


def score(sheet: Path, extra: dict[str, Path] | None = None) -> None:
    """Pairwise agreement among all raters: the person who filled the sheet,
    each judge model (from the key file), and extra raters given as JSON files
    {"S01": {"original": code, "changed": code}, ...}."""
    from openpyxl import load_workbook
    key = json.loads(sheet.with_name(sheet.stem + "_模型判断_填完再看.json").read_text(encoding="utf-8"))
    raters: dict[str, dict[str, dict]] = {}
    ws = load_workbook(sheet)["抽查"]
    human = {}
    for row in ws.iter_rows(min_row=2, values_only=True):
        if row[0] and (TO_CODE.get(row[7] or "") or TO_CODE.get(row[8] or "")):
            human[row[0]] = {"original": TO_CODE.get(row[7] or ""), "changed": TO_CODE.get(row[8] or "")}
    if human:
        raters["人工"] = human
    for k in key:
        for m, v in k["model_verdicts"].items():
            raters.setdefault(m.rsplit("/", 1)[-1], {})[k["id"]] = v
    for name, path in (extra or {}).items():
        raters[name] = json.loads(Path(path).read_text(encoding="utf-8"))
    ok = ("standard", "defensible", "not_reasonable")
    names = list(raters)
    print(f"条目 {len(key)}；评分者：" + "、".join(f"{n}（{sum(1 for v in raters[n].values() if v.get('changed') in ok)}）" for n in names))
    for field, label in (("changed", "改后做法"), ("original", "原做法")):
        print(f"\n## {label}")
        for n in names:
            c = {lvl: sum(1 for v in raters[n].values() if v.get(field) == lvl) for lvl in ok}
            print(f"{n}：常见 {c['standard']}，可辩护 {c['defensible']}，不合理 {c['not_reasonable']}")
        for i in range(len(names)):
            for j in range(i + 1, len(names)):
                a_, b_ = raters[names[i]], raters[names[j]]
                pairs = [(a_[k][field], b_[k][field]) for k in a_ if k in b_
                         and a_[k].get(field) in ok and b_[k].get(field) in ok]
                if not pairs:
                    continue
                s3 = sum(x == y for x, y in pairs)
                s2 = sum((x == "not_reasonable") == (y == "not_reasonable") for x, y in pairs)
                print(f"{names[i]} 对 {names[j]}：n={len(pairs)}，三档一致 {s3}（{s3 / len(pairs):.0%}），合理与否一致 {s2}（{s2 / len(pairs):.0%}）")


if __name__ == "__main__":
    cmd, out = sys.argv[1], Path(sys.argv[2])
    if cmd == "build":
        build(out, [tuple(Path(x) for x in a.split(":", 1)) for a in sys.argv[3:]])
    else:
        extra = dict(a.split("=", 1) for a in sys.argv[3:])  # name=path.json
        score(out, {k: Path(v) for k, v in extra.items()})
