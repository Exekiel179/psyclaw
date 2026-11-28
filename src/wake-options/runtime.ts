import { randomUUID } from "node:crypto";
import { createVerifyItems, markVerifyItem, type VerifyStatus } from "../verify/checklist.js";
import {
  panelHub,
  type WakeOptionItem,
  type WakeOptionsAnswer,
  type WakeOptionsMode,
  type WakeOptionsPrompt,
} from "../panel/hub.js";

export interface WakeOptionsRequest {
  title: string;
  prompt?: string;
  mode: WakeOptionsMode;
  options: WakeOptionItem[];
  allowMultiple?: boolean;
  minSelections?: number;
  syncVerify?: boolean;
  timeoutMs?: number;
}

export interface WakeOptionsResult {
  status: "answered" | "cancelled" | "timeout";
  source: WakeOptionsAnswer["source"];
  selectedIds: string[];
  selectedLabels: string[];
  panelClients: number;
  verifySynced?: boolean;
  notes?: string;
}

function normalizeOptions(options: WakeOptionItem[]): WakeOptionItem[] {
  const seen = new Set<string>();
  const out: WakeOptionItem[] = [];
  for (const option of options) {
    const id = option.id.trim();
    const label = option.label.trim();
    if (!id || !label || seen.has(id)) continue;
    seen.add(id);
    out.push({
      id,
      label,
      ...(option.description?.trim() ? { description: option.description.trim() } : {}),
      ...(option.checked === true ? { checked: true } : {}),
    });
  }
  return out;
}

export function buildWakePrompt(request: WakeOptionsRequest, now = Date.now()): WakeOptionsPrompt {
  const options = normalizeOptions(request.options);
  if (options.length < 1) throw new Error("options must contain at least one item");
  const mode = request.mode;
  const allowMultiple = mode === "checklist" ? request.allowMultiple !== false : Boolean(request.allowMultiple);
  const timeoutMs = Math.min(Math.max(request.timeoutMs ?? 180_000, 5_000), 900_000);
  const id = `wake_${randomUUID().slice(0, 8)}`;
  return {
    id,
    title: request.title.trim() || "请选择",
    ...(request.prompt?.trim() ? { prompt: request.prompt.trim() } : {}),
    mode,
    options,
    allowMultiple,
    minSelections: request.minSelections ?? (mode === "choice" ? 1 : 0),
    syncVerify: request.syncVerify ?? mode === "checklist",
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + timeoutMs).toISOString(),
  };
}

export async function createWakeVerifyChecklist(
  root: string,
  prompt: WakeOptionsPrompt,
): Promise<boolean> {
  if (!prompt.syncVerify || prompt.mode !== "checklist") return false;
  await createVerifyItems(root, prompt.options.map((option) => ({
    id: option.id,
    label: option.label,
    phase: "general" as const,
  })));
  return true;
}

export async function applyWakeVerifySync(
  root: string,
  prompt: WakeOptionsPrompt,
  selectedIds: string[],
): Promise<boolean> {
  if (!prompt.syncVerify) return false;
  const selected = new Set(selectedIds);
  for (const option of prompt.options) {
    const status: VerifyStatus = selected.has(option.id) ? "verified" : "unverified";
    await markVerifyItem(root, option.id, status, `wake-options:${prompt.id}`, undefined, { source: "human" });
  }
  return true;
}

/**
 * Publish a wake-options prompt to Panel (SSE) and wait for an answer.
 * Caller may race this against a CLI UI promise.
 */
export function waitForPanelWakeAnswer(prompt: WakeOptionsPrompt, timeoutMs: number): Promise<WakeOptionsAnswer> {
  return panelHub.publishWake(prompt, timeoutMs);
}

export function resolvePanelWakeAnswer(answer: WakeOptionsAnswer): boolean {
  return panelHub.resolveWake(answer);
}

/** One line for the transcript and the model; the structured result stays in the tool details. */
export function formatWakeResult(result: WakeOptionsResult): string {
  const via = result.source === "panel" ? "（在 Panel 里选的）" : "";
  if (result.status === "answered") {
    const picked = result.selectedLabels.length ? result.selectedLabels.join("、") : "一项都没选";
    const ids = result.selectedIds.length ? ` [${result.selectedIds.join(", ")}]` : "";
    return `研究者选了：${picked}${ids}${via}${result.notes ? `；补充：${result.notes}` : ""}`;
  }
  if (result.status === "timeout") return "研究者没有在时限内作答。";
  return "研究者取消了这个问题，没有作答。";
}

export function labelsFor(prompt: WakeOptionsPrompt, ids: string[]): string[] {
  const map = new Map(prompt.options.map((item) => [item.id, item.label]));
  return ids.map((id) => map.get(id) ?? id);
}

/**
 * Index of the option the recommendation names (by id, by label, or by its number such as
 * "1" / "选项1" / "A"), so the cursor starts there and Enter picks the recommendation. 0 when none.
 */
export function recommendedOptionIndex(options: readonly { id: string; label: string }[], recommendation: string | undefined): number {
  const rec = recommendation?.trim().toLocaleLowerCase();
  if (!rec) return 0;
  const byId = options.findIndex((o) => rec === o.id.toLocaleLowerCase() || rec.startsWith(`${o.id.toLocaleLowerCase()}`) && !/[a-z0-9_-]/.test(rec[o.id.length] ?? ""));
  if (byId >= 0) return byId;
  const byLabel = options.findIndex((o) => {
    const label = o.label.trim().toLocaleLowerCase();
    return label.length >= 2 && (rec.includes(label) || label.includes(rec));
  });
  if (byLabel >= 0) return byLabel;
  const num = /^(?:推荐\s*[:：]?\s*)?(?:选项|option\s*)?([1-9]|[a-h])(?=$|[\s.、:：）)｜|])/i.exec(rec)?.[1];
  if (num) {
    const n = /\d/.test(num) ? Number(num) - 1 : num.toLocaleLowerCase().charCodeAt(0) - 97;
    if (n >= 0 && n < options.length) return n;
  }
  const byLabelPrefix = options.findIndex((o) => {
    const head = o.label.trim().toLocaleLowerCase().split(/[\s:：｜|]/)[0] ?? "";
    return head.length >= 2 && rec.startsWith(head);
  });
  return byLabelPrefix >= 0 ? byLabelPrefix : 0;
}
