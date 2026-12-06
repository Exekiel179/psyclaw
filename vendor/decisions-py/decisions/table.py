"""Step 8: the decision table in the report (design doc section 8). Code only renders the ledger.

Three groups: what the researcher decided (甲, 乙, and what the materials state); technique choices handled
by recommendation (丙), each checked by re-running the options listed before results; and choices found
after the results. Anything that could not be checked says so.
"""
from __future__ import annotations

WHO = {"materials": "材料写明", "researcher": "研究者要求", "analyst": "分析者自己定的"}


def _p(x) -> str:
    if x is None:
        return "—"
    if abs(x - 0.05) < 0.0005:  # .0496 and .0504 would both print as .050
        return f"{x:.4f}".lstrip("0")
    return "< .001" if x < 0.001 else (f"{x:.3f}".lstrip("0") if x < 1 else "1")


def _cell(x, n: int = 90) -> str:
    s = " ".join(str(x if x is not None else "").split()).replace("|", "／")
    return s if len(s) <= n else s[: n - 1] + "…"


def _point(path: str) -> str:
    return "/".join(path.split("/")[-3:])


def _unique_changes(run: dict) -> list[dict]:
    """The same result is often written to several files (JSON and CSV at full precision, printed text at
    three decimals): list it once, matched on the p values as shown."""
    seen, out = set(), []
    for c in run.get("changes") or []:
        key = (_p(c["p0"]), _p(c.get("p1")), c.get("kind"))
        if key not in seen:
            seen.add(key)
            out.append(c)
    return out


def _flips(run: dict, n: int = 3) -> str:
    ch = _unique_changes(run)
    s = "；".join(f"`{_cell(_point(c['point']), 60)}` p {_p(c['p0'])} → {_p(c['p1'])}"
                 + ("（两边都显著，方向相反）" if c.get("kind") == "sign_flip" else "") for c in ch[:n])
    return s + (f"；另有 {len(ch) - n} 处" if len(ch) > n else "")


def _check_text(r: dict) -> str:
    chk = r.get("check")
    if not chk:
        return "未核对：还没有做第 7 步"
    runs = chk.get("runs") or []
    failed = [x for x in runs if x["status"] == "failed"]
    vague = [x for x in failed if x.get("vague")]
    hard = [x for x in failed if not x.get("vague")]
    same_cur = [x for x in runs if x.get("same_as_current")]
    tail = ""
    if vague:
        tail += f"；另有 {len(vague)} 个选项没有具体做法（如“{_cell(vague[0]['alternative'], 20)}”），没法重跑"
    if same_cur:
        tail += f"；另有 {len(same_cur)} 个选项与现做法相同，不用重跑"
    n_fix = sum(bool(x.get("repaired")) for x in runs if x["status"] != "failed")
    if n_fix:
        tail += f"；其中 {n_fix} 个选项第一次改出错，修正一次后跑通"
    n_alpha = sum(x.get("at_alpha") or 0 for x in runs)
    if n_alpha:
        tail += f"；另有 {n_alpha} 处 p 印出来正好是 .05，看不出落在哪一边，没有计入"
    n_rel = sum(x.get("relabel") or 0 for x in runs)
    if n_rel:
        tail += f"；另有 {n_rel} 处只是同样的 p 值换了标签（例如换了参照组，输出的名称没跟着改），没有计入"
    n_after = sum(bool(x.get("after_results")) for x in runs if x["status"] != "failed")
    if n_after:
        tail += f"；其中 {n_after} 个选项的改动是看过报告后补写的"
    note = ""
    cur = chk.get("current", 0)
    opts = [r.get("value")] + list(r.get("alternatives") or [])
    if cur is None:
        note = "（脚本实际的做法不在列出的选项里）"
    elif isinstance(cur, int) and cur != 0 and cur < len(opts):
        note = f"（脚本实际用的是“{_cell(opts[cur], 40)}”）"
    n_same_as = [x["same_as"].split("#")[0] for x in runs if x.get("same_as")]
    if n_same_as:
        tail += f"；其中 {len(n_same_as)} 个改法重跑结果与 {'、'.join(sorted(set(n_same_as)))} 的选项完全相同"
    if chk.get("also_found_post") and chk["status"] != "failed":
        tail += "；事后通读也找到了这一条"
    hard_note = f"；另有 {len(hard)} 个选项未核对（{_cell(hard[0].get('reason'), 50)}）" if hard else ""
    if chk["status"] == "flips":
        parts = [f"改成“{_cell(x['alternative'], 50)}”：{_flips(x)}" for x in runs if x["status"] == "flips"]
        return "**改变结论**：" + "<br>".join(parts) + hard_note + tail + note
    if chk["status"] == "same":
        n_same = sum(x["status"] == "same" for x in runs)
        return f"已核对，结论不变（{n_same} 个选项）" + hard_note + tail + note
    if chk["status"] == "skipped":
        return "不用重跑：列出的其他选项与现做法相同" + note
    head = "**未核对，事后通读认为这一条可能影响结论**：" if chk.get("also_found_post") else "未核对："
    if chk.get("reason") or not hard:  # no option ran: the first hard failure is the headline, the rest follow
        return head + _cell(chk.get("reason") or "列出的选项都没有具体做法", 80) + hard_note + tail + note
    more = f"；另有 {len(hard) - 1} 个选项未核对" if len(hard) > 1 else ""
    return head + _cell(hard[0].get("reason"), 140) + more + tail + note


