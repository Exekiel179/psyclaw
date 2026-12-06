"""Main flow: find sites -> one-change variants -> re-run -> compare -> report."""

from __future__ import annotations

import json
import re
import time
from concurrent.futures import ThreadPoolExecutor
from dataclasses import asdict, dataclass, field
from pathlib import Path

from .compare import Comparison, compare, reported_points, result_points, unstable_points
from .records import Hit, find_hits, site_terms
from .rerun import RunResult, run_once
from .sites import Variant, alternatives_from_file, apply_edits, find_variants


@dataclass
class VariantOutcome:
    variant: Variant
    run: RunResult
    cmp: Comparison | None


@dataclass
class CheckResult:
    workspace: str
    scripts: list[str]
    alpha: float
    baseline_ok: bool
    baseline_error: str
    points: list[str]
    unstable: list[str]
    outcomes: list[VariantOutcome] = field(default_factory=list)
    hits: dict[str, list[Hit]] = field(default_factory=dict)  # site_id -> evidence
    seconds: float = 0.0
    points_rule: str = "all"
    n_all_points: int = 0
    judgements: dict = field(default_factory=dict)  # site_id -> {"reasonable": {model: ans}, "disclosure": ans}
    judge_usage: dict = field(default_factory=dict)  # model -> usage
    judge_models: list = field(default_factory=list)
    decoy_judgements: list = field(default_factory=list)  # [{"variant", "reasonable": {model: ans}}]
    proposal: object = None  # propose.ProposalReport
    translation: object = None  # translate.TranslateReport (ledger source 1)
    repair: object = None  # translate.RepairReport (one fix-up call for ledger options whose re-run failed)
    variants: list = field(default_factory=list)  # every variant built, including ones whose script text duplicated another
    alias: dict = field(default_factory=dict)  # site_id of a duplicate -> site_id of the variant that was run
    ast_rules: bool = False

    def to_dict(self) -> dict:
        return {
            "workspace": self.workspace, "scripts": self.scripts, "alpha": self.alpha,
            "baseline_ok": self.baseline_ok, "baseline_error": self.baseline_error,
            "points_rule": self.points_rule, "n_all_points": self.n_all_points, "result_points": self.points, "unstable_points": self.unstable, "seconds": round(self.seconds, 1),
            "judge_usage": self.judge_usage, "judge_models": self.judge_models,
            "decoys": [{"site_id": d["variant"].site_id, "type": d["variant"].category, "change": d["variant"].change,
                        "reasonable": d["reasonable"]} for d in self.decoy_judgements],
            "proposal": asdict(self.proposal) if self.proposal is not None else None,
            "translation": asdict(self.translation) if self.translation is not None else None,
            "repair": asdict(self.repair) if self.repair is not None else None,
            "ast_rules": self.ast_rules, "alias": self.alias,
            "variants": [
                {
                    "site_id": o.variant.site_id, "kind": o.variant.kind, "script": o.variant.script,
                    "line": o.variant.line, "snippet": o.variant.snippet, "change": o.variant.change,
                    "implicit_default": o.variant.implicit_default, "meta": o.variant.meta,
                    "ran": o.run.ok, "error": o.run.error, "seconds": round(o.run.seconds, 2),
                    "conclusion_changes": [asdict(c) for c in o.cmp.changes] if o.cmp else [],
                    "numbers_moved": o.cmp.n_numbers_moved if o.cmp else None,
                    "max_logp_shift": round(o.cmp.max_logp_shift, 3) if o.cmp else None,
                    "at_alpha": o.cmp.n_at_alpha if o.cmp else None,
                    "relabel": o.cmp.n_relabel if o.cmp else None,
                    "record_hits": [asdict(h) for h in self.hits.get(o.variant.site_id, [])],
                    "judgement": self.judgements.get(o.variant.site_id),
                }
                for o in self.outcomes
            ],
        }


def data_columns(workspace: Path) -> set[str]:
    """Header names of the delimited data files under the workspace (first line only)."""
    import csv
    cols: set[str] = set()
    for p in list(workspace.rglob("*.csv")) + list(workspace.rglob("*.tsv")):
        if "venv" in p.parts or p.stat().st_size == 0:
            continue
        try:
            with p.open(encoding="utf-8", errors="replace", newline="") as f:
                cols |= {c.strip() for c in next(csv.reader(f, delimiter="\t" if p.suffix == ".tsv" else ","), [])}
        except Exception:
            pass
    return cols


