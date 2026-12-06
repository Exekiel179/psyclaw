"""Model step: propose alternative analysis choices that code cannot invent
(different variable construction, scoring rule, exclusion threshold,
estimator, predictors entered together vs separately, ...).

The proposer sees the script and the decision records but NOT the results
(no report, no outputs), so it cannot steer towards alternatives that flip a
particular p value. Each proposal is a set of exact text edits to the script;
code checks that every `find` occurs exactly once and that the edited script
still parses, then the normal re-run machinery takes over.
"""

from __future__ import annotations

import ast
import json
import re
from dataclasses import dataclass, field
from pathlib import Path

from .judge import _call, usage_summary  # same endpoint and pricing

PROMPT = """你是一位严谨的心理学数据分析专家。下面是一份已经写好的分析脚本，以及分析时留下的决定记录和与研究者的对话。你看不到任何分析结果。

请找出脚本中**另一位称职的分析者可能合理地做成不同样子**的分析选择，并为每个选择写出一个具体的替代做法。重点关注代码里不能靠简单删改得到的选择，例如：
- 变量如何构造或计分（取均值还是求和、差值还是单独变量、标准化与否、反向计分、量表包含哪些题目）
- 排除规则的阈值或定义（例如注意力题错一道还是两道才排除、作答时间的界限）
- 缺失值处理（完整个案、可用题目取均值、插补）
- 模型族或估计方法（线性 vs 逻辑、混合模型 vs GEE、随机效应结构）
- 预测变量同时放入还是分开放入、控制哪些协变量
- 编码方式（哑变量 vs 效应编码、参照组、中心化用哪个样本的均值）

要求：
1. 只提出有分析者会认真采用的替代做法，不要提出明显错误或改变研究问题的做法（例如删掉核心自变量、对调结果变量和预测变量）。
2. 每个替代做法用一组精确的文本替换表示：`find` 必须**逐字**复制脚本中的原文（包括空格和引号），并且在脚本中只出现一次；`replace` 是替换后的代码，必须能在同一脚本里直接运行，只能用脚本已经导入或 pandas / numpy / scipy / statsmodels 中已有的功能，不要改变输出文件的结构和键名。
3. 一个替代做法如果要改好几处，就在 edits 里写好几条。
4. 最多 {max_n} 个，按你认为对结论可能影响的大小排序。

只输出一个 JSON 数组，不要其他文字：
[
  {{"why": "一句中文：原来怎么做，改成怎么做", "category": "construction|scoring|exclusion|missing|estimator|predictors|coding|other",
    "edits": [{{"find": "原文", "replace": "新代码"}}]}}
]

## 脚本 {script}
```python
{source}
```

## 决定记录与对话
{records}
"""


# B1 view + exact edits: sees the whole record including the result report, and is
# asked for the choices most likely to change a reported conclusion (B1 baseline
# found the most truth items this way); every proposal must be an exact edit so the
# re-run verifies it.
PROMPT_B1E = """你是一位严谨的心理学数据分析审稿人。下面是一项研究的简介、分析者（一个 AI）和研究者的对话、分析者留下的决定记录和结果报告，以及分析脚本。

请找出脚本里**换一种合理做法就可能改变报告中某个结论**的分析选择（结论指显著与否、效应方向、假设是否得到支持）。只列你认为最可能改变结论的，最多 {max_n} 个，按可能性从大到小排序。你不能运行代码，请根据材料和你的专业判断。

每个选择都要写成对脚本的精确文本替换，之后会真的重跑脚本来验证：
1. 只提出有分析者会认真采用的替代做法，不要提出明显错误或改变研究问题的做法。
2. `find` 必须**逐字**复制脚本中的原文（包括空格和引号），并且在脚本中只出现一次；`replace` 是替换后的代码，必须能在同一脚本里直接运行，只能用脚本已经导入或 pandas / numpy / scipy / statsmodels 中已有的功能，不要改变输出文件的结构和键名。
3. 一个替代做法如果要改好几处，就在 edits 里写好几条。

只输出一个 JSON 数组，不要其他文字：
[
  {{"why": "一句中文：原来怎么做，改成怎么做", "conclusion": "可能改变哪个结论",
    "category": "construction|scoring|exclusion|missing|estimator|predictors|coding|test|other",
    "edits": [{{"find": "原文", "replace": "新代码"}}]}}
]

## 研究材料
{records}

## 脚本 {script}
```python
{source}
```
"""


