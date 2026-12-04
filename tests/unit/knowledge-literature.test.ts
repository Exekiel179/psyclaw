import { describe, expect, it } from "vitest";
import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  PREDICATE_REGISTRY,
  buildGraphDelta,
  compileBundles,
  literaturePromptBlock,
  literatureSearchLinks,
  literatureTip,
  renderKnowledgeMapMarkdown,
  loadKnowledgeGraph,
  loadLiteratureRegistry,
  lookupLiterature,
  mergePredicates,
  navigateKnowledgeGraph,
  renderLiteratureResult,
  type DocumentBundle,
} from "../../src/knowledge-map/index.js";
import { atMarkSuggestions } from "../../src/adapters/pi/at-mark-completion.js";

const paper = (id: string, year: number, slots: DocumentBundle["slots"], methods?: DocumentBundle["methods"]): DocumentBundle => ({
  source: { id, title: `Paper ${id}`, year, authors: ["A"], locator: `papers/${id}.pdf` },
  wikiSummary: "s",
  slots,
  ...(methods ? { methods } : {}),
});

describe("extensible predicates (12-04)", () => {
  it("drops the demo predicates and adds controls_for", () => {
    expect(Object.keys(PREDICATE_REGISTRY)).not.toContain("sacrifices_for_rank");
    expect(Object.keys(PREDICATE_REGISTRY)).not.toContain("increases_preference_for");
    expect(PREDICATE_REGISTRY.controls_for.category).toBe("methodological");
  });

  it("adds project predicates, never replaces built-ins, reports bad entries", () => {
    const out = mergePredicates({ predicates: [
      { code: "buffers", labelZh: "缓冲", category: "mechanism" },
      { code: "contradicts_finding", labelZh: "与结果相反", category: "empirical", isConflict: true },
      { code: "predicts", labelZh: "x", category: "empirical" },
      { code: "Bad-Code", labelZh: "x", category: "empirical" },
      { code: "no_label", category: "empirical" },
      { code: "odd_kind", labelZh: "x", category: "vibes" },
    ] });
    expect(out.added).toEqual(["buffers", "contradicts_finding"]);
    expect(out.errors).toHaveLength(4);
    expect(out.registry.predicts!.labelZh).toBe(PREDICATE_REGISTRY.predicts.labelZh);

    const slots = [
      { subject: "social support", predicate: "buffers", object: "stress", evidenceLocator: "p. 2" },
      { subject: "study A", predicate: "contradicts_finding", object: "study B", evidenceLocator: "p. 3" },
    ];
    expect(buildGraphDelta(paper("p1", 2020, slots)).rejectedSlots.map((r) => r.reason)).toEqual(["unregistered_predicate:buffers", "unregistered_predicate:contradicts_finding"]);
    const { state } = compileBundles([paper("p1", 2020, slots)], { predicates: out.registry });
    expect(state.edges.map((e) => [e.predicate, e.predicateZh, e.isConflict])).toEqual([["buffers", "缓冲", false], ["contradicts_finding", "与结果相反", true]]);
  });

  it("checks the direction qualifier", () => {
    const d = buildGraphDelta(paper("p1", 2020, [
      { subject: "status", predicate: "predicts", object: "self-esteem", evidenceLocator: "p. 4", qualifiers: { direction: "positive", effect: "r = .32" } },
      { subject: "status", predicate: "predicts", object: "anxiety", evidenceLocator: "p. 5", qualifiers: { direction: "up" } },
    ]));
    expect(d.acceptedSlots).toHaveLength(1);
    expect(d.rejectedSlots[0]!.reason).toBe("bad_direction:up");
  });

  it("loads predicates.json from the knowledge folder", async () => {
    const root = await mkdtemp(join(tmpdir(), "psyclaw-pred-"));
    expect(Object.keys(await loadLiteratureRegistry(root))).toEqual(Object.keys(PREDICATE_REGISTRY));
    await mkdir(join(root, "psyclaw-knowledge"));
    await writeFile(join(root, "psyclaw-knowledge", "predicates.json"), JSON.stringify({ predicates: [{ code: "buffers", labelZh: "缓冲", category: "mechanism" }] }));
    expect((await loadLiteratureRegistry(root)).buffers?.custom).toBe(true);
  });
});

