/**
 * Shrinks the tool-result trajectory sent to the model.
 *
 * Pi copies session messages and runs extension `context` handlers before each
 * provider call. The session transcript stays intact; only that copy changes.
 *
 * `maskToolObservations` is the sliding window: the newest results stay long,
 * and older ones are rewritten again as the window moves. That cuts characters
 * but changes bytes in the middle of the prompt, so a prefix cache stops there.
 *
 * `maskToolObservationsStable` is the comparison policy. Tool results after the
 * last assistant message stay long, because the model has not answered them yet.
 * A result that has already been answered is clipped once to a head and a tail;
 * later turns reproduce that same clip from the original text. A repeated
 * success stubs the new copy and leaves the earlier message unchanged, unless
 * the earlier copy was clipped. Bounded research tools (profile, run, saved
 * table, recall) and reads of a text document a user message names (the task
 * brief) stay intact so a confirmatory number or a hypothesis is not dropped
 * from the middle on the next turn.
 */

export const MASK_MARK = "[psyclaw:observation-masked";
const MARK = MASK_MARK;

export const OBSERVATION_MASK = {
  keepRecent: 6,
  recentChars: 12_000,
  staleHeadChars: 480,
  staleTailChars: 1_600,
  /** Fold older tool observations and heavy parts once every N assistant turns to preserve prompt cache prefixes. */
  batchTurns: 4,
} as const;

type ObservationMaskOptions = Partial<typeof OBSERVATION_MASK>;

function foldBoundaryIndex(messages: readonly MaskableMessage[], batchTurns = 1): number {
  const step = Math.max(1, Math.floor(batchTurns));
  const assistants: number[] = [];
  for (let index = 0; index < messages.length; index += 1) {
    if (messages[index]?.role === "assistant") assistants.push(index);
  }
  if (assistants.length === 0) return -1;
  if (step === 1) return assistants[assistants.length - 1]!;
  const sealed = Math.floor(Math.max(0, assistants.length - 1) / step) * step;
  return sealed > 0 ? assistants[sealed]! : -1;
}

export const OBSERVATION_EVIDENCE_TOOLS = new Set([
  "psyclaw_data_profile",
  "psyclaw_read_results",
  "psyclaw_recall_output",
]);

export function observationSettledLimit(options?: ObservationMaskOptions): number {
  return (options?.staleHeadChars ?? OBSERVATION_MASK.staleHeadChars) + (options?.staleTailChars ?? OBSERVATION_MASK.staleTailChars);
}

export function isObservationEvidence(toolName: string | undefined): boolean {
  return toolName !== undefined && OBSERVATION_EVIDENCE_TOOLS.has(toolName);
}

/** Skill bodies are standing instructions, not observations; clipping their middle drops the stage rules. */
export const OBSERVATION_INSTRUCTION_TOOLS = new Set(["psyclaw_skill"]);

export function isInstructionResult(toolName: string | undefined): boolean {
  return toolName !== undefined && OBSERVATION_INSTRUCTION_TOOLS.has(toolName);
}

/** Text documents a user message names (e.g. "Read BRIEF.md") hold the task itself; their middle must not be dropped. */
const TASK_DOCUMENT = /\.(?:md|markdown|txt)$/i;
/**
 * Project documents the model is asked to report on (12-02, PsyClaw's own report: reading four files in steps,
 * the earlier ones were clipped to a head and a tail and it summarised what it had not seen). Reports, notes,
 * handoffs and decision records stay whole up to KEEP_DOCUMENT_CHARS; longer ones are still clipped.
 */
const PROJECT_DOCUMENT = /(?:^|\/)(?:outputs|notes|paper|results|analysis\/results)\/(?:[^/]+\/)*[^/]+\.(?:md|markdown|txt)$|(?:^|\/)[^/]*(?:handoff|report|readme|decision|交接|报告|做法对照|决定)[^/]*\.(?:md|markdown|txt)$/i;
export const KEEP_DOCUMENT_CHARS = 60_000;

type ContentPart = { type?: string; text?: string; id?: string; name?: string; arguments?: unknown };

export type MaskableMessage = {
  role: string;
  toolName?: string;
  toolCallId?: string;
  isError?: boolean;
  content?: unknown;
};

function contentParts(message: MaskableMessage): ContentPart[] | undefined {
  if (!Array.isArray(message.content)) return undefined;
  return message.content.filter((part): part is ContentPart => typeof part === "object" && part !== null);
}