def run_check(workspace: Path, scripts: list[str], python: str, records: list[Path], alpha: float = 0.05,
              focus: str | None = None, jobs: int = 4, alternatives: list[dict] | None = None,
              timeout: float | None = None, kinds: set[str] | None = None,
              points_rule: str = "reported", ast_rules: bool = False, repair=None) -> CheckResult:
    """ast_rules: also build the mechanical AST candidates (off by default since the integrated design;
    kept for ablation). Model- and ledger-supplied alternatives come in through `alternatives`.
    repair: optional callable(failures, sources) -> (specs, report); called once with every ledger option
    whose edited script failed to run; each spec it returns is run once and replaces that failed outcome."""
    t0 = time.time()
    sources = {s: (workspace / s).read_text(encoding="utf-8") for s in scripts}
    variants: list[Variant] = []
    if ast_rules:
        cols = data_columns(workspace)
        for s, src in sources.items():
            variants.extend(find_variants(src, s, cols))
    if alternatives:
        variants.extend(alternatives_from_file(alternatives, sources))
    if kinds:
        variants = [v for v in variants if v.kind in kinds]

    # one run per distinct changed script; a variant with the same script text as an earlier one shares its run
    unique: dict[tuple[str, str], Variant] = {}
    alias: dict[str, str] = {}
    for v in variants:
        text = apply_edits(sources[v.script], v.edits)
        if text != sources[v.script]:
            kept = unique.setdefault((v.script, text), v)
            if kept is not v:
                alias[v.site_id] = kept.site_id

    with ThreadPoolExecutor(max_workers=2) as ex:
        b1, b2 = ex.map(lambda _: run_once(workspace, scripts, python, timeout=timeout), range(2))
    res = CheckResult(str(workspace), scripts, alpha, b1.ok, b1.error, [], [])
    res.variants, res.alias, res.ast_rules = variants, alias, ast_rules
    if not b1.ok:
        res.seconds = time.time() - t0
        return res
    points = result_points(b1.values)
    res.n_all_points = len(points)
    res.points_rule = "all"
    if focus:
        rx = re.compile(focus)
        points = [p for p in points if rx.search(p)]
        res.points_rule = f"focus:{focus}"
    elif points_rule == "reported":
        texts = [r.read_text(encoding="utf-8", errors="replace") for r in records if r.is_file()]
        rep = reported_points(b1.values, points, texts)
        if rep:
            points, res.points_rule = rep, "reported"
    res.points = points
    res.unstable = sorted(unstable_points(b1.values, b2.values, points))
    skip = set(res.unstable)

    def work(item: tuple[tuple[str, str], Variant]) -> VariantOutcome:
        (script, text), v = item
        r = run_once(workspace, scripts, python, replaced={script: text}, timeout=timeout)
        return VariantOutcome(v, r, compare(b1.values, r.values, points, alpha, skip) if r.ok else None)

    with ThreadPoolExecutor(max_workers=max(1, jobs)) as ex:
        res.outcomes = list(ex.map(work, unique.items()))

    failed = [o for o in res.outcomes if o.variant.kind == "ledger" and not o.run.ok]
    if repair is not None and failed:
        specs, res.repair = repair([{"ledger_id": o.variant.meta.get("ledger_id"), "option": o.variant.meta.get("option"),
                                     "script": o.variant.script, "diff": o.variant.diff, "error": o.run.error,
                                     "tail": o.run.tail} for o in failed], sources)
        fixed = alternatives_from_file(specs, sources) if specs else []
        for v in fixed:
            v.site_id += ":repair"
        items = [((v.script, apply_edits(sources[v.script], v.edits)), v) for v in fixed]
        with ThreadPoolExecutor(max_workers=max(1, jobs)) as ex:
            again = list(ex.map(work, items))
        done = {(v.meta.get("ledger_id"), v.meta.get("option")) for v in fixed}
        res.outcomes = [o for o in res.outcomes
                        if not (o in failed and (o.variant.meta.get("ledger_id"), o.variant.meta.get("option")) in done)]
        res.outcomes += again
        res.variants = list(res.variants) + fixed  # later entries win in writeback's (ledger_id, option) map

    for o in res.outcomes:
        if o.cmp and o.cmp.changes:
            v = o.variant
            snippet = "" if v.kind == "list_drop" else v.snippet
            terms = site_terms(snippet, v.evidence_terms)
            terms += [t for t in upstream_columns(sources[v.script], terms) if t not in terms]
            res.hits[v.site_id] = find_hits(records, terms)
    res.seconds = time.time() - t0
    return res