describe("literature lookup during analysis (12-04)", () => {
  const { state } = compileBundles([
    paper("p1", 2019, [
      { subject: "subjective status", predicate: "predicts", object: "self-esteem", evidenceLocator: "Table 2", quote: "status was related to self-esteem", qualifiers: { direction: "positive" } },
      { subject: "subjective status", predicate: "measures", object: "MacArthur ladder", evidenceLocator: "p. 4" },
      { subject: "subjective status", predicate: "controls_for", object: "household income", evidenceLocator: "p. 5" },
    ], [
      { aspect: "scoring", practice: "self-esteem items 2, 5 and 6 reverse-scored; mean of 10 items", routine: true, evidenceLocator: "p. 4", quote: "items 2, 5 and 6 were reverse-scored" },
      { aspect: "missing_data", practice: "listwise deletion", routine: true, evidenceLocator: "p. 5" },
    ]),
    paper("p2", 2021, [
      { subject: "sleep quality", predicate: "challenges", object: "caffeine model", evidenceLocator: "p. 9" },
    ]),
  ], { sourceTexts: { p1: "In study 1, status was related to self-esteem (r = .30). Then items 2, 5 and 6 were reverse-scored." } });

  it("records each paper's methods, routine steps included, with the quote check", () => {
    expect(state.methodsBySourceId?.p1?.map((m) => [m.aspect, m.routine, m.quoteCheck])).toEqual([["scoring", true, "quote-found"], ["missing_data", true, "no-quote"]]);
    const bad = buildGraphDelta(paper("p9", 2020, [], [
      { aspect: "vibes" as never, practice: "x", evidenceLocator: "p. 1" },
      { aspect: "model", practice: "", evidenceLocator: "p. 1" },
      { aspect: "model", practice: "OLS", evidenceLocator: "p. 1", quote: "we used OLS" },
    ]), { sourceText: "We fit a regression." });
    expect(bad.rejectedMethods.map((r) => r.reason)).toEqual(["unknown_aspect:vibes", "empty_practice", "quote_not_in_source"]);
    const md = renderKnowledgeMapMarkdown(state);
    expect(md).toContain("研究方法记录");
    expect(md).toContain("**缺失值处理**：listwise deletion（常规做法，原文未说明理由）（p. 5，未核对原文）");
  });

  it("returns cited relations, filters by kind, and keeps unrelated conflicts out", () => {
    const all = lookupLiterature(state, "subjective status");
    expect(all.status).toBe("found");
    expect(all.hits.some((h) => h.object === "caffeine model")).toBe(false);
    const methods = lookupLiterature(state, "subjective status", { focus: ["methodological"] });
    expect(methods.hits.map((h) => h.predicate).sort()).toEqual(["controls_for", "measures"]);
    const text = renderLiteratureResult(all, { tipShown: false });
    expect(text).toContain("Paper p1 (2019), Table 2 direction=positive \"status was related to self-esteem\"");
    expect(text).toContain("(no quote)");
    expect(all.methods.map((m) => m.aspect)).toEqual(expect.arrayContaining(["scoring", "missing_data"]));
    expect(text).toContain("[missing_data] listwise deletion (routine) — Paper p1 (2019), p. 5");
    expect(lookupLiterature(state, "subjective status", { focus: ["empirical"] }).methods).toEqual([]);
    expect(navigateKnowledgeGraph(state, "subjective status").conflicts).toEqual([]);
  });

  it("gives the @c / @s tip when there is no graph or nothing matches", () => {
    const none = lookupLiterature(undefined, "attachment");
    expect(none.status).toBe("no_graph");
    const miss = lookupLiterature(state, "zzqq");
    expect(miss.status).toBe("no_match");
    for (const r of [none, miss]) {
      const tip = literatureTip(r);
      expect(tip).toContain("@c papers");
      expect(tip).toContain("不替你下载");
      expect(renderLiteratureResult(r, { tipShown: true })).toContain("Do not download papers yourself");
      expect(tip).toContain("@数据文件:s");
      expect(tip).toContain("↑↓");
      expect(renderLiteratureResult(r, { tipShown: false })).toContain(tip);
      expect(renderLiteratureResult(r, { tipShown: true })).toContain("do not repeat it");
    }
    expect(literatureTip(miss)).toContain("「zzqq」");
    expect(literatureSearchLinks("social status & self-esteem").map((l) => l.url)).toEqual([
      "https://scholar.google.com/scholar?q=social%20status%20%26%20self-esteem",
      "https://www.semanticscholar.org/search?q=social%20status%20%26%20self-esteem",
      "https://pubmed.ncbi.nlm.nih.gov/?term=social%20status%20%26%20self-esteem",
    ]);
    expect(literatureTip(miss)).toContain("https://scholar.google.com/scholar?q=zzqq");
  });

  it("finds the graph in the project and names it in the research prompt", async () => {
    const root = await mkdtemp(join(tmpdir(), "psyclaw-lit-"));
    expect(await loadKnowledgeGraph(root)).toBeUndefined();
    expect(literaturePromptBlock(undefined)).toContain("none compiled");
    await mkdir(join(root, "psyclaw-knowledge"));
    await writeFile(join(root, "psyclaw-knowledge", "knowledge-graph.json"), JSON.stringify(state));
    const graph = await loadKnowledgeGraph(root);
    expect(graph?.state.sources).toHaveLength(2);
    expect(literaturePromptBlock(graph)).toContain("2 compiled paper(s)");
    expect(literaturePromptBlock(graph)).toContain("psyclaw_literature");
  });
});

describe("@path: offers :s and :c (12-04)", () => {
  const kind = async (p: string) => (p.endsWith("data") ? "dir" as const : p.endsWith(".csv") ? "file" as const : undefined);
  it("offers :s for a file and :c for a folder, only on a bare colon", async () => {
    expect(await atMarkSuggestions("看 @survey.csv:", "/p", kind)).toEqual({ prefix: "@survey.csv:", items: [expect.objectContaining({ value: "@survey.csv:s", label: ":s" })] });
    expect(await atMarkSuggestions("（@data:", "/p", kind)).toEqual({ prefix: "@data:", items: [expect.objectContaining({ value: "@data:c", label: ":c" })] });
    expect(await atMarkSuggestions("看 @survey.csv:s", "/p", kind)).toBeUndefined();
    expect(await atMarkSuggestions("看 @missing.txt:", "/p", kind)).toBeUndefined();
    expect(await atMarkSuggestions("a@survey.csv:", "/p", kind)).toBeUndefined();
  });
});
