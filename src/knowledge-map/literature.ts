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
  METHOD_ASPECTS,
  PREDICATE_REGISTRY,
  type CompilationState,
  type EdgeOriginRecord,
  type PredicateCategory,
  type PredicateRegistry,
} from "./compiler-contracts.js";
import { defaultSimilarity, navigateKnowledgeGraph } from "./compiler.js";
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

export interface LiteratureMethod {
  aspect: string;
  aspectZh: string;
  practice: string;
  routine: boolean;
  title: string;
  year: number;
  page: string;
  quote?: string;
  quoteChecked: boolean;
}

export interface LiteratureResult {
  status: LiteratureStatus;
  query: string;
  papers: number;
  hits: LiteratureHit[];
  /** Methods the papers report: those of papers behind the hits, and any whose wording matches the query. */
  methods: LiteratureMethod[];
}

export function lookupLiterature(
  state: CompilationState | undefined,
  query: string,
  options?: { focus?: readonly PredicateCategory[]; registry?: PredicateRegistry; limit?: number },
): LiteratureResult {
  if (!state) return { status: "no_graph", query, papers: 0, hits: [], methods: [] };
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

  const methods: LiteratureMethod[] = [];
  if (!focus || focus.has("methodological")) {
    const hitPapers = new Set(trace.relevantEdges.flatMap((e) => e.origins.map((o) => o.sourceId)));
    const scored: Array<{ m: LiteratureMethod; score: number }> = [];
    for (const [sourceId, list] of Object.entries(state.methodsBySourceId ?? {})) {
      const src = sources.get(sourceId);
      for (const m of list) {
        const aspectZh = METHOD_ASPECTS[m.aspect] ?? m.aspect;
        const score = Math.max(defaultSimilarity(query, m.practice), defaultSimilarity(query, `${m.aspect} ${aspectZh}`));
        if (!hitPapers.has(sourceId) && score < 0.15) continue;
        scored.push({
          score: score + (hitPapers.has(sourceId) ? 1 : 0),
          m: {
            aspect: m.aspect, aspectZh, practice: m.practice, routine: m.routine === true,
            title: src?.title ?? sourceId, year: src?.year ?? 0, page: m.evidenceLocator,
            ...(m.quote ? { quote: m.quote } : {}), quoteChecked: m.quoteCheck === "quote-found",
          },
        });
      }
    }
    methods.push(...scored.sort((a, b) => b.score - a.score).slice(0, 20).map((x) => x.m));
  }
  return { status: hits.length || methods.length ? "found" : "no_match", query, papers: state.sources.length, hits, methods };
}

/** Folder the tip suggests for papers the researcher downloads. */
export const PAPERS_DIR = "papers";

/**
 * Search pages for the query; the researcher opens them and downloads with their own access (PsyClaw never
 * downloads papers here). Only the query goes into the link.
 */
export function literatureSearchLinks(query: string): Array<{ name: string; url: string }> {
  const q = encodeURIComponent(query.trim());
  return [
    { name: "Google Scholar", url: `https://scholar.google.com/scholar?q=${q}` },
    { name: "Semantic Scholar", url: `https://www.semanticscholar.org/search?q=${q}` },
    { name: "PubMed", url: `https://pubmed.ncbi.nlm.nih.gov/?term=${q}` },
  ];
}

/** The tip the researcher sees when the project has no papers on this (Chinese, like the other notices). */
export function literatureTip(result: Pick<LiteratureResult, "status" | "query">): string {
  const head = result.status === "no_graph"
    ? "小提示：这个项目还没有整理过的文献，分析里的做法现在只能按领域惯例来。"
    : `小提示：项目里整理过的文献没有提到「${result.query}」。`;
  return [
    head,
    `· 找文献：用你自己的账号和权限打开下面的检索页，下载 PDF 存到项目的 ${PAPERS_DIR}/ 文件夹（PsyClaw 不替你下载）：`,
    ...literatureSearchLinks(result.query).map((l) => `    ${l.name}：${l.url}`),
    `· 整理：论文放进 ${PAPERS_DIR}/ 后，PsyClaw 会问你要不要整理；放在别处的，输入 @c 从列表里选文件夹。整理时会生成文献图谱，并记下每篇的研究方法，分析时拿来参考。`,
    "· 保护数据：输入 @s 从列表里选数据文件，这个文件只让分析脚本读，模型看不到内容。",
  ].join("\n");
}

