"""Write the step-7 results back into the decision ledger (design doc sections 4.1 and 7).

- 甲, 乙 and settled rows: check = skipped (asked or fixed before results; never searched afterwards).
- 丙 rows: one run per option other than the one the script uses. Status: flips if any option changes a
  conclusion point; same if no option does and at least one ran; failed if none ran. An option whose edit
  leaves the script unchanged is the script's own method (skipped, same_as_current); an option the
  translate call says names no concrete method stays failed with vague: true. Options that could
  not be checked stay listed with their reason. An option whose edit the step-7 reader wrote (the translate
  call could not) is marked after_results, with the translate call's reason in first_try.
- Decision points the step-7 reading found outside the ledger: new rows with origin "post".
Re-running step 7 replaces earlier checks and post rows.
"""

from __future__ import annotations

import json

from decisions import ledger as L

SKIP_REASON = {"procedure": "固定流程，事前已问研究者", "shown": "事前已问研究者", "settled": "材料已定"}


def _run(o, alternative: str, extra: dict, repair_note: str = "") -> dict:
    rec = dict(extra, alternative=alternative)
    if o is None:
        rec.update(status="failed", reason="没有运行（改后与原脚本相同）")
    elif not o.run.ok:
        err = o.run.error.split(": ", 1)[1] if o.run.error.startswith(f"{o.variant.script}: ") else o.run.error
        head = "修正一次后仍出错" if o.variant.meta.get("repaired") else "改后脚本出错"
        rec.update(status="failed", reason=f"{head}：{err[:200]}" + (f"；{repair_note}" if repair_note else ""))
    else:
        changes = [{"point": c.path, "p0": c.p0, "p1": c.p1, "kind": c.kind} for c in o.cmp.changes]
        rec.update(status="flips" if changes else "same", changes=changes, numbers_moved=o.cmp.n_numbers_moved,
                   max_logp_shift=round(o.cmp.max_logp_shift, 3))
        if o.cmp.n_at_alpha:
            rec["at_alpha"] = o.cmp.n_at_alpha
        if o.cmp.n_relabel:
            rec["relabel"] = o.cmp.n_relabel
    return rec


def _status(runs: list[dict]) -> str:
    """Options that are the script's own method (status skipped) take no part; only skipped -> skipped."""
    st = {r["status"] for r in runs}
    return ("flips" if "flips" in st else "same" if "same" in st else "failed" if "failed" in st
            else "skipped")


def _labels(res, site_id: str) -> dict:
    """The batch judge's labels for one variant (labels only; nothing is removed)."""
    j = (res.judgements or {}).get(site_id)
    if not j:
        return {}
    a = next(iter(j["reasonable"].values()), {})
    keys = ("verdict", "original_verdict", "problem", "reason", "original_set_by", "set_by_quote", "error")
    return {k: a[k] for k in keys if k in a}


