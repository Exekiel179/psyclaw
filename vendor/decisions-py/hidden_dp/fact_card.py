"""Data fact card (design doc 4.1): counts and plain lists only, no semantic judgement.

Part 1 (before the plan) comes from the data file alone. Part 2 (after the spec is written) needs the
spec's variables and filters and lives in compare.py, which executes them on the data.
"""
from __future__ import annotations

import re
from collections import defaultdict

import pandas as pd

MAX_LISTED_VALUES = 10


def basic_counts(df: pd.DataFrame) -> dict:
    """Rows; per column non-missing count, distinct values, and the values when there are few."""
    cols = {}
    for c in df.columns:
        s = df[c]
        uniq = s.dropna().unique()
        entry = {"non_missing": int(s.notna().sum()), "n_unique": int(len(uniq))}
        if len(uniq) <= MAX_LISTED_VALUES:
            try:
                entry["values"] = sorted(uniq.tolist())
            except TypeError:
                entry["values"] = [str(v) for v in uniq.tolist()]
        cols[c] = entry
    return {"rows": int(len(df)), "columns": cols}


# --- column-name stem hints (pure string form) -----------------------------------------------

def _parse(col: str, pos: str):
    """Split a column name into (tag, stem, item) with the wave tag at the first or last segment."""
    segs = [s for s in re.split(r"[_.]", col) if s]
    if len(segs) < 2:
        return None
    tag, rest = (segs[0], segs[1:]) if pos == "first" else (segs[-1], segs[:-1])
    rest_s = "_".join(rest)
    m = re.match(r"^(.*?)_?(\d+)$", rest_s)  # item number: its own segment (shs_1) or glued (nce1)
    stem, item = (m.group(1), int(m.group(2))) if m else (rest_s, None)
    return tag.lower(), stem.strip("_").lower(), item


def _groups(cols, pos: str) -> dict:
    g: dict = defaultdict(lambda: defaultdict(set))
    for c in cols:
        p = _parse(c, pos)
        if not p:
            continue
        tag, stem, item = p
        # Boundaries (doc 4.1): a tag needs a letter; a stem needs at least two letters.
        if not re.search(r"[a-z]", tag) or len(re.findall(r"[a-z]", stem)) < 2:
            continue
        g[stem][tag].add(item)
    return {s: dict(t) for s, t in g.items() if len(t) >= 2}


def _covered(groups: dict) -> int:
    return sum(len(v) for tags in groups.values() for v in tags.values())


def stem_hints(columns) -> dict:
    """Group columns sharing a stem across wave tags. One tag position per dataset: the one covering more
    columns. A group is high priority when a tag has >= 2 item columns and the item sets differ."""
    cols = list(columns)
    first, last = _groups(cols, "first"), _groups(cols, "last")
    pos, groups = ("first", first) if _covered(first) >= _covered(last) else ("last", last)
    out = []
    for stem, tags in sorted(groups.items()):
        items = {t: sorted(i for i in v if i is not None) for t, v in sorted(tags.items())}
        has_multi = any(len(v) >= 2 for v in tags.values())
        differ = len({frozenset(v) for v in tags.values()}) > 1
        out.append({"stem": stem, "tags": items, "high": bool(has_multi and differ)})
    return {"tag_position": pos, "groups": out}


def fact_card_part1(df: pd.DataFrame) -> dict:
    card = basic_counts(df)
    card["stem_hints"] = stem_hints(df.columns)
    return card


def _stem_of(columns, pos: str) -> dict:
    """column -> 'stem (tag)' under the dataset's tag position, for columns inside a stem group."""
    groups = _groups(columns, pos)
    out = {}
    for c in columns:
        p = _parse(c, pos)
        if p and p[1] in groups and p[0] in groups[p[1]]:
            out[c] = f"{p[1]} ({p[0]})"
    return out


def summary_text(card: dict, max_groups: int = 8, max_vars: int = 15) -> str:
    """Short text for the main model (doc: about 500-700 tokens); the full card goes to a file.
    Columns that belong to a stem group are collapsed to one line per stem and tag."""
    lines = [f"rows: {card['rows']}"]
    cols = card["columns"]
    stem_of = _stem_of(list(cols), card["stem_hints"]["tag_position"])
    singles, grouped = [], {}
    for c, v in cols.items():
        if "values" not in v or not 3 <= v["n_unique"] <= 7:
            continue
        if c in stem_of:
            g = grouped.setdefault(stem_of[c], {"n": 0, "values": set()})
            g["n"] += 1
            g["values"].update(v["values"])
        else:
            singles.append(f"{c} {v['values']}")
    items = singles + [f"{k}: {g['n']} columns, values {sorted(g['values'])}" for k, g in grouped.items()]
    if items:
        more = f" (+{len(items) - max_vars} more in the full card)" if len(items) > max_vars else ""
        lines.append("variables with 3-7 distinct values: " + "; ".join(items[:max_vars]) + more)
    hi = [g for g in card["stem_hints"]["groups"] if g["high"]]
    for g in hi[:max_groups]:
        lines.append(f"column stem '{g['stem']}' (high priority, item sets differ by tag): "
                     + "; ".join(f"{t}={v}" for t, v in g["tags"].items()))
    return "\n".join(lines)
