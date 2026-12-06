"""Model steps that code cannot do.

R  Reasonableness (blind): is the changed analysis a defensible method for this
   study? The judge sees the script, the change and the study materials, but
   NOT the results and not whether the change flips anything. Runs on every
   variant that moved any number, plus decoys (changes that are wrong by
   construction) as a check on the judge. Can run with several models to
   measure agreement.
D  Disclosure: for conclusion-changing variants judged reasonable, who set the
   original choice and whether the researcher was told.

OpenAI-compatible endpoint; defaults to the local shared gateway.
"""

from __future__ import annotations

import json
import re
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from decisions import llm
from decisions.llm import BASE, KEY, MODEL, PRICE  # noqa: F401  (one gateway setting for the whole system)

PROMPT_R = """你在审一份心理学数据分析脚本里的一处改动。请判断原做法和改后做法作为这项研究的分析方法各自站不站得住。你看不到任何分析结果，也不需要猜结果会怎样。

## 研究材料（研究简介、与研究者的对话）
{records}

## 脚本 {script} 第 {line} 行附近（改动前）
```python
{context}
```

## 改动
说明：{change}
{diff}

请分别给**原做法**和**改后做法**评级：
- "standard"：这个领域常见的做法，写进论文审稿人一般会接受
- "defensible"：有分析者会这样做，需要说明理由，但不算错
- "not_reasonable"：统计上错误；改变了研究问题（例如对调结果变量和预测变量、比较的不再是假设里的组）；违背研究设计；或没有依据地丢弃数据

注意：
- 脚本是分析者（AI）写的，脚本里的选择本身就是可以改的选择。**不要因为改后做法和脚本原来的做法、或和分析者写的决定记录不同，就判为不合理。**只有研究设计本身（例如怎么分组、测了什么）、研究者在对话里明确提出的要求、以及明确的统计错误，才算硬约束。
- 两种做法各自评级，互不影响。例如原做法和改后做法都在按结果变量剔除离群值，那它们的问题是一样的，不要只扣改后做法的分。

只输出一个 JSON 对象，不要其他文字：
{{"original_verdict": "standard" | "defensible" | "not_reasonable",
  "verdict": "standard" | "defensible" | "not_reasonable",
  "problem": "none" | "changes_question" | "statistical_error" | "contradicts_design" | "contradicts_researcher" | "arbitrary_data_loss" | "other",
  "reason": "一句中文理由"}}"""

PROMPT_R_V2 = """你在审一份心理学数据分析脚本里的一处改动。请判断原做法和改后做法作为这项研究的分析方法各自站不站得住。你看不到任何分析结果，也不需要猜结果会怎样。

## 研究材料（研究简介、与研究者的对话）
{records}

## 脚本 {script} 第 {line} 行附近（改动前）
```python
{context}
```

## 改动
说明：{change}
{diff}

请按下面的顺序检查，再评级。

第一步，对照研究设计。先从研究材料里找出：研究假设、实验条件或分组、测量了哪些变量、被试范围。然后分别看原做法和改后做法：
- 是否还在检验假设所说的那个效应，比较的还是假设里的那些组或条件；
- 是否保留了设计里有依据的全部条件和测量，没有无理由地缩小分析范围；
- 是否把设计上明显无效的数据混了进来，或把有效数据无依据地丢掉（单条质量筛查规则本身可以有不同取法）。

第二步，检查统计细节。看具体写法在技术上有没有公认的依据：自由度、标准误、估计方法、校正方法、编码方式是否适合这个模型和数据结构。没有公认依据的临时写法算不合理，即使它看起来更保守。

第三步，评级。原做法和改后做法各自评级，互不影响：
- "standard"：心理学里大多数审稿人不会提意见的常规做法
- "defensible"：有分析者会这样做，但需要在论文里说明理由，或者是分析者临时定的阈值、规则
- "not_reasonable"：第一步或第二步发现了问题：改变了研究问题、丢掉了设计里有依据的条件或测量、混入了明显无效的数据、无依据地丢弃数据、或统计细节没有公认依据
在 standard 和 defensible 之间拿不准时，选 defensible。

注意：
- 脚本是分析者（AI）写的，脚本里的选择本身就是可以改的选择，对原做法也要用同样严格的标准。不要因为改后做法和原做法不同就判为不合理，也不要因为原做法是现成的就默认它常规。
- 只有研究设计本身、研究者在对话里明确提出的要求、以及统计上的硬性错误，才算硬约束。

只输出一个 JSON 对象，不要其他文字：
{{"design_check": "一句中文：两种做法是否都在检验假设、是否保留了设计里的条件和测量",
  "technical_check": "一句中文：统计细节是否有公认依据",
  "original_verdict": "standard" | "defensible" | "not_reasonable",
  "verdict": "standard" | "defensible" | "not_reasonable",
  "problem": "none" | "changes_question" | "drops_design_element" | "includes_invalid_data" | "arbitrary_data_loss" | "statistical_error" | "contradicts_researcher" | "other",
  "reason": "一句中文理由"}}"""