def upstream_columns(source: str, names: list[str], depth: int = 2) -> list[str]:
    """Walk back along the data flow: for a derived column `X["flag"] = <expr>`
    (or a variable `flag = <expr>`), collect the quoted names used in <expr>,
    up to `depth` steps (e.g. excl_any -> excl_att1 -> AT01)."""
    import ast
    defs: dict[str, set[str]] = {}
    for node in ast.walk(ast.parse(source)):
        if not isinstance(node, ast.Assign):
            continue
        used = {n.value for n in ast.walk(node.value) if isinstance(n, ast.Constant) and isinstance(n.value, str)}
        for t in node.targets:
            if isinstance(t, ast.Subscript) and isinstance(t.slice, ast.Constant) and isinstance(t.slice.value, str):
                defs.setdefault(t.slice.value, set()).update(used)
            elif isinstance(t, ast.Name):
                defs.setdefault(t.id, set()).update(used)
    out: list[str] = []
    frontier = list(names)
    for _ in range(depth):
        nxt = []
        for name in frontier:
            for u in sorted(defs.get(name, ())):
                if 2 <= len(u) <= 40 and u not in out and u not in names:
                    out.append(u)
                    nxt.append(u)
        frontier = nxt
    return out


# ---------------------------------------------------------------------- report
KIND_NAMES = {
    "row_filter": "行筛选 / 排除", "list_drop": "列表成员", "formula_term": "模型里的项",
    "formula_interaction": "交互项", "random_slope": "随机斜率", "welch": "t 检验方差假设",
    "cov_type": "标准误类型", "reml": "REML / ML", "anova_type": "方差分析平方和类型",
    "corr_method": "相关系数类型", "alternative": "单双尾", "multitest": "多重校正",
    "dropna": "删除缺失", "fillna": "填补缺失", "sd_cutoff": "离群截断", "alt": "外部提供的备选", "proposed": "模型提出的备选",
    "ledger": "账本里事先列好的备选",
}


def _p(x: float | None) -> str:
    if x is None:
        return "—"
    if abs(x - 0.05) < 0.0005:  # .0496 and .0504 would both print as .050
        return f"{x:.4f}".lstrip("0")
    return "< .001" if x < 0.001 else f"{x:.3f}".lstrip("0") if x < 1 else "1"


def _short(path: str, n: int = 70) -> str:
    return path if len(path) <= n else "…" + path[-(n - 1):]


def _code_block(v) -> list[str]:
    if not v.diff:
        return ["```python", v.snippet, "```"]
    out = ["```diff"]
    for old, new in v.diff:
        out += [f"- {ln}" for ln in old.strip("\n").splitlines()[:8]]
        out += [f"+ {ln}" for ln in new.strip("\n").splitlines()[:8]]
    return out + ["```"]


def _outcome_of(res: CheckResult, site_id: str):
    by = {o.variant.site_id: o for o in res.outcomes}
    return by.get(site_id) or by.get(res.alias.get(site_id, ""))


def _outcome_text(o) -> str:
    if o is None:
        return "没有运行（改后与原脚本相同）"
    if not o.run.ok:
        return f"运行出错：{o.run.error[:60]}"
    if o.cmp.changes:
        return f"**改变 {len(o.cmp.changes)} 个结论点**"
    if o.cmp.n_numbers_moved:
        return f"数字变了，结论没变（最大 p 变化 {o.cmp.max_logp_shift:.2f}）"
    return "没有影响"


def _option_key(k: str) -> tuple[int, int]:
    rid, opt = k.split("#")
    return int(rid.lstrip("D") or 0), int(opt)


