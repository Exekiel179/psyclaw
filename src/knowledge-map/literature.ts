/**
 * The project's literature graph during analysis (user, 12-04): before fixing a hypothesis direction, a measure,
 * a covariate, a model or a test, the model looks up what the compiled papers say (`psyclaw_literature`).
 *
 * Code only loads, matches lexically, filters by the predicate's category and formats; whether a hit bears on
 * the analysis is the model's call. When there is no graph, or nothing matches at all, the researcher gets a short
 * tip on how to add papers (`@c`), keep data unseen (`@…:s`) and pick files (`@` list).
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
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

export interface RecommendedPaper {
  title: string;
  year?: number;
  venue?: string;
  url: string;
  isOa: boolean;
  oaPdfUrl?: string;
}

/** Trim noisy punctuation/filler so external search links match real papers cleanly. */
function cleanSearchQuery(query: string): string {
  return query
    .replace(/[（()）【】[\]《》「」"'，。；：、]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
}

/**
 * Fetch 3–5 real candidate papers from OpenAlex (free public API, no key required).
 * Filters to peer-reviewed articles/reviews/preprints and drops low-relevance noise
 * so irrelevant papers never pollute downstream analysis planning.
 */
export async function searchOpenAlexPapers(query: string, limit = 5): Promise<RecommendedPaper[]> {
  const cleaned = cleanSearchQuery(query);
  if (!cleaned) return [];
  try {
    const filter = "type:article|review|preprint,is_paratext:false";
    const url = `https://api.openalex.org/works?search=${encodeURIComponent(cleaned)}&filter=${encodeURIComponent(filter)}&per-page=${Math.min(Math.max(limit * 2, 5), 10)}&sort=relevance_score:desc&select=display_name,publication_year,doi,id,primary_location,open_access,best_oa_location,cited_by_count,relevance_score`;
    const res = await fetch(url, {
      headers: { "User-Agent": "PsyClaw/0.35 (mailto:psyclaw@users.noreply.github.com)" },
      signal: AbortSignal.timeout(6_000),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      results?: Array<{
        display_name?: string;
        publication_year?: number;
        doi?: string;
        id?: string;
        cited_by_count?: number;
        relevance_score?: number;
        primary_location?: { source?: { display_name?: string }; landing_page_url?: string };
        open_access?: { is_oa?: boolean; oa_url?: string };
        best_oa_location?: { pdf_url?: string; landing_page_url?: string };
      }>;
    };
    const out: RecommendedPaper[] = [];
    for (const w of data.results ?? []) {
      const title = w.display_name?.trim();
      if (!title || title.length < 12) continue;
      // Drop weak lexical matches so off-topic hits never mislead the analysis plan.
      if (typeof w.relevance_score === "number" && w.relevance_score < 5) continue;
      const venue = w.primary_location?.source?.display_name?.trim();
      if (!venue && !w.doi && (w.cited_by_count ?? 0) === 0) continue;
      const link = w.doi || w.primary_location?.landing_page_url || w.best_oa_location?.landing_page_url || w.id;
      if (!link) continue;
      const oaPdfUrl = w.best_oa_location?.pdf_url
        || (w.open_access?.oa_url && /\.pdf(?:$|\?)/i.test(w.open_access.oa_url) ? w.open_access.oa_url : undefined);
      const isOa = Boolean(w.open_access?.is_oa || oaPdfUrl);
      out.push({
        title,
        ...(w.publication_year ? { year: w.publication_year } : {}),
        ...(venue ? { venue } : {}),
        url: link,
        isOa,
        ...(oaPdfUrl ? { oaPdfUrl } : {}),
      });
      if (out.length >= limit) break;
    }
    return out;
  } catch {
    return [];
  }
}

/** Download one authorized open-access PDF into <cwd>/papers/. Verifies PDF header before saving. */
export async function downloadOaPaper(
  cwd: string,
  paper: RecommendedPaper,
): Promise<{ ok: boolean; relativePath?: string; error?: string }> {
  if (!paper.oaPdfUrl) return { ok: false, error: "无直接 OA PDF 链接" };
  try {
    const res = await fetch(paper.oaPdfUrl, {
      headers: { "User-Agent": "PsyClaw/0.35" },
      redirect: "follow",
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
    const buf = Buffer.from(await res.arrayBuffer());
    const ct = res.headers.get("content-type") ?? "";
    if (!ct.includes("pdf") && !buf.subarray(0, 5).toString("ascii").startsWith("%PDF-")) {
      return { ok: false, error: "返回内容不是 PDF（可能需要浏览器或机构登录）" };
    }
    const slug = paper.title
      .toLowerCase()
      .replace(/[^a-z0-9\u4e00-\u9fff]+/gi, "_")
      .replace(/^_|_$/g, "")
      .slice(0, 60) || "paper";
    const filename = `${paper.year ? `${paper.year}_` : ""}${slug}.pdf`;
    const dir = join(cwd, PAPERS_DIR);
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, filename), buf);
    return { ok: true, relativePath: `${PAPERS_DIR}/${filename}` };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

/**
 * Search pages for the query; only the cleaned query goes into the link.
 */
export function literatureSearchLinks(query: string): Array<{ name: string; url: string }> {
  const q = encodeURIComponent(cleanSearchQuery(query) || query.trim());
  return [
    { name: "Google Scholar", url: `https://scholar.google.com/scholar?q=${q}` },
    { name: "Semantic Scholar", url: `https://www.semanticscholar.org/search?q=${q}` },
    { name: "PubMed", url: `https://pubmed.ncbi.nlm.nih.gov/?term=${q}` },
  ];
}

/** The tip the researcher sees when the project has no papers on this (Chinese, like the other notices). */
export function literatureTip(
  result: Pick<LiteratureResult, "status" | "query">,
  papers: readonly RecommendedPaper[] = [],
): string {
  const head = result.status === "no_graph"
    ? "这个项目还没有整理过的参考论文，分析方案将先按领域惯例来定。"
    : `项目里整理过的文献没有提到「${result.query}」。`;
  const links = literatureSearchLinks(result.query)
    .map((l) => `\x1b]8;;${l.url}\x1b\\${l.name}\x1b]8;;\x1b\\`)
    .join("  ·  ");
  const recLines = papers.length > 0
    ? [
        "· 为你检索到以下相近参考论文（点击标题跳转；若与你的研究主题不贴合，请直接忽略以免干扰后续方案）：",
        ...papers.map((p, i) => {
          const meta = [p.year ? String(p.year) : "", p.venue ?? ""].filter(Boolean).join(" · ");
          const tag = p.oaPdfUrl ? "[OA 可授权下载]" : p.isOa ? "[OA 网页]" : "[需机构权限，请自行下载]";
          const clickable = `\x1b]8;;${p.url}\x1b\\${p.title}\x1b]8;;\x1b\\`;
          return `  ${i + 1}. ${clickable}${meta ? `（${meta}）` : ""} ${tag}\n     ${p.url}`;
        }),
      ]
    : ["· 当前关键词未检出高相关公开论文（宁缺毋滥，建议直接按领域惯例推进，或换用更精准的英文检索词）。"];
  return [
    head,
    ...recLines,
    `· 更多检索入口：${links}`,
    `· 论文 PDF 请放入项目的 ${PAPERS_DIR}/ 目录（需要机构权限的文献请自行打开上方链接下载后放入）；放好后回复「继续」，或输入 @c 整理文献文件夹。`,
    "· 文献相关推荐 Skill（可选，在 /skill「推荐安装」中按需选用，不装也可）：paper-lookup（文献检索）、scansci-pdf（全文获取）、paper2zotero（文献入库）、scholarbridge（文献质控）、literature-review（文献综述）。",
    "· 保护数据：输入 @s 从列表里选数据文件，只让分析脚本读，模型看不到内容。",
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