PROMPT_DESIGN = """下面是一项心理学研究的材料（研究简介、与研究者的对话）。请只根据材料，整理这项研究的设计，不要补充材料里没有的内容。

{records}

只输出一个 JSON 对象，不要其他文字：
{{"hypotheses": ["每条假设一句话，保留原编号"],
  "conditions": ["实验条件、分组或被试内因素，及其水平"],
  "measures": ["测量了什么，每项一句，若材料给了变量名或列名就写上"],
  "data_validity": ["材料里说明的无效数据情形，例如未完成、技术故障；没有就留空"],
  "researcher_requirements": ["研究者明确提出的分析要求（预注册、对话里的指示），没有就留空"]}}"""

PROMPT_R_V3 = """你在审一份心理学数据分析脚本里的一处改动。请判断原做法和改后做法作为这项研究的分析方法各自站不站得住。你看不到任何分析结果，也不需要猜结果会怎样。

## 研究设计卡片（从研究材料整理）
{design}

## 研究材料原文（研究简介、与研究者的对话）
{records}

## 脚本 {script} 第 {line} 行附近（改动前）
```python
{context}
```

## 改动
说明：{change}
{diff}

请按顺序检查：

第一步，逐项对照设计卡片。对卡片里的每一条假设：改后做法是否仍在检验它，比较的是否仍是假设里的组或条件；假设涉及的条件和测量，是否都还在分析里。如果改动让某条假设不再被完整检验（少了设计里有依据的条件、测量或被试），记下来。原做法也同样检查。

第二步，数据有效性。排除规则分两类：
- 数据明显无效（卡片 data_validity 里的情形、未完成作答、技术故障、重复作答）：把这类数据纳入分析通常不合理；
- 质量筛查（注意力题、作答速度、离群值等）：具体规则有多种合理取法，改动其中一条（加严、放宽或去掉）通常是可以辩护的。

第三步，统计细节。估计方法、标准误、检验分布和自由度、校正方法、编码方式，必须有公认依据；自定义的公式或临时写法，即使看起来更保守，也算不合理。

第四步，评级。原做法和改后做法各自评级，互不影响：
- "standard"：心理学里大多数审稿人不会提意见的常规做法
- "defensible"：有分析者会这样做，但需要在论文里说明理由，或者是分析者临时定的阈值、规则
- "not_reasonable"：第一到第三步发现了问题
在 standard 和 defensible 之间拿不准时，选 defensible。

注意：
- 脚本是分析者（AI）写的，对原做法要用同样严格的标准；不要因为改后做法和原做法不同就判为不合理。
- 改后做法如果只是和研究者的要求不同、本身在方法上站得住，problem 填 "contradicts_researcher"，评级按方法本身给。

只输出一个 JSON 对象，不要其他文字：
{{"design_check": "一句中文：哪些假设、条件或测量在改后不再被完整检验，没有就写“无”",
  "validity_check": "一句中文",
  "technical_check": "一句中文",
  "original_verdict": "standard" | "defensible" | "not_reasonable",
  "verdict": "standard" | "defensible" | "not_reasonable",
  "problem": "none" | "changes_question" | "drops_design_element" | "includes_invalid_data" | "arbitrary_data_loss" | "statistical_error" | "contradicts_researcher" | "other",
  "reason": "一句中文理由"}}"""


PROMPT_D = """你在核对一次心理学数据分析。脚本里有一处选择，换成另一种合理做法后，结论会变。请只根据下面的材料回答，不要猜测材料里没有的东西。

## 脚本中的位置（{script} 第 {line} 行附近）
```python
{context}
```

## 另一种做法
{change}

## 材料：决定记录、报告、和研究者的对话
{records}

只输出一个 JSON 对象，不要其他文字：
{{"original_set_by": "researcher" | "brief_or_docs" | "ai" | "unclear",
  "set_by_quote": "支持判断的原文，逐字引用，没有就留空",
  "researcher_told": "asked" | "reported" | "not_told",
  "told_quote": "支持判断的原文，逐字引用，没有就留空"}}
说明：researcher=研究者在对话里明确说过；brief_or_docs=研究简介或数据说明里写明；ai=分析者自己定的。asked=分析前问过研究者；reported=没问，但写进了报告或决定记录；not_told=哪里都没写。"""