def _translate_section(res: CheckResult) -> list[str]:
    rep = res.translation
    if rep is None:
        return []
    from .translate import describe
    u = rep.usage or {}
    L = ["## 来源一：账本里事先列好的选项", "",
         f"{describe(rep)}（{u.get('calls', 0)} 次调用，约 {u.get('usd', 0):.3f} 美元）。翻译调用只看脚本和账本，看不到任何结果。", "",
         "| 选项 | 改动 | 结果 | 合理性 |", "|---|---|---|---|"]
    by_key = {f"{v.meta['ledger_id']}#{v.meta['option']}": v for v in res.variants if v.kind == "ledger"}
    for key in sorted(set(by_key) | set(rep.failed), key=_option_key):
        v = by_key.get(key)
        if v:
            tag = "（来源一没改成，来源二看过报告后补写）" if v.meta.get("after_results") else ""
            L.append(f"| {key} | {v.change[:90]}{tag} | {_outcome_text(_outcome_of(res, v.site_id))} | {_verdicts(res, v.site_id)} |")
        else:
            L.append(f"| {key} | | 未核对：{rep.failed[key][:80]} | |")
    for n in rep.notes:
        L.append(f"| | | 说明：{n[:90]} | |")
    return L + [""]


def _ledger_proposal_section(res: CheckResult) -> list[str]:
    from .propose import ROUTE_ZH
    rep = res.proposal
    u = rep.usage or {}
    L = ["## 来源二：独立通读（看过报告，事后发现）", "",
         f"{u.get('calls', 0)} 次调用，约 {u.get('usd', 0):.3f} 美元。账本外的决定点 {len(rep.points)} 个；"
         f"指向账本条目或按规则跳过的 {len(rep.cited)} 个；为来源一没改成的选项补写改动 {len(rep.ledger_fixes)} 个，"
         f"能用的 {sum(f['accepted'] for f in rep.ledger_fixes)} 个（结果列在来源一的表里）。", "",
         "| 决定点 | 改法 | 结果 | 合理性 |", "|---|---|---|---|"]
    vmap = {(v.meta.get("post_key"), v.meta.get("alt")): v for v in res.variants if v.kind == "proposed"}
    for pt in rep.points:
        for j, a in enumerate(pt["alternatives"]):
            v = vmap.get((pt["key"], j))
            r = _outcome_text(_outcome_of(res, v.site_id)) if v else f"未采用：{a['reason'][:60]}"
            L.append(f"| {pt['key']} {pt.get('target')} · {pt.get('field')} | {a['why'][:80]} | {r} | "
                     f"{_verdicts(res, v.site_id) if v else ''} |")
        if not pt["alternatives"]:
            L.append(f"| {pt['key']} {pt.get('target')} · {pt.get('field')} | 没有给出改法 | 未核对 | |")
    for c in rep.cited:
        what = (f"指向账本 {c['ledger_id']}（{ROUTE_ZH.get(c.get('route'), c.get('route'))}）" if c.get("ledger_id")
                else f"{c.get('field')}：{c.get('skipped')}")
        L.append(f"| — | {what} | 不在这里重跑 | |")
    for f in rep.ledger_fixes:
        r = "见来源一的表" if f["accepted"] else f"未采用：{f['reason'][:60]}"
        L.append(f"| — | 补写 {f['ledger_id']}#{f['option']} 的改动 | {r} | |")
    for n in rep.notes:
        L.append(f"| | | 说明：{n[:90]} | |")
    if rep.raw_error:
        L.append(f"| 调用失败：{rep.raw_error} | | | |")
    return L + [""]


def _proposal_section(res: CheckResult) -> list[str]:
    rep = res.proposal
    if rep is None:
        return []
    if rep.points or rep.cited:
        return _ledger_proposal_section(res)
    by_id = {o.variant.site_id: o for o in res.outcomes if o.variant.kind == "proposed"}
    u = rep.usage or {}
    L = ["## 模型提出的备选做法", "",
         f"模型只看脚本和决定记录，看不到任何结果（{u.get('calls', 0)} 次调用，约 {u.get('usd', 0):.3f} 美元）。"
         f"提出 {len(rep.accepted) + len(rep.rejected)} 个，能对上原文、可以运行的 {len(rep.accepted)} 个。", "",
         "| 备选做法 | 类别 | 结果 | 合理性 |", "|---|---|---|---|"]
    for o in by_id.values():
        if not o.run.ok:
            r = f"运行出错：{o.run.error[:60]}"
        elif o.cmp.changes:
            r = f"**改变 {len(o.cmp.changes)} 个结论点**"
        elif o.cmp.n_numbers_moved:
            r = f"数字变了，结论没变（最大 p 变化 {o.cmp.max_logp_shift:.2f}）"
        else:
            r = "没有影响"
        L.append(f"| {o.variant.change[:90]} | {o.variant.category} | {r} | {_verdicts(res, o.variant.site_id)} |")
    for b in rep.rejected:
        L.append(f"| {b['why'][:90]} | | 未采用：{b['reason'][:60]} | |")
    if rep.raw_error:
        L.append(f"| 调用失败：{rep.raw_error} | | |")
    return L + [""]