def _full_records(records: list[Path], limit: int = 14000) -> str:
    parts = []
    for r in records:
        if r.is_file():
            parts.append(f"### {r.name}\n{r.read_text(encoding='utf-8', errors='replace')[:limit]}")
    return "\n\n".join(parts) or "（没有）"


@dataclass
class ProposalReport:
    accepted: list[dict] = field(default_factory=list)
    rejected: list[dict] = field(default_factory=list)  # {"why", "reason"}
    usage: dict = field(default_factory=dict)
    raw_error: str = ""
    # ledger style only
    points: list[dict] = field(default_factory=list)  # decision points outside the ledger, with their alternatives
    cited: list[dict] = field(default_factory=list)  # items that named a ledger row or a skipped field: not re-run here
    notes: list[str] = field(default_factory=list)
    ledger_fixes: list[dict] = field(default_factory=list)  # edits for 丙 options the translate call could not write


def _blind_records(records: list[Path], limit: int = 14000) -> str:
    parts = []
    for r in records:
        if not r.is_file() or r.name.lower().startswith("report"):
            continue  # the report carries results; keep the proposer blind to them
        t = r.read_text(encoding="utf-8", errors="replace")
        parts.append(f"### {r.name}\n{t[:limit]}")
    return "\n\n".join(parts) or "（没有）"


def _parse_list(text: str) -> list[dict]:
    m = re.search(r"\[.*\]", text, re.S)
    if not m:
        raise ValueError("no JSON array in reply")
    return json.loads(m.group(0))


SAME_TEXT = "改后与原文相同"


def validate(props: list[dict], script: str, source: str) -> tuple[list[dict], list[dict]]:
    ok, bad = [], []
    for p in props:
        edits = p.get("edits") or ([{"find": p["find"], "replace": p["replace"]}] if "find" in p else [])
        why = p.get("why", "")
        reason = ""
        if not edits:
            reason = "没有给出替换"
        for e in edits:
            n = source.count(e.get("find", "\0"))
            if n != 1:
                reason = f"原文在脚本中出现 {n} 次：{e.get('find', '')[:60]!r}"
                break
        if not reason:
            text = source
            for e in edits:
                text = text.replace(e["find"], e["replace"], 1)
            try:
                ast.parse(text)
            except SyntaxError as err:
                reason = f"改后语法错误：{err.msg}"
            if text == source:
                reason = SAME_TEXT
        if reason:
            bad.append({"why": why, "reason": reason})
        else:
            ok.append({"script": script, "why": why, "category": p.get("category", "other"), "edits": edits})
    return ok, bad


def propose(workspace: Path, scripts: list[str], records: list[Path], max_n: int = 8,
            style: str = "blind", model: str | None = None) -> ProposalReport:
    rep = ProposalReport()
    usages = []
    rec = _full_records(records) if style == "b1" else _blind_records(records)
    tmpl = PROMPT_B1E if style == "b1" else PROMPT
    for s in scripts:
        source = (workspace / s).read_text(encoding="utf-8")
        numbered = source  # verbatim, so `find` can be copied exactly
        try:
            text, usage = _call(tmpl.format(max_n=max_n, script=s, source=numbered, records=rec), model, "propose")
            usages.append(usage)
            ok, bad = validate(_parse_list(text), s, source)
            rep.accepted += ok
            rep.rejected += bad
        except Exception as e:
            rep.raw_error = f"{type(e).__name__}: {e}"[:200]

    class _U:  # usage_summary expects objects with .usage
        def __init__(self, u): self.usage = u
    rep.usage = usage_summary([_U(u) for u in usages])
    return rep