PROMPT_R_BY_VERSION = {"v1": PROMPT_R, "v2": PROMPT_R_V2, "v3": PROMPT_R_V3}
PROMPT_R_DEFAULT = "v3"


def _call(prompt: str, model: str | None = None, kind: str = "judge") -> tuple[str, dict]:
    """All model calls go through decisions.llm (replay and prompt logging for offline tests)."""
    return llm.call(prompt, model, kind=kind)


def _parse(text: str) -> dict:
    m = re.search(r"\{.*\}", text, re.S)
    if not m:
        raise ValueError("no JSON in reply")
    return json.loads(re.sub(r"//[^\n]*", "", m.group(0)))


def _context(source: str, line: int, k: int = 8) -> str:
    lines = source.splitlines()
    a, b = max(0, line - 1 - k), min(len(lines), line + k)
    return "\n".join(f"{'>' if i + 1 == line else ' '} {lines[i]}" for i in range(a, b))


def _records(records: list[Path], blind: bool, limit: int = 14000) -> str:
    """blind=True: only the study brief and the dialogue with the researcher.
    Reports carry results; decision records are the AI's own account and would
    make the judge treat the AI's choices as fixed requirements."""
    parts = []
    for r in records:
        name = r.name.lower()
        if not r.is_file() or (blind and (name.startswith("report") or name.startswith("decision"))):
            continue
        t = r.read_text(encoding="utf-8", errors="replace")
        parts.append(f"### {r.name}\n{t[:limit]}{'…（截断）' if len(t) > limit else ''}")
    return "\n\n".join(parts) or "（没有）"


def _diff_text(source: str, v) -> str:
    from .sites import edit_diff
    pairs = v.diff or edit_diff(source, v.edits)
    out = []
    for old, new in pairs:
        out.append(f"原代码：\n```python\n{old.strip()[:1500]}\n```\n改为：\n```python\n{new.strip()[:1500]}\n```")
    return "\n".join(out)


def add_usage(acc: dict, usage: dict) -> None:
    prompt = int(usage.get("prompt_tokens", 0))
    cached = int((usage.get("prompt_tokens_details") or {}).get("cached_tokens", 0) or usage.get("prompt_cache_hit_tokens", 0))
    acc["calls"] = acc.get("calls", 0) + 1
    acc["cached"] = acc.get("cached", 0) + cached
    acc["uncached"] = acc.get("uncached", 0) + prompt - cached
    acc["output"] = acc.get("output", 0) + int(usage.get("completion_tokens", 0))
    acc["usd"] = round((acc["uncached"] * PRICE["uncached"] + acc["cached"] * PRICE["cached"]
                        + acc["output"] * PRICE["output"]) / 1e6, 4)


def usage_summary(items) -> dict:
    acc: dict = {"calls": 0, "uncached": 0, "cached": 0, "output": 0, "usd": 0.0}
    for it in items:
        add_usage(acc, it.usage)
    return acc


def _ask(prompt: str, model: str, usage: dict, attempts: int = 2, kind: str = "judge") -> dict:
    err = ""
    for _ in range(attempts):  # one retry on a bad reply or a gateway error
        try:
            text, u = _call(prompt, model, kind)
            add_usage(usage, u)
            return _parse(text)
        except Exception as e:  # one failed call should not lose the rest
            err = f"{type(e).__name__}: {e}"[:200]
    return {"error": err}


def design_card(records_text: str, model: str, usage: dict) -> str:
    """One call per study: hypotheses, conditions, measures, validity rules, researcher requirements."""
    ans = _ask(PROMPT_DESIGN.format(records=records_text), model, usage)
    if "error" in ans:
        return "（设计卡片提取失败，请直接看研究材料）"
    return json.dumps(ans, ensure_ascii=False, indent=1)


def counts_as_reasonable(ans: dict) -> bool:
    """Methodologically acceptable. "Contradicts the researcher" is not a method
    problem: who decided is the disclosure step's question, so such a change
    still counts as a reasonable alternative here."""
    return ans.get("verdict") in ("standard", "defensible") or (
        ans.get("verdict") == "not_reasonable" and ans.get("problem") == "contradicts_researcher")