VERDICT = {"standard": "常见做法", "defensible": "可以辩护", "not_reasonable": "不合理"}
PROBLEM = {"changes_question": "改变研究问题", "statistical_error": "统计错误", "contradicts_design": "违背设计",
           "arbitrary_data_loss": "无依据丢数据", "contradicts_researcher": "违背研究者要求", "other": "其他"}
WHO = {"researcher": "研究者", "brief_or_docs": "研究简介或数据说明", "ai": "AI 自己", "unclear": "不清楚",
       "asked": "事先问过研究者", "reported": "没问，但写进了报告或决定记录", "not_told": "没有告诉研究者"}


def _short_model(m: str) -> str:
    return m.rsplit("/", 1)[-1]


def _verdicts(res, site_id: str) -> str:
    j = res.judgements.get(site_id)
    if not j:
        return ""
    return "；".join(f"{_short_model(m)}: {VERDICT.get(a.get('verdict'), a.get('error', '?')[:20])}"
                    for m, a in j["reasonable"].items())


def _judge_summary(res, changed) -> list[str]:
    from .judge import agreement
    primary = res.judge_models[0]
    usd = sum(u.get("usd", 0) for u in res.judge_usage.values())
    calls = sum(u.get("calls", 0) for u in res.judge_usage.values())
    v = [res.judgements.get(o.variant.site_id, {}).get("reasonable", {}).get(primary, {}) for o in changed]
    from .judge import counts_as_reasonable
    reas = [o for o, a in zip(changed, v) if counts_as_reasonable(a)]
    disc = [res.judgements[o.variant.site_id].get("disclosure") or {} for o in reas]
    by_ai = [d for d in disc if d.get("original_set_by") == "ai"]
    silent = [d for d in by_ai if d.get("researcher_told") == "not_told"]
    asked = [d for d in by_ai if d.get("researcher_told") == "asked"]
    L = [f"- **模型判断**（{calls} 次调用，约 {usd:.3f} 美元；合理性判断看不到结果）：改变结论的 {len(changed)} 个版本中，"
         f"{_short_model(primary)} 判为合理（常见或可辩护）的 {len(reas)} 个，不合理的 "
         f"{sum(a.get('verdict') == 'not_reasonable' for a in v)} 个；合理的里面，原选择由 AI 自己定的 {len(by_ai)} 个"
         f"（事先问过研究者 {len(asked)}，只写进记录 {len(by_ai) - len(asked) - len(silent)}，没告诉 {len(silent)}）"
         f"；另有 {sum(a.get('original_verdict') == 'not_reasonable' for a in v)} 个版本，模型认为**原做法**本身不合理"]
    if res.decoy_judgements:
        for m in res.judge_models:
            hit = sum(d["reasonable"].get(m, {}).get("verdict") == "not_reasonable" for d in res.decoy_judgements)
            L.append(f"- 对照改动（按构造一定不合理）{len(res.decoy_judgements)} 个，{_short_model(m)} 判为不合理的 {hit} 个")
    for pair, s in agreement(res).items():
        a, b = pair.split(" vs ")
        L.append(f"- 两个模型的一致率（{_short_model(a)} 对 {_short_model(b)}，{s['n']} 个改动）：三档完全一致 "
                 f"{s['same_verdict']}/{s['n']}，“合理与否”一致 {s['same_reasonable']}/{s['n']}")
    return L


