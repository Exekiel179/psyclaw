import { describe, expect, it } from "vitest";
import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  buildGraphDelta,
  compileBundles,
  readSourceText,
  renderKnowledgeMapMarkdown,
  type DocumentBundle,
} from "../../src/knowledge-map/index.js";
import { createPanelServer } from "../../src/panel/server.js";

const PAPER = "Participants in the high power condition chose the risky option more often than controls.";
const bundle = (slots: DocumentBundle["slots"]): DocumentBundle => ({
  source: { id: "p1", title: "T", year: 2020, authors: ["A"], locator: "papers/p1.txt" },
  wikiSummary: "s",
  slots,
});
const slot = (quote?: string) => ({
  subject: "high power", predicate: "predicts", object: "risk taking", evidenceLocator: "p. 3",
  ...(quote === undefined ? {} : { quote }),
});

describe("knowledge compiler fixes (12-04 review)", () => {
  it("ships no demo data and no HTML export", async () => {
    const mod = await import("../../src/knowledge-map/index.js") as Record<string, unknown>;
    expect(Object.keys(mod).filter((k) => /demo|power_evolution|html/i.test(k))).toEqual([]);
  });

  it("checks quotes word for word against the paper's text", () => {
    const found = buildGraphDelta(bundle([slot("chose the risky option more often")]), { sourceText: PAPER });
    expect(found.acceptedSlots[0]!.quoteCheck).toBe("quote-found");
    const invented = buildGraphDelta(bundle([slot("power doubled risk taking in every study")]), { sourceText: PAPER });
    expect(invented.acceptedSlots).toHaveLength(0);
    expect(invented.rejectedSlots[0]!.reason).toBe("quote_not_in_source");
    expect(buildGraphDelta(bundle([slot()]), { sourceText: PAPER }).acceptedSlots[0]!.quoteCheck).toBe("no-quote");
    expect(buildGraphDelta(bundle([slot("anything")])).acceptedSlots[0]!.quoteCheck).toBe("source-unreadable");
    const { state } = compileBundles([bundle([slot("chose the risky option more often")])], { sourceTexts: { p1: PAPER } });
    expect(state.edges[0]!.origins[0]!.quoteCheck).toBe("quote-found");
    expect(renderKnowledgeMapMarkdown(compileBundles([bundle([slot()])]).state)).toContain("未核对原文");
  });

  it("rejects malformed model-written bundles instead of crashing", () => {
    const junk = [
      {} as DocumentBundle,
      { source: { id: "x", locator: "x.pdf", title: "t", year: "2020" }, slots: "none" } as unknown as DocumentBundle,
      { source: { id: "y", locator: "y.pdf", title: "t", year: 2021, authors: ["A"] }, wikiSummary: 3, slots: [null, { subject: 1, predicate: "predicts", object: "o", evidenceLocator: "p" }] } as unknown as DocumentBundle,
    ];
    expect(buildGraphDelta(junk[0]!).hardErrors).toEqual(expect.arrayContaining(["Missing source", "Missing source.id", "slots must be an array"]));
    expect(buildGraphDelta(junk[1]!).hardErrors).toEqual(expect.arrayContaining(["source.year must be a number", "slots must be an array"]));
    const third = buildGraphDelta(junk[2]!);
    expect(third.hardErrors).toEqual([]);
    expect(third.rejectedSlots.map((r) => r.reason)).toEqual(["malformed_slot", "empty_endpoint"]);
    const out = compileBundles(junk);
    expect(out.outcomes.filter((o) => o.committed)).toHaveLength(1);
  });

  it("reads the paper's text from a text copy or a .txt/.md file, never from a placeholder", async () => {
    const root = await mkdtemp(join(tmpdir(), "psyclaw-kc-text-"));
    await mkdir(join(root, "papers"));
    await writeFile(join(root, "papers", "p1.txt"), PAPER);
    await writeFile(join(root, "copy.txt"), "copied text");
    expect(await readSourceText(root, { locator: "papers/p1.txt" })).toBe(PAPER);
    expect(await readSourceText(root, { locator: "missing.pdf", textPath: "copy.txt" })).toBe("copied text");
    expect(await readSourceText(root, { locator: "urn:placeholder" })).toBeUndefined();
  });

  it("Panel shows no demo graph when the project has none", async () => {
    const root = await mkdtemp(join(tmpdir(), "psyclaw-kc-panel-"));
    const htmlPath = join(root, "panel.html");
    await writeFile(htmlPath, "<html></html>");
    const server = createPanelServer(root, { panelHtmlPath: htmlPath });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
      const { port } = server.address() as { port: number };
      const body = await (await fetch(`http://127.0.0.1:${port}/api/knowledge-graph`)).json() as { sourceMode: string; state: unknown };
      expect(body.sourceMode).toBe("none");
      expect(body.state).toBeNull();
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