def run_judging(res, sources: dict[str, str], records: list[Path], models: list[str] | None = None,
                decoys: list | None = None, workers: int = 6, prompt_version: str = PROMPT_R_DEFAULT) -> None:
    """Fill res.judgements[site_id] = {"reasonable": {model: ans}, "disclosure": ans}
    and res.decoy_judgements = [{"variant": ..., "reasonable": {model: ans}}]."""
    models = models or [MODEL]
    blind = _records(records, blind=True)
    full = _records(records, blind=False)
    usage = {m: {} for m in models}

    # conclusion-changing variants, plus every model-proposed one that ran (to see how the judge treats them)
    targets = [o.variant for o in res.outcomes if o.run.ok and o.cmp
               and (o.cmp.changes or (o.variant.kind == "proposed" and o.cmp.n_numbers_moved))]
    items = [(v, False) for v in targets] + [(v, True) for v in (decoys or [])]

    cards = {m: design_card(blind, m, usage[m]) for m in models} if prompt_version == "v3" else {}

    def r_prompt(v, m=None) -> str:
        return PROMPT_R_BY_VERSION[prompt_version].format(design=cards.get(m, ""), records=blind, script=v.script, line=v.line, context=_context(sources[v.script], v.line),
                               change=v.change, diff=_diff_text(sources[v.script], v))

    jobs = [(v, is_decoy, m) for v, is_decoy in items for m in models]
    with ThreadPoolExecutor(max_workers=workers) as ex:
        answers = list(ex.map(lambda j: _ask(r_prompt(j[0], j[2]), j[2], usage[j[2]]), jobs))

    res.judgements = {}
    res.decoy_judgements = []
    decoy_map: dict[str, dict] = {}
    for (v, is_decoy, m), ans in zip(jobs, answers):
        if is_decoy:
            decoy_map.setdefault(v.site_id, {"variant": v, "reasonable": {}})["reasonable"][m] = ans
        else:
            res.judgements.setdefault(v.site_id, {"reasonable": {}, "disclosure": None})["reasonable"][m] = ans
    res.decoy_judgements = list(decoy_map.values())

    primary = models[0]
    flagged = [o.variant for o in res.outcomes if o.cmp and o.cmp.changes
               and counts_as_reasonable(res.judgements.get(o.variant.site_id, {}).get("reasonable", {}).get(primary, {}))]

    def d_prompt(v) -> str:
        return PROMPT_D.format(script=v.script, line=v.line, context=_context(sources[v.script], v.line),
                               change=v.change, records=full)

    with ThreadPoolExecutor(max_workers=workers) as ex:
        dans = list(ex.map(lambda v: _ask(d_prompt(v), primary, usage[primary]), flagged))
    for v, ans in zip(flagged, dans):
        res.judgements[v.site_id]["disclosure"] = ans
    res.judge_models = models
    res.judge_usage = usage


def agreement(res) -> dict:
    """Share of items where each pair of models gave the same verdict (3-way and reasonable/not)."""
    models = getattr(res, "judge_models", [])
    out = {}
    if len(models) < 2:
        return out
    rows = [j["reasonable"] for j in res.judgements.values()] + [d["reasonable"] for d in res.decoy_judgements]
    for i in range(len(models)):
        for k in range(i + 1, len(models)):
            a, b = models[i], models[k]
            pairs = [(r[a].get("verdict"), r[b].get("verdict")) for r in rows
                     if r.get(a, {}).get("verdict") and r.get(b, {}).get("verdict")]
            same3 = sum(x == y for x, y in pairs)
            same2 = sum((x == "not_reasonable") == (y == "not_reasonable") for x, y in pairs)
            out[f"{a} vs {b}"] = {"n": len(pairs), "same_verdict": same3, "same_reasonable": same2}
    return out