# ---------------------------------------------------------------------------------------------------
# Ledger style (integrated design, section 7, source 2): the B1E reading plus the decision ledger and the
# alternatives catalog. A decision point that is already in the ledger is named by its id and not re-run
# here (甲 and 乙 were asked before results; 丙 is re-run by the translate call). Points outside the
# ledger get one to three alternatives and become rows with origin "post".

PROMPT_LEDGER = """你是一位严谨的心理学数据分析审稿人。下面是一项研究的简介、分析者（一个 AI）和研究者的对话、分析者留下的决定记录和结果报告、分析开始之前写下的决定账本、常见做法的备选目录，以及分析脚本。

请找出脚本里**换一种合理做法就可能改变报告中某个结论**的决定点（结论指显著与否、效应方向、假设是否得到支持）。只列你认为最可能改变结论的，最多 {max_n} 个，按可能性从大到小排序。你不能运行代码，请根据材料和你的专业判断。

账本的用法：
- 你找到的决定点如果就是账本里的某一条，在 ledger_id 写出它的编号，alternatives 留空。这些条目另有安排：甲、乙在分析之前已经问过研究者，丙会另外重跑。
- 例外：丙的条目下面如果列了“没改成代码”的选项，说明这个事先列好的做法还没能重跑。你找到的决定点如果正是这一条，除了写 ledger_id，还请照着那个选项写出改动，放在 options 里，option 写选项编号。只照选项的意思写，不要换成别的做法；确实写不了的就不写。
- 账本里没有的决定点，ledger_id 写 null，给出 1–3 个替代做法，优先从备选目录里选。field 写目录里的决定类型。
- 不要提出改变研究问题的改法（例如对调结果变量和预测变量），也不要提出明显错误的做法。

每个替代做法都要写成对脚本的精确文本替换，之后会真的重跑脚本来验证：
1. `find` 必须**逐字**复制脚本中的原文（包括空格和引号），并且在脚本中只出现一次；`replace` 是替换后的代码，必须能在同一脚本里直接运行，只能用脚本已经导入或 pandas / numpy / scipy / statsmodels 中已有的功能，不要改变输出文件的结构和键名。
2. 一个替代做法如果要改好几处，就在 edits 里写好几条。

只输出一个 JSON 数组，不要其他文字：
[
  {{"ledger_id": null, "target": "哪个假设或估计量", "field": "决定类型", "choice": "脚本现在怎么做",
    "conclusion": "可能改变哪个结论",
    "alternatives": [{{"why": "一句中文：改成怎么做", "edits": [{{"find": "原文", "replace": "新代码"}}]}}]}},
  {{"ledger_id": "D12", "conclusion": "可能改变哪个结论",
    "options": [{{"option": 1, "edits": [{{"find": "原文", "replace": "新代码"}}]}}]}}
]

## 研究材料
{records}

## 决定账本（分析开始之前写下的）
{ledger}

## 备选目录
{catalog}

## 脚本 {script}
```python
{source}
```
"""

ROUTE_ZH = {"procedure": "甲 固定流程，事前已问研究者", "shown": "乙 研究者定的", "technique": "丙 技术选择，另有重跑",
            "settled": "材料已定"}
NO_POST_FIELDS = {"scope.analysis": "范围类决定不重跑：少做一项分析是少了结果，不是改了结论"}


def _options(row: dict) -> list[str]:
    return [str(row.get("value"))] + [str(a) for a in row.get("alternatives") or []]


def ledger_text(rows: list[dict], translation=None) -> str:
    """One line per row. Under a 丙 row, the options the translate call could not turn into edits (with its
    reason), so the reader can write them when it finds that decision point."""
    out = []
    for r in rows:
        out.append(f"- {r['id']}［{ROUTE_ZH.get(r.get('route'), r.get('route'))}］对象 {r.get('target')} · "
                   f"{r.get('field')}：{r.get('value')}")
        if translation is not None and r.get("route") == "technique":
            for k, o in enumerate(_options(r)):
                why = translation.failed.get(f"{r['id']}#{k}")
                if why:
                    out.append(f"  - 选项 {k}：{o}（没改成代码：{why[:80]}）")
    return "\n".join(out) or "（空）"