function textOf(parts: ContentPart[]): string {
  return parts.filter((part) => part.type === "text" && typeof part.text === "string").map((part) => part.text).join("\n");
}

/** Indexes of `read` results kept whole: a text document a user message names, or a project document (above). */
function taskDocumentResults(messages: readonly MaskableMessage[]): Set<number> {
  const userText = messages
    .filter((message) => message.role === "user")
    .map((message) => (typeof message.content === "string" ? message.content : textOf(contentParts(message) ?? [])))
    .join("\n");
  const readPaths = new Map<string, string>();
  for (const message of messages) {
    if (message.role !== "assistant") continue;
    for (const part of contentParts(message) ?? []) {
      const path = (part.arguments as { path?: unknown } | undefined)?.path;
      if (part.type === "toolCall" && part.name === "read" && typeof part.id === "string" && typeof path === "string") {
        readPaths.set(part.id, path);
      }
    }
  }
  const found = new Set<number>();
  messages.forEach((message, index) => {
    if (message.role !== "toolResult" || message.toolCallId === undefined) return;
    const path = readPaths.get(message.toolCallId);
    const base = path?.split("/").pop();
    if (base && TASK_DOCUMENT.test(base) && userText.includes(base)) found.add(index);
    else if (path && PROJECT_DOCUMENT.test(path) && textOf(contentParts(message) ?? []).length <= KEEP_DOCUMENT_CHARS) found.add(index);
  });
  return found;
}

function alreadyMasked(text: string): boolean {
  return text.includes(MARK);
}

function clip(text: string, headChars: number, tailChars: number): string {
  if (text.length <= headChars + tailChars) return text;
  const omitted = text.length - headChars - tailChars;
  // 12-02: the marker says what to do, so the model reads the middle again or says it saw only part of it.
  return `${text.slice(0, headChars)}\n${MARK} omitted ${omitted} chars of the middle; read it again (with an offset) before relying on that part, or say you saw only part of it]\n${text.slice(text.length - tailChars)}`;
}

function withText<T extends MaskableMessage>(message: T, text: string): T {
  const parts = contentParts(message) ?? [];
  const rest = parts.filter((part) => part.type !== "text");
  return { ...message, content: [{ type: "text", text }, ...rest] };
}

export function maskToolObservations<T extends MaskableMessage>(
  messages: readonly T[],
  options?: ObservationMaskOptions,
): T[] {
  const keepRecent = options?.keepRecent ?? OBSERVATION_MASK.keepRecent;
  const recentChars = options?.recentChars ?? OBSERVATION_MASK.recentChars;
  const staleHeadChars = options?.staleHeadChars ?? OBSERVATION_MASK.staleHeadChars;
  const staleTailChars = options?.staleTailChars ?? OBSERVATION_MASK.staleTailChars;
  const recentHead = Math.floor(recentChars / 3);
  const recentTail = recentChars - recentHead;

  const indexes: number[] = [];
  const texts: string[] = [];
  for (let index = 0; index < messages.length; index += 1) {
    const message = messages[index];
    if (!message || message.role !== "toolResult") continue;
    const parts = contentParts(message);
    if (!parts) continue;
    const text = textOf(parts);
    if (text.length === 0 || alreadyMasked(text)) continue;
    indexes.push(index);
    texts.push(text);
  }
  if (indexes.length === 0) return messages as T[];

  const latestOf = new Map<string, number>();
  for (let slot = indexes.length - 1; slot >= 0; slot -= 1) {
    const index = indexes[slot];
    const text = texts[slot];
    if (index === undefined || text === undefined || text.length === 0) continue;
    const message = messages[index];
    if (!message || message.isError) continue;
    const key = `${message.toolName ?? ""}\0${text}`;
    if (!latestOf.has(key)) latestOf.set(key, slot);
  }

  const duplicate = new Set<number>();
  for (let slot = 0; slot < indexes.length; slot += 1) {
    const index = indexes[slot];
    const text = texts[slot];
    if (index === undefined || text === undefined || text.length === 0) continue;
    const message = messages[index];
    if (!message || message.isError) continue;
    const key = `${message.toolName ?? ""}\0${text}`;
    if (latestOf.get(key) !== slot) duplicate.add(slot);
  }

  const recent = new Set<number>();
  for (let slot = indexes.length - 1; slot >= 0 && recent.size < keepRecent; slot -= 1) {
    if (!duplicate.has(slot)) recent.add(slot);
  }

  let changed = false;
  const next = messages.slice() as T[];
  for (let slot = 0; slot < indexes.length; slot += 1) {
    const text = texts[slot];
    const index = indexes[slot];
    if (text === undefined || index === undefined) continue;
    const message = messages[index];
    if (!message) continue;
    let replacement: string | undefined;
    if (duplicate.has(slot)) {
      replacement = `${MARK} duplicate ${message.toolName ?? "tool"} omitted ${text.length} chars; a later identical result is kept]`;
    } else if (recent.has(slot)) {
      const clipped = clip(text, recentHead, recentTail);
      if (clipped !== text) replacement = clipped;
    } else {
      const clipped = clip(text, staleHeadChars, staleTailChars);
      if (clipped !== text) replacement = clipped;
    }
    if (replacement !== undefined) {
      next[index] = withText(message, replacement);
      changed = true;
    }
  }
  return changed ? next : (messages as T[]);
}