/** What the model gets back; one block, plain text. */
export function renderLiteratureResult(result: LiteratureResult, opts: { tipShown: boolean }): string {
  if (result.status !== "found") {
    const why = result.status === "no_graph" ? "The project has no compiled literature graph." : `None of the ${result.papers} compiled papers matched "${result.query}".`;
    const tip = opts.tipShown
      ? "The researcher has been shown a tip on adding papers with @c; do not repeat it."
      : `Tell the researcher in one short paragraph, in your reply:\n${literatureTip(result)}`;
    return `${why} Base this choice on field conventions and say so in the plan (no literature support). Do not download papers yourself or search for them on the researcher's behalf: they download with their own access into ${PAPERS_DIR}/ and PsyClaw then offers to compile them (or they type @c). You may add links to specific papers you are sure of (https://doi.org/<DOI>); never invent a DOI.\n${tip}`;
  }
  const lines = [`${result.hits.length} relation(s) and ${result.methods.length} method note(s) from ${result.papers} compiled paper(s) for "${result.query}". Decide yourself which bear on the analysis; ignore the rest.`];
  for (const h of result.hits) {
    lines.push(`- ${h.subject} —${h.predicate} (${h.predicateZh}, ${h.category})${h.isConflict ? " [CONFLICT]" : ""}→ ${h.object}`);
    for (const e of h.evidence) {
      const q = e.qualifiers ? ` ${Object.entries(e.qualifiers).map(([k, v]) => `${k}=${v}`).join("; ")}` : "";
      const quote = e.quote ? ` "${e.quote}"${e.quoteChecked ? "" : " (未核对原文)"}` : " (no quote)";
      lines.push(`    ${e.title} (${e.year || "n.d."}), ${e.page}${q}${quote}`);
    }
  }
  if (result.methods.length) {
    lines.push("How these papers did their analysis (routine = done without a stated reason; treat it as the field's default, and still list it as a choice point in the plan):");
    for (const m of result.methods) {
      const quote = m.quote ? ` "${m.quote}"${m.quoteChecked ? "" : " (未核对原文)"}` : "";
      lines.push(`- [${m.aspect}] ${m.practice}${m.routine ? " (routine)" : ""} — ${m.title} (${m.year || "n.d."}), ${m.page}${quote}`);
    }
  }
  lines.push(
    "When a plan point rests on one of these, cite it as (title, year, page). A quote marked 未核对原文 was not found in the paper's text: say so. " +
    `If none of them bear on the question, tell the researcher in one line that the compiled papers do not cover it, and give them these search pages to download papers with their own access into ${PAPERS_DIR}/ (PsyClaw then offers to compile them): ${literatureSearchLinks(result.query).map((l) => l.url).join(" , ")}. Do not download papers yourself.`,
  );
  return lines.join("\n");
}

/** One line for the research-mode prompt. */
export function literaturePromptBlock(graph: { state: CompilationState } | undefined): string {
  const head = graph
    ? `Literature graph: this project has ${graph.state.sources.length} compiled paper(s) (${graph.state.edges.length} relations).`
    : "Literature graph: none compiled in this project yet.";
  return `${head} Before you fix a hypothesis direction, a measure or its scoring, a covariate, a model or a test, call psyclaw_literature with the construct or method names (focus=methodological for measures, covariates and statistical practice). It returns the relations and how the papers did each step (measures, scoring, exclusions, missing data, models, corrections), including the steps they treat as routine. The papers inform what you propose; the researcher decides. Never download papers yourself; when the project has none on a point, the researcher downloads them with their own access and runs @c.`;
}

export async function loadLiteratureRegistry(cwd: string): Promise<PredicateRegistry> {
  return (await loadProjectPredicates(join(cwd, KNOWLEDGE_DIR))).registry;
}
