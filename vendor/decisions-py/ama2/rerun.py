"""Run an analysis (one or more scripts) in a throwaway copy of its workspace
and collect the numbers it writes (JSON and CSV files it creates or rewrites).
"""

from __future__ import annotations

import csv
import io
import json
import re
import os
import shutil
import subprocess
import tempfile
import time
from dataclasses import dataclass, field
from pathlib import Path

IGNORE = shutil.ignore_patterns("__pycache__", ".git", "*.pyc", ".venv", "venv", "node_modules", ".psyclaw")


@dataclass
class RunResult:
    ok: bool
    values: dict[str, object] = field(default_factory=dict)  # flattened path -> value
    error: str = ""
    seconds: float = 0.0
    tail: str = ""  # last lines of stderr when the run failed (for the one repair call)


def _flatten_json(obj: object, prefix: str, out: dict[str, object]) -> None:
    if isinstance(obj, dict):
        for k, v in obj.items():
            _flatten_json(v, f"{prefix}/{k}", out)
    elif isinstance(obj, list):
        for i, v in enumerate(obj):
            _flatten_json(v, f"{prefix}/{i}", out)
    else:
        out[prefix] = obj


def _num(text: str) -> object:
    try:
        return float(text)
    except ValueError:
        return text


def _flatten_csv(text: str, prefix: str, out: dict[str, object]) -> None:
    sep = "\t" if prefix.endswith(".tsv") else ","
    rows = list(csv.reader(io.StringIO(text), delimiter=sep))
    if not rows:
        return
    header, seen = rows[0], {}
    for i, row in enumerate(rows[1:]):
        key = row[0] if row else str(i)
        n = seen.get(key, 0)
        seen[key] = n + 1
        rowkey = key if n == 0 else f"{key}#{n}"
        for col, cell in zip(header[1:], row[1:]):
            out[f"{prefix}/{rowkey}/{col}"] = _num(cell)


P_TEXT = re.compile(r"(?<![A-Za-z])p(?:[_ .-]?(?:value|val|adj|holm|fdr|bonf\w*))?\s*(?:=|<|:)\s*(1(?:\.0+)?|0?\.\d+(?:e-?\d+)?|\d\.\d+e-\d+)", re.IGNORECASE)


def _flatten_text(text: str, prefix: str, out: dict[str, object]) -> None:
    """p values printed as text. Key = line number + the line with digits removed,
    so the same line in a variant run maps to the same key."""
    for n, line in enumerate(text.splitlines(), 1):
        ms = list(P_TEXT.finditer(line))
        if not ms:
            continue
        shape = re.sub(r"[-+]?\d[\d.eE+-]*", "#", line.strip())[:60]
        for k, m in enumerate(ms):
            try:
                out[f"{prefix}/L{n} {shape}/{k}/p"] = float(m.group(1))
            except ValueError:
                pass


def _collect(root: Path, before: dict[str, int]) -> dict[str, object]:
    out: dict[str, object] = {}
    for p in sorted(root.rglob("*")):
        if not p.is_file() or p.suffix.lower() not in (".json", ".csv", ".tsv", ".txt", ".md", ".log"):
            continue
        rel = p.relative_to(root).as_posix()
        if before.get(rel) == p.stat().st_mtime_ns:
            continue  # input or untouched file
        try:
            text = p.read_text(encoding="utf-8")
            if p.suffix.lower() == ".json":
                _flatten_json(json.loads(text), rel, out)
            elif p.suffix.lower() in (".txt", ".md", ".log"):
                _flatten_text(text, rel, out)
            else:
                _flatten_csv(text, rel, out)
        except (UnicodeDecodeError, json.JSONDecodeError):
            continue
    return out


_MARKS = set("^~ ")


def error_line(text: str) -> str:
    """The exception line of a traceback: the last unindented line that is not a caret marker.

    Python prints `    ^^^^` markers under the failing code, and patsy prints its own caret lines after the
    message; the last line alone can be only carets (task3 12-07 showed "^^^" to the researcher).
    """
    lines = [ln.rstrip() for ln in text.splitlines() if ln.strip()]
    for ln in reversed(lines):
        if not ln[:1].isspace() and not set(ln) <= _MARKS:
            return ln.strip()
    for ln in reversed(lines):
        if not set(ln) <= _MARKS:
            return ln.strip()
    return ""


def run_once(workspace: Path, scripts: list[str], python: str, replaced: dict[str, str] | None = None,
             timeout: float | None = None) -> RunResult:
    t0 = time.time()
    tmp = Path(tempfile.mkdtemp(prefix="forkrerun_"))
    ws = tmp / workspace.name
    try:
        shutil.copytree(workspace, ws, symlinks=True, ignore=IGNORE)
        before = {p.relative_to(ws).as_posix(): p.stat().st_mtime_ns for p in ws.rglob("*") if p.is_file()}
        for rel, text in (replaced or {}).items():
            target = ws / rel
            target.write_text(text, encoding="utf-8")
            before[rel] = target.stat().st_mtime_ns
        env = {**os.environ, "MPLBACKEND": "Agg", "PYTHONHASHSEED": "0"}
        stdout = []
        for s in scripts:
            proc = subprocess.run([python, s], cwd=ws, env=env, capture_output=True, text=True, timeout=timeout)
            if proc.returncode != 0:
                text = (proc.stderr or proc.stdout or "").strip()
                return RunResult(ok=False, error=f"{s}: {error_line(text) or proc.returncode}",
                                 seconds=time.time() - t0, tail="\n".join(text.splitlines()[-25:]))
            stdout.append(proc.stdout)
        values = _collect(ws, before)
        _flatten_text("\n".join(stdout), "stdout", values)
        return RunResult(ok=True, values=values, seconds=time.time() - t0)
    except subprocess.TimeoutExpired:
        return RunResult(ok=False, error="timeout", seconds=time.time() - t0)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
