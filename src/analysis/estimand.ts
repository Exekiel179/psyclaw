/**
 * Analysis mode (分析): one specification of estimands, ported from the psyclaw-next prototype
 * (branch estimand-v0, 9956b5d; design: docs/估计量架构原型_v0_20261128.md).
 *
 * One record, analysis/spec.json. Each estimand is one quantity the study reports: research
 * question, what is estimated, a table shell, eight attributes and the result. Each attribute says
 * who settled it: brief (exact quote from the materials), researcher (their words or the option
 * they picked), analyst (a convention, with options and a reason), open (the researcher decides).
 * Finding decisions is left to one sentence in the prompt; code does what a prompt cannot
 * guarantee: quotes are checked word for word, confirmation cards are rendered and parsed by code,
 * results can be recorded only for confirmed estimands and must be in their evidence file, the
 * report must hold every recorded number, and the end gate lists what is missing.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, normalize, relative, sep } from "node:path";

export const ATTRS = ["population", "outcome", "contrast", "summary", "model", "adjustment", "missing", "interval"] as const;
export type AttrName = (typeof ATTRS)[number];
export const SOURCES = ["brief", "researcher", "analyst", "open"] as const;
export type Source = (typeof SOURCES)[number];
export const ATTR_HELP: Record<AttrName, string> = {
  population: "who is analysed: sample, exclusions, subgroups",
  outcome: "the outcome variable and how it is coded or scored",
  contrast: "what is compared (conditions, groups, time points, reference)",
  summary: "the summary measure (difference in proportions, odds ratio, mean difference, correlation...)",
  model: "the model or test that estimates it",
  adjustment: "covariates, interactions, reference categories",
  missing: "how missing data are handled",
  interval: "how intervals and p values are computed, and any multiplicity correction",
};
export const ATTR_ZH: Record<AttrName, string> = {
  population: "分析人群（样本、排除、子组）",
  outcome: "结果变量及其编码",
  contrast: "比较什么",
  summary: "汇总方式",
  model: "模型或检验",
  adjustment: "协变量、交互、参照组",
  missing: "缺失处理",
  interval: "区间、p 值与多重校正",
};
export const MAX_CONFIRMS = 3;
export const MAX_BARE = 2;
const MIN_QUOTE = 12;

export interface Attr { value: string; by: Source; quote?: string; reason?: string; options?: string[]; recommended?: number; card?: string; bare?: number; undecided?: boolean }
export interface Result { values: Record<string, unknown>; evidence_file: string; recorded_at: string; stale?: boolean }
export interface Estimand { rq: string; quantity: string; shell: string; attrs: Record<AttrName, Attr>; confirmed_at?: string; confirms?: number; changed_at: string; result?: Result; history?: Result[]; waived?: string; report_notes?: string[] }
export interface Spec { estimands: Record<string, Estimand>; cards: number }

export const SPEC_JSON = "analysis/spec.json";
export const SPEC_MD = "analysis/spec.md";
const now = () => new Date().toISOString();

export function loadSpec(cwd: string): Spec | undefined {
  const p = join(cwd, SPEC_JSON);
  return existsSync(p) ? (JSON.parse(readFileSync(p, "utf8")) as Spec) : undefined;
}

export function saveSpec(cwd: string, s: Spec): void {
  mkdirSync(join(cwd, "analysis"), { recursive: true });
  writeFileSync(join(cwd, SPEC_JSON), JSON.stringify(s, null, 1));
  writeFileSync(join(cwd, SPEC_MD), renderSpec(s));
}

// --- quotes -------------------------------------------------------------------------------

export function norm(s: string): string {
  return s.toLowerCase().replace(/[‐‑‒–—―]/g, "-").replace(/×/g, "x").replace(/[`*_>#"'“”‘’\\]/g, "").replace(/\s+/g, " ").trim();
}

/** The verbatim parts of a quote: the quoted segments, else the parts between ellipses. */
export function fragments(quote: string): string[] {
  const q = quote.trim();
  const quoted = [...q.matchAll(/["“]([^"“”]+)["”]/g)].map((m) => m[1]!);
  const parts = quoted.length ? quoted : q.split(/\.\.\.|…/);
  return parts.flatMap((x) => x.split(/\.\.\.|…/)).map((x) => norm(x)).filter((x) => x.length >= MIN_QUOTE);
}

export function quoteFound(quote: string | undefined, source: string): boolean {
  const parts = fragments(quote ?? "");
  const src = norm(source);
  return parts.length > 0 && parts.every((x) => src.includes(x.replace(/[.,;:]+$/, "")));
}

/** Briefs and data notes in the project (.md/.txt/.rst), without results, analysis output and dot folders. */
export function materialsText(cwd: string): string {
  const out: string[] = [];
  const walk = (dir: string, depth: number) => {
    if (depth > 4) return;
    let names: string[];
    try { names = readdirSync(dir); } catch { return; }
    for (const name of names) {
      const p = join(dir, name);
      const rel = relative(cwd, p).split(sep).join("/");
      if (name.startsWith(".") || /^(results|analysis|outputs|paper|node_modules|logs)(\/|$)/.test(rel) || rel === "data/PROFILE.md") continue;
      let st;
      try { st = statSync(p); } catch { continue; }
      if (st.isDirectory()) walk(p, depth + 1);
      else if (/\.(md|txt|rst)$/i.test(name) && st.size < 2_000_000) out.push(readFileSync(p, "utf8"));
    }
  };
  walk(cwd, 0);
  return out.join("\n");
}

/** Research-question labels the materials use (RQ1, H2a, ...), in order of first appearance. H0 (a null hypothesis) is not a label. */
export function researchQuestionLabels(text: string): string[] {
  const seen: string[] = [];
  for (const m of text.matchAll(/\b(RQ\s?[1-9]\d*[a-z]?|H[1-9]\d*[a-z]?)\b/gi)) {
    const label = m[1]!.toUpperCase().replace(/\s+/g, "");
    if (!seen.includes(label)) seen.push(label);
  }
  if (seen.length) return seen;
  // No labels: a "Research questions" / "研究问题" / "Hypotheses" section with a numbered list → RQ1..RQn.
  const section = /^#{1,4}\s*(?:research questions?|研究问题|hypothes[ie]s|假设)[^\n]*\n([\s\S]*?)(?=^#{1,4}\s|$(?![\s\S]))/im.exec(text);
  if (!section) return seen;
  const items = [...section[1]!.matchAll(/^\s*(\d{1,2})[.)、]\s+\S/gm)].map((m) => Number(m[1]));
  for (const n of items) if (!seen.includes(`RQ${n}`)) seen.push(`RQ${n}`);
  return seen;
}

// --- specification -------------------------------------------------------------------------

/** A table shell given as text, a list or an object (rows / columns / cells) as one line of text. */
export function shellText(shell: unknown): string {
  if (shell === null || shell === undefined) return "";
  if (typeof shell === "string") return shell.trim();
  if (Array.isArray(shell)) return shell.map(shellText).filter(Boolean).join("; ");
  if (typeof shell === "object") return Object.entries(shell as Record<string, unknown>).map(([k, v]) => `${k}: ${shellText(v)}`).filter((x) => !/:\s*$/.test(x)).join("; ");
  return String(shell).trim();
}

const same = (a?: Attr, b?: Attr) => !!a && !!b && a.value === b.value && a.by === b.by && JSON.stringify(a.options ?? []) === JSON.stringify(b.options ?? []);

export function attrProblem(id: string, name: AttrName, a: any, materials: string, answers: string): string {
  const at = `${id}.${name}`;
  if (!a || typeof a !== "object") return `${at} is missing (${ATTR_HELP[name]}).`;
  if (!SOURCES.includes(a.by)) return `${at}.by must be one of ${SOURCES.join(", ")}.`;
  if (a.by === "analyst" || a.by === "open") {
    if (!Array.isArray(a.options) || a.options.length < 2) return `${at} (${a.by}) needs options: at least two real alternatives used in the field for this kind of data, the recommended one included.`;
    if (!(Number.isInteger(a.recommended) && a.recommended >= 1 && a.recommended <= a.options.length)) return `${at}.recommended must be the number (1-${a.options.length}) of the option you recommend.`;
    if (a.by === "analyst" && !String(a.reason ?? "").trim()) return `${at} (analyst) needs a reason: why this is the usual choice here.`;
    return "";
  }
  if (!String(a.value ?? "").trim()) return `${at}.value is empty.`;
  if (a.card) return "";
  if (a.by === "brief" && !quoteFound(a.quote, materials)) return `${at}: the quote is not found word for word in the brief or materials. Quote them exactly, or use by "analyst" or "open" with options.`;
  if (a.by === "researcher" && !quoteFound(a.quote, answers)) return `${at}: the quote is not found word for word in the researcher's messages. Quote them exactly, or use by "analyst" or "open" with options.`;
  return "";
}

const valueOf = (a: any): string => (a?.by === "analyst" || a?.by === "open") && Array.isArray(a.options) ? String(a.options[(a.recommended ?? 1) - 1] ?? "") : String(a?.value ?? "");

/** Write or update estimands. `materials` = brief and notes; `answers` = the researcher's words. Throws on problems. */
export function writeSpec(cwd: string, input: any, rqs: string[], materials: string, answers: string): string {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("estimands must be an object: estimand id (E1, E2, ...) -> {rq, quantity, shell, attrs}.");
  const old = loadSpec(cwd) ?? { estimands: {}, cards: 0 };
  const problems: string[] = [];
  const next: Record<string, Estimand> = { ...old.estimands };
  const notes: string[] = [];
  for (const [id, e] of Object.entries<any>(input)) {
    if (!/^E\d+$/.test(id)) { problems.push(`Estimand id "${id}" must look like E1, E2, ...`); continue; }
    if (e === null) { if (next[id]?.result) problems.push(`${id} has a result; waive it with a reason instead of removing it.`); else delete next[id]; continue; }
    if (!String(e?.rq ?? "").trim() || !String(e?.quantity ?? "").trim() || !shellText(e?.shell)) { problems.push(`${id} needs rq, quantity (what is estimated, in research language) and shell (the table to be reported: rows, columns, what each cell holds).`); continue; }
    const prev = old.estimands[id];
    const attrs = {} as Record<AttrName, Attr>;
    let bad = false;
    for (const name of ATTRS) {
      let a = e.attrs?.[name];
      if (a && typeof a === "object" && (a.card || a.undecided) && !(prev?.attrs[name]?.card === a.card && prev?.attrs[name]?.value === a.value)) { a = { ...a }; delete a.card; delete a.undecided; }
      if (prev?.attrs[name]?.card && (!a || (a.by === "researcher" && String(a.value ?? "") === prev.attrs[name].value))) a = prev.attrs[name];
      const p = attrProblem(id, name, a, materials, answers);
      if (p) { problems.push(p); bad = true; continue; }
      attrs[name] = { ...a, value: valueOf(a), ...(prev?.attrs[name]?.bare && !a.card ? { bare: prev.attrs[name].bare } : {}) };
    }
    if (bad) continue;
    const changed = !prev || ATTRS.some((n) => !same(prev.attrs[n], attrs[n]));
    const est: Estimand = { ...(prev ?? {}), rq: String(e.rq).trim(), quantity: String(e.quantity).trim(), shell: shellText(e.shell), attrs, changed_at: changed ? now() : prev!.changed_at };
    if (prev?.confirmed_at && changed) {
      const byOthers = ATTRS.some((n) => !same(prev.attrs[n], attrs[n]) && attrs[n].by !== "researcher" && attrs[n].by !== "brief");
      if (byOthers) { delete est.confirmed_at; notes.push(`${id} changed after the researcher confirmed it: confirm it again.`); }
    }
    if (prev?.result && changed) { est.result = { ...prev.result, stale: true }; notes.push(`${id} changed after its result was recorded: recompute it and record it again.`); }
    next[id] = est;
  }
  if (problems.length) throw new Error(`The specification was not saved:\n- ${problems.join("\n- ")}`);
  const covered = new Set(Object.values(next).map((e) => e.rq.toUpperCase().replace(/\s+/g, "")));
  const missing = rqs.filter((r) => !covered.has(r.toUpperCase()));
  saveSpec(cwd, { ...old, estimands: next });
  const toConfirm = Object.entries(next).filter(([, e]) => !e.confirmed_at && !e.waived).map(([id]) => id);
  return [`Specification saved (${Object.keys(next).length} estimands).`, ...notes,
    missing.length ? `No estimand yet for: ${missing.join(", ")}. Add one for each.` : "",
    toConfirm.length ? `Not yet confirmed by the researcher: ${toConfirm.join(", ")}. Put them to the researcher in one message with psyclaw_spec action=confirm (no id).` : ""].filter(Boolean).join("\n");
}

// --- confirmation --------------------------------------------------------------------------

export interface Item { n: number; attr: AttrName | "report"; options: string[]; recommended: number }

/** What a confirmation asks: every attribute not fixed by the brief or the researcher, then "report it like this". */
export function cardItems(e: Estimand): Item[] {
  const items: Item[] = [];
  for (const name of ATTRS) {
    const a = e.attrs[name];
    if (a.by === "analyst" || a.by === "open") items.push({ n: items.length + 1, attr: name, options: a.options!, recommended: a.recommended! });
  }
  items.push({ n: items.length + 1, attr: "report", options: ["按这样报告"], recommended: 1 });
  return items;
}

/** One researcher answer to one item: the option index, or other text (empty = bare other). */
export type Answer = { kind: "option"; index: number } | { kind: "other"; text: string } | { kind: "none" };

/** Write the answers back. Returns the notes for the agent. */
export function applyAnswers(s: Spec, id: string, card: string, items: Item[], answers: Answer[]): string[] {
  const e = s.estimands[id]!;
  const notes: string[] = [];
  let pending = false;
  items.forEach((it, i) => {
    const ans = answers[i] ?? { kind: "none" };
    if (it.attr === "report") {
      if (ans.kind === "other" && ans.text) { (e.report_notes ??= []).push(ans.text); notes.push(`The researcher wants this reported too: "${ans.text}". Add it to the shell of ${id} (or a new estimand) and report it.`); }
      return;
    }
    const a = e.attrs[it.attr];
    if (ans.kind === "none") { pending = true; notes.push(`${it.attr} got no answer.`); return; }
    if (ans.kind === "other" && ans.text) { e.attrs[it.attr] = { value: ans.text, by: "researcher", quote: ans.text, card: `${card}.${it.n}` }; notes.push(`${it.attr}: the researcher wrote "${ans.text}". Follow these words; if they leave something open, ask about it.`); return; }
    if (ans.kind === "other") {
      const bare = (a.bare ?? 0) + 1;
      if (bare >= MAX_BARE) { e.attrs[it.attr] = { ...a, by: "researcher", card: `${card}.${it.n}`, bare, undecided: true, value: a.options![a.recommended! - 1]! }; notes.push(`${it.attr}: the researcher again chose "something else" without saying what. Code uses your recommendation and marks it in spec.md as not decided by the researcher.`); }
      else { e.attrs[it.attr] = { ...a, bare }; pending = true; notes.push(`${it.attr}: the researcher chose "something else" without saying what. None of your options is their choice. Replace the options with other approaches used in the field (not variations of the ones offered), update the specification, and confirm ${id} again.`); }
      return;
    }
    if (ans.index < 0 || ans.index >= it.options.length) { pending = true; notes.push(`${it.attr}: answer out of range.`); return; }
    e.attrs[it.attr] = { value: it.options[ans.index]!, by: "researcher", quote: it.options[ans.index]!, card: `${card}.${it.n}` };
  });
  if (!pending) { e.confirmed_at = now(); notes.unshift(`${id} is confirmed.`); }
  return notes;
}

/** The confirmation as text, for a researcher without a terminal card (they answer in chat). */
export function cardText(id: string, e: Estimand, items: Item[]): string {
  const fixed = ATTRS.filter((n) => e.attrs[n].by === "brief" || e.attrs[n].by === "researcher").map((n) => `- ${ATTR_ZH[n]}：${e.attrs[n].value}`);
  const lines = [`确认 ${id}（${e.rq}）：${e.quantity}`, `要报告的表：${e.shell}`];
  if (fixed.length) lines.push("已经定下的：", ...fixed);
  for (const it of items) {
    if (it.attr === "report") continue;
    lines.push(`${it.n}. ${ATTR_ZH[it.attr]}：${it.options.map((o, i) => `(${"abcdefgh"[i]}) ${o}${i + 1 === it.recommended ? "【推荐】" : ""}`).join("；")}；(x) 别的，请写明`);
  }
  return lines.join("\n");
}

/** The estimands still to confirm (not confirmed, or changed since, and not waived). */
export function toConfirm(s: Spec): string[] {
  return Object.entries(s.estimands).filter(([, e]) => !e.waived && (!e.confirmed_at || stale(e))).map(([id]) => id);
}

/**
 * Every open choice of every estimand still to confirm, numbered E1.1, E1.2 …, in one message the
 * researcher answers once (11-29: one reply beat one choice box per attribute).
 */
export function planMessage(s: Spec, ids: string[]): string {
  const lines = [`## 分析说明书（${ids.length} 个估计量，回复一次即可）`];
  for (const id of ids) {
    const e = s.estimands[id]!;
    lines.push("", `### ${id}（${e.rq}）${e.quantity}`, `- 要报告的表：${e.shell}`);
    const fixed = ATTRS.filter((n) => e.attrs[n].by === "brief" || e.attrs[n].by === "researcher");
    if (fixed.length) lines.push(`- 已定：${fixed.map((n) => `${ATTR_ZH[n]}＝${e.attrs[n].value}`).join("；")}`);
    for (const it of cardItems(e)) {
      if (it.attr === "report") continue;
      lines.push(`- **${id}.${it.n}** ${ATTR_ZH[it.attr]}`);
      it.options.forEach((o, i) => lines.push(`  ${i + 1}) ${o}${i + 1 === it.recommended ? "（推荐）" : ""}`));
    }
  }
  lines.push(
    "",
    "### 怎么回复",
    "一条消息定下全部：同意推荐就写「全部按推荐」；要改的写编号和选项，比如「E2.3 选 2」「E1.1 改成……」。",
    "如果你原本的做法不一样，直接写你的做法。也请指出漏掉的分析或要补报的量。",
  );
  return lines.join("\n");
}

export interface ItemAnswer { item: string; option?: number; text?: string }

/**
 * Applies the researcher's one reply: answers per item it names; items it does not name take the
 * recommendation when rest is "recommended". Returns notes, and the estimands still unconfirmed.
 */
export function applyReply(s: Spec, ids: string[], answers: ItemAnswer[], rest: "recommended" | "open"): { notes: string[]; left: string[]; settled: Array<{ id: string; attr: AttrName; choice: string }> } {
  const notes: string[] = [];
  const settled: Array<{ id: string; attr: AttrName; choice: string }> = [];
  const given = new Map<string, ItemAnswer>();
  for (const a of answers) {
    const m = /^\s*(E\w*?)\.(\d+)\s*$/i.exec(String(a.item ?? ""));
    if (!m) { notes.push(`${a.item}: not an item (use E1.2).`); continue; }
    const key = `${m[1]!.toUpperCase()}.${m[2]}`;
    if (!ids.some((id) => id.toUpperCase() === m[1]!.toUpperCase())) { notes.push(`${a.item}: ${m[1]} is not waiting for confirmation.`); continue; }
    given.set(key, a);
  }
  for (const id of ids) {
    const e = s.estimands[id]!;
    const items = cardItems(e);
    const list: Answer[] = items.map((it) => {
      if (it.attr === "report") return { kind: "none" };
      const a = given.get(`${id.toUpperCase()}.${it.n}`);
      if (a?.text?.trim()) return { kind: "other", text: a.text.trim() };
      if (a && Number.isInteger(a.option) && a.option! >= 1 && a.option! <= it.options.length) return { kind: "option", index: a.option! - 1 };
      return rest === "recommended" ? { kind: "option", index: it.recommended - 1 } : { kind: "none" };
    });
    s.cards += 1;
    e.confirms = (e.confirms ?? 0) + 1;
    notes.push(...applyAnswers(s, id, `C${s.cards}`, items, list));
    items.forEach((it, i) => {
      const a = list[i]!;
      if (it.attr === "report" || a.kind === "none") return;
      settled.push({ id, attr: it.attr, choice: a.kind === "option" ? it.options[a.index]! : a.text });
    });
  }
  return { notes, left: ids.filter((id) => !s.estimands[id]!.confirmed_at), settled };
}

// --- results, report, gate -----------------------------------------------------------------

const NUM = /[-−–]?(?:\d+(?:\.\d+)?|\.\d+)/g;
const toNum = (t: string) => Number(t.replace(/[−–]/g, "-"));
const decimals = (t: string) => (t.split(".")[1] ?? "").length;

export function reportNumbers(text: string): { v: number; d: number }[] {
  return [...String(text).matchAll(NUM)].map((m) => ({ v: toNum(m[0]), d: decimals(m[0]) })).filter((x) => Number.isFinite(x.v));
}

/** Whether a recorded value appears in the text, rounded to the text's decimals; sign ignored. */
export function inReport(value: string, nums: { v: number; d: number }[], text = ""): boolean {
  const raw = String(value).trim();
  const full = Number(raw.replace(/[−–]/g, "-"));
  // A tiny p value is reported as "< .001" (or < 0.001 / < .0001).
  if (Number.isFinite(full) && Math.abs(full) > 0 && Math.abs(full) < 0.001 && /<\s*0?\.0{2,3}1\b/.test(text)) return true;
  const m = raw.match(NUM);
  if (!m) return true;
  const v = Math.abs(toNum(m[0]));
  return nums.some((n) => Math.abs(Math.abs(n.v) - Number(v.toFixed(n.d))) < 1e-9);
}

export function numbersIn(v: unknown): string[] {
  if (typeof v === "number") return Number.isFinite(v) ? [String(v)] : [];
  if (typeof v === "string" && /^[-−–]?\d*\.?\d+e[-+]?\d+$/i.test(v.trim())) return [v.trim()];
  if (typeof v === "string") return [...v.matchAll(NUM)].map((m) => m[0]);
  if (Array.isArray(v)) return v.flatMap(numbersIn);
  if (v && typeof v === "object") return Object.values(v).flatMap(numbersIn);
  return [];
}

export function recordResult(cwd: string, s: Spec, id: string, values: any, file: string): string {
  const e = s.estimands[id];
  if (!e) throw new Error(`No estimand ${id} in the specification. Add it with action=write first.`);
  if (!e.confirmed_at) throw new Error(`${id} is not confirmed by the researcher yet. Confirm it with action=confirm before recording its result.`);
  if (!values || typeof values !== "object" || !numbersIn(values).length) throw new Error("values must be an object holding the numbers of the table shell (estimates, intervals, tests, n).");
  const rel = normalize(String(file ?? "")).split(sep).join("/");
  if (!rel || rel.startsWith("..") || rel.startsWith("/") || rel.startsWith("data/") || !existsSync(join(cwd, rel))) throw new Error(`evidence_file must be an existing output file in the project that your script wrote (got "${file}").`);
  const nums = reportNumbers(readFileSync(join(cwd, rel), "utf8"));
  const absent = numbersIn(values).filter((v) => !inReport(v, nums));
  if (absent.length > numbersIn(values).length / 2) throw new Error(`Most of these numbers are not in ${rel} (${absent.slice(0, 5).join(", ")}). Record the numbers the script wrote.`);
  if (e.result) { const { stale: _s, ...old } = e.result; (e.history ??= []).push(old); }
  e.result = { values, evidence_file: rel, recorded_at: now() };
  return `Recorded ${id}.`;
}

export const stale = (e: Estimand) => !!e.result && (!!e.result.stale || e.changed_at > e.result.recorded_at);

/** What is still missing before the analysis is done. `reportPath` is the report file (project-relative). */
export function gaps(cwd: string, s: Spec | undefined, rqs: string[], reportPath: string): string[] {
  if (!s || !Object.keys(s.estimands).length) return ["Write the specification with psyclaw_spec action=write: one estimand for each quantity the study reports."];
  const out: string[] = [];
  const covered = new Set(Object.values(s.estimands).map((e) => e.rq.toUpperCase().replace(/\s+/g, "")));
  const missing = rqs.filter((r) => !covered.has(r.toUpperCase()));
  if (missing.length) out.push(`No estimand for ${missing.join(", ")}.`);
  for (const [id, e] of Object.entries(s.estimands)) {
    if (e.waived) continue;
    if (!e.confirmed_at) out.push(`${id} is not confirmed by the researcher (action=confirm).`);
    else if (!e.result) out.push(`${id} has no result (action=record), or waive it with the reason it cannot be computed.`);
    else if (stale(e)) out.push(`${id} changed after its result was recorded: recompute and record it again.`);
  }
  const rep = join(cwd, reportPath);
  if (!existsSync(rep)) out.push(`Write ${reportPath} with every recorded number.`);
  else {
    const reportText = readFileSync(rep, "utf8");
    const nums = reportNumbers(reportText);
    const absent = Object.entries(s.estimands).filter(([, e]) => e.result && !e.waived)
      .flatMap(([id, e]) => numbersIn(e.result!.values).filter((v) => !inReport(v, nums, reportText)).map((v) => `${id} ${v}`));
    if (absent.length) out.push(`${reportPath} lacks these recorded numbers: ${absent.slice(0, 12).join(", ")}${absent.length > 12 ? ", ..." : ""}.`);
  }
  return out;
}

const cell = (v: unknown) => String(typeof v === "string" ? v : JSON.stringify(v ?? "")).replace(/\|/g, "\\|").replace(/\n/g, " ");

export function renderSpec(s: Spec): string {
  const lines = ["# Analysis specification", "", "Written by code from analysis/spec.json. Each estimand is one quantity the study reports; each choice says who settled it.", ""];
  for (const [id, e] of Object.entries(s.estimands)) {
    lines.push(`## ${id} (${e.rq})${e.waived ? " — waived" : ""}`, "", `What is estimated: ${e.quantity}`, "", `Table shell: ${e.shell}`, "",
      `Confirmed by the researcher: ${e.confirmed_at ?? "not yet"}${stale(e) ? " — RESULT NEEDS RECOMPUTING" : ""}`, "", "| Choice | Value | Settled by |", "|---|---|---|");
    for (const n of ATTRS) {
      const a = e.attrs?.[n];
      if (!a) continue;
      const by = a.undecided ? "analyst's recommendation (the researcher chose something else twice without saying what)" : a.by === "brief" ? `brief: "${a.quote}"` : a.by === "researcher" ? (a.card ? `researcher (confirmation ${a.card})` : `researcher: "${a.quote}"`) : a.by === "analyst" ? `analyst: ${a.reason}` : "open";
      lines.push(`| ${n} | ${cell(a.value)} | ${cell(by)} |`);
    }
    if (e.report_notes?.length) lines.push("", `Also asked to report: ${e.report_notes.map((x) => `"${x}"`).join("; ")}`);
    if (e.waived) lines.push("", `Waived: ${e.waived}`);
    if (e.result) lines.push("", `Result (${e.result.evidence_file}): ${cell(e.result.values)}`);
    if (e.history?.length) lines.push("", `Earlier results: ${e.history.map((h) => cell(h.values)).join(" | ")}`);
    lines.push("");
  }
  return lines.join("\n");
}

export const ESTIMAND_PROMPT = [
  "## PsyClaw mode: analysis (估计量说明书)",
  "This mode organises a data analysis around one specification of estimands (analysis/spec.json, written only through psyclaw_spec). Every analysis goes through it, whatever deliverables the request lists: analysis scripts run only after the estimands are written and confirmed, and the deliverables the request names come at the end.",
  "1. Read the request, the materials and the data.",
  "2. Write the specification with psyclaw_spec action=write: one estimand for each quantity the study reports (several per research question if needed). Each estimand has rq (the label from the brief, such as RQ2 or H1), quantity (what is estimated, in research language), shell (the table to be reported: rows, columns, what each cell holds, numbers left blank) and eight attributes: " + ATTRS.map((n) => `${n} (${ATTR_HELP[n]})`).join("; ") + ".",
  "   Use by \"brief\" for every attribute the brief or materials state (population, contrast, outcome wording, planned tests), with the exact quote; ask only about what they leave open. Each attribute says who settles it: by \"brief\" with the exact quote; by \"researcher\" with the exact quote of their words; by \"analyst\" when a standard convention settles it, with options (your choice and the alternatives) and a reason; by \"open\" when the researcher should decide, with options and the one you recommend.",
  "   List separately the analysis choices that the researcher should decide, and give the options for each. Options must be real alternatives used in the field for this kind of data, not variations of the same choice.",
  "   Report everything a reader could want: put in the shell every level of detail commonly reported for this kind of data. Every comparison or test in a shell carries its estimate on the scale the brief uses (raw units unless the brief says otherwise), the 95% interval, the test statistic with its degrees of freedom, and the exact p value (and the corrected p when a correction applies). Reporting more needs no one's approval.",
  "3. Put the whole specification to the researcher once: psyclaw_spec action=confirm with no id. Code returns one numbered message with every choice not fixed by the brief or their words, with your recommendations; post it as your whole reply and stop. Record their one reply with action=answers (quote: the reply unchanged; answers: one per item it names, E1.2 with the option number or their own text; rest: recommended when it accepts the recommendations for the rest; additions: analyses or quantities it says are missing, which you then add as estimands or to the shells). action=confirm id=E1 shows choice boxes only for an estimand the reply left unclear.",
  "4. Analyse: one module per estimand (or per research question) under analysis/scripts/, each reading the files the previous step saved. Record each estimand's numbers with psyclaw_spec action=record (values: the numbers in the shell; evidence_file: the output your script wrote). An estimand must be confirmed before its result is recorded.",
  "5. Write the report the request asks for (default analysis/report.md) with every recorded number, including each test statistic and exact p value. Give coefficients on the model's own scale (log-odds for logit models, with 95% intervals) and say which direction a positive value means; list every interaction term of a moderation model in the report itself. Code writes analysis/spec.md; do not edit it. psyclaw_spec action=status lists what is still missing.",
  "If the researcher changes a choice later, update the estimand with action=write (by \"researcher\", with their words); code marks its result for recomputing.",
].join("\n");

/**
 * Settle what is still open in an estimand by its recommendations, marked as not asked because of the
 * time limit (the analysis must run before the budget is gone). Returns the notes.
 */
export function settleByRecommendation(s: Spec, id: string, reason: string): string[] {
  const e = s.estimands[id]!;
  const notes: string[] = [];
  for (const name of ATTRS) {
    const a = e.attrs[name];
    if (a.by !== "analyst" && a.by !== "open") continue;
    if (a.by === "open") {
      e.attrs[name] = { ...a, by: "analyst", reason: `${reason}; recommendation used`, value: a.options![(a.recommended ?? 1) - 1]! };
      notes.push(`${id}.${name}: ${reason}; used the recommendation "${e.attrs[name].value}".`);
    }
  }
  e.confirmed_at = new Date().toISOString();
  (e.report_notes ??= []).push(reason);
  return notes;
}
