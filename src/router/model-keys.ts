/**
 * Model keys the researcher enters in /settings (12-07, user): PsyClaw's small judgment model and the model
 * 决定核对 uses can be hosted services with their own API keys, so nothing has to be downloaded.
 * - decider: a hosted System One endpoint (same API as the local StartLux server: POST /v1/systemone), by
 *   default TypeSafe's Jev (https://api.typesafe.ai, model jev-latest). Env: PSYCLAW_DECIDER_KEY (+ _BASE, _MODEL).
 * - decision: an OpenAI-compatible chat endpoint (base URL with /v1, key, model) for 决定核对's model calls.
 *   Env PSYCLAW_DECIDE_BASE / _KEY / _MODEL wins over the file.
 * Stored in ~/.psyclaw/model-keys.json, readable only by the user (0600). Keys never go into logs or messages.
 */
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export interface HostedDecider { url: string; key: string; model: string }
export interface DecisionEndpoint { base: string; key: string; model: string }
export interface ModelKeys { decider?: HostedDecider | undefined; decision?: DecisionEndpoint | undefined }

export const JEV_DEFAULTS = { url: "https://api.typesafe.ai", model: "jev-latest" } as const;

export const modelKeysPath = (home = homedir()) => join(home, ".psyclaw", "model-keys.json");

export function readModelKeys(home = homedir()): ModelKeys {
  try {
    const raw = JSON.parse(readFileSync(modelKeysPath(home), "utf8")) as ModelKeys;
    const out: ModelKeys = {};
    if (raw.decider?.key?.trim()) out.decider = { url: raw.decider.url?.trim() || JEV_DEFAULTS.url, key: raw.decider.key.trim(), model: raw.decider.model?.trim() || JEV_DEFAULTS.model };
    if (raw.decision?.key?.trim() && raw.decision.base?.trim() && raw.decision.model?.trim()) out.decision = { base: raw.decision.base.trim(), key: raw.decision.key.trim(), model: raw.decision.model.trim() };
    return out;
  } catch { return {}; }
}

export function writeModelKeys(keys: ModelKeys, home = homedir()): void {
  const path = modelKeysPath(home);
  mkdirSync(join(home, ".psyclaw"), { recursive: true });
  writeFileSync(path, `${JSON.stringify(keys, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
  if (existsSync(path)) chmodSync(path, 0o600);
}

/** The hosted small model: env PSYCLAW_DECIDER_KEY first, then the settings file. */
export function hostedDecider(env = process.env, home = homedir()): HostedDecider | undefined {
  const key = env.PSYCLAW_DECIDER_KEY?.trim();
  if (key) return { url: env.PSYCLAW_DECIDER_BASE?.trim() || JEV_DEFAULTS.url, key, model: env.PSYCLAW_DECIDER_MODEL?.trim() || JEV_DEFAULTS.model };
  return readModelKeys(home).decider;
}

/** "sk-…a1b2": enough to recognise a key, never the key. */
export function maskKey(key: string): string {
  const k = key.trim();
  return k.length <= 8 ? "…" : `${k.slice(0, 3)}…${k.slice(-4)}`;
}

export function hostOf(url: string): string {
  try { return new URL(url).host; } catch { return url; }
}
