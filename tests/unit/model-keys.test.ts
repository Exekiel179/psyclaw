import { describe, expect, it } from "vitest";
import { mkdtempSync, statSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { DecisionModel, HAS_QUESTION_QUESTION } from "../../src/router/decision-model.js";
import { hostedDecider, maskKey, readModelKeys, writeModelKeys } from "../../src/router/model-keys.js";
import { resolveDecisionEndpoint } from "../../src/analysis/fork-decisions.js";

describe("small model by API key (12-07)", () => {
  it("sends the hosted request Jev accepts: model, bearer key, no none_check", async () => {
    const seen: Array<{ url: string; body: any; headers?: Record<string, string>; timeoutMs: number }> = [];
    const hosted = { url: "https://api.typesafe.ai", key: "sk-test-1234", model: "jev-latest" };
    const m = new DecisionModel("", async (url, body, timeoutMs, headers) => {
      seen.push({ url, body, headers, timeoutMs });
      return { answers: { a: { type: "noul", noul: 0.9 } } };
    }, undefined, hosted);
    expect(m.enabled).toBe(true);
    expect(m.hosted).toBe(true);
    await m.ask("t", { message: "x" }, { a: HAS_QUESTION_QUESTION });
    expect(seen[0]!.url).toBe("https://api.typesafe.ai/v1/systemone");
    expect(seen[0]!.body.model).toBe("jev-latest");
    expect("none_check" in seen[0]!.body).toBe(false);
    expect(seen[0]!.headers).toEqual({ authorization: "Bearer sk-test-1234" });
    expect(seen[0]!.timeoutMs).toBe(8_000);
  });

  it("keeps the local server when a url is given, and refuses a hosted endpoint without https", () => {
    const hosted = { url: "https://api.typesafe.ai", key: "k", model: "jev-latest" };
    expect(new DecisionModel("http://127.0.0.1:8090", undefined, undefined, hosted).hosted).toBe(false);
    expect(new DecisionModel("off", undefined, undefined, hosted).enabled).toBe(false);
    expect(new DecisionModel("", undefined, undefined, { ...hosted, url: "http://api.example.com" }).hosted).toBe(false);
  });

  it("stores keys readable only by the user and never shows them whole", () => {
    const home = mkdtempSync(join(tmpdir(), "keys-"));
    writeModelKeys({ decider: { url: "https://api.typesafe.ai", key: "sk-abcdef123456", model: "jev-latest" } }, home);
    expect(statSync(join(home, ".psyclaw", "model-keys.json")).mode & 0o777).toBe(0o600);
    expect(readModelKeys(home).decider?.model).toBe("jev-latest");
    expect(hostedDecider({}, home)?.key).toBe("sk-abcdef123456");
    expect(hostedDecider({ PSYCLAW_DECIDER_KEY: "env-key" }, home)?.key).toBe("env-key");
    expect(maskKey("sk-abcdef123456")).toBe("sk-…3456");
  });
});

describe("决定核对's model (12-07)", () => {
  it("env first, then the session's model; none when neither and no gateway", async () => {
    const before = process.env.HOME;
    process.env.HOME = mkdtempSync(join(tmpdir(), "home-"));
    try {
      const session = { base: "https://api.deepseek.com/v1", key: "k", model: "deepseek-chat" };
      expect((await resolveDecisionEndpoint(session, { PSYCLAW_DECIDE_BASE: "https://x/v1", PSYCLAW_DECIDE_MODEL: "m" }))?.source).toBe("env");
      expect((await resolveDecisionEndpoint(session, {}))?.source).toBe("session");
      writeModelKeys({ decision: { base: "https://y/v1", key: "k2", model: "m2" } }, process.env.HOME);
      expect((await resolveDecisionEndpoint(session, {}))?.source).toBe("settings");
    } finally {
      process.env.HOME = before;
    }
  });
});