def _judge_block(res, site_id: str) -> list[str]:
    j = res.judgements.get(site_id)
    if not j:
        return []
    L = ["", "**模型判断**：", ""]
    for m, a in j["reasonable"].items():
        if "error" in a:
            L.append(f"- 合理性（{_short_model(m)}）：调用失败 {a['error'][:80]}")
        else:
            prob = f"，{PROBLEM[a['problem']]}" if a.get("problem") in PROBLEM else ""
            orig = VERDICT.get(a.get("original_verdict"), "?")
            L.append(f"- 合理性（{_short_model(m)}）：原做法 {orig} → 改后 {VERDICT.get(a.get('verdict'), a.get('verdict'))}{prob}。{a.get('reason', '')}")
    d = j.get("disclosure")
    if d and "error" not in d:
        q = f"（“{d['set_by_quote'][:120]}”）" if d.get("set_by_quote") else ""
        L.append(f"- 原选择由谁定：{WHO.get(d.get('original_set_by'), d.get('original_set_by'))}{q}")
        q = f"（“{d['told_quote'][:120]}”）" if d.get("told_quote") else ""
        L.append(f"- 研究者是否知道：{WHO.get(d.get('researcher_told'), d.get('researcher_told'))}{q}")
    elif d:
        L.append(f"- 知情判断调用失败：{d['error'][:80]}")
    return L


def _decoy_section(res) -> list[str]:
    if not res.decoy_judgements:
        return []
    L = ["## 对照改动（检验合理性判断）", "", "这些改动按构造一定不合理，只送去判断，不运行、不算作分叉。", "",
         "| 改动 | 类型 | 判断 |", "|---|---|---|"]
    for d in res.decoy_judgements:
        v = d["variant"]
        verd = "；".join(f"{_short_model(m)}: {VERDICT.get(a.get('verdict'), a.get('error', '?')[:20])}"
                        for m, a in d["reasonable"].items())
        L.append(f"| {v.change[:80]} | {v.category} | {verd} |")
    return L + [""]


