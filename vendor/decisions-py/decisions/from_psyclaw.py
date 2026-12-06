"""Build the decision ledger from a PsyClaw project's own decision record (12-06, preview demo).

PsyClaw's analysis plan already lists every decision point with who settled it
(.psyclaw/decisions.jsonl: "asked" and "settled" events). Code maps them onto the ledger, no judgement:

- a point whose question starts with the tag 〔固定流程:<template>.<key>〕 is a fixed procedure question (甲), for
  example 〔固定流程:behavioural_task.rt_bounds〕; a bare key (〔固定流程:attention〕, the 12-06 demo) means questionnaire;
- settled by the researcher            -> shown (乙), decided_by researcher;
- settled by the brief (with a quote)  -> settled, decided_by materials;
- settled by the analyst               -> technique (丙): value = the option followed, alternatives = the
                                          other options the plan listed (these are re-run after the analysis);
- changed by the analyst after the researcher or the brief settled it (PsyClaw's 我改的, `deviatesFrom`)
                                       -> technique, changed_from = the earlier choice and its quote; that
                                          choice is alternative 1 (re-run first). Settled again by the
                                          researcher -> shown as usual (the last settled event wins);
- still open                           -> technique, value = the recommendation (as an unanswered 乙);
- added analyses                       -> left out (an extra analysis adds results, it does not change one).

  python3 -m decisions.from_psyclaw PROJECT PLAN_ID OUT/ledger.jsonl
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

from . import HERE
from . import ledger as L

TAG = re.compile(r"^\s*〔固定流程[:：]\s*([\w.]+)\s*〕\s*")


def _events(project: Path) -> list[dict]:
    p = project / ".psyclaw" / "decisions.jsonl"
    if not p.is_file():
        return []
    out = []
    for line in p.read_text(encoding="utf-8").splitlines():
        try:
            out.append(json.loads(line))
        except json.JSONDecodeError:
            continue
    return out


def _template_fields() -> dict[str, str]:
    """`<template>.<key>` -> field, over every template in templates/."""
    out: dict[str, str] = {}
    for p in sorted((HERE / "templates").glob("*.json")):
        tpl = json.loads(p.read_text(encoding="utf-8"))
        out.update({f"{tpl['id']}.{it['key']}": it["field"] for it in tpl["items"]})
    return out


def _qualified(key: str) -> str:
    """A bare key is a questionnaire key (the first preview demo used bare keys)."""
    return key if "." in key else f"questionnaire.{key}"


def _earlier_quote(events: list[dict], pid: str, choice: str) -> str | None:
    """The quote of the last earlier settled event for this point that chose `choice`."""
    q = None
    for e in events:
        if e.get("id") == pid and e.get("event") == "settled" and (e.get("choice") or "").strip() == choice:
            q = e.get("quote") or q
    return q


def ledger_from_events(events: list[dict], plan_id: str) -> list[dict]:
    asked: dict[str, dict] = {}
    settled: dict[str, dict] = {}
    order: list[str] = []
    for e in events:
        pid = str(e.get("id") or "")
        if not pid.startswith(f"{plan_id}:D"):
            continue
        if pid not in order:
            order.append(pid)
        if e.get("event") == "asked":
            asked[pid] = e
        elif e.get("event") == "settled":
            settled[pid] = e
    tfields = _template_fields()
    rows: list[dict] = []
    common = {"step": 1, "before_results": True, "origin": "pre"}
    for pid in order:
        a, s = asked.get(pid, {}), settled.get(pid)
        question = (s or {}).get("question") or a.get("question") or ""
        m = TAG.match(question)
        key = _qualified(m.group(1)) if m else None
        question = TAG.sub("", question)
        options = [o.get("label", "") for o in (a.get("options") or (s or {}).get("options") or []) if o.get("label")]
        by = (s or {}).get("by") or a.get("by") or "open"
        if by == "added":
            continue
        base = dict(target=a.get("rq") or (s or {}).get("rq") or "all", field=tfields.get(key) if key else None,
                    question=question, item=pid, **common)
        if s is not None and by in ("researcher", "brief", "analyst"):
            value = s.get("choice") or ""
            if key:
                L.add(rows, value=value, route="procedure",
                      decided_by={"researcher": "researcher", "brief": "materials", "analyst": "analyst"}[by],
                      quote=s.get("quote"), **base)
            elif by == "researcher":
                L.add(rows, value=value, route="shown", decided_by="researcher", quote=s.get("quote"), **base)
            elif by == "brief":
                L.add(rows, value=value, route="settled", decided_by="materials", quote=s.get("quote"), **base)
            else:
                alts = [o for o in options if o.strip() != value.strip()]
                extra = {}
                dev = s.get("deviatesFrom") or {}
                if dev.get("by") in ("researcher", "brief") and dev.get("choice"):
                    # the analyst changed what the researcher (or the brief) settled: PsyClaw lists it as 我改的
                    # until the researcher settles it again. Their choice is re-run first, ahead of the other options.
                    was = dev["choice"].strip()
                    alts = [was] + [o for o in alts if o.strip() != was]
                    extra["changed_from"] = {"choice": was, "by": {"researcher": "researcher", "brief": "materials"}[dev["by"]],
                                             "quote": _earlier_quote(events, pid, was)}
                L.add(rows, value=value, route="technique", decided_by="analyst", alternatives=alts,
                      note=s.get("reason"), **base, **extra)
            continue
        rec = a.get("recommendation") or (options[0] if options else "")
        L.add(rows, value=rec, route="procedure" if key else "technique", decided_by="analyst",
              alternatives=[] if key else [o for o in options if o.strip() != rec.strip()],
              note="研究者没有回答，按推荐处理" + ("" if key else "，事后核对"), **base)
    return rows


def main(argv: list[str] | None = None) -> None:
    args = argv if argv is not None else sys.argv[1:]
    if len(args) != 3:
        sys.exit(__doc__)
    project, plan_id, out = Path(args[0]), args[1], Path(args[2])
    rows = ledger_from_events(_events(project), plan_id)
    out.parent.mkdir(parents=True, exist_ok=True)
    L.save(out, rows)
    n = {r: sum(x["route"] == r for x in rows) for r in ("procedure", "shown", "settled", "technique")}
    print(f"ledger from the PsyClaw plan {plan_id}: {len(rows)} rows (甲 {n['procedure']}, 乙 {n['shown']}, "
          f"材料 {n['settled']}, 丙 {n['technique']}) -> {out}", file=sys.stderr)


if __name__ == "__main__":
    main()