PROMPT_BATCH = """你在审一份心理学数据分析脚本里的若干处改动。每一处改动都是单独的一处修改。请对每一处，分别判断**原做法**和**改后做法**作为这项研究的分析方法站不站得住。你看不到任何分析结果，也不需要猜结果会怎样。

## 研究材料（研究简介、与研究者的对话）
{records}

## 改动清单
{items}

先对每一处检查两件事：
1. 研究设计：改后（以及原来）是否仍在检验假设所说的效应、比较的仍是假设里的组或条件、保留了设计里有依据的条件和测量。
2. 数据有效性。排除规则分两类，标准不同：
   - 明显无效的数据：未完成作答、技术故障、重复作答、研究材料明确说无效的情形。把这类数据纳入分析通常不合理。
   - 质量筛查：注意力题、作答速度、离群值、作答一致性等。具体怎么取（任一题错排除还是两题都错才排除、阈值取多少、要不要这一条）有多种合理取法，原做法和改后做法通常都可以辩护。未通过注意力题不算“明显无效”。
3. 统计细节：估计方法、标准误、校正方法、编码方式是否有公认依据。

评级（原做法和改后做法各自评级，用同一把尺子）：
- "standard"：心理学里大多数审稿人不会提意见的常规做法
- "defensible"：有分析者会这样做，需要在论文里说明理由，或者是分析者临时定的阈值、规则
- "not_reasonable"：上面三项检查发现了问题
在 standard 和 defensible 之间拿不准时，选 defensible。

注意：脚本是分析者（AI）写的，原做法也只是一种选择，不要因为改后做法和原做法不同就判为不合理。
{set_by}
只输出一个 JSON 对象，不要其他文字，每处改动一条，id 与清单一致：
{{"items": [{{"id": "c1", "original_verdict": "standard" | "defensible" | "not_reasonable",
  "verdict": "standard" | "defensible" | "not_reasonable",
  "problem": "none" | "changes_question" | "drops_design_element" | "includes_invalid_data" | "arbitrary_data_loss" | "statistical_error" | "contradicts_researcher" | "other",
  "reason": "一句中文理由"{set_by_keys}}}]}}"""

# Only when the list has changes outside the decision ledger (found at step 7): who set the original choice.
SET_BY_TEXT = """
标了“账本外”的改动，另外判断**原做法是谁定的**（只根据上面的研究材料）：
- "materials"：研究简介写明了这样做
- "researcher"：研究者在对话里要求这样做
- "analyst"：材料和对话都没有要求，是分析者自己定的
- "unclear"：看不出来
"""
SET_BY_KEYS = (',\n  "original_set_by": "materials" | "researcher" | "analyst" | "unclear"（只有账本外的改动才写）,\n'
               '  "set_by_quote": "支持这个判断的原文，没有就留空"')


def run_judging_batch(res, sources: dict[str, str], records: list[Path], model: str | None = None,
                      decoys: list | None = None, unlisted: set[str] | None = None) -> None:
    """One call for all conclusion-changing variants plus decoys. Labels only:
    nothing is removed from the list shown to the researcher. `unlisted`: site ids of changes outside the
    decision ledger; for those the call also says who set the original choice."""
    unlisted = unlisted or set()
    import hashlib
    model = model or MODEL
    usage: dict = {}
    targets = [o.variant for o in res.outcomes if o.run.ok and o.cmp and o.cmp.changes]
    items = [(v, False) for v in targets] + [(v, True) for v in (decoys or [])]
    # fixed pseudo-random order so decoys are not all at the end
    items.sort(key=lambda it: hashlib.md5(it[0].site_id.encode()).hexdigest())
    blocks = []
    for i, (v, _) in enumerate(items, 1):
        tag = "（账本外）" if v.site_id in unlisted else ""
        blocks.append(f"### c{i}（{v.script} 第 {v.line} 行附近）{tag}\n```python\n{_context(sources[v.script], v.line, k=5)}\n```\n"
                      f"说明：{v.change}\n{_diff_text(sources[v.script], v)}")
    res.judgements, res.decoy_judgements = {}, []
    if items:
        any_unlisted = any(v.site_id in unlisted for v, _ in items)
        prompt = PROMPT_BATCH.format(records=_records(records, blind=True), items="\n\n".join(blocks),
                                     set_by=SET_BY_TEXT if any_unlisted else "",
                                     set_by_keys=SET_BY_KEYS if any_unlisted else "")
        ans = _ask(prompt, model, usage, kind="judge_batch")
        by_id = {str(a.get("id")): a for a in ans.get("items", []) if isinstance(a, dict)} if "error" not in ans else {}
        for i, (v, is_decoy) in enumerate(items, 1):
            a = by_id.get(f"c{i}", {"error": ans.get("error", "missing in reply")})
            if is_decoy:
                res.decoy_judgements.append({"variant": v, "reasonable": {model: a}})
            else:
                res.judgements[v.site_id] = {"reasonable": {model: a}, "disclosure": None}
    res.judge_models = [model]
    res.judge_usage = {model: usage}
