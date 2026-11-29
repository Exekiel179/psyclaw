import { describe, expect, it } from "vitest";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { addMcpServer, migrateLegacyMcp, readMcpServers, setMcpServerEnabled } from "../../src/integrations/mcp-config.js";
import { ensureBuiltinMcpOn } from "../../src/branding.js";

describe("MCP config in Pi's mcp.json", () => {
  it("migrates legacy per-server files once, keeps timeouts, and never overwrites", async () => {
    const home = await mkdtemp(join(tmpdir(), "psyclaw-mcp-home-"));
    const root = await mkdtemp(join(tmpdir(), "psyclaw-mcp-root-"));
    const agent = join(home, ".psyclaw", "agent");
    await mkdir(join(home, ".psyclaw", "mcp"), { recursive: true });
    await writeFile(join(home, ".psyclaw", "mcp", "mne.json"), JSON.stringify({ id: "mne", command: "/py", args: ["-m", "mne_mcp", "serve"], env: { MNE_MCP_TIMEOUT: "600", BAD: 3 } }));
    await mkdir(join(root, ".psyclaw", "mcp"), { recursive: true });
    await writeFile(join(root, ".psyclaw", "mcp", "stats.json"), JSON.stringify({ id: "stats", name: "Stats backend", command: "stats-mcp", enabled: false, requestTimeoutMs: 300000 }));
    await writeFile(join(root, ".psyclaw", "mcp", "remote.json"), JSON.stringify({ id: "remote", command: "x", transport: "http" }));

    expect(await migrateLegacyMcp(root, agent, home)).toEqual(["mne (user)", "stats (project)"]);
    const user = JSON.parse(await readFile(join(agent, "mcp.json"), "utf8"));
    expect(user.mcpServers.mne).toEqual({ command: "/py", args: ["-m", "mne_mcp", "serve"], env: { MNE_MCP_TIMEOUT: "600" }, timeout: 120, exposure: "deferred" });
    const project = JSON.parse(await readFile(join(root, ".psyclaw", "mcp.json"), "utf8"));
    expect(project.mcpServers.stats).toMatchObject({ command: "stats-mcp", enabled: false, timeout: 300, description: "Stats backend" });
    // Second run: nothing new; a server the user changed in mcp.json stays as they left it.
    user.mcpServers.mne.timeout = 900;
    await writeFile(join(agent, "mcp.json"), JSON.stringify(user));
    expect(await migrateLegacyMcp(root, agent, home)).toEqual([]);
    expect(JSON.parse(await readFile(join(agent, "mcp.json"), "utf8")).mcpServers.mne.timeout).toBe(900);

    const servers = await readMcpServers(root, agent);
    expect(servers.map((s) => [s.id, s.scope, s.enabled])).toEqual([["mne", "user", true], ["stats", "project", false]]);
    await setMcpServerEnabled(servers[1]!, true);
    expect((await readMcpServers(root, agent))[1]!.enabled).toBe(true);
    expect(await addMcpServer(join(agent, "mcp.json"), "mne", { command: "other" })).toBe(false);
  });

  it("turns Pi's built-in MCP back on by removing only the -builtin:mcp entry", async () => {
    const dir = await mkdtemp(join(tmpdir(), "psyclaw-settings-"));
    const path = join(dir, "settings.json");
    await writeFile(path, JSON.stringify({ theme: "psyclaw", extensions: ["-builtin:mcp", "+builtin:codemode"] }));
    expect((await ensureBuiltinMcpOn(path)).wrote).toBe(true);
    expect(JSON.parse(await readFile(path, "utf8"))).toEqual({ theme: "psyclaw", extensions: ["+builtin:codemode"] });
    expect((await ensureBuiltinMcpOn(path)).wrote).toBe(false);
  });
});
