import { describe, expect, it } from "vitest";
import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import extension from "../../src/adapters/pi/extension.js";
import { saveSpec } from "../../src/analysis/estimand.js";

function load() {
  const handlers = new Map<string, (event: any, ctx: any) => Promise<any>>();
  const tools = new Map<string, any>();
  extension({ registerCommand() {}, registerTool(t: any) { tools.set(t.name, t); }, appendEntry() {}, on(n: string, h: any) { handlers.set(n, h); }, sendMessage() {} } as any);
  return { handlers, tools };
}

describe("analysis (estimand) mode", () => {
  it("blocks analysis scripts until an estimand is confirmed, lets exploration run, and protects the spec files", async () => {
    const { handlers, tools } = load();
    expect(tools.has("psyclaw_spec")).toBe(true);
    const root = await mkdtemp(join(tmpdir(), "estimand-mode-"));
    await mkdir(join(root, "results"), { recursive: true });
    const ctx = { cwd: root, hasUI: true, ui: { notify() {}, select: async () => undefined }, sessionManager: { getBranch: () => [{ type: "custom", customType: "psyclaw-session-mode", data: { mode: "estimand" } }] } };
    const call = (id: string, toolName: string, input: any) => handlers.get("tool_call")!({ toolName, toolCallId: id, input }, ctx);
    const blocked = await call("a", "bash", { command: "python3 results/analysis.py" });
    expect(blocked).toMatchObject({ block: true });
    expect(blocked.reason).toMatch(/psyclaw_spec action=write/);
    expect(await call("b", "bash", { command: "python3 analysis/scripts/explore_data.py" })).toBeUndefined();
    expect(await call("c", "write", { path: "analysis/spec.json", content: "{}" })).toMatchObject({ block: true });
    saveSpec(root, { cards: 1, estimands: { E1: { rq: "RQ1", quantity: "q", shell: "s", attrs: {} as any, changed_at: "2026-01-01", confirmed_at: "2026-01-02" } } });
    expect(await call("d", "bash", { command: "python3 results/analysis.py" })).toBeUndefined();
  });

  it("does not apply in research mode", async () => {
    const { handlers } = load();
    const root = await mkdtemp(join(tmpdir(), "estimand-mode-r-"));
    const ctx = { cwd: root, hasUI: false, ui: { notify() {}, select: async () => undefined }, sessionManager: { getBranch: () => [{ type: "custom", customType: "psyclaw-session-mode", data: { mode: "research" } }] } };
    await writeFile(join(root, "x.py"), "print(1)");
    expect(await handlers.get("tool_call")!({ toolName: "bash", toolCallId: "r", input: { command: "python3 results/analysis.py" } }, ctx)).toBeUndefined();
  });
});
