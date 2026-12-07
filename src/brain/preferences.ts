/**
 * Learning the researcher's preferences (brain step 2). Their own words are scanned for lasting
 * instructions ("以后…", "不要…", "统一用…", "always…", "never…"); each candidate is kept with the exact
 * sentence, when it was said and where, in <user brain>/preferences/_candidates.jsonl. Nothing is learned
 * until they confirm it with /brain review (consolidation): a confirmed candidate becomes a preference page
 * that quotes them; a discarded one is remembered so it is not proposed again.
 */
import { createHash } from "node:crypto";
import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { appendJsonl } from "../project/jsonl.js";

export interface PreferenceCandidate {
  id: string;
  said: string;
  at: string;
  /** writing | figure | analysis | general */
  area: string;
  where?: string;
  state: "new" | "confirmed" | "discarded";
}

/** Sentences that read as a standing instruction, not a one-off request. */
const STANDING = /(以后|今后|往后|每次|每一次|总是|一律|统一|一直|默认|不要|别再|不许|不准|务必|记得|记住|我习惯|我喜欢|我偏好|我倾向|我一般|我们一般|请始终|\balways\b|\bnever\b|\bfrom now on\b|\bby default\b|\bi prefer\b|\bplease (?:always|never)\b|\bdon'?t ever\b)/i;
/** One-off requests about the current task are not preferences. */
const ONE_OFF = /(这次|这一次|这个任务|本次|刚才|上面那|这里的|this time|for this one)/i;

export function areaFor(text: string): string {
  if (/图|绘图|配色|字体|坐标|图例|figure|plot|chart|axis|legend|colou?r/i.test(text)) return "figure";
  if (/论文|写作|摘要|引言|讨论|措辞|语气|段落|引用|参考文献|writing|abstract|introduction|discussion|wording|citation|apa/i.test(text)) return "writing";
  if (/分析|模型|检验|回归|效应量|区间|显著|缺失|方差|analysis|model|test|regression|effect size|interval|missing/i.test(text)) return "analysis";
  return "general";
}

/** Standing-instruction sentences in one message of the researcher (each at most 300 characters). */
export function preferenceSentences(message: string): string[] {
  if (message.trim().startsWith("[psyclaw]") || message.trim().startsWith("/")) return [];
  const sentences = message.split(/(?<=[。！？!?；;\n])/).map((s) => s.trim()).filter(Boolean);
  return sentences.filter((s) => s.length >= 4 && s.length <= 300 && STANDING.test(s) && !ONE_OFF.test(s));
}

export const candidateId = (said: string) => createHash("sha256").update(said.replace(/\s+/g, " ").trim()).digest("hex").slice(0, 12);

export function candidatesPath(userBrainDir: string): string {
  return join(userBrainDir, "preferences", "_candidates.jsonl");
}

/** The latest state of every candidate. */
export async function readCandidates(userBrainDir: string): Promise<PreferenceCandidate[]> {
  let text = "";
  try { text = await readFile(candidatesPath(userBrainDir), "utf8"); } catch { return []; }
  const byId = new Map<string, PreferenceCandidate>();
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    try { const c = JSON.parse(line) as PreferenceCandidate; if (c.id) byId.set(c.id, { ...byId.get(c.id), ...c }); } catch { /* skip */ }
  }
  return [...byId.values()];
}

/** Record new candidates from one message; a sentence already proposed (any state) is not added again. */
export async function captureCandidates(userBrainDir: string, message: string, where?: string, at = new Date().toISOString()): Promise<PreferenceCandidate[]> {
  const sentences = preferenceSentences(message);
  if (!sentences.length) return [];
  const known = new Set((await readCandidates(userBrainDir)).map((c) => c.id));
  const added: PreferenceCandidate[] = [];
  await mkdir(join(userBrainDir, "preferences"), { recursive: true });
  for (const said of sentences) {
    const id = candidateId(said);
    if (known.has(id)) continue;
    const c: PreferenceCandidate = { id, said, at, area: areaFor(said), ...(where ? { where } : {}), state: "new" };
    await appendJsonl(candidatesPath(userBrainDir), c);
    known.add(id);
    added.push(c);
  }
  return added;
}

/**
 * Record a verified error-correction lesson (e.g. caught during substantive check or script debugging)
 * directly into the candidate pool so the researcher can confirm or discard it with `/brain review`.
 */
export async function recordLessonCandidate(
  userBrainDir: string,
  lesson: string,
  options?: { area?: string; where?: string; at?: string },
): Promise<{ added: boolean; candidate: PreferenceCandidate }> {
  const text = lesson.replace(/\s+/g, " ").trim().slice(0, 300);
  if (text.length < 6) throw new Error("lesson must be at least 6 characters");
  const id = candidateId(text);
  const existing = (await readCandidates(userBrainDir)).find((c) => c.id === id);
  if (existing) return { added: false, candidate: existing };
  await mkdir(join(userBrainDir, "preferences"), { recursive: true });
  const candidate: PreferenceCandidate = {
    id,
    said: text,
    at: options?.at ?? new Date().toISOString(),
    area: options?.area?.trim() || areaFor(text),
    ...(options?.where ? { where: options.where } : {}),
    state: "new",
  };
  await appendJsonl(candidatesPath(userBrainDir), candidate);
  return { added: true, candidate };
}

export async function markCandidate(userBrainDir: string, id: string, state: "confirmed" | "discarded"): Promise<void> {
  await appendJsonl(candidatesPath(userBrainDir), { id, state });
}
