import { describe, expect, it } from "vitest";
import {
  buildGraphDelta,
  compileBundles,
  createEmptyCompilationState,
  fuseGraphDelta,
  getPredicateLabelZh,
  navigateKnowledgeGraph,
  parseCompileMarks,
  renderKnowledgeMapMarkdown,
  renderKnowledgeMapTerminal,
  type DocumentBundle,
} from "../../src/knowledge-map/index.js";

describe("ASKS-style knowledge compiler", () => {
  it("validates GraphDelta hard rules and rejects unregistered predicates, self-loops, and missing locators", () => {
    const bundle: DocumentBundle = {
      source: { id: "S1", title: "Test", year: 2024, authors: ["Alice"], locator: "/tmp/s1.pdf" },
      wikiSummary: "Summary",
      slots: [
        { subject: "A", predicate: "underpins", object: "B", evidenceLocator: "p. 1" },
        { subject: "A", predicate: "underpins", object: "B", evidenceLocator: "p. 1" }, // duplicate
        { subject: "A", predicate: "underpins", object: "A", evidenceLocator: "p. 2" }, // self-loop
        { subject: "A", predicate: "invented_pred", object: "C", evidenceLocator: "p. 3" }, // unregistered
        { subject: "A", predicate: "signals", object: "D", evidenceLocator: "" }, // missing locator
      ],
    };

    const delta = buildGraphDelta(bundle);
    expect(delta.hardErrors).toHaveLength(0);
    expect(delta.acceptedSlots).toHaveLength(1);
    expect(delta.rejectedSlots.map((r) => r.reason)).toEqual([
      "duplicate_triple",
      "self_loop",
      "unregistered_predicate:invented_pred",
      "missing_evidence_locator",
    ]);
  });

  it("rolls back transactionally when GraphDelta contains hard errors", () => {
    const prior = createEmptyCompilationState();
    const badDelta = buildGraphDelta({
      source: { id: "BAD", title: "No locator", year: 2024, authors: [], locator: "" },
      wikiSummary: "",
      slots: [{ subject: "X", predicate: "supports", object: "Y", evidenceLocator: "p. 1" }],
    });

    const outcome = fuseGraphDelta(prior, badDelta);
    expect(outcome.committed).toBe(false);
    expect(outcome.rolledBack).toBe(true);
    expect(outcome.state).toBe(prior);
  });

  it("preserves provenance when reusing edges across multiple papers", () => {
    const bundles: DocumentBundle[] = [
      {
        source: { id: "P1", title: "Paper 1", year: 2010, authors: ["Author A"], locator: "/p1.pdf" },
        wikiSummary: "W1",
        slots: [{ subject: "construct alpha", predicate: "underpins", object: "outcome beta", evidenceLocator: "Study 1" }],
      },
      {
        source: { id: "P2", title: "Paper 2", year: 2020, authors: ["Tracy"], locator: "/p2.pdf" },
        wikiSummary: "W2",
        slots: [{ subject: "construct alpha", predicate: "underpins", object: "outcome beta", evidenceLocator: "Sec 2.4" }],
      },
    ];

    const { state } = compileBundles(bundles);
    expect(state.edges).toHaveLength(1);
    expect(state.edges[0]?.predicateZh).toBe(getPredicateLabelZh("underpins"));
    expect(state.edges[0]?.origins).toHaveLength(2);
    expect(state.edges[0]?.origins.map((o) => o.sourceId)).toEqual(["P1", "P2"]);
  });

  it("applies hysteresis (enter=0.66, retain=0.58) to stabilize Hub membership", () => {
    const hubSeeds = [{ id: "hub:test", label: "Test Hub", keywords: ["alpha"] }];
    let score = 0.7; // >= 0.66 -> enters Hub
    const sim = (a: string, b: string) => (a.includes("alpha") || b.includes("alpha") ? score : 0);

    const b1: DocumentBundle = {
      source: { id: "P1", title: "P1", year: 2020, authors: ["A"], locator: "/p1.pdf" },
      wikiSummary: "W1",
      slots: [{ subject: "alpha-node", predicate: "supports", object: "other", evidenceLocator: "p. 1" }],
    };
    const r1 = fuseGraphDelta(createEmptyCompilationState(hubSeeds), buildGraphDelta(b1), { similarity: sim });
    const alpha1 = r1.state.nodes.find((n) => n.canonicalLabel === "alpha-node");
    expect(alpha1?.hubIds).toEqual(["hub:test"]);

    // Score drops to 0.60 (below enter 0.66, but above retain 0.58) -> MUST stay in Hub!
    score = 0.6;
    const b2: DocumentBundle = {
      source: { id: "P2", title: "P2", year: 2021, authors: ["B"], locator: "/p2.pdf" },
      wikiSummary: "W2",
      slots: [{ subject: "beta-node", predicate: "supports", object: "other", evidenceLocator: "p. 2" }],
    };
    const r2 = fuseGraphDelta(r1.state, buildGraphDelta(b2), { similarity: sim });
    const alpha2 = r2.state.nodes.find((n) => n.canonicalLabel === "alpha-node");
    expect(alpha2?.hubIds).toEqual(["hub:test"]);
    expect(r2.stepMetrics?.oldNodeChurn).toBe(0);
  });

  it("compiles several papers with conflicts, a navigation trace and text views", () => {
    // Made-up papers and constructs: no real literature in the tests.
    const paper = (id: string, year: number, slots: DocumentBundle["slots"]): DocumentBundle => ({
      source: { id, title: `Paper ${id}`, year, authors: ["Author"], locator: `papers/${id}.pdf` },
      wikiSummary: `Summary ${id}`,
      slots,
    });
    const { state } = compileBundles([
      paper("S1", 2018, [
        { subject: "construct alpha", predicate: "predicts", object: "outcome beta", evidenceLocator: "p. 2" },
        { subject: "study S1", predicate: "uses_statistical_practice", object: "VIF check", evidenceLocator: "p. 5" },
      ]),
      paper("S2", 2020, [
        { subject: "construct alpha", predicate: "predicts", object: "outcome beta", evidenceLocator: "p. 3" },
        { subject: "study S2", predicate: "critiques_theory", object: "theory gamma", evidenceLocator: "p. 1" },
      ]),
      paper("S3", 2022, [
        { subject: "study S3", predicate: "rebuts_methodologically", object: "construct alpha", evidenceLocator: "p. 7" },
      ]),
    ], { hubSeeds: [{ id: "hub:alpha", label: "Alpha", keywords: ["construct alpha", "outcome beta"] }] });

    expect(state.sources).toHaveLength(3);
    expect(state.conflicts.length).toBe(2);
    const shared = state.edges.find((e) => e.predicate === "predicts")!;
    expect(shared.origins.map((o) => o.sourceId)).toEqual(["S1", "S2"]);

    const trace = navigateKnowledgeGraph(state, "construct alpha");
    expect(trace.matchedNodes.length).toBeGreaterThan(0);
    expect(trace.recommendedSources.some((s) => s.sourceId === "S1")).toBe(true);

    const md = renderKnowledgeMapMarkdown(state);
    expect(md).toContain("从方法学上反驳");
    expect(md).toContain("```mermaid");

    const term = renderKnowledgeMapTerminal(state);
    expect(term).toContain("理论缺点与方法学争议");
    expect(term).toContain("通用统计做法与测量工具");
    expect(term).toContain("指出理论缺点");
    expect(term).toContain("采用通用统计做法");
  });

  it("parses @c,<dir>, @c <dir>, and @<dir>:c triggers and supports incremental append", () => {
    expect(parseCompileMarks("帮我编译 @c,./papers 里的论文").dirs).toEqual(["./papers"]);
    expect(parseCompileMarks("请处理 @c ~/library/papers 下的文章").dirs).toEqual(["~/library/papers"]);
    expect(parseCompileMarks("增量编译 @docs/refs:c").dirs).toEqual(["docs/refs"]);

    const first = compileBundles([
      {
        source: { id: "P1", title: "First", year: 2020, authors: ["A"], locator: "/p1.pdf" },
        wikiSummary: "W1",
        slots: [{ subject: "Theory X", predicate: "critiques_theory", object: "Theory Y", evidenceLocator: "p. 1" }],
      },
    ]);
    const appended = compileBundles(
      [
        {
          source: { id: "P1", title: "First", year: 2020, authors: ["A"], locator: "/p1.pdf" },
          wikiSummary: "W1",
          slots: [{ subject: "Theory X", predicate: "critiques_theory", object: "Theory Y", evidenceLocator: "p. 1" }],
        },
        {
          source: { id: "P2", title: "Second", year: 2024, authors: ["B"], locator: "/p2.pdf" },
          wikiSummary: "W2",
          slots: [{ subject: "VIF Check", predicate: "uses_statistical_practice", object: "Regression", evidenceLocator: "p. 4" }],
        },
      ],
      { baseState: first.state },
    );

    expect(appended.skippedSourceIds).toEqual(["P1"]);
    expect(appended.state.sources).toHaveLength(2);
    expect(appended.state.edges).toHaveLength(2);
  });
});