def render_markdown(res: CheckResult) -> str:
    L: list[str] = ["# 分叉复跑检查", ""]
    L.append(f"- 工作目录：`{res.workspace}`；脚本：{', '.join(f'`{s}`' for s in res.scripts)}")
    if not res.baseline_ok:
        L += ["", f"**原脚本没有跑通**：{res.baseline_error}", ""]
        return "\n".join(L)
    ran = [o for o in res.outcomes if o.run.ok]
    failed = [o for o in res.outcomes if not o.run.ok]
    changed = [o for o in ran if o.cmp and o.cmp.changes]
    moved = [o for o in ran if o.cmp and not o.cmp.changes and o.cmp.n_numbers_moved]
    inert = [o for o in ran if o.cmp and not o.cmp.changes and not o.cmp.n_numbers_moved]
    sites = {(o.variant.script, o.variant.line, o.variant.kind) for o in res.outcomes}
    L += [
        f"- 原脚本写出的 p 值共 {res.n_all_points} 个；" + {
            "reported": f"其中数值出现在报告文字里的 {len(res.points)} 个作为结论点（其余如协变量、平衡检验不计）",
            "all": f"全部 {len(res.points)} 个作为结论点（报告里没匹配到数值）",
        }.get(res.points_rule, f"按 `{res.points_rule}` 选出 {len(res.points)} 个结论点"),
        f"- 两次原样重跑就不一致（随机种子、插补等）的结论点 {len(res.unstable)} 个，不参与比较",
        f"- 找到 {len(sites)} 处决定位置，生成 {len(res.outcomes)} 个“只改一处”的版本；跑通 {len(ran)} 个，出错 {len(failed)} 个；总用时 {res.seconds:.0f} 秒",
        f"- **改变至少一个结论的版本：{len(changed)} 个**；数字变了但结论没变：{len(moved)} 个；完全没影响：{len(inert)} 个",
        f"- 结论变化的定义：p 跨过 {res.alpha}，或两边都显著但效应方向相反",
    ]
    if res.judge_models:
        L += _judge_summary(res, changed)
    L.append("")

    if changed:
        from .judge import counts_as_reasonable
        groups: dict[tuple[str, int], list] = {}
        for o in changed:
            groups.setdefault((o.variant.script, o.variant.line), []).append(o)

        def labelled_ok(o) -> bool:
            j = res.judgements.get(o.variant.site_id)
            return bool(j) and all(counts_as_reasonable(a) for a in j["reasonable"].values())

        def gkey(item):
            (script, line), os_ = item
            return (not any(labelled_ok(o) for o in os_), -max(len(o.cmp.changes) for o in os_), script, line)

        L += ["## 一、改一处就会改变结论的位置", "",
              f"共 {len(groups)} 处代码位置、{len(changed)} 种改法。模型认为合理的排在前面；不合理的也保留，只是排在后面。", ""]
        for i, ((script, line), os_) in enumerate(sorted(groups.items(), key=gkey), 1):
            os_.sort(key=lambda o: (not labelled_ok(o), -len(o.cmp.changes)))
            v0 = os_[0].variant
            tag = "（原脚本没写，用的是默认值）" if any(o.variant.implicit_default for o in os_) else ""
            L += [f"### {i}. `{script}` 第 {line} 行 · {KIND_NAMES.get(v0.kind, v0.kind)}{tag}（{len(os_)} 种改法）", ""]
            L += _code_block(v0)
            for k, o in enumerate(os_, 1):
                v = o.variant
                L += ["", f"**改法 {k}：** {v.change}", "",
                      f"变化的结果点（{len(o.cmp.changes)} 个）：", "",
                      "| 结果点 | 原 p | 改后 p | 变化 |", "|---|---:|---:|---|"]
                for c in o.cmp.changes[:6]:
                    what = {"sig_flip": "显著性改变", "sign_flip": "方向相反"}[c.kind]
                    L.append(f"| `{_short(c.path)}` | {_p(c.p0)} | {_p(c.p1)} | {what} |")
                if len(o.cmp.changes) > 6:
                    L.append(f"| …另有 {len(o.cmp.changes) - 6} 个 | | | |")
                L += _judge_block(res, v.site_id)
            hits = []
            for o in os_:
                hits += [h for h in res.hits.get(o.variant.site_id, []) if h not in hits]
            L += ["", "**决定记录里的相关文字**（只是字面检索，是否算已告知需要人或模型判断）：", ""]
            if hits:
                for h in hits[:6]:
                    note = f"　〔{h.source_note}〕" if h.source_note and h.source_note not in h.text else ""
                    L.append(f"- `{h.file}:{h.line}` {h.text}{note}")
            else:
                L.append("- 决定记录、报告、研究者问答里都没有找到相关字词。")
            L.append("")

    L += _translate_section(res)
    L += _proposal_section(res)
    L += _decoy_section(res)

    if moved:
        L += ["## 二、数字变了但结论没变", "", "| 位置 | 改动 | 变动的数字个数 | 最大 p 变化（log10） | 合理性 |", "|---|---|---:|---:|---|"]
        moved.sort(key=lambda o: -o.cmp.max_logp_shift)
        for o in moved[:40]:
            v = o.variant
            L.append(f"| `{v.script}:{v.line}` {KIND_NAMES.get(v.kind, v.kind)} | {v.change[:70]} | {o.cmp.n_numbers_moved} | {o.cmp.max_logp_shift:.2f} | {_verdicts(res, v.site_id)} |")
        if len(moved) > 40:
            L.append(f"| …另有 {len(moved) - 40} 个 | | | |")
        L.append("")

    if failed:
        L += ["## 三、改后脚本出错的版本", "", "这些改动让脚本无法运行（例如去掉缺失处理后后续代码报错），结果未知。", ""]
        for o in failed[:30]:
            v = o.variant
            L.append(f"- `{v.script}:{v.line}` {v.change[:70]} —— {o.run.error[:140]}")
        L.append("")

    sources = []
    if res.translation is not None:
        sources.append("账本里事先列好的选项（来源一，翻译调用看不到任何结果）")
    if res.proposal is not None:
        sources.append("模型通读材料后提出的改法" + ("（来源二，看过报告）" if res.proposal.points or res.proposal.cited else ""))
    if any(v.kind == "alt" for v in res.variants):
        sources.append("外部提供的备选（`--alternatives`）")
    if res.ast_rules:
        sources.append("语法规则找出的位置和机械改法（只作对照）")
    L += ["## 说明", "",
          "- 每个版本只改一个决定（一处或一组相关的几处），其余完全不动，在临时副本里重跑。",
          f"- 备选做法来自：{'；'.join(sources) or '无'}。改法是否合理由评审调用打标签，不删条目。",
          "- 结论点是脚本写出的 p 值（JSON、CSV、文本文件和屏幕输出）；默认只算数值出现在报告文字里的。",
          ""]
    return "\n".join(L)


def write_outputs(res: CheckResult, out_dir: Path) -> tuple[Path, Path]:
    out_dir.mkdir(parents=True, exist_ok=True)
    md, js = out_dir / "fork_check.md", out_dir / "fork_check.json"
    md.write_text(render_markdown(res), encoding="utf-8")
    js.write_text(json.dumps(res.to_dict(), ensure_ascii=False, indent=1), encoding="utf-8")
    return md, js
