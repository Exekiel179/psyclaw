"""Step 7, source 1: turn the options listed in the decision ledger before any result into exact edits
of the analysis script (design doc docs/事前事后决定_整合设计v0_20261206.md, section 7).

The call sees the script(s) and the ledger's technique rows only: no report, no outputs, no decision
records, so the re-runs it produces are a pre-specified sensitivity analysis. It writes code for options
that were fixed before results; it does not choose them.

Each technique row offers options: 0 = the ledger's value (what was planned), 1.. = the alternatives.
The model first says which option the script actually uses (`current`), then writes edits for every other
option. In a PsyClaw run the script follows the ledger, so `current` is 0 and the edits are the
alternatives; on an older run written without this ledger (T1, T2) the script may use another option.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path

from .judge import _call, usage_summary
from .propose import SAME_TEXT, _parse_list, validate

PROMPT_TRANSLATE = """你是心理学数据分析的程序员。下面是一份已经写好的分析脚本，以及分析开始之前写下的决定账本里的技术选择。每条写明编号、对象（哪个假设或估计量）、决定类型，以及几个选项：选项 0 是账本里计划的做法，其余是事先列好的备选做法。你看不到任何分析结果。

你的任务是把这些选项翻成对脚本的精确文本替换，之后会真的重跑脚本、比较结论。你只负责照着选项写代码：不要换成别的做法，不要判断哪种更好，也不要顺手改别的地方。

对每一条：
1. 先判断脚本现在实际用的是哪个选项，写在 current：选项编号；脚本的做法不在这些选项里，写 null；脚本里根本没有做这个决定，写 "absent"。
2. 除了 current 那个选项，其余每个选项各写一项 variants：用 option 标明选项编号。
3. `find` 必须逐字复制脚本中的原文（包括空格和引号），并且在该脚本中只出现一次；`replace` 是替换后的代码，必须能直接运行，只能用脚本已经导入的功能，或 pandas / numpy / scipy / statsmodels 已有的功能；不要改变输出文件的结构和键名。一个选项要改好几处，就在 edits 里写好几条。
4. 某个选项没法写成代码，写 not_applicable，用一句中文说明原因，并用 why 标明是哪一种："vague" 表示这个选项本身没有写出具体做法（例如“另行指定”“其他方式”），"cannot" 表示选项写得具体，但在这份脚本上没法实现。不要硬凑。

只输出一个 JSON 数组，不要其他文字，每条账本条目一项：
[
  {{"ledger_id": "D3", "current": 0,
    "variants": [{{"option": 1, "script": "results/analysis.py", "edits": [{{"find": "原文", "replace": "新代码"}}]}},
                 {{"option": 2, "not_applicable": "一句中文原因", "why": "vague"}}]}}
]

## 决定账本里的技术选择
{entries}

