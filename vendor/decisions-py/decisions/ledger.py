"""Decision ledger: one jsonl file per analysis, one row per decision (design doc section 4.1).

Contract fields
  id              D1, D2, ...                                    code
  target          hypothesis or estimand id, or "all"            model
  field           decision type from vocab.json                  model
  value           what is done now                               model or researcher
  alternatives    approaches listed before results (route 丙)    model, using the catalog
  route           procedure (甲) | shown (乙) | technique (丙) | settled (materials)    code, from the label
  decided_by      materials | researcher | analyst               code
  step            step of the 8-step procedure it was written in code
  before_results  written before any focal result existed        code
  origin          pre (listed before results) | post (found by the step-7 reading)    code
  check           {"status": same | flips | failed | skipped, ...}                    code, at step 7
The researcher fills nothing. Extra keys (quote, question, answer, note, item, ...) are allowed.
Rows found at step 7 have origin "post" and no route.
"""
from __future__ import annotations

import json
import os
import re
from pathlib import Path

ROUTES = {"procedure": "甲", "shown": "乙", "technique": "丙", "settled": "材料已定"}
DECIDED_BY = ("materials", "researcher", "analyst")
ORIGINS = ("pre", "post")
STATUS = ("same", "flips", "failed", "skipped")
CONTRACT = ("id", "target", "field", "value", "alternatives", "route", "decided_by", "step", "before_results",
            "origin", "check")


def load(path: Path) -> list[dict]:
    path = Path(path)
    if not path.is_file():
        return []
    return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines() if line.strip()]


def save(path: Path, rows: list[dict]) -> None:
    """Rewrite the whole file (atomic replace)."""
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text("".join(json.dumps(r, ensure_ascii=False) + "\n" for r in rows), encoding="utf-8")
    os.replace(tmp, path)


def next_id(rows: list[dict]) -> str:
    nums = [int(m.group(1)) for r in rows if (m := re.fullmatch(r"D(\d+)", str(r.get("id", ""))))]
    return f"D{max(nums, default=0) + 1}"


def add(rows: list[dict], **fields) -> dict:
    """Append a row with a fresh id; contract fields not given are None."""
    row = {k: None for k in CONTRACT}
    row.update(fields)
    row["id"] = next_id(rows)
    if row.get("alternatives") is None:
        row["alternatives"] = []
    rows.append(row)
    return row


def by_id(rows: list[dict]) -> dict[str, dict]:
    return {r["id"]: r for r in rows}


def problems(rows: list[dict], fields: list[str] | None = None) -> list[str]:
    """Contract check (code only, no semantics). `fields`: vocabulary ids; unknown fields are reported."""
    out = []
    seen = set()
    for r in rows:
        rid = r.get("id")
        if rid in seen:
            out.append(f"{rid}: duplicate id")
        seen.add(rid)
        if r.get("origin") not in ORIGINS:
            out.append(f"{rid}: origin {r.get('origin')!r}")
        if r.get("origin") == "pre" and r.get("route") not in ROUTES:
            out.append(f"{rid}: route {r.get('route')!r}")
        if r.get("decided_by") is not None and r.get("decided_by") not in DECIDED_BY:
            out.append(f"{rid}: decided_by {r.get('decided_by')!r}")
        if r.get("route") == "technique" and not r.get("alternatives"):
            out.append(f"{rid}: technique row without alternatives (cannot be checked)")
        # field None = not classified (PsyClaw's own plan points carry no field type): allowed, not a problem
        if fields is not None and r.get("field") is not None and r.get("field") not in fields:
            out.append(f"{rid}: field {r.get('field')!r} not in the vocabulary")
        chk = r.get("check")
        if chk is not None and chk.get("status") not in STATUS:
            out.append(f"{rid}: check status {chk.get('status')!r}")
    return out