/**
 * Cache-stable observation mask. `keepRecent` is ignored: only tool results
 * newer than the last assistant message stay at the recent cap.
 */
export function maskToolObservationsStable<T extends MaskableMessage>(
  messages: readonly T[],
  options?: ObservationMaskOptions,
): T[] {
  const recentChars = options?.recentChars ?? OBSERVATION_MASK.recentChars;
  const staleHeadChars = options?.staleHeadChars ?? OBSERVATION_MASK.staleHeadChars;
  const staleTailChars = options?.staleTailChars ?? OBSERVATION_MASK.staleTailChars;
  const recentHead = Math.floor(recentChars / 3);
  const recentTail = recentChars - recentHead;

  const lastAssistant = foldBoundaryIndex(messages, options?.batchTurns ?? 1);

  const indexes: number[] = [];
  const texts: string[] = [];
  for (let index = 0; index < messages.length; index += 1) {
    const message = messages[index];
    if (!message || message.role !== "toolResult") continue;
    const parts = contentParts(message);
    if (!parts) continue;
    const text = textOf(parts);
    if (text.length === 0) continue;
    indexes.push(index);
    texts.push(text);
  }
  if (indexes.length === 0) return messages as T[];

  const taskDocuments = taskDocumentResults(messages);
  const keptLong = (message: T, index: number) =>
    isObservationEvidence(message.toolName) || index > lastAssistant || taskDocuments.has(index);
  // Whether this copy reaches the model with its full text.
  const sentWhole = (message: T, index: number, text: string) =>
    isInstructionResult(message.toolName)
    || text.length <= (keptLong(message, index) ? recentChars : staleHeadChars + staleTailChars);

  // A repeat is stubbed only when an earlier copy is still whole; if the earlier one was
  // clipped, the repeat is how the model gets the middle back.
  const wholeSeen = new Set<string>();
  const duplicate = new Set<number>();
  for (let slot = 0; slot < indexes.length; slot += 1) {
    const index = indexes[slot];
    const text = texts[slot];
    if (index === undefined || text === undefined || alreadyMasked(text)) continue;
    const message = messages[index];
    if (!message || message.isError) continue;
    const key = `${message.toolName ?? ""}\0${text}`;
    if (wholeSeen.has(key)) duplicate.add(slot);
    else if (sentWhole(message, index, text)) wholeSeen.add(key);
  }

  let changed = false;
  const next = messages.slice() as T[];
  for (let slot = 0; slot < indexes.length; slot += 1) {
    const text = texts[slot];
    const index = indexes[slot];
    if (text === undefined || index === undefined || alreadyMasked(text)) continue;
    const message = messages[index];
    if (!message) continue;
    let replacement: string | undefined;
    if (duplicate.has(slot)) {
      replacement = `${MARK} duplicate ${message.toolName ?? "tool"} omitted ${text.length} chars; the earlier identical result is unchanged]`;
    } else if (isInstructionResult(message.toolName)) {
      continue;
    } else if (keptLong(message, index)) {
      const clipped = clip(text, recentHead, recentTail);
      if (clipped !== text) replacement = clipped;
    } else {
      const clipped = clip(text, staleHeadChars, staleTailChars);
      if (clipped !== text) replacement = clipped;
    }
    if (replacement !== undefined) {
      next[index] = withText(message, replacement);
      changed = true;
    }
  }
  return changed ? next : (messages as T[]);
}