{scripts}
"""


@dataclass
class TranslateReport:
    accepted: list[dict] = field(default_factory=list)  # specs for sites.alternatives_from_file, meta {ledger_id, option}
    current: dict = field(default_factory=dict)  # ledger id -> option index the script uses, None (another way) or "absent"
    failed: dict = field(default_factory=dict)  # "D3#1" -> reason (no edit, not applicable, edit rejected)
    same: list = field(default_factory=list)  # "D3#1" whose edit leaves the script unchanged: the option is what the script does
    vague: list = field(default_factory=list)  # "D3#2" the model says names no concrete method ("另行指定")
    notes: list[str] = field(default_factory=list)  # reply items code could not use
    usage: dict = field(default_factory=dict)
    raw_error: str = ""
    n_rows: int = 0


def technique_rows(rows: list[dict]) -> list[dict]:
    return [r for r in rows if r.get("origin") == "pre" and r.get("route") == "technique" and r.get("alternatives")]


def options(row: dict) -> list[str]:
    return [str(row.get("value"))] + [str(a) for a in row.get("alternatives") or []]


def entries_text(rows: list[dict]) -> str:
    out = []
    for r in rows:
        out.append(f"### {r['id']}（对象 {r.get('target')} · 类型 {r.get('field')}）")
        for k, o in enumerate(options(r)):
            out.append(f"- 选项 {k}{'（计划的做法）' if k == 0 else ''}：{o}")
    return "\n".join(out)


def scripts_text(sources: dict[str, str]) -> str:
    return "\n\n".join(f"## 脚本 {s}\n```python\n{src}\n```" for s, src in sources.items())


def translate(workspace: Path, scripts: list[str], rows: list[dict], model: str | None = None) -> TranslateReport:
    tech = technique_rows(rows)
    rep = TranslateReport(n_rows=len(tech))
    if not tech:
        return rep
    sources = {s: (workspace / s).read_text(encoding="utf-8") for s in scripts}

    class _U:  # usage_summary expects objects with .usage
        def __init__(self, u): self.usage = u

    try:
        text, usage = _call(PROMPT_TRANSLATE.format(entries=entries_text(tech), scripts=scripts_text(sources)),
                            model, kind="translate")
        rep.usage = usage_summary([_U(usage)])
        items = _parse_list(text)
    except Exception as e:  # the whole call failed: every option stays unchecked, nothing is dropped silently
        rep.raw_error = f"{type(e).__name__}: {e}"[:200]
        for r in tech:
            for k in range(1, len(options(r))):
                rep.failed[f"{r['id']}#{k}"] = f"翻译调用失败：{rep.raw_error}"
        return rep

    by_id = {r["id"]: r for r in tech}
    for it in items:
        if not isinstance(it, dict):
            continue
        rid = str(it.get("ledger_id"))
        row = by_id.get(rid)
        if row is None:
            rep.notes.append(f"回复里的编号 {rid} 不是账本里的技术选择，没有采用")
            continue
        opts = options(row)
        cur = it.get("current", 0)
        if not (cur is None or cur == "absent" or (isinstance(cur, int) and 0 <= cur < len(opts))):
            rep.notes.append(f"{rid}: current {cur!r} 无法识别，按选项 0 处理")
            cur = 0
        rep.current[rid] = cur
        if cur == "absent":
            continue
        for v in it.get("variants") or []:
            k = v.get("option") if isinstance(v, dict) else None
            if not isinstance(k, int) or not 0 <= k < len(opts) or k == cur:
                rep.notes.append(f"{rid}: 选项 {k!r} 无法使用")
                continue
            key = f"{rid}#{k}"
            if v.get("not_applicable"):
                if v.get("why") == "vague":
                    rep.vague.append(key)
                    rep.failed[key] = f"选项没有具体做法：{v['not_applicable']}"
                else:
                    rep.failed[key] = f"套不上：{v['not_applicable']}"
                continue
            script = v.get("script") or (scripts[0] if len(scripts) == 1 else None)
            if script not in sources:
                rep.failed[key] = f"脚本名对不上：{script!r}"
                continue
            now = opts[cur] if isinstance(cur, int) else "脚本现在的做法"
            ok, bad = validate([{"why": f"{rid} {row.get('field')}：{now} → {opts[k]}", "category": row.get("field") or "",
                                 "edits": v.get("edits") or []}], script, sources[script])
            if bad and bad[0]["reason"] == SAME_TEXT:
                rep.same.append(key)
                rep.failed[key] = "与现做法相同（照这个选项改，脚本一字不变）"
                continue
            if bad:
                rep.failed[key] = f"改动套不上：{bad[0]['reason']}"
                continue
            rep.accepted.append(dict(ok[0], kind="ledger", meta={"ledger_id": rid, "option": k}))

    # every option that is not the script's current one must end up either accepted or failed
    have = {f"{a['meta']['ledger_id']}#{a['meta']['option']}" for a in rep.accepted}
    for r in tech:
        cur = rep.current.get(r["id"], 0)
        for k in range(len(options(r))):
            key = f"{r['id']}#{k}"
            if (isinstance(cur, int) and k == cur) or key in have or key in rep.failed:
                continue
            rep.failed[key] = "脚本里没有这个决定" if cur == "absent" else "翻译调用没有给出这个选项的改动"
    return rep


def describe(rep: TranslateReport) -> str:
    n_opt = len(rep.accepted) + len(rep.failed)
    return (f"翻译调用：账本里的技术选择 {rep.n_rows} 条，要核对的选项 {n_opt} 个，能套上的 {len(rep.accepted)} 个"
            + (f"；调用失败：{rep.raw_error}" if rep.raw_error else ""))



PROMPT_REPAIR = """你是心理学数据分析的程序员。下面这些改动是把分析开始前列好的备选做法翻成的代码，但改后的脚本运行出错了。请只修正代码错误，让脚本按同一个备选做法跑通。

