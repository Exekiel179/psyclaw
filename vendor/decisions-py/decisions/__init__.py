"""Shared contract between step 1 (before results) and the step-7 fork check (after results).

Three things, each stored in one place (design doc docs/事前事后决定_整合设计v0_20261206.md, section 4):
- the decision ledger format: ledger.py
- the field vocabulary: vocab.json
- the alternatives catalog: catalog/*.md (brain-wiki pages, one section per field)
Questionnaire procedure templates (route 甲) live in templates/.
"""
from __future__ import annotations

import json
import re
from pathlib import Path

HERE = Path(__file__).resolve().parent


def load_vocab() -> dict:
    return json.loads((HERE / "vocab.json").read_text(encoding="utf-8"))


def field_ids() -> list[str]:
    return [f["id"] for f in load_vocab()["fields"]]


def vocab_text() -> str:
    """One line per field for prompts: `id`: English description."""
    return "\n".join(f"- `{f['id']}`: {f['en']}" for f in load_vocab()["fields"])


def catalog_sections() -> dict[str, str]:
    """field id -> its section body in catalog/*.md (a section starts at '## <field id>')."""
    out: dict[str, str] = {}
    for p in sorted((HERE / "catalog").glob("*.md")):
        if p.name == "log.md":
            continue
        text = p.read_text(encoding="utf-8")
        body = text.split("\n---\n", 1)[1] if text.startswith("---") else text
        for m in re.finditer(r"^## (\S+)\n(.*?)(?=^## |^Related:|\Z)", body, re.S | re.M):
            out[m.group(1)] = m.group(2).strip()
    return out


def catalog_text(fields: list[str] | None = None) -> str:
    """Catalog sections for prompts, in vocabulary order (or for the given fields only)."""
    sections = catalog_sections()
    vocab = {f["id"]: f for f in load_vocab()["fields"]}
    parts = []
    for fid in fields or list(vocab):
        if fid in vocab:
            parts.append(f"### {fid}: {vocab[fid]['en']}\n{sections.get(fid, '')}".rstrip())
    return "\n\n".join(parts)


def load_template(name: str) -> dict | None:
    p = HERE / "templates" / f"{name}.json"
    return json.loads(p.read_text(encoding="utf-8")) if p.is_file() else None


def templates_text() -> str:
    """Every procedure template question for prompts: `<template>.<key>` (data type): question."""
    lines = []
    for p in sorted((HERE / "templates").glob("*.json")):
        tpl = json.loads(p.read_text(encoding="utf-8"))
        lines += [f"- `{tpl['id']}.{it['key']}` ({tpl['id']} data): {it['question']}" for it in tpl["items"]]
    return "\n".join(lines) or "(none)"
