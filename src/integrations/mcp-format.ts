/**
 * Compact text for MCP listings and results. A full listing of a server such as MNE
 * (41 tools with input and output schemas) was ~72k characters and stayed in context;
 * one line per tool is enough to choose, and one tool's schema is shown on request.
 * Results come back as the server's own text instead of pretty-printed JSON envelopes.
 */
import { firstSentence } from "../session/skill-invoke.js";

type McpTool = { name?: string; description?: string; inputSchema?: { properties?: Record<string, { type?: unknown }>; required?: string[] } };
type McpServer = { serverId?: string; serverName?: string; tools?: McpTool[]; error?: unknown };

function paramList(tool: McpTool): string {
  const props = tool.inputSchema?.properties ?? {};
  const required = new Set(tool.inputSchema?.required ?? []);
  const names = Object.keys(props).map((name) => `${name}${required.has(name) ? "*" : ""}`);
  return names.length ? names.join(", ") : "none";
}

export function formatMcpListing(servers: unknown[], tool?: string): string {
  const list = servers as McpServer[];
  if (tool) {
    for (const server of list) {
      const found = server.tools?.find((item) => item.name === tool);
      if (found) {
        return [
          `${server.serverId}/${found.name}`,
          found.description ?? "",
          `Input schema: ${JSON.stringify(found.inputSchema ?? {})}`,
        ].join("\n");
      }
    }
    return `No tool named ${tool}. Call action=list without tool to see the names.`;
  }
  const lines: string[] = [];
  for (const server of list) {
    lines.push(`## ${server.serverId}${server.serverName ? ` (${server.serverName})` : ""}`);
    if (server.error) lines.push(`error: ${String(server.error)}`);
    for (const item of server.tools ?? []) {
      lines.push(`- ${item.name}: ${firstSentence(item.description ?? "", 160)} [params: ${paramList(item)}]`);
    }
  }
  lines.push("", "Full input schema for one tool: action=list with server and tool.");
  return lines.join("\n");
}

type McpContent = { type?: string; text?: string; mimeType?: string };

/** The server's own text (and a note per non-text part); isError when the server flags it. */
export function unwrapMcpResult(result: unknown): { text: string; isError: boolean } {
  const record = (result ?? {}) as { content?: McpContent[]; isError?: boolean; structuredContent?: unknown };
  if (!Array.isArray(record.content)) return { text: JSON.stringify(result), isError: false };
  const parts = record.content.map((part) => part.type === "text" && typeof part.text === "string"
    ? part.text
    : `[${part.type ?? "content"}${part.mimeType ? ` ${part.mimeType}` : ""} omitted]`);
  const text = parts.join("\n").trim() || (record.structuredContent === undefined ? "(empty result)" : JSON.stringify(record.structuredContent));
  return { text, isError: record.isError === true };
}