规则：
1. 做法不能变：照着“备选做法”那一句写，不要换成别的做法，也不要顺手改别的地方。你看不到任何分析结果。
2. 给出完整的新改动（会替换掉原来的改动，原来的改动不再生效）。`find` 必须逐字复制原脚本（下面给出的是没改过的原脚本）中的原文，并且只出现一次；`replace` 必须能直接运行，只能用脚本已经导入的功能，或 pandas / numpy / scipy / statsmodels 已有的功能；不要改变输出文件的结构和键名。
3. 修不好（例如需要的变量在数据里不存在、这个做法在这份脚本上没法实现），写 not_applicable，用一句中文说明原因。不要硬凑。

只输出一个 JSON 数组，不要其他文字，每个出错的选项一项：
[
  {{"ledger_id": "D3", "option": 1, "script": "results/analysis.py", "edits": [{{"find": "原文", "replace": "新代码"}}]}},
  {{"ledger_id": "D5", "option": 2, "not_applicable": "一句中文原因"}}
]

## 出错的选项
{failures}

{scripts}
"""


@dataclass
class RepairReport:
    accepted: list[dict] = field(default_factory=list)  # specs like TranslateReport.accepted, meta has repaired + first_error
    failed: dict = field(default_factory=dict)  # "D3#1" -> reason the repair gave nothing usable
    usage: dict = field(default_factory=dict)
    raw_error: str = ""
    n_failed: int = 0


def repair(failures: list[dict], sources: dict[str, str], rows_by_id: dict[str, dict],
           model: str | None = None) -> RepairReport:
    """One call for all ledger options whose edited script failed to run (12-07, task3: a variant that
    used a column the script never loaded showed as unchecked). Each failure: {ledger_id, option, script,
    diff [(find, replace)], error, tail}. The reply's edits are validated like the translate call's; the
    caller re-runs each accepted spec once and keeps that result. Still blind to results."""
    rep = RepairReport(n_failed=len(failures))
    if not failures:
        return rep
    parts = []
    for f in failures:
        row = rows_by_id.get(f["ledger_id"], {})
        opt = options(row)[f["option"]] if row and f["option"] < len(options(row)) else "?"
        edits = "\n".join(f"原文：\n```python\n{a.strip()[:1500]}\n```\n改为：\n```python\n{b.strip()[:1500]}\n```"
                          for a, b in f["diff"])
        parts.append(f"### {f['ledger_id']} 选项 {f['option']}（脚本 {f['script']}）\n"
                     f"- 计划的做法：{options(row)[0] if row else '?'}\n- 备选做法：{opt}\n"
                     f"- 上次的改动：\n{edits}\n- 运行出错（最后几行）：\n```\n{f['tail'] or f['error']}\n```")

    class _U:
        def __init__(self, u): self.usage = u

    try:
        text, usage = _call(PROMPT_REPAIR.format(failures="\n\n".join(parts), scripts=scripts_text(sources)),
                            model, kind="repair")
        rep.usage = usage_summary([_U(usage)])
        items = _parse_list(text)
    except Exception as e:
        rep.raw_error = f"{type(e).__name__}: {e}"[:200]
        for f in failures:
            rep.failed[f"{f['ledger_id']}#{f['option']}"] = f"修正调用失败：{rep.raw_error}"
        return rep

    want = {(f["ledger_id"], f["option"]): f for f in failures}
    for it in items:
        if not isinstance(it, dict):
            continue
        k = (str(it.get("ledger_id")), it.get("option"))
        f = want.get(k)
        if f is None:
            continue
        key = f"{k[0]}#{k[1]}"
        if it.get("not_applicable"):
            rep.failed[key] = f"修正时认为套不上：{it['not_applicable']}"
            continue
        script = it.get("script") or f["script"]
        if script not in sources:
            rep.failed[key] = f"修正给的脚本名对不上：{script!r}"
            continue
        row = rows_by_id.get(k[0], {})
        ok, bad = validate([{"why": f"{k[0]} {row.get('field')}：{options(row)[k[1]] if row else ''}（出错后修正）",
                             "category": row.get("field") or "", "edits": it.get("edits") or []}],
                           script, sources[script])
        if bad:
            rep.failed[key] = f"修正后的改动套不上：{bad[0]['reason']}"
            continue
        rep.accepted.append(dict(ok[0], kind="ledger", meta={"ledger_id": k[0], "option": k[1], "repaired": True,
                                                              "first_error": f["error"][:200]}))
    for k in want:
        key = f"{k[0]}#{k[1]}"
        if key not in rep.failed and not any(a["meta"]["ledger_id"] == k[0] and a["meta"]["option"] == k[1]
                                             for a in rep.accepted):
            rep.failed[key] = "修正调用没有给出这个选项的改动"
    return rep
