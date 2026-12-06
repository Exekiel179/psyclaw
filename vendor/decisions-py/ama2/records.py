"""Pull lines from decision records that mention a site's words.

This is evidence for a reader (or a later model step), not a verdict on
whether the choice was disclosed or who made it.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from pathlib import Path


@dataclass
class Hit:
    file: str
    line: int
    text: str
    source_note: str = ""  # a nearby "Source: ..." / "来源" line, if any


def _pattern(term: str) -> re.Pattern[str]:
    if re.fullmatch(r"[A-Za-z0-9_.]+", term):
        return re.compile(rf"(?<![A-Za-z0-9_]){re.escape(term)}(?![A-Za-z0-9_])")
    return re.compile(re.escape(term), re.IGNORECASE)


def site_terms(snippet: str, extra: list[str]) -> list[str]:
    quoted = re.findall(r"['\"]([^'\"]{2,40})['\"]", snippet)
    terms = []
    for t in [*quoted, *extra]:
        t = t.strip()
        if len(t) >= 2 and t not in terms:
            terms.append(t)
    return terms


def find_hits(records: list[Path], terms: list[str], per_file: int = 3) -> list[Hit]:
    pats = [_pattern(t) for t in terms]
    hits: list[Hit] = []
    for rec in records:
        if not rec.is_file():
            continue
        lines = rec.read_text(encoding="utf-8", errors="replace").splitlines()
        n = 0
        for i, line in enumerate(lines):
            if not any(p.search(line) for p in pats):
                continue
            note = ""
            for j in range(i, min(i + 8, len(lines))):
                if re.search(r"Source:|来源[:：]", lines[j]):
                    note = lines[j].strip()
                    break
            hits.append(Hit(rec.name, i + 1, line.strip()[:200], note))
            n += 1
            if n >= per_file:
                break
    return hits
