/**
 * The project's literature graph during analysis (user, 12-04): before fixing a hypothesis direction, a measure,
 * a covariate, a model or a test, the model looks up what the compiled papers say (`psyclaw_literature`).
 *
 * Code only loads, matches lexically, filters by the predicate's category and formats; whether a hit bears on
 * the analysis is the model's call. When there is no graph, or nothing matches at all, the researcher gets a short
 * tip on how to add papers (`@c`), keep data unseen (`@…:s`) and pick files (`@` list).
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  PREDICATE_REGISTRY,
  type CompilationState,
  type EdgeOriginRecord,
  type PredicateCategory,
  type PredicateRegistry,
} from "./compiler-contracts.js";
import { navigateKnowledgeGraph } from "./compiler.js";
import { loadProjectPredicates } from "./cli.js";

export const KNOWLEDGE_DIR = "psyclaw-knowledge";
const GRAPH_PATHS = [`${KNOWLEDGE_DIR}/knowledge-graph.json`, "knowledge-graph.json"];

export async function loadKnowledgeGraph(cwd: string): Promise<{ state: CompilationState; path: string } | undefined> {
  for (const rel of GRAPH_PATHS) {
    try {
      const state = JSON.parse(await readFile(join(cwd, rel), "utf8")) as CompilationState;
      if (state?.schemaVersion === "psyclaw/knowledge-compiler/v1" && Array.isArray(state.edges)) return { state, path: rel };
    } catch { /* next */ }
  }
  return undefined;
}

export type LiteratureStatus = "no_graph" | "no_match" | "found";

export interface LiteratureHit {
  subject: string;
  predicate: string;
  predicateZh: string;
  category: PredicateCategory | "unknown";
  object: string;
  isConflict: boolean;
  evidence: Array<{ title: string; year: number; locator: string; page: string; quote?: string; quoteChecked: boolean; qualifiers?: Record<string, string> }>;
}

export interface LiteratureResult {
  status: LiteratureStatus;
  query: string;
  papers: number;
  hits: LiteratureHit[];
}

export function lookupLiterature(
  state: CompilationState | undefined,
  query: string,
  options?: { focus?: readonly PredicateCategory[]; registry?: PredicateRegistry; limit?: number },
): LiteratureResult {
  if (!state) return { status: "no_graph", query, papers: 0, hits: [] };
  const registry: PredicateRegistry = options?.registry ?? PREDICATE_REGISTRY;
  const sources = new Map(state.sources.map((s) => [s.id, s]));
  const trace = navigateKnowledgeGraph(state, query, { topK: 8 });
  const evidence = (o: EdgeOriginRecord) => {
    const src = sources.get(o.sourceId);
    return {
      title: src?.title ?? o.sourceId,
      year: src?.year ?? 0,
      locator: src?.locator ?? "",
      page: o.locator,
      ...(o.quote ? { quote: o.quote } : {}),
      quoteChecked: o.quoteCheck === "quote-found",
      ...(o.qualifiers ? { qualifiers: o.qualifiers } : {}),
    };
  };
  const focus = options?.focus?.length ? new Set(options.focus) : undefined;
  const hits = trace.relevantEdges
    .map((e) => ({
      subject: e.subject,
      predicate: e.predicate,
      predicateZh: e.predicateZh,
      category: (registry[e.predicate]?.category ?? "unknown") as LiteratureHit["category"],
      object: e.object,
      isConflict: e.isConflict,
      evidence: e.origins.map(evidence),
    }))
    .filter((h) => !focus || h.category === "unknown" || focus.has(h.category as PredicateCategory))
    .slice(0, options?.limit ?? 12);
  return { status: hits.length ? "found" : "no_match", query, papers: state.sources.length, hits };
}

/** The tip the researcher sees when the project has no papers on this (Chinese, like the other notices). */
export function literatureTip(result: Pick<LiteratureResult, "status" | "query">): string {
  const head = result.status === "no_graph"
    ? "小提示：这个项目还没有编译过的文献，分析里的做法只能按领域惯例来。"
    : `小提示：项目里编译过的文献没有提到「${result.query}」。`;
  return [
    head,
    "· 加文献：把论文（PDF / Markdown）放进一个文件夹，在消息里写 @c 文件夹名（或 @文件夹名:c），PsyClaw 会把它们编成文献图谱，分析时先查它。",
    "· 保护数据：写 @数据文件:s，这个文件只让分析脚本读，模型看不到内容。",
    "· 选文件：输入 @ 会弹出文件列表，用 ↑↓ 选、回车确认；选好后接着输入 : 可以选 :s 或 :c。",
  ].join("\n");
}

/** What the model gets back; one block, plain text. */
export function renderLiteratureResult(result: LiteratureResult, opts: { tipShown: boolean }): string {
  if (result.status !== "found") {
    const why = result.status === "no_graph" ? "The project has no compiled literature graph." : `None of the ${result.papers} compiled papers matched "${result.query}".`;
    const tip = opts.tipShown
      ? "The researcher has been shown a tip on adding papers with @c; do not repeat it."
      : `Tell the researcher in one short paragraph, in your reply:\n${literatureTip(result)}`;
    return `${why} Base this choice on field conventions and say so in the plan (no literature support).\n${tip}`;
  }
  const lines = [`${result.hits.length} relation(s) from ${result.papers} compiled paper(s) for "${result.query}". Decide yourself which bear on the analysis; ignore the rest.`];
  for (const h of result.hits) {
    lines.push(`- ${h.subject} —${h.predicate} (${h.predicateZh}, ${h.category})${h.isConflict ? " [CONFLICT]" : ""}→ ${h.object}`);
    for (const e of h.evidence) {
      const q = e.qualifiers ? ` ${Object.entries(e.qualifiers).map(([k, v]) => `${k}=${v}`).join("; ")}` : "";
      const quote = e.quote ? ` "${e.quote}"${e.quoteChecked ? "" : " (未核对原文)"}` : " (no quote)";
      lines.push(`    ${e.title} (${e.year || "n.d."}), ${e.page}${q}${quote}`);
    }
  }
  lines.push(
    "When a plan point rests on one of these, cite it as (title, year, page). A quote marked 未核对原文 was not found in the paper's text: say so. " +
    "If none of them bear on the question, tell the researcher in one line that the compiled papers do not cover it, and mention that more papers can be added with @c <folder>.",
  );
  return lines.join("\n");
}

/** One line for the research-mode prompt. */
export function literaturePromptBlock(graph: { state: CompilationState } | undefined): string {
  const head = graph
    ? `Literature graph: this project has ${graph.state.sources.length} compiled paper(s) (${graph.state.edges.length} relations).`
    : "Literature graph: none compiled in this project yet.";
  return `${head} Before you fix a hypothesis direction, a measure or its scoring, a covariate, a model or a test, call psyclaw_literature with the construct or method names (focus=methodological for measures, covariates and statistical practice). The papers inform what you propose; the researcher decides.`;
}

export async function loadLiteratureRegistry(cwd: string): Promise<PredicateRegistry> {
  return (await loadProjectPredicates(join(cwd, KNOWLEDGE_DIR))).registry;
}