export const HEAVY_PART_MASK = {
  /** Tool-call string arguments longer than this are clipped once a later assistant turn exists. */
  argChars: 1_200,
  argHead: 400,
  argTail: 300,
} as const;

const CLIPPED_ARG_TOOLS = new Set(["write", "edit", "bash"]);
/** Long arguments of MCP tools (mcp__<server>__<tool>, Pi 1.x) are clipped like write/edit/bash. */
const clippedArgs = (name: string) => CLIPPED_ARG_TOOLS.has(name) || name.startsWith("mcp__");

function clipArgs(value: unknown, depth = 0): { value: unknown; changed: boolean } {
  if (typeof value === "string") {
    if (value.length <= HEAVY_PART_MASK.argChars || value.includes(MARK)) return { value, changed: false };
    const omitted = value.length - HEAVY_PART_MASK.argHead - HEAVY_PART_MASK.argTail;
    return {
      value: `${value.slice(0, HEAVY_PART_MASK.argHead)}\n${MARK} omitted ${omitted} chars of an earlier tool argument; the file or output on disk has the full text]\n${value.slice(value.length - HEAVY_PART_MASK.argTail)}`,
      changed: true,
    };
  }
  if (depth > 4 || value === null || typeof value !== "object") return { value, changed: false };
  let changed = false;
  if (Array.isArray(value)) {
    const next = value.map((item) => {
      const result = clipArgs(item, depth + 1);
      changed ||= result.changed;
      return result.value;
    });
    return { value: changed ? next : value, changed };
  }
  const next: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    const result = clipArgs(item, depth + 1);
    changed ||= result.changed;
    next[key] = result.value;
  }
  return { value: changed ? next : value, changed };
}

/**
 * Heavy parts that stay in the context long after they were useful: images in tool
 * results (a figure read to describe it) and long tool-call arguments (code the model
 * wrote to a file). Both are dropped before the last assistant message only, the same
 * boundary as maskToolObservationsStable, so the newest turn keeps them whole.
 */
export function maskHeavyParts<T extends MaskableMessage>(
  messages: readonly T[],
  options?: { batchTurns?: number },
): T[] {
  const lastAssistant = foldBoundaryIndex(messages, options?.batchTurns ?? 1);
  if (lastAssistant < 0) return messages as T[];
  let changed = false;
  const next = messages.slice() as T[];
  for (let index = 0; index < lastAssistant; index += 1) {
    const message = messages[index];
    const parts = message ? contentParts(message) : undefined;
    if (!message || !parts) continue;
    if (message.role === "toolResult" && parts.some((part) => part.type === "image")) {
      const content = parts.map((part) => part.type === "image"
        ? { type: "text", text: `${MARK} image omitted; it was shown when this result arrived. Read the file again if you need to see it]` }
        : part);
      next[index] = { ...message, content };
      changed = true;
      continue;
    }
    if (message.role === "assistant" && parts.some((part) => part.type === "toolCall" && clippedArgs(String(part.name)))) {
      let touched = false;
      const content = parts.map((part) => {
        if (part.type !== "toolCall" || !clippedArgs(String(part.name))) return part;
        const result = clipArgs(part.arguments);
        if (!result.changed) return part;
        touched = true;
        return { ...part, arguments: result.value };
      });
      if (touched) {
        next[index] = { ...message, content };
        changed = true;
      }
    }
  }
  return changed ? next : (messages as T[]);
}

/**
 * A tool call that carries a mask placeholder back (the model copied a clipped argument or a
 * masked result into new code). Returns the block reason, or undefined.
 */
export function maskedPlaceholderReason(toolName: string, input: unknown): string | undefined {
  let text: string;
  try {
    text = JSON.stringify(input) ?? "";
  } catch {
    return undefined;
  }
  if (!text.includes(MASK_MARK)) return undefined;
  const fileHint = toolName === "edit" || toolName === "write"
    ? "Read the file first (read tool) and use its real current text"
    : "Re-read the file or re-run the command to get the real text";
  return `[psyclaw] This ${toolName} call contains a "${MASK_MARK} …]" placeholder: earlier text was shortened in the conversation and the placeholder is not real content. ${fileHint}, then send the call again without the placeholder.`;
}
