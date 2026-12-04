import { execFile } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { extname, resolve } from "node:path";
import { promisify } from "node:util";
import { PREDICATE_REGISTRY, mergePredicates, type CompilationState, type DocumentBundle, type HubSeed, type PredicateRegistry } from "./compiler-contracts.js";
import { compileBundles, navigateKnowledgeGraph } from "./compiler.js";
import { renderKnowledgeMapMarkdown, renderKnowledgeMapTerminal } from "./render.js";

export function compileCommandUsage(): string {
  return [
    "Usage: psyclaw compile [options]",
    "",
    "ASKS-style Scientific Knowledge Compilation (Wiki + Controlled Triples + Hysteresis Hubs + Conflict Trace)",
    "",
    "Options:",
    "  --bundle <path>          Compile a custom Phase-L DocumentBundle[] JSON file",
    "  --append                 Incrementally append new bundles into existing knowledge-graph.json in --out",
    "  --out <dir>              Output directory (default: ./psyclaw-knowledge)",
    "  --view [path]            Print terminal summary view (Hubs, theory critiques, statistical practices)",
    "  --query <question>       Run Navigation-Before-Answering on the compiled graph (or --graph <file>)",
    "  --graph <path>           Existing knowledge-graph.json to query without recompiling",
    "  --help, -h               Show this help message",
  ].join("\n");
}

function readFlagValue(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx === -1) return undefined;
  return args[idx + 1];
}

const run = promisify(execFile);

/**
 * The paper's text for the quote check: its `textPath` copy, the file itself when it is .md/.txt, or the PDF
 * through `pdftotext` when that is installed. Undefined when none is readable (the edges show as unchecked).
 */
export async function readSourceText(cwd: string, source: { locator?: unknown; textPath?: unknown }): Promise<string | undefined> {
  const tryRead = async (path: string) => readFile(path, "utf8").then((t) => (t.trim() ? t : undefined), () => undefined);
  if (typeof source.textPath === "string" && source.textPath.trim()) {
    const text = await tryRead(resolve(cwd, source.textPath));
    if (text) return text;
  }
  if (typeof source.locator !== "string" || !source.locator.trim() || /^[a-z]+:/i.test(source.locator)) return undefined;
  const path = resolve(cwd, source.locator.startsWith("~/") ? source.locator.replace(/^~/, process.env.HOME ?? "~") : source.locator);
  const ext = extname(path).toLowerCase();
  if (ext === ".md" || ext === ".txt") return tryRead(path);
  if (ext === ".pdf") {
    try {
      const { stdout } = await run("pdftotext", ["-q", "-enc", "UTF-8", path, "-"], { timeout: 60_000, maxBuffer: 64 * 1024 * 1024 });
      return stdout.trim() ? stdout : undefined;
    } catch {
      return undefined;
    }
  }
  return undefined;
}

/** File in the knowledge folder where a project adds its own predicates (additions only). */
export const PROJECT_PREDICATES_FILE = "predicates.json";

/** The built-in predicates plus `<knowledgeDir>/predicates.json`, if there is one. */
export async function loadProjectPredicates(knowledgeDir: string): Promise<{ registry: PredicateRegistry; added: string[]; errors: string[]; path?: string }> {
  const path = resolve(knowledgeDir, PROJECT_PREDICATES_FILE);
  let raw: string;
  try { raw = await readFile(path, "utf8"); } catch { return { registry: PREDICATE_REGISTRY, added: [], errors: [] }; }
  try {
    return { ...mergePredicates(JSON.parse(raw)), path };
  } catch (error) {
    return { registry: PREDICATE_REGISTRY, added: [], errors: [`${PROJECT_PREDICATES_FILE}: ${error instanceof Error ? error.message : String(error)}`], path };
  }
}