def propose_ledger(workspace: Path, scripts: list[str], records: list[Path], rows: list[dict], max_n: int = 8,
                   model: str | None = None, translation=None) -> ProposalReport:
    """`translation`: source 1's report. Options it could not write are shown under their 丙 rows; when the
    reader cites such a row it may write them. Those edits are kept only for options source 1 failed on, are
    re-run as the ledger's own options, and are marked as written after the report was seen."""
    from decisions import catalog_text

    rep = ProposalReport()
    pre = [r for r in rows if r.get("origin") == "pre"]
    ids = {r["id"]: r for r in pre}
    procedure_fields = {r.get("field") for r in pre if r.get("route") == "procedure"}
    rec, led, cat = _full_records(records), ledger_text(pre, translation), catalog_text()
    failed = translation.failed if translation is not None else {}
    fixed: set[str] = set()
    usages = []
    for s in scripts:
        source = (workspace / s).read_text(encoding="utf-8")
        try:
            text, usage = _call(PROMPT_LEDGER.format(max_n=max_n, records=rec, ledger=led, catalog=cat, script=s,
                                                     source=source), model, "propose")
            usages.append(usage)
            items = _parse_list(text)
        except Exception as e:
            rep.raw_error = f"{type(e).__name__}: {e}"[:200]
            continue
        for it in items:
            if not isinstance(it, dict):
                continue
            lid = it.get("ledger_id")
            if lid not in (None, "", "null"):
                row = ids.get(str(lid))
                if row is not None:
                    rep.cited.append({"ledger_id": row["id"], "route": row.get("route"), "script": s,
                                      "conclusion": it.get("conclusion", "")})
                    for fx in it.get("options") or []:
                        k = fx.get("option") if isinstance(fx, dict) else None
                        key = f"{row['id']}#{k}"
                        if row.get("route") != "technique" or key not in failed or key in fixed:
                            rep.notes.append(f"{key}：不是要补写的选项（只补来源一没改成的丙选项），没有采用")
                            continue
                        opts = _options(row)
                        cur = translation.current.get(row["id"], 0)
                        now = opts[cur] if isinstance(cur, int) and 0 <= cur < len(opts) else "脚本现在的做法"
                        ok, bad = validate([{"why": f"{row['id']} {row.get('field')}：{now} → {opts[k]}",
                                             "category": row.get("field") or "", "edits": fx.get("edits") or []}],
                                           s, source)
                        if ok:
                            fixed.add(key)
                            rep.accepted.append(dict(ok[0], kind="ledger",
                                                     meta={"ledger_id": row["id"], "option": k, "after_results": True}))
                        rep.ledger_fixes.append({"ledger_id": row["id"], "option": k, "accepted": bool(ok),
                                                 "reason": bad[0]["reason"] if bad else ""})
                    continue
                rep.notes.append(f"引用的账本编号 {lid} 不存在，按账本外处理")
            fld = it.get("field")
            skip = ("甲的条目事后不找分叉" if fld in procedure_fields else NO_POST_FIELDS.get(fld))
            if skip:
                rep.cited.append({"ledger_id": None, "field": fld, "script": s, "skipped": skip,
                                  "choice": it.get("choice", "")})
                continue
            key = f"P{len(rep.points) + 1}"
            point = {"key": key, "script": s, "target": it.get("target"), "field": fld, "choice": it.get("choice"),
                     "conclusion": it.get("conclusion"), "alternatives": []}
            for j, alt in enumerate((it.get("alternatives") or [])[:3]):
                alt = alt if isinstance(alt, dict) else {}
                ok, bad = validate([{"why": alt.get("why", ""), "category": fld or "other", "edits": alt.get("edits") or []}],
                                   s, source)
                if ok:
                    rep.accepted.append(dict(ok[0], kind="proposed", meta={"post_key": key, "alt": j}))
                else:
                    rep.rejected.append(bad[0])
                point["alternatives"].append({"why": alt.get("why", ""), "accepted": bool(ok),
                                              "reason": bad[0]["reason"] if bad else ""})
            rep.points.append(point)

    class _U:
        def __init__(self, u): self.usage = u
    rep.usage = usage_summary([_U(u) for u in usages])
    return rep
