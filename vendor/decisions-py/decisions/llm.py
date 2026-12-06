"""The one place every model call of the system goes through (step 1, translate, propose, judge).

Gateway: the local shared gateway (OpenAI-compatible), same variables as the earlier ama2 prototype.

Offline switches:
- DECISIONS_REPLAY_DIR: no request is sent at all; the reply is read from <dir>/<kind>.txt and usage is
  zero. A missing file raises ReplayMissing, which callers treat like a failed call. Used for T0.
- DECISIONS_PROMPT_DIR: every prompt is also written to <dir>/<kind>.txt (<kind>.2.txt, ... when a kind
  repeats), so the exact text a real run would send can be read before any run is approved.
"""
from __future__ import annotations

import json
import os
import threading
import urllib.request
from pathlib import Path

BASE = os.environ.get("FORK_JUDGE_BASE", "http://127.0.0.1:3425/v1")
KEY = os.environ.get("FORK_JUDGE_KEY", "magpie-socsci")
MODEL = os.environ.get("FORK_JUDGE_MODEL", "group/flash-quota-order")
PRICE = {"cached": 0.006, "uncached": 0.30, "output": 1.20}  # USD / 1M tokens, DeepSeek flash peak list price

_lock = threading.Lock()
_seen: dict[str, int] = {}


class ReplayMissing(RuntimeError):
    pass


def offline() -> bool:
    return bool(os.environ.get("DECISIONS_REPLAY_DIR"))


def _log_prompt(prompt: str, kind: str) -> str | None:
    d = os.environ.get("DECISIONS_PROMPT_DIR")
    if not d:
        return None
    with _lock:
        n = _seen[kind] = _seen.get(kind, 0) + 1
    name = f"{kind}.txt" if n == 1 else f"{kind}.{n}.txt"
    path = Path(d) / name
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(prompt, encoding="utf-8")
    return name


def _log_reply(name: str | None, text: str, usage: dict) -> None:
    """Replies go next to the prompt log, in <prompt dir>/../replies/, named as DECISIONS_REPLAY_DIR expects."""
    d = os.environ.get("DECISIONS_PROMPT_DIR")
    if not d or not name:
        return
    out = Path(d).parent / "replies"
    out.mkdir(parents=True, exist_ok=True)
    (out / name).write_text(text, encoding="utf-8")
    (out / (name[:-4] + ".usage.json")).write_text(json.dumps(usage), encoding="utf-8")


def call(prompt: str, model: str | None = None, kind: str = "call", system: str | None = None,
         max_tokens: int | None = None, json_mode: bool = False, stream: bool = False) -> tuple[str, dict]:
    """Return (reply text, usage). `prompt` is the user message; `kind` names the call for replay and
    prompt logging. The step-1 call uses the same settings as the earlier hidden_dp calls (system + user
    messages, json_object, streamed, max_tokens 16000); the ama2 calls send one user message."""
    name = _log_prompt(prompt if system is None else f"# System\n\n{system}\n\n# User\n\n{prompt}", kind)
    replay = os.environ.get("DECISIONS_REPLAY_DIR")
    if replay:
        p = Path(replay) / f"{kind}.txt"
        if not p.is_file():
            raise ReplayMissing(f"no mock reply for '{kind}' in {replay}")
        return p.read_text(encoding="utf-8"), {}
    messages = ([{"role": "system", "content": system}] if system else []) + [{"role": "user", "content": prompt}]
    payload: dict = {"model": model or MODEL, "temperature": 0, "messages": messages}
    if max_tokens:
        payload["max_tokens"] = max_tokens
    if json_mode:
        payload["response_format"] = {"type": "json_object"}
    if stream:
        payload.update(stream=True, stream_options={"include_usage": True})
    req = urllib.request.Request(f"{BASE}/chat/completions", data=json.dumps(payload).encode(),
                                 headers={"Content-Type": "application/json", "Authorization": f"Bearer {KEY}"})
    if not stream:
        with urllib.request.urlopen(req, timeout=600) as resp:
            data = json.loads(resp.read())
        text1, usage1 = data["choices"][0]["message"]["content"], data.get("usage", {})
        _log_reply(name, text1, usage1)
        return text1, usage1
    text, usage = [], {}
    with urllib.request.urlopen(req, timeout=900) as resp:
        for line in resp:
            line = line.decode("utf-8", "replace").strip()
            if not line.startswith("data:") or line.endswith("[DONE]"):
                continue
            j = json.loads(line[5:])
            for ch in j.get("choices") or []:
                text.append((ch.get("delta") or {}).get("content") or "")
            usage = j.get("usage") or usage
    _log_reply(name, "".join(text), usage)
    return "".join(text), usage


def usd(usage: dict) -> float:
    """Cost of one call at the price list above."""
    prompt = int(usage.get("prompt_tokens", 0))
    cached = int((usage.get("prompt_tokens_details") or {}).get("cached_tokens", 0) or usage.get("prompt_cache_hit_tokens", 0))
    out = int(usage.get("completion_tokens", 0))
    return ((prompt - cached) * PRICE["uncached"] + cached * PRICE["cached"] + out * PRICE["output"]) / 1e6
