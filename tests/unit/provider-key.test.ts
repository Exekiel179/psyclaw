import { describe, expect, it } from "vitest";
import { mkdtemp, readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { saveProviderKey } from "../../src/setup.js";

describe("a key for a provider Pi knows natively (12-02)", () => {
  it("goes to Pi's credential store and leaves models.json alone", async () => {
    const agentDir = await mkdtemp(join(tmpdir(), "psyclaw-key-"));
    await saveProviderKey("mistral", "  test-key-not-real  ", { agentDir });
    const auth = JSON.parse(await readFile(join(agentDir, "auth.json"), "utf8"));
    expect(auth.mistral).toMatchObject({ type: "api_key", key: "test-key-not-real" });
    expect(existsSync(join(agentDir, "models.json"))).toBe(false);
    await saveProviderKey("groq", "   ", { agentDir }); // empty: nothing saved
    expect(JSON.parse(await readFile(join(agentDir, "auth.json"), "utf8")).groq).toBeUndefined();
  });
});

describe("several custom OpenAI-compatible interfaces (12-02)", () => {
  it("gives each name its own provider id and key name", async () => {
    const { customProviderId } = await import("../../src/adapters/pi/extension.js");
    expect(customProviderId("Mistral")).toEqual({ id: "custom-mistral", apiKeyEnv: "PSYCLAW_CUSTOM_MISTRAL_API_KEY" });
    expect(customProviderId(" lab gateway ")).toEqual({ id: "custom-lab-gateway", apiKeyEnv: "PSYCLAW_CUSTOM_LAB_GATEWAY_API_KEY" });
    expect(customProviderId("!!!")).toBeUndefined();
  });

  it("keeps two custom interfaces side by side in models.json", async () => {
    const { saveProviderConfig } = await import("../../src/setup.js");
    const agentDir = await mkdtemp(join(tmpdir(), "psyclaw-custom-"));
    const base = { api: "openai-completions" as const, name: "x" };
    await saveProviderConfig({ ...base, id: "custom-a", apiKeyEnv: "PSYCLAW_CUSTOM_A_API_KEY", baseUrl: "https://a.example.com/v1", models: [{ id: "m1", name: "m1" }] } as any, { agentDir });
    await saveProviderConfig({ ...base, id: "custom-b", apiKeyEnv: "PSYCLAW_CUSTOM_B_API_KEY", baseUrl: "https://b.example.com/v1", models: [{ id: "m2", name: "m2" }, { id: "m3", name: "m3" }] } as any, { agentDir });
    const providers = JSON.parse(await readFile(join(agentDir, "models.json"), "utf8")).providers;
    expect(Object.keys(providers).sort()).toEqual(["custom-a", "custom-b"]);
    expect(providers["custom-b"].models.map((m: { id: string }) => m.id)).toEqual(["m2", "m3"]);
  });
});
