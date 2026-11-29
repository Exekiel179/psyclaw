/**
 * MCP servers live in Pi's own configuration since the move to Pi 1.7 (its built-in MCP extension
 * connects them, handles stdio and streamable HTTP, OAuth, reconnects and tool exposure):
 * - user:    <agent dir>/mcp.json          (~/.psyclaw/agent/mcp.json)
 * - project: <project>/.psyclaw/mcp.json   (read by Pi only in a trusted project)
 * Both use the common `{ "mcpServers": { "<name>": { command, args, env, ... } } }` shape.
 *
 * PsyClaw's older layer kept one file per server in ~/.psyclaw/mcp/*.json and <project>/.psyclaw/mcp/*.json.
 * migrateLegacyMcp copies those entries into mcp.json once (an existing name is never overwritten) and
 * leaves the old files where they are.
 */
import { mkdir, readdir, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { atomicWriteFile } from "../project/jsonl.js";

export type McpScope = "user" | "project";

export interface McpServerEntry {
  /** Server name (the key under mcpServers). */
  id: string;
  name: string;
  /** The command (stdio) or URL (HTTP), for display. */
  command: string;
  enabled: boolean;
  path: string;
  scope: McpScope;
}

/** The legacy tool-call timeout (120 s); Pi's default is 60 s, too short for MNE pipelines. */
const LEGACY_TIMEOUT_SECONDS = 120;

export function mcpConfigPath(scope: McpScope, root: string, agentDir: string): string {
  return scope === "user" ? join(agentDir, "mcp.json") : join(root, ".psyclaw", "mcp.json");
}

type Json = Record<string, unknown>;
const isRecord = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);

async function readJson(path: string): Promise<Json | undefined> {
  try {
    const value = JSON.parse(await readFile(path, "utf8")) as unknown;
    return isRecord(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

async function writeJson(path: string, value: Json): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await atomicWriteFile(path, `${JSON.stringify(value, null, 2)}\n`);
}

/** Every server in the user and project mcp.json, disabled ones included (for the management page). */
export async function readMcpServers(root: string, agentDir: string): Promise<McpServerEntry[]> {
  const out: McpServerEntry[] = [];
  for (const scope of ["user", "project"] as const) {
    const path = mcpConfigPath(scope, root, agentDir);
    const servers = (await readJson(path))?.mcpServers;
    if (!isRecord(servers)) continue;
    for (const [id, raw] of Object.entries(servers)) {
      if (!isRecord(raw)) continue;
      const command = typeof raw.command === "string" ? [raw.command, ...(Array.isArray(raw.args) ? raw.args.filter((a): a is string => typeof a === "string") : [])].join(" ") : typeof raw.url === "string" ? raw.url : "";
      out.push({ id, name: typeof raw.description === "string" && raw.description ? raw.description : id, command, enabled: raw.enabled !== false, path, scope });
    }
  }
  return out;
}

/** Turn one server on or off in the file that defines it, keeping everything else. */
export async function setMcpServerEnabled(entry: Pick<McpServerEntry, "id" | "path">, enabled: boolean): Promise<void> {
  const json = (await readJson(entry.path)) ?? {};
  const servers = isRecord(json.mcpServers) ? json.mcpServers : {};
  const server = isRecord(servers[entry.id]) ? servers[entry.id] as Json : undefined;
  if (!server) throw new Error(`no MCP server ${entry.id} in ${entry.path}`);
  server.enabled = enabled;
  await writeJson(entry.path, { ...json, mcpServers: servers });
}

/** Add a server unless one with that name exists. Returns whether it was written. */
export async function addMcpServer(path: string, id: string, server: Json): Promise<boolean> {
  const json = (await readJson(path)) ?? {};
  const servers = isRecord(json.mcpServers) ? json.mcpServers : {};
  if (servers[id] !== undefined) return false;
  servers[id] = server;
  await writeJson(path, { ...json, mcpServers: servers });
  return true;
}

/** One legacy per-server file (`{ id, name, command, args, env, enabled, requestTimeoutMs }`) as an mcpServers entry. */
export function legacyToServer(value: Json): { id: string; server: Json } | undefined {
  if (typeof value.id !== "string" || typeof value.command !== "string") return undefined;
  if (value.transport !== undefined && value.transport !== "stdio") return undefined;
  const id = value.id.replace(/[^A-Za-z0-9_-]/g, "-");
  const timeout = typeof value.requestTimeoutMs === "number" && value.requestTimeoutMs > 0 ? Math.ceil(value.requestTimeoutMs / 1000) : LEGACY_TIMEOUT_SECONDS;
  const env = isRecord(value.env) ? Object.fromEntries(Object.entries(value.env).filter(([, v]) => typeof v === "string")) : undefined;
  return {
    id,
    server: {
      command: value.command,
      args: Array.isArray(value.args) ? value.args.filter((a) => typeof a === "string") : [],
      ...(env && Object.keys(env).length ? { env } : {}),
      timeout,
      // Tools reach the model through tool_search (as psyclaw_mcp list did), so the prompt stays small.
      exposure: "deferred",
      ...(value.enabled === false ? { enabled: false } : {}),
      ...(typeof value.name === "string" && value.name !== value.id ? { description: value.name } : {}),
    },
  };
}

/** Copy legacy per-server files into mcp.json (user and project). Returns the names it added. */
export async function migrateLegacyMcp(root: string, agentDir: string, home = homedir()): Promise<string[]> {
  const added: string[] = [];
  const sources: Array<[string, McpScope]> = [[join(home, ".psyclaw", "mcp"), "user"], [join(root, ".psyclaw", "mcp"), "project"]];
  for (const [dir, scope] of sources) {
    if (scope === "project" && dir === sources[0]![0]) continue; // started in the home folder: same files
    let names: string[];
    try { names = (await readdir(dir)).filter((n) => n.endsWith(".json")).sort(); } catch { continue; }
    for (const name of names) {
      const value = await readJson(join(dir, name));
      const converted = value && legacyToServer(value);
      if (!converted) continue;
      if (await addMcpServer(mcpConfigPath(scope, root, agentDir), converted.id, converted.server)) added.push(`${converted.id} (${scope})`);
    }
  }
  return added;
}
