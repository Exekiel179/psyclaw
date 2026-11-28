/**
 * Repairs tool arguments that some models (DeepSeek flash in the 11-28 run) serialise badly,
 * before Pi validates them:
 *
 *   options: "[{...}], \"recommendation\": \"...\", \"title\": \"...\"}"
 *
 * i.e. an array sent as a string, sometimes with the sibling keys swallowed into the same string,
 * and sometimes with raw newlines inside the JSON strings. Pi's own edit fix only handles a string
 * that parses as a whole, so these calls failed validation and were retried.
 */

type JsonSchema = { type?: unknown; properties?: Record<string, JsonSchema>; anyOf?: JsonSchema[] };

function wantsStructured(schema: JsonSchema | undefined): boolean {
  if (!schema) return false;
  if (schema.type === "array" || schema.type === "object") return true;
  return Array.isArray(schema.anyOf) && schema.anyOf.some((s) => s.type === "array" || s.type === "object");
}

/** Escapes raw control characters inside JSON string literals. */
function escapeControlChars(text: string): string {
  let out = "";
  let inString = false;
  let escaped = false;
  for (const ch of text) {
    if (inString) {
      if (escaped) { escaped = false; out += ch; continue; }
      if (ch === "\\") { escaped = true; out += ch; continue; }
      if (ch === "\"") { inString = false; out += ch; continue; }
      if (ch === "\n") { out += "\\n"; continue; }
      if (ch === "\r") { out += "\\r"; continue; }
      if (ch === "\t") { out += "\\t"; continue; }
      const code = ch.charCodeAt(0);
      if (code < 0x20) { out += `\\u${code.toString(16).padStart(4, "0")}`; continue; }
      out += ch;
    } else {
      if (ch === "\"") inString = true;
      out += ch;
    }
  }
  return out;
}

/** Index just past the first complete JSON array/object in `text`, or -1. */
function endOfFirstValue(text: string): number {
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === "\"") inString = false;
      continue;
    }
    if (ch === "\"") inString = true;
    else if (ch === "[" || ch === "{") depth += 1;
    else if (ch === "]" || ch === "}") {
      depth -= 1;
      if (depth === 0) return i + 1;
      if (depth < 0) return -1;
    }
  }
  return -1;
}

function tryParse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** The structured value in `raw`, plus any sibling keys that were swallowed after it. */
export function parseStringified(raw: string): { value: unknown; siblings: Record<string, unknown> } | undefined {
  const text = escapeControlChars(raw.trim());
  if (!text.startsWith("[") && !text.startsWith("{")) return undefined;
  const whole = tryParse(text);
  if (whole !== undefined) return { value: whole, siblings: {} };
  const end = endOfFirstValue(text);
  if (end < 0) return undefined;
  const value = tryParse(text.slice(0, end));
  if (value === undefined) return undefined;
  let siblings: Record<string, unknown> = {};
  const rest = text.slice(end).trim();
  if (rest.startsWith(",")) {
    const body = rest.slice(1).trim();
    const closed = body.endsWith("}") ? `{${body}` : `{${body}}`;
    const parsed = tryParse(closed);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) siblings = parsed as Record<string, unknown>;
  }
  return { value, siblings };
}

/**
 * Turns string values back into arrays/objects where the schema wants one. Swallowed sibling
 * keys are restored only when the call did not send them itself. Mutates and returns `args`.
 */
export function repairToolArgs(args: unknown, schema: unknown): unknown {
  if (!args || typeof args !== "object" || Array.isArray(args)) return args;
  const properties = (schema as JsonSchema | undefined)?.properties;
  if (!properties) return args;
  const record = args as Record<string, unknown>;
  // A key with serialisation junk after a real property name (11-29: `recommendation" string="true`)
  // is renamed to that property when the call did not also send it.
  for (const key of Object.keys(record)) {
    if (key in properties) continue;
    const target = Object.keys(properties).find((name) => key.startsWith(name) && /^[^A-Za-z0-9_]/.test(key.slice(name.length)));
    if (target && record[target] === undefined) {
      record[target] = record[key];
      delete record[key];
    }
  }
  for (const [key, value] of Object.entries(record)) {
    if (typeof value !== "string" || !wantsStructured(properties[key])) continue;
    const parsed = parseStringified(value);
    if (!parsed) continue;
    record[key] = parsed.value;
    for (const [sibling, siblingValue] of Object.entries(parsed.siblings)) {
      if (record[sibling] === undefined && sibling in properties) record[sibling] = siblingValue;
    }
  }
  return args;
}

type ToolLike = { parameters?: unknown; prepareArguments?: (args: unknown) => unknown };

/** The same tool, with argument repair run before its own preparation and Pi's validation. */
export function withArgRepair<T extends ToolLike>(tool: T): T {
  const own = tool.prepareArguments;
  return {
    ...tool,
    prepareArguments: (args: unknown) => {
      const repaired = repairToolArgs(args, tool.parameters);
      return own ? own(repaired) : repaired;
    },
  };
}