export async function dispatchCompileCommand(args: string[], cwd: string): Promise<void> {
  if (args.includes("--help") || args.includes("-h") || args.length === 0) {
    process.stdout.write(`${compileCommandUsage()}\n`);
    return;
  }

  const graphPath = readFlagValue(args, "--graph");
  const query = readFlagValue(args, "--query");
  const viewIdx = args.indexOf("--view");

  if (viewIdx !== -1 && !readFlagValue(args, "--bundle")) {
    const nextArg = args[viewIdx + 1];
    const target = nextArg && !nextArg.startsWith("--")
      ? resolve(cwd, nextArg)
      : resolve(cwd, readFlagValue(args, "--out") ?? "psyclaw-knowledge", "knowledge-graph.json");
    const raw = await readFile(target, "utf8");
    const state = JSON.parse(raw) as CompilationState;
    process.stdout.write(renderKnowledgeMapTerminal(state));
    return;
  }

  if (graphPath && query) {
    const raw = await readFile(resolve(cwd, graphPath), "utf8");
    const state = JSON.parse(raw) as CompilationState;
    const trace = navigateKnowledgeGraph(state, query);
    process.stdout.write(`${JSON.stringify(trace, null, 2)}\n`);
    return;
  }

  const bundlePath = readFlagValue(args, "--bundle");
  if (!bundlePath) {
    throw new Error(`Please specify --bundle <path>.\n\n${compileCommandUsage()}`);
  }

  let bundles: DocumentBundle[];
  let hubSeeds: readonly HubSeed[] = [];
  let title = "PsyClaw 科学知识编译报告";

  {
    const raw = await readFile(resolve(cwd, bundlePath), "utf8");
    const parsed = JSON.parse(raw) as DocumentBundle[] | { bundles: DocumentBundle[]; hubSeeds?: HubSeed[]; title?: string };
    if (Array.isArray(parsed)) {
      bundles = parsed;
    } else {
      if (!parsed || !Array.isArray(parsed.bundles)) throw new Error(`${bundlePath}: expected an array of bundles or { "bundles": [...] }`);
      bundles = parsed.bundles;
      hubSeeds = parsed.hubSeeds ?? [];
      if (parsed.title) title = parsed.title;
    }
  }

  const outDir = resolve(cwd, readFlagValue(args, "--out") ?? "psyclaw-knowledge");
  await mkdir(outDir, { recursive: true });

  const jsonPath = resolve(outDir, "knowledge-graph.json");
  const mdPath = resolve(outDir, "knowledge-map.md");

  let baseState: CompilationState | undefined;
  if (args.includes("--append")) {
    try {
      const existingRaw = await readFile(jsonPath, "utf8");
      const parsed = JSON.parse(existingRaw) as CompilationState;
      if (parsed?.schemaVersion === "psyclaw/knowledge-compiler/v1") {
        baseState = parsed;
      }
    } catch {
      // no existing graph yet; start fresh
    }
  }

  const sourceTexts: Record<string, string | undefined> = {};
  for (const b of bundles) {
    const id = b?.source?.id;
    if (typeof id === "string" && id && !(id in sourceTexts)) sourceTexts[id] = await readSourceText(cwd, b.source);
  }
  const predicates = await loadProjectPredicates(outDir);
  const { state, deltas, outcomes, skippedSourceIds } = compileBundles(bundles, {
    hubSeeds,
    predicates: predicates.registry,
    sourceTexts,
    ...(baseState !== undefined ? { baseState } : {}),
  });
  const sampleTrace = query ? navigateKnowledgeGraph(state, query) : undefined;

  await writeFile(jsonPath, `${JSON.stringify(state, null, 2)}\n`, "utf8");
  await writeFile(mdPath, `${renderKnowledgeMapMarkdown(state, title)}\n`, "utf8");

  if (viewIdx !== -1) {
    process.stdout.write(renderKnowledgeMapTerminal(state, title));
    return;
  }

  const rejectedCount = deltas.reduce((acc, d) => acc + d.rejectedSlots.length, 0);
  const rejectedByReason: Record<string, number> = {};
  for (const d of deltas) for (const r of d.rejectedSlots) rejectedByReason[r.reason] = (rejectedByReason[r.reason] ?? 0) + 1;
  const quoteChecks: Record<string, number> = {};
  for (const d of deltas) for (const s of d.acceptedSlots) quoteChecks[s.quoteCheck] = (quoteChecks[s.quoteCheck] ?? 0) + 1;
  const notFused = outcomes.filter((o) => !o.committed).map((o) => o.reason ?? "rolled back");
  const lastMetric = state.metrics[state.metrics.length - 1];

  const summary = {
    ok: true,
    incremental: Boolean(baseState),
    skippedSourceIds,
    sourcesCompiled: state.sources.length,
    canonicalNodes: state.nodes.length,
    edges: state.edges.length,
    activeHubs: state.hubs.filter((h) => h.memberNodeIds.length > 0).length,
    explicitConflicts: state.conflicts.length,
    rejectedSlots: rejectedCount,
    rejectedByReason,
    quoteChecks,
    papersNotFused: notFused,
    projectPredicates: { added: predicates.added, errors: predicates.errors },
    methods: {
      recorded: deltas.reduce((n, d) => n + d.acceptedMethods.length, 0),
      rejected: deltas.reduce((n, d) => n + d.rejectedMethods.length, 0),
      papersWithout: deltas.filter((d) => d.hardErrors.length === 0 && d.acceptedMethods.length === 0).map((d) => d.source.id),
    },
    cumulativeReuseRate: lastMetric?.cumulativeReuseRate ?? 0,
    finalOldNodeChurn: lastMetric?.oldNodeChurn ?? 0,
    outputs: { jsonPath, mdPath },
    ...(sampleTrace !== undefined ? { navigationTrace: sampleTrace } : {}),
  };

  process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
}
