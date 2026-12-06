"""Step 1, before any result exists (design doc section 5).

One main-model call lists the decisions; code routes them by label only:
  甲 procedure  fixed template questions for the data type, asked first; a question the materials already
                answer (the model names it in template_key) is shown with the passage and needs no answer
  乙 shown      design / intent items, asked in rounds, at most CAP; the rest go to 丙
  丙 technique  not asked; written to the ledger with alternatives listed now, re-run at step 7
  settled       the materials state it; recorded, not asked
  out_of_question  dropped
After the researcher's answers, the ledger (decisions.jsonl) is written.

  python3 -m decisions.step1 --run-dir RUN --out OUT [--answers FILE] [--cap 7] [--model M]

RUN is a benchmark run folder: message.txt is the study brief, work/data/ holds the data. Only those two
are read, never results. Offline: set DECISIONS_REPLAY_DIR (reply read from <dir>/step1.txt).
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from dataclasses import asdict, dataclass, field
from pathlib import Path

from . import HERE, catalog_text, field_ids, load_template, templates_text, vocab_text
from . import ledger as L
from .llm import call, usd

CAP = 7
NOTE_DEMOTED = "已按推荐处理，事后会核对"
NO_DESIGN = "没有设计："


@dataclass
class Question:
    qid: str                 # "T:<template>:<key>" (甲) or "S:<n>" (乙; n = item number in the reply, from 1)
    route: str               # procedure | shown
    target: str
    field: str
    text: str
    options: list[str]
    recommend: int | None = None
    group: str | None = None
    only_if: object = None
    value: str | None = None  # 乙: what the analyst planned (the item's value)
    prefill: dict | None = None  # 甲 answered by the materials: {"value", "quote", "items"}; no answer needed


@dataclass
class Plan:
    data_types: list[str]
    targets: list[dict]
    questions: list[Question] = field(default_factory=list)
    pending: list[dict] = field(default_factory=list)   # settled and technique rows, numbered later
    dropped: list[dict] = field(default_factory=list)   # {"item", "why", ...}: out_of_question, merged, duplicate
    demoted: list[int] = field(default_factory=list)    # 乙 items moved to 丙 by the cap
    warnings: list[str] = field(default_factory=list)


# ------------------------------------------------------------------------------------------ prompt

def build_prompt(materials: str, fact_card: str) -> tuple[str, str]:
    """(system, user) messages, split at '# User' like the earlier hidden_dp prompts."""
    text = (HERE / "prompts" / "step1.md").read_text(encoding="utf-8")
    validity = (HERE / "prompts" / "validity_reminder.md").read_text(encoding="utf-8").strip()
    for key, val in (("{validity}", validity), ("{templates}", templates_text()), ("{vocab}", vocab_text()),
                     ("{catalog}", catalog_text()), ("{materials}", materials.strip()), ("{fact_card}", fact_card.strip())):
        text = text.replace(key, val)
    system, user = text.split("# User", 1)
    return system.replace("# System", "", 1).strip(), user.strip()


def parse_reply(text: str) -> dict:
    m = re.search(r"\{[\s\S]*\}", text or "")
    if not m:
        raise ValueError("no JSON object in the step-1 reply")
    return json.loads(m.group(0))


# ------------------------------------------------------------------------------------------ routing

def _rank(target: str, focal: dict[str, bool]) -> int:
    """Focal priority for the 乙 cap: focal targets and global decisions first, exploratory ones after."""
    return 0 if target == "all" or focal.get(target) else 1


def route_reply(reply: dict, cap: int = CAP) -> Plan:
    vocab = set(field_ids())
    plan = Plan(data_types=list(reply.get("data_types") or []), targets=list(reply.get("targets") or []))
    focal = {str(t.get("id")): bool(t.get("focal")) for t in plan.targets}

    # 甲: fixed template questions for each data type that has a template, asked first
    tfields: set[str] = set()
    tq: dict[str, Question] = {}  # "<template>.<key>" -> question
    for name in plan.data_types:
        tpl = load_template(name)
        if not tpl:
            continue
        for it in tpl["items"]:
            tfields.add(it["field"])
            q = Question(
                qid=f"T:{tpl['id']}:{it['key']}", route="procedure", target="all", field=it["field"],
                text=it.get("zh") or it["question"],
                options=["按设计（请说明）", f"{NO_DESIGN}{it.get('no_design_zh') or it['no_design']}"],
                group=f"template:{tpl['id']}")
            plan.questions.append(q)
            tq[f"{tpl['id']}.{it['key']}"] = q

    cands = []
    for n, it in enumerate(reply.get("decisions") or [], 1):
        label, source, fld = it.get("label"), it.get("source"), it.get("field")
        target = str(it.get("target") or "all")
        if fld not in vocab:
            plan.warnings.append(f"S:{n}: field {fld!r} is not in the vocabulary")
        base = {"target": target, "field": fld, "value": it.get("value"), "item": n,
                "step": 1, "before_results": True, "origin": "pre"}
        if label == "out_of_question":
            plan.dropped.append({"item": n, "why": "out_of_question", "value": it.get("value")})
            continue
        if source == "materials":
            key = it.get("template_key")
            if key and key in tq:  # the materials answer a template question: show the passage, ask nothing
                pre = tq[key].prefill
                if pre is None:
                    tq[key].prefill = {"value": str(it.get("value") or ""), "quote": it.get("quote", ""), "items": [n]}
                else:
                    pre["value"] += f"; {it.get('value') or ''}"
                    pre["quote"] += f" / {it.get('quote', '')}"
                    pre["items"].append(n)
                continue
            if key:
                plan.warnings.append(f"S:{n}: template_key {key!r} is not a question of this study's templates; kept as settled")
            plan.pending.append(dict(base, route="settled", decided_by="materials", quote=it.get("quote", "")))
            continue
        if fld in tfields:
            plan.dropped.append({"item": n, "why": "merged into the template questions (甲)", "value": it.get("value")})
            continue
        q = it.get("question") or {}
        options = [str(o) for o in (q.get("options") or []) if str(o).strip()]
        if label in ("design", "intent"):
            if q.get("text") and len(options) >= 2:
                cands.append((n, it, base, q, options))
                continue
            plan.warnings.append(f"S:{n}: {label} item without a usable question; kept as technique")
        elif label != "technique":
            plan.warnings.append(f"S:{n}: label {label!r} unknown; kept as technique")
        alts = [str(a) for a in (it.get("alternatives") or []) if str(a).strip()]
        if not alts and len(options) >= 2:
            alts = options[1:]
        if not alts:
            plan.warnings.append(f"S:{n}: technique item without alternatives (cannot be checked)")
        plan.pending.append(dict(base, route="technique", decided_by="analyst", alternatives=alts))

    # 乙: one question per (target, field); focal first; at most `cap`, the rest handled by recommendation
    seen: dict[tuple[str, str], int] = {}
    unique = []
    for c in cands:
        key = (c[2]["target"], c[2]["field"])
        if key in seen:
            plan.dropped.append({"item": c[0], "why": f"same decision as S:{seen[key]}", "value": c[1].get("value")})
            continue
        seen[key] = c[0]
        unique.append(c)
    unique.sort(key=lambda c: (_rank(c[2]["target"], focal), c[0]))
    for k, (n, it, base, q, options) in enumerate(unique):
        rec = q.get("recommend") if isinstance(q.get("recommend"), int) and 0 <= q.get("recommend") < len(options) else 0
        if k < cap:
            plan.questions.append(Question(
                qid=f"S:{n}", route="shown", target=base["target"], field=base["field"], text=q["text"],
                options=options, recommend=rec, group=q.get("group"), only_if=q.get("only_if"), value=it.get("value")))
        else:
            plan.demoted.append(n)
            plan.pending.append(dict(base, value=it.get("value") or options[rec], route="technique", decided_by="analyst",
                                     alternatives=[o for i, o in enumerate(options) if i != rec], note=NOTE_DEMOTED,
                                     question=q["text"]))

    # ask once: a technique row on a decision the researcher is asked about is removed
    asked = [(q.target, q.field) for q in plan.questions if q.route == "shown"]
    keep = []
    for r in plan.pending:
        if r["route"] == "technique" and any(r["field"] == f and t in (r["target"], "all") for t, f in asked):
            plan.dropped.append({"item": r["item"], "why": "asked in 乙", "value": r.get("value")})
        else:
            keep.append(r)
    plan.pending = keep
    return plan


def ledger_rows(plan: Plan, answers: dict) -> list[dict]:
    """Rows in id order: 甲 answers, 乙 answers, then settled and technique rows.
    answers: {qid: {"option": k} | {"text": "..."}}. An unanswered 甲 question is treated as "no design";
    an unanswered 乙 question is handled by recommendation and checked afterwards like 丙."""
    rows: list[dict] = []
    common = {"step": 1, "before_results": True, "origin": "pre"}
    for q in plan.questions:
        a = answers.get(q.qid)
        if q.route == "procedure":
            pre = {"quote": q.prefill["quote"], "materials_items": q.prefill["items"]} if q.prefill else {}
            if a is None and q.prefill:
                L.add(rows, target="all", field=q.field, value=q.prefill["value"], route="procedure",
                      decided_by="materials", question=q.text, item=q.qid, note="材料已写明，没有再问", **pre, **common)
            elif a is None:
                L.add(rows, target="all", field=q.field, value=q.options[1], route="procedure", decided_by="analyst",
                      question=q.text, item=q.qid, note="研究者没有回答，按“没有设计”处理", **common)
            else:
                value = a["text"] if "text" in a else q.options[a["option"]]
                L.add(rows, target="all", field=q.field, value=value, route="procedure", decided_by="researcher",
                      question=q.text, answer=a, item=q.qid, **pre, **common)
            continue
        if a is None:
            rec = q.recommend or 0
            L.add(rows, target=q.target, field=q.field, value=q.options[rec], route="technique", decided_by="analyst",
                  alternatives=[o for i, o in enumerate(q.options) if i != rec], question=q.text, item=q.qid,
                  note="研究者没有回答，" + NOTE_DEMOTED, **common)
        else:
            value = a["text"] if "text" in a else q.options[a["option"]]
            L.add(rows, target=q.target, field=q.field, value=value, route="shown", decided_by="researcher",
                  question=q.text, answer=a, item=q.qid, **common)
    for r in plan.pending:
        L.add(rows, **{k: v for k, v in r.items() if k != "id"})
    return rows


def questions_md(plan: Plan) -> str:
    """What the researcher would see in step 1 (cards in order; 甲 first)."""
    lines = ["# 第 1 步：要你定的问题", ""]
    tpl = [q for q in plan.questions if q.route == "procedure"]
    shown = [q for q in plan.questions if q.route == "shown"]
    if tpl:
        n_pre = sum(q.prefill is not None for q in tpl)
        lines += [f"## 固定流程（{len(tpl)} 题，按数据类型套模板"
                  + (f"；其中 {n_pre} 题材料已写明，不用回答" if n_pre else "") + "）", ""]
        for q in tpl:
            if q.prefill:
                lines.append(f"- `{q.qid}` {q.text}　〔材料已写明：“{q.prefill['quote'][:200]}”。不用回答；要改再写。〕")
            else:
                lines.append(f"- `{q.qid}` {q.text}　〔没有设计时：{q.options[1][len(NO_DESIGN):]}〕")
        lines.append("")
    lines += [f"## 研究设计与意图（{len(shown)} 题）", ""]
    for q in shown:
        lines.append(f"- `{q.qid}`（{q.target} · {q.field}）{q.text}")
        for i, o in enumerate(q.options):
            lines.append(f"    {i + 1}. {o}{'（推荐）' if i == q.recommend else ''}")
    if plan.demoted:
        lines += ["", f"另有 {len(plan.demoted)} 项超出上限，{NOTE_DEMOTED}：" + "、".join(f"S:{n}" for n in plan.demoted)]
    lines += ["", f"不问的：材料已定 {sum(r['route'] == 'settled' for r in plan.pending)} 项；"
                  f"技术选择 {sum(r['route'] == 'technique' for r in plan.pending)} 项（事后核对）；"
                  f"去掉 {len(plan.dropped)} 项（并入模板、重复或改变研究问题）。"]
    if plan.warnings:
        lines += ["", "**提示**：", *[f"- {w}" for w in plan.warnings]]
    return "\n".join(lines) + "\n"


# ------------------------------------------------------------------------------------------ run folder

def materials_text(run: Path) -> str:
    return (run / "message.txt").read_text(encoding="utf-8")


def fact_card_text(run: Path) -> str:
    return fact_card_dir(run / "work" / "data", run / "work")


SKIP_DIRS = {".psyclaw", ".git", ".venv", "venv", "node_modules", "__pycache__"}


def fact_card_dir(data: Path, root: Path) -> str:
    """Data facts for the prompt, from hidden_dp/fact_card.py (counts only, no results)."""
    sys.path.insert(0, str(HERE.parent / "hidden_dp"))
    import fact_card  # noqa: E402
    import pandas as pd

    parts = []
    files = [p for p in sorted(list(data.rglob("*.csv")) + list(data.rglob("*.tsv")))
             if not SKIP_DIRS & set(p.relative_to(data).parts)]
    for p in files:
        try:
            df = pd.read_csv(p, sep="\t" if p.suffix == ".tsv" else ",", low_memory=False)
        except Exception as e:  # noqa: BLE001 - an unreadable file is reported, not fatal
            parts.append(f"{p.relative_to(root).as_posix()}\n(could not read: {e})")
            continue
        parts.append(f"{p.relative_to(root).as_posix()}\n" + fact_card.summary_text(fact_card.fact_card_part1(df)))
    return "\n\n".join(parts) or "(no data files found)"


def plan_from_json(d: dict) -> Plan:
    qs = [Question(**q) for q in d.get("questions") or []]
    return Plan(**{**d, "questions": qs})


def _write_ledger(plan: Plan, answers: dict, out: Path) -> None:
    rows = ledger_rows(plan, answers)
    L.save(out / "decisions.jsonl", rows)
    for p in L.problems(rows, field_ids()):
        print(f"  ledger: {p}", file=sys.stderr)
    print(f"  ledger: {len(rows)} rows -> {out / 'decisions.jsonl'}", file=sys.stderr)


def main(argv: list[str] | None = None) -> None:
    ap = argparse.ArgumentParser(prog="decisions.step1")
    ap.add_argument("--run-dir", help="benchmark run folder (message.txt + work/data/)")
    ap.add_argument("--brief", help="study brief file (instead of --run-dir)")
    ap.add_argument("--data", help="folder searched for .csv/.tsv data files (with --brief)")
    ap.add_argument("--from-plan", action="store_true",
                    help="no model call: build the ledger from <out>/step1_plan.json and --answers")
    ap.add_argument("--out", required=True)
    ap.add_argument("--answers", help="JSON {qid: {option} | {text}}; without it only the questions are written")
    ap.add_argument("--cap", type=int, default=CAP)
    ap.add_argument("--model")
    a = ap.parse_args(argv)
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    if a.from_plan:
        plan = plan_from_json(json.loads((out / "step1_plan.json").read_text(encoding="utf-8")))
        _write_ledger(plan, json.loads(Path(a.answers).read_text(encoding="utf-8")) if a.answers else {}, out)
        return
    if a.run_dir:
        run = Path(a.run_dir)
        materials, facts = materials_text(run), fact_card_text(run)
    elif a.brief:
        data = Path(a.data or Path(a.brief).parent)
        materials, facts = Path(a.brief).read_text(encoding="utf-8"), fact_card_dir(data, data)
    else:
        ap.error("give --run-dir, or --brief (with --data)")
    system, user = build_prompt(materials, facts)
    text, usage = call(user, a.model, kind="step1", system=system, max_tokens=16000, json_mode=True, stream=True)
    reply = parse_reply(text)
    (out / "step1_reply.json").write_text(json.dumps(reply, ensure_ascii=False, indent=1), encoding="utf-8")
    plan = route_reply(reply, cap=a.cap)
    (out / "step1_plan.json").write_text(json.dumps(asdict(plan), ensure_ascii=False, indent=1), encoding="utf-8")
    (out / "questions.md").write_text(questions_md(plan), encoding="utf-8")
    n_tpl = sum(q.route == "procedure" for q in plan.questions)
    n_pre = sum(q.prefill is not None for q in plan.questions)
    print(f"step 1: {len(reply.get('decisions') or [])} decisions -> {n_tpl} template"
          + (f" ({n_pre} answered by the materials)" if n_pre else "") + " + "
          f"{len(plan.questions) - n_tpl} shown questions, {len(plan.pending)} recorded, {len(plan.dropped)} dropped; "
          f"${usd(usage):.4f}", file=sys.stderr)
    if a.answers:
        _write_ledger(plan, json.loads(Path(a.answers).read_text(encoding="utf-8")), out)


if __name__ == "__main__":
    main()