def _now_text(r: dict) -> str:
    """现在的做法; a choice the analyst changed after the researcher (or the materials) settled it says so."""
    cf = r.get("changed_from")
    if not cf:
        return _cell(r.get("value"), 70)
    who = "你原本选了" if cf.get("by") == "researcher" else "材料原本写的是"
    why = f"（理由：{_cell(r.get('note'), 60)}）" if r.get("note") else ""
    return (f"**分析时改了**：{who}“{_cell(cf.get('choice'), 40)}”，现在做“{_cell(r.get('value'), 50)}”{why}；"
            "你原本的做法排在第一个重跑")


def _same_type(r: dict, tech: list[dict]) -> str:
    ids = [t["id"] for t in tech if t.get("field") and t.get("field") == r.get("field")]
    return f"（账本里同一决定类型的有 {'、'.join(ids)}）" if ids else ""


def render(rows: list[dict]) -> str:
    fixed = [r for r in rows if r.get("origin") == "pre" and r.get("route") in ("procedure", "shown", "settled")]
    you = [r for r in fixed if r.get("decided_by") == "researcher"]
    mats = [r for r in fixed if r.get("route") == "settled" or r.get("decided_by") == "materials"]
    dflt = [r for r in fixed if r not in you and r not in mats]
    tech = [r for r in rows if r.get("origin") == "pre" and r.get("route") == "technique"]
    post = [r for r in rows if r.get("origin") == "post"]

    def n(rs, st):
        return sum((r.get("check") or {}).get("status") == st for r in rs)

    n_changed = sum(bool(r.get("changed_from")) for r in tech)
    flagged = sum(bool((r.get("check") or {}).get("status") == "failed" and r["check"].get("also_found_post"))
                  for r in tech)
    L = ["# 分析决定表", "",
         f"你定的 {len(you)} 条；材料写明的 {len(mats)} 条；"
         + (f"你没回答、按默认做的 {len(dflt)} 条；" if dflt else "") +
         f"按推荐处理的技术选择 {len(tech)} 条，其中改变结论 {n(tech, 'flips')} 条、"
         f"未核对 {n(tech, 'failed') + sum(not r.get('check') for r in tech)} 条"
         + (f"（其中 {flagged} 条事后通读认为可能影响结论）" if flagged else "")
         + (f"；其中 {n_changed} 条是分析时改掉了你或材料定的做法" if n_changed else "") + "；"
         f"事后发现 {len(post)} 条，其中改变结论 {n(post, 'flips')} 条。", ""]

    head = "| 编号 | 对象 | 决定类型 | 做法 | 来源 |"
    L += ["## 一、你定的", ""]
    if you:
        L += [head, "|---|---|---|---|---|"]
        for r in you:
            src = "你在分析前回答的" + ("（固定流程）" if r["route"] == "procedure" else "")
            L.append(f"| {r['id']} | {_cell(r.get('target'), 20)} | {r.get('field') or '—'} | {_cell(r.get('value'))} | {src} |")
    else:
        L.append("没有：分析前的问题你都没有回答。")
    if mats:
        L += ["", "### 材料写明的", "", head, "|---|---|---|---|---|"]
        for r in mats:
            src = ("材料写明" + (f"：“{_cell(r.get('quote'), 60)}”" if r.get("quote") else "")
                   + ("（固定流程题，没有再问）" if r["route"] == "procedure" else ""))
            L.append(f"| {r['id']} | {_cell(r.get('target'), 20)} | {r.get('field') or '—'} | {_cell(r.get('value'))} | {src} |")
    if dflt:
        L += ["", "### 你没回答、按默认做的", "", "固定流程题没有回答时，按“没有设计”的默认做法处理；要改，回答那道题即可。", "",
              head, "|---|---|---|---|---|"]
        for r in dflt:
            L.append(f"| {r['id']} | {_cell(r.get('target'), 20)} | {r.get('field') or '—'} | {_cell(r.get('value'))} | "
                     f"{_cell(r.get('note') or '没有回答')} |")

    L += ["", "## 二、按推荐处理的技术选择", "",
          "备选做法是在看到任何结果之前列下的；看完结果后逐个重跑，比较结论。", "",
          "| 编号 | 对象 | 决定类型 | 现在的做法 | 核对 |", "|---|---|---|---|---|"]
    for r in tech:
        L.append(f"| {r['id']} | {_cell(r.get('target'), 20)} | {r.get('field') or '—'} | {_now_text(r)} | {_check_text(r)} |")

    L += ["", "## 三、事后发现的", "", "看过结果后通读脚本找到、事前没有列出的选择。", ""]
    flips = [r for r in post if (r.get("check") or {}).get("status") == "flips"]
    rest = [r for r in post if r not in flips]
    if not post:
        L += ["没有。", ""]
    elif flips:
        L += ["| 编号 | 对象 | 决定类型 | 原做法 | 核对 | 原做法谁定的 |", "|---|---|---|---|---|---|"]
        for r in flips:
            L.append(f"| {r['id']} | {_cell(r.get('target'), 20)} | {r.get('field') or '—'} | {_cell(r.get('value'), 60)} | "
                     f"{_check_text(r)} | {WHO.get(r.get('decided_by'), '未判断')} |")
        L.append("")
    else:
        L += ["没有核对出改变结论的。", ""]
    for r in rest:
        L.append(f"- {r['id']}（{_cell(r.get('target'), 20)} · {r.get('field') or '—'}）{_cell(r.get('value'), 60)}：{_check_text(r)}"
                 + _same_type(r, tech))
    if flips:
        types = [f"{r['id']}{_same_type(r, tech)}" for r in flips if _same_type(r, tech)]
        if types:
            L += ["", "决定类型与账本里的条目相同的：" + "；".join(types) + "。是否同一个决定，请你看一下。"]
    return "\n".join(L).rstrip() + "\n"