def apply(rows: list[dict], res, translation=None, proposal=None) -> list[dict]:
    out = [dict(r) for r in rows if r.get("origin") != "post"]
    by_site = {o.variant.site_id: o for o in res.outcomes}

    def outcome(v):
        return by_site.get(v.site_id) or by_site.get(res.alias.get(v.site_id, ""))

    ledger_v = {(v.meta.get("ledger_id"), v.meta.get("option")): v for v in res.variants if v.kind == "ledger"}
    post_v = {(v.meta.get("post_key"), v.meta.get("alt")): v for v in res.variants if v.kind == "proposed"}
    cited = {c["ledger_id"] for c in (proposal.cited if proposal is not None else []) if c.get("ledger_id")}
    base_fail = None if res.baseline_ok else f"原脚本没有跑通：{res.baseline_error[:200]}"

    for r in out:
        route = r.get("route")
        if route in SKIP_REASON:
            why = SKIP_REASON["settled"] if r.get("decided_by") == "materials" else SKIP_REASON[route]
            r["check"] = {"status": "skipped", "reason": why}
            continue
        if not r.get("alternatives"):
            r["check"] = {"status": "failed", "reason": "没有事先列出备选做法"}
            continue
        if translation is None:
            r["check"] = {"status": "failed", "reason": "这次核对没有翻译账本里的选项"}
            continue
        opts = [r.get("value")] + list(r["alternatives"])
        cur = translation.current.get(r["id"], 0)
        runs = []
        for k, opt in enumerate(opts):
            if isinstance(cur, int) and k == cur:
                continue
            v = ledger_v.get((r["id"], k))
            if base_fail:
                runs.append({"option": k, "alternative": opt, "status": "failed", "reason": base_fail})
            elif v is None:
                key = f"{r['id']}#{k}"
                reason = translation.failed.get(key, "翻译调用没有给出改动")
                rec = {"option": k, "alternative": opt, "status": "failed", "reason": reason}
                if key in getattr(translation, "same", []):
                    rec.update(status="skipped", same_as_current=True)
                elif key in getattr(translation, "vague", []):
                    rec["vague"] = True
                runs.append(rec)
            else:
                note = (getattr(res, "repair", None).failed.get(f"{r['id']}#{k}", "")
                        if getattr(res, "repair", None) is not None else "")
                rec = _run(outcome(v), opt, {"option": k, "site_id": v.site_id}, note)
                if v.meta.get("repaired"):
                    rec.update(repaired=True, first_error=v.meta.get("first_error", ""))
                if v.meta.get("after_results"):
                    rec.update(after_results=True, first_try=translation.failed.get(f"{r['id']}#{k}", ""))
                if _labels(res, v.site_id):
                    rec["judge"] = _labels(res, v.site_id)
                runs.append(rec)
        r["check"] = {"status": _status(runs) if runs else "failed", "current": cur, "runs": runs}
        if not runs:
            r["check"]["reason"] = "没有要核对的选项"
        if r["id"] in cited:
            r["check"]["also_found_post"] = True

    # a post-hoc alternative whose re-run gives exactly the results of a ledger option tested the same thing:
    # it is shown under that ledger row, not listed again (a fact about the outputs, no judgement of meaning)
    def _key(o):  # only edits that moved some number: identical-to-baseline results say nothing about sameness
        if o is None or not o.run.ok or o.cmp is None or not o.cmp.n_numbers_moved:
            return None
        return json.dumps(o.run.values, sort_keys=True, default=str)

    by_result: dict[str, str] = {}
    for (lid, k), v in ledger_v.items():
        rk = _key(outcome(v))
        if rk:
            by_result.setdefault(rk, f"{lid}#{k}")
    rows_by_id = {r["id"]: r for r in out}

    for pt in (proposal.points if proposal is not None else []):
        runs, set_by = [], None
        for j, a in enumerate(pt["alternatives"]):
            v = post_v.get((pt["key"], j))
            if base_fail:
                runs.append({"alternative": a["why"], "status": "failed", "reason": base_fail})
            elif v is None:
                runs.append({"alternative": a["why"], "status": "failed", "reason": f"改动套不上：{a['reason']}"})
            else:
                rec = _run(outcome(v), a["why"], {"site_id": v.site_id})
                same = by_result.get(_key(outcome(v)) or "")
                if same:
                    rec["same_as"] = same
                lab = _labels(res, v.site_id)
                if lab:
                    rec["judge"] = lab
                    set_by = set_by or lab.get("original_set_by")
                runs.append(rec)
        if runs and all(x.get("same_as") for x in runs):
            for x in runs:  # every alternative repeats a ledger option: note it there, no new row
                lr = rows_by_id.get(x["same_as"].split("#")[0])
                if lr and lr.get("check"):
                    lr["check"]["also_found_post"] = True
            continue
        check = {"status": _status(runs) if runs else "failed", "runs": runs}
        if not runs:
            check["reason"] = "没有给出改法"
        L.add(out, target=pt.get("target") or "all", field=pt.get("field"), value=pt.get("choice"),
              alternatives=[a["why"] for a in pt["alternatives"]], route=None,
              decided_by=set_by if set_by in L.DECIDED_BY else None, step=7, before_results=False, origin="post",
              check=check, conclusion=pt.get("conclusion"), post_key=pt["key"])
    return out
