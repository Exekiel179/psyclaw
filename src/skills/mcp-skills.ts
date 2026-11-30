/**
 * Skills served by MCP servers (11-30). A server that ships skills (MNE-MCP: mne-analyst, mne-erp, …)
 * offers them as resources skill://<name>/SKILL.md plus the skill's other files; PsyClaw reads them
 * through Pi's own MCP connections (published by a rebrand patch as globalThis.__psyclawMcpResourceServers),
 * so the skills always match the server's version and no copy has to live in a skills folder.
 *
 * Each skill is fetched into PsyClaw's cache (~/.psyclaw/cache/mcp-skills/<server>/<name>/) once a session,
 * so the rest of PsyClaw loads it like a file-based skill (index, sections, references).
 */
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join, normalize, sep } from "node:path";

interface McpResource { uri: string; name?: string; description?: string }
interface McpReadResult { contents: Array<{ uri: string; text?: string; blob?: string }> }
export interface McpResourceServer {
  name: string;
  allResources(options: { timeoutMs?: number }): Promise<McpResource[]>;
  readResource(uri: string, options: { timeoutMs?: number }): Promise<McpReadResult>;
}

export interface McpSkill {
  name: string;
  description: string;
  server: string;
  /** Path of the fetched SKILL.md in PsyClaw's cache. */
  location: string;
}

const SKILL_URI = /^skill:\/\/([a-z0-9][a-z0-9-]*)\/(.+)$/;
const TIMEOUT_MS = 8_000;

function connectedServers(): McpResourceServer[] {
  const list = (globalThis as { __psyclawMcpResourceServers?: () => McpResourceServer[] }).__psyclawMcpResourceServers;
  try {
    return typeof list === "function" ? list() : [];
  } catch {
    return [];
  }
}

/** The `description:` of a SKILL.md frontmatter, folded (`>`), literal (`|`) or plain. */
export function frontmatterDescription(text: string): string {
  const fm = /^---\s*\n([\s\S]*?)\n---/.exec(text.trimStart())?.[1] ?? "";
  const lines = fm.split("\n");
  const at = lines.findIndex((line) => /^description:/.test(line));
  if (at < 0) return "";
  const first = lines[at]!.replace(/^description:\s*/, "").trim();
  if (first && !/^[>|][-+]?$/.test(first)) return first.replace(/^["']|["']$/g, "");
  const body: string[] = [];
  for (const line of lines.slice(at + 1)) {
    if (/^\S/.test(line)) break;
    body.push(line.trim());
  }
  return body.join(" ").replace(/\s+/g, " ").trim();
}

let cache: McpSkill[] = [];
let cacheKey = "";
let inFlight: Promise<McpSkill[]> | undefined;

/** The MCP-served skills known now (after a discovery). */
export function knownMcpSkills(): McpSkill[] {
  return cache;
}

export function mcpSkillNamed(name: string): McpSkill | undefined {
  const key = name.trim().toLowerCase();
  return cache.find((skill) => skill.name.toLowerCase() === key);
}

/**
 * Discover and fetch the skills every connected MCP server offers. Cheap when the set of connected
 * servers has not changed since the last call; never throws (a server that fails is skipped).
 */
export async function discoverMcpSkills(cacheRoot: string, servers: McpResourceServer[] = connectedServers()): Promise<McpSkill[]> {
  const key = servers.map((server) => server.name).sort().join(",");
  if (key === cacheKey) return cache;
  if (inFlight) return inFlight;
  inFlight = (async () => {
    const found: McpSkill[] = [];
    for (const server of servers) {
      let resources: McpResource[];
      try {
        resources = await server.allResources({ timeoutMs: TIMEOUT_MS });
      } catch {
        continue;
      }
      const bySkill = new Map<string, string[]>();
      for (const resource of resources) {
        const match = SKILL_URI.exec(resource.uri);
        if (!match || match[2] === "_manifest") continue;
        bySkill.set(match[1]!, [...(bySkill.get(match[1]!) ?? []), resource.uri]);
      }
      for (const [name, uris] of bySkill) {
        if (!uris.includes(`skill://${name}/SKILL.md`)) continue;
        const dir = join(cacheRoot, server.name.replace(/[^\w.-]/g, "_"), name);
        let description = "";
        try {
          for (const uri of uris) {
            const rel = normalize(uri.slice(`skill://${name}/`.length));
            if (rel.startsWith("..") || rel.startsWith(sep)) continue;
            const read = await server.readResource(uri, { timeoutMs: TIMEOUT_MS });
            const part = read.contents.find((content) => typeof content.text === "string");
            if (!part?.text) continue;
            const target = join(dir, rel);
            await mkdir(dirname(target), { recursive: true });
            await writeFile(target, part.text, "utf8");
            if (rel === "SKILL.md") description = frontmatterDescription(part.text);
          }
        } catch {
          continue;
        }
        found.push({ name, description, server: server.name, location: join(dir, "SKILL.md") });
      }
    }
    cache = found;
    cacheKey = key;
    return found;
  })();
  try {
    return await inFlight;
  } finally {
    inFlight = undefined;
  }
}

/** For tests: forget what was discovered. */
export function resetMcpSkills(): void {
  cache = [];
  cacheKey = "";
  inFlight = undefined;
}
