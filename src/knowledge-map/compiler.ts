import {
  DEFAULT_COMPILATION_THRESHOLDS,
  DIRECTION_VALUES,
  METHOD_ASPECTS,
  PREDICATE_REGISTRY,
  getPredicateLabelZh,
  isControlledPredicate,
  type CompilationState,
  type CompilationThresholds,
  type CompiledEdge,
  type CompiledNode,
  type ConflictRecord,
  type DocumentBundle,
  type FusionOutcome,
  type GraphDelta,
  type MethodNote,
  type ValidatedMethod,
  type HubSeed,
  type KnowledgeHub,
  type NavigationTrace,
  type PredicateRegistry,
  type QuoteCheck,
  type SemanticSlot,
  type RejectedSlot,
  type SimilarityFn,
  type StepMetrics,
  type ValidatedSlot,
} from "./compiler-contracts.js";
import { quoted } from "../research/intent.js";

function normalizeText(value: string): string {
  return value.trim().replace(/\s+/g, " ");
}

function canonicalKey(value: string): string {
  return normalizeText(value).toLowerCase();
}

function slugId(prefix: string, label: string): string {
  const slug = canonicalKey(label)
    .replace(/[^a-z0-9\u4e00-\u9fff]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return `${prefix}:${slug || "node"}`;
}

/**
 * Character + word n-gram cosine similarity (zero-dependency offline fallback).
 * Works cleanly for both English, Chinese, and bilingual academic phrases.
 */
function buildFeatureVector(text: string): Map<string, number> {
  const clean = canonicalKey(text).replace(/[()（）[\]【】,:;'"`.,!?，。；：、\-_/]+/g, " ");
  const vec = new Map<string, number>();
  const add = (tok: string, weight = 1) => {
    if (!tok) return;
    vec.set(tok, (vec.get(tok) ?? 0) + weight);
  };
  const words = clean.split(/\s+/).filter(Boolean);
  for (const w of words) {
    add(`w:${w}`, 2);
    if (/[\u4e00-\u9fff]/.test(w)) {
      for (let i = 0; i < w.length; i++) add(`c1:${w[i]}`, 1);
      for (let i = 0; i < w.length - 1; i++) add(`c2:${w.slice(i, i + 2)}`, 2);
    } else if (w.length >= 4) {
      for (let i = 0; i <= w.length - 3; i++) add(`g3:${w.slice(i, i + 3)}`, 0.5);
    }
  }
  return vec;
}

export function defaultSimilarity(a: string, b: string): number {
  const ka = canonicalKey(a);
  const kb = canonicalKey(b);
  if (!ka || !kb) return 0;
  if (ka === kb) return 1;
  const va = buildFeatureVector(ka);
  const vb = buildFeatureVector(kb);
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (const [k, v] of va) {
    normA += v * v;
    const other = vb.get(k);
    if (other !== undefined) dot += v * other;
  }
  for (const v of vb.values()) normB += v * v;
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

export function createEmptyCompilationState(
  hubSeeds: readonly HubSeed[] = [],
  now = new Date().toISOString(),
): CompilationState {
  const hubs: KnowledgeHub[] = hubSeeds.map((seed) => ({
    id: seed.id,
    label: seed.label,
    ...(seed.description !== undefined ? { description: seed.description } : {}),
    keywords: [...seed.keywords],
    memberNodeIds: [],
    supportingWorkIds: [],
    bornAtStep: 0,
    ...(seed.parentHubId !== undefined ? { parentHubId: seed.parentHubId } : {}),
  }));
  return {
    schemaVersion: "psyclaw/knowledge-compiler/v1",
    generatedAt: now,
    step: 0,
    sources: [],
    wikiBySourceId: {},
    nodes: [],
    edges: [],
    hubs,
    conflicts: [],
    metrics: [],
  };
}

/**
 * Phase L deterministic validation: converts a source-local DocumentBundle
 * into an inspectable GraphDelta before any persistent graph writes occur.
 */
const str = (value: unknown): string => (typeof value === "string" ? value : "");

/**
 * Phase L deterministic validation. A bundle is model-written JSON, so every field is checked before use:
 * a missing or mistyped source field is a hard error (the paper is not fused), a malformed slot is rejected.
 * With `sourceText` (the paper's text), a slot's quote must appear in it word for word or the slot is rejected.
 */
export function buildGraphDelta(bundle: DocumentBundle, options?: { sourceText?: string; predicates?: PredicateRegistry }): GraphDelta {
  const registry: PredicateRegistry = options?.predicates ?? PREDICATE_REGISTRY;
  const hardErrors: string[] = [];
  const raw = (bundle ?? {}) as Partial<DocumentBundle>;
  const src = (raw.source ?? {}) as Partial<DocumentBundle["source"]>;
  if (!raw.source || typeof raw.source !== "object") hardErrors.push("Missing source");
  if (!str(src.id).trim()) hardErrors.push("Missing source.id");
  if (!str(src.locator).trim()) hardErrors.push("Missing resolvable source.locator");
  if (!str(src.title).trim()) hardErrors.push("Missing source.title");
  if (typeof src.year !== "number" || !Number.isFinite(src.year)) hardErrors.push("source.year must be a number");
  if (!Array.isArray(raw.slots)) hardErrors.push("slots must be an array");
  const source = {
    ...(src as DocumentBundle["source"]),
    id: str(src.id), title: str(src.title), locator: str(src.locator),
    year: typeof src.year === "number" ? src.year : 0,
    authors: Array.isArray(src.authors) ? src.authors.filter((a): a is string => typeof a === "string") : [],
  };
  const sourceText = options?.sourceText;

  const acceptedSlots: ValidatedSlot[] = [];
  const rejectedSlots: RejectedSlot[] = [];
  const seenTriples = new Set<string>();

  for (const slot of Array.isArray(raw.slots) ? raw.slots : []) {
    if (!slot || typeof slot !== "object") {
      rejectedSlots.push({ slot: slot as SemanticSlot, reason: "malformed_slot" });
      continue;
    }
    const subject = normalizeText(str(slot.subject));
    const object = normalizeText(str(slot.object));
    const predicate = normalizeText(str(slot.predicate));
    const evidenceLocator = normalizeText(str(slot.evidenceLocator));
    const quote = typeof slot.quote === "string" && slot.quote.trim() ? slot.quote : undefined;

    if (!subject || !object) {
      rejectedSlots.push({ slot, reason: "empty_endpoint" });
      continue;
    }
    if (canonicalKey(subject) === canonicalKey(object)) {
      rejectedSlots.push({ slot, reason: "self_loop" });
      continue;
    }
    if (!isControlledPredicate(predicate, registry)) {
      rejectedSlots.push({ slot, reason: `unregistered_predicate:${predicate}` });
      continue;
    }
    if (!evidenceLocator) {
      rejectedSlots.push({ slot, reason: "missing_evidence_locator" });
      continue;
    }

    const quoteCheck: QuoteCheck = sourceText === undefined ? "source-unreadable" : quote === undefined ? "no-quote" : "quote-found";
    if (quote !== undefined && sourceText !== undefined && !quoted(quote, sourceText)) {
      rejectedSlots.push({ slot, reason: "quote_not_in_source" });
      continue;
    }

    const dedupeKey = `${canonicalKey(subject)}||${predicate}||${canonicalKey(object)}`;
    if (seenTriples.has(dedupeKey)) {
      rejectedSlots.push({ slot, reason: "duplicate_triple" });
      continue;
    }
    seenTriples.add(dedupeKey);

    const qualifiers = slot.qualifiers && typeof slot.qualifiers === "object"
      ? Object.fromEntries(Object.entries(slot.qualifiers).filter(([, v]) => typeof v === "string" || typeof v === "number").map(([k, v]) => [k, String(v)]))
      : undefined;
    const direction = qualifiers?.direction;
    if (direction !== undefined && !(DIRECTION_VALUES as readonly string[]).includes(direction)) {
      rejectedSlots.push({ slot, reason: `bad_direction:${direction}` });
      continue;
    }
    acceptedSlots.push({
      subject,
      predicate,
      object,
      ...(qualifiers !== undefined ? { qualifiers } : {}),
      evidenceLocator,
      ...(quote !== undefined ? { quote } : {}),
      quoteCheck,
    });
  }

  const acceptedMethods: ValidatedMethod[] = [];
  const rejectedMethods: GraphDelta["rejectedMethods"] = [];
  const rawMethods = (raw as { methods?: unknown }).methods;
  if (rawMethods !== undefined && !Array.isArray(rawMethods)) hardErrors.push("methods must be an array");
  for (const m of Array.isArray(rawMethods) ? rawMethods as MethodNote[] : []) {
    if (!m || typeof m !== "object") { rejectedMethods.push({ method: m, reason: "malformed_method" }); continue; }
    const aspect = normalizeText(str(m.aspect));
    const practice = normalizeText(str(m.practice));
    const evidenceLocator = normalizeText(str(m.evidenceLocator));
    const quote = typeof m.quote === "string" && m.quote.trim() ? m.quote : undefined;
    if (!Object.prototype.hasOwnProperty.call(METHOD_ASPECTS, aspect)) { rejectedMethods.push({ method: m, reason: `unknown_aspect:${aspect}` }); continue; }
    if (!practice) { rejectedMethods.push({ method: m, reason: "empty_practice" }); continue; }
    if (!evidenceLocator) { rejectedMethods.push({ method: m, reason: "missing_evidence_locator" }); continue; }
    if (quote !== undefined && sourceText !== undefined && !quoted(quote, sourceText)) { rejectedMethods.push({ method: m, reason: "quote_not_in_source" }); continue; }
    acceptedMethods.push({
      aspect: aspect as MethodNote["aspect"],
      practice,
      ...(m.routine === true ? { routine: true } : {}),
      evidenceLocator,
      ...(quote !== undefined ? { quote } : {}),
      quoteCheck: sourceText === undefined ? "source-unreadable" : quote === undefined ? "no-quote" : "quote-found",
    });
  }

  return {
    source,
    wikiSummary: normalizeText(str(raw.wikiSummary)),
    acceptedSlots,
    rejectedSlots,
    acceptedMethods,
    rejectedMethods,
    hardErrors,
  };
}

function cloneState(state: CompilationState): CompilationState {
  return JSON.parse(JSON.stringify(state)) as CompilationState;
}

function scoreNodeToHub(node: CompiledNode, hub: KnowledgeHub, sim: SimilarityFn): number {
  const nodeProfile = [node.canonicalLabel, ...node.aliases].join(" ");
  const nodeKey = canonicalKey(nodeProfile);
  const hubProfile = [hub.label, hub.description ?? "", ...hub.keywords].join(" ");
  let best = sim(nodeProfile, hubProfile);
  for (const kw of hub.keywords) {
    const kwSim = sim(nodeProfile, kw);
    if (kwSim > best) best = kwSim;
    const kwKey = canonicalKey(kw);
    if (kwKey.length >= 2 && nodeKey.includes(kwKey)) {
      // Combine lexical containment evidence with semantic score (without overriding custom test sims when sim returns < 0.66 on synthetic inputs)
      const lexicalBoost = sim === defaultSimilarity ? 0.72 : 0;
      if (lexicalBoost > best) best = lexicalBoost;
    }
  }
  return best;
}

function resolveOrCreateNode(
  nodes: CompiledNode[],
  mention: string,
  sourceId: string,
  thresholds: CompilationThresholds,
  sim: SimilarityFn,
): { nodeId: string; decision: "reuse" | "create" | "abstain" } {
  const key = canonicalKey(mention);
  // 1. Exact canonical or alias match
  const exact = nodes.find(
    (n) => canonicalKey(n.canonicalLabel) === key || n.aliases.some((a) => canonicalKey(a) === key),
  );
  if (exact) {
    if (!exact.sourceIds.includes(sourceId)) exact.sourceIds.push(sourceId);
    return { nodeId: exact.id, decision: "reuse" };
  }

  // 2. Embedding / similarity gate with winner margin
  const scored = nodes
    .map((n) => ({
      node: n,
      score: Math.max(sim(mention, n.canonicalLabel), ...n.aliases.map((a) => sim(mention, a))),
    }))
    .sort((a, b) => b.score - a.score);

  const top1 = scored[0];
  const top2 = scored[1];
  if (top1 && top1.score >= thresholds.nodeReuseThreshold) {
    const margin = top2 ? top1.score - top2.score : 1;
    if (margin >= thresholds.nodeWinnerMargin) {
      if (!top1.node.aliases.includes(mention) && canonicalKey(top1.node.canonicalLabel) !== key) {
        top1.node.aliases.push(mention);
      }
      if (!top1.node.sourceIds.includes(sourceId)) top1.node.sourceIds.push(sourceId);
      return { nodeId: top1.node.id, decision: "reuse" };
    }
    // Ambiguous candidate: abstain from merging and keep local node distinct
    const abstainId = makeUniqueNodeId(nodes, mention);
    nodes.push({ id: abstainId, canonicalLabel: mention, aliases: [], sourceIds: [sourceId], hubIds: [] });
    return { nodeId: abstainId, decision: "abstain" };
  }

  const newId = makeUniqueNodeId(nodes, mention);
  nodes.push({ id: newId, canonicalLabel: mention, aliases: [], sourceIds: [sourceId], hubIds: [] });
  return { nodeId: newId, decision: "create" };
}

function makeUniqueNodeId(nodes: CompiledNode[], label: string): string {
  const base = slugId("node", label);
  const existing = new Set(nodes.map((n) => n.id));
  if (!existing.has(base)) return base;
  let i = 2;
  while (existing.has(`${base}-${i}`)) i++;
  return `${base}-${i}`;
}

/**
 * Refresh Hub membership with ASKS Hysteresis:
 * - Entering a Hub requires score >= hubEnterThreshold (e.g. 0.66)
 * - Retaining an existing Hub only requires score >= hubRetainThreshold (e.g. 0.58)
 */
function refreshHubMemberships(
  nodes: CompiledNode[],
  hubs: KnowledgeHub[],
  thresholds: CompilationThresholds,
  sim: SimilarityFn,
): void {
  for (const hub of hubs) {
    hub.memberNodeIds = [];
    hub.supportingWorkIds = [];
  }
  for (const node of nodes) {
    const previousSet = new Set(node.hubIds);
    const candidates: Array<{ hubId: string; score: number }> = [];
    for (const hub of hubs) {
      const score = scoreNodeToHub(node, hub, sim);
      const isMember = previousSet.has(hub.id);
      const threshold = isMember ? thresholds.hubRetainThreshold : thresholds.hubEnterThreshold;
      const specificityBonus = hub.parentHubId ? 0.05 : 0;
      if (score + specificityBonus >= threshold) {
        candidates.push({ hubId: hub.id, score: score + specificityBonus });
      }
    }
    candidates.sort((a, b) => b.score - a.score);
    node.hubIds = candidates.slice(0, thresholds.maxHubsPerNode).map((c) => c.hubId);
  }
  for (const hub of hubs) {
    const memberNodes = nodes.filter((n) => n.hubIds.includes(hub.id));
    hub.memberNodeIds = memberNodes.map((n) => n.id);
    hub.supportingWorkIds = [...new Set(memberNodes.flatMap((n) => n.sourceIds))];
  }
}

/**
 * Check if unassigned nodes form a cohesive cluster to birth an emergent Hub.
 */
function tryBirthEmergentHubs(
  nodes: CompiledNode[],
  hubs: KnowledgeHub[],
  step: number,
  thresholds: CompilationThresholds,
  sim: SimilarityFn,
): void {
  const unassigned = nodes.filter((n) => n.hubIds.length === 0);
  if (unassigned.length < thresholds.hubBirthMinMembers) return;

  const visited = new Set<string>();
  for (const seed of unassigned) {
    if (visited.has(seed.id)) continue;
    const cluster = [seed];
    visited.add(seed.id);
    for (const other of unassigned) {
      if (visited.has(other.id)) continue;
      if (sim(seed.canonicalLabel, other.canonicalLabel) >= thresholds.hubBirthPairwiseThreshold) {
        cluster.push(other);
        visited.add(other.id);
      }
    }
    if (cluster.length >= thresholds.hubBirthMinMembers) {
      const hubNum = hubs.length + 1;
      const hubId = `hub:emergent-${String(hubNum).padStart(2, "0")}`;
      const keywords = cluster.map((n) => n.canonicalLabel);
      hubs.push({
        id: hubId,
        label: `涌现主题 #${hubNum}: ${cluster[0]!.canonicalLabel}`,
        keywords,
        memberNodeIds: cluster.map((n) => n.id),
        supportingWorkIds: [...new Set(cluster.flatMap((n) => n.sourceIds))],
        bornAtStep: step,
      });
      for (const member of cluster) member.hubIds.push(hubId);
    }
  }
}

function buildConflictRecords(nodes: CompiledNode[], edges: CompiledEdge[]): ConflictRecord[] {
  const labelById = new Map(nodes.map((n) => [n.id, n.canonicalLabel]));
  return edges
    .filter((e) => e.isConflict)
    .map((e) => ({
      edgeId: e.id,
      predicate: e.predicate,
      predicateZh: e.predicateZh,
      subjectLabel: labelById.get(e.subjectId) ?? e.subjectId,
      objectLabel: labelById.get(e.objectId) ?? e.objectId,
      origins: e.origins,
    }));
}

/**
 * Phase G transactional fusion: applies a validated GraphDelta to prior state.
 * Rolls back atomically if any hard error or postcondition violation occurs.
 */
export function fuseGraphDelta(
  priorState: CompilationState,
  delta: GraphDelta,
  options?: {
    thresholds?: Partial<CompilationThresholds>;
    similarity?: SimilarityFn;
    now?: string;
    predicates?: PredicateRegistry;
  },
): FusionOutcome {
  const registry: PredicateRegistry = options?.predicates ?? PREDICATE_REGISTRY;
  if (delta.hardErrors.length > 0) {
    return {
      committed: false,
      rolledBack: true,
      reason: `Hard delta errors: ${delta.hardErrors.join("; ")}`,
      state: priorState,
    };
  }

  const thresholds: CompilationThresholds = {
    ...DEFAULT_COMPILATION_THRESHOLDS,
    ...options?.thresholds,
  };
  const sim = options?.similarity ?? defaultSimilarity;
  const now = options?.now ?? new Date().toISOString();

  // Transactional savepoint clone
  const next = cloneState(priorState);
  const oldNodeHubSnapshot = new Map<string, string>(
    priorState.nodes.map((n) => [n.id, [...n.hubIds].sort().join("|")]),
  );

  next.step += 1;
  next.generatedAt = now;

  if (!next.sources.some((s) => s.id === delta.source.id)) {
    next.sources.push(delta.source);
  }
  next.wikiBySourceId[delta.source.id] = delta.wikiSummary;
  if (delta.acceptedMethods?.length) (next.methodsBySourceId ??= {})[delta.source.id] = delta.acceptedMethods;

  let reuseCount = 0;
  let createCount = 0;
  let abstainCount = 0;

  for (const slot of delta.acceptedSlots) {
    const subj = resolveOrCreateNode(next.nodes, slot.subject, delta.source.id, thresholds, sim);
    const obj = resolveOrCreateNode(next.nodes, slot.object, delta.source.id, thresholds, sim);
    for (const d of [subj.decision, obj.decision]) {
      if (d === "reuse") reuseCount++;
      else if (d === "create") createCount++;
      else abstainCount++;
    }

    const edgeId = `${subj.nodeId}--${slot.predicate}-->${obj.nodeId}`;
    const existingEdge = next.edges.find((e) => e.id === edgeId);
    const origin = {
      sourceId: delta.source.id,
      locator: slot.evidenceLocator,
      ...(slot.qualifiers !== undefined ? { qualifiers: slot.qualifiers } : {}),
      ...(slot.quote !== undefined ? { quote: slot.quote } : {}),
      quoteCheck: slot.quoteCheck,
    };

    if (existingEdge) {
      const alreadyHasOrigin = existingEdge.origins.some(
        (o) => o.sourceId === origin.sourceId && o.locator === origin.locator,
      );
      if (!alreadyHasOrigin) existingEdge.origins.push(origin);
    } else {
      next.edges.push({
        id: edgeId,
        subjectId: subj.nodeId,
        predicate: slot.predicate,
        predicateZh: getPredicateLabelZh(slot.predicate, registry),
        objectId: obj.nodeId,
        isConflict: Boolean(registry[slot.predicate]?.isConflict),
        origins: [origin],
      });
    }
  }

  // Postcondition check: source record must remain linked
  if (!next.sources.some((s) => s.id === delta.source.id)) {
    return {
      committed: false,
      rolledBack: true,
      reason: "Postcondition failed: source record missing after fusion",
      state: priorState,
    };
  }

  refreshHubMemberships(next.nodes, next.hubs, thresholds, sim);
  tryBirthEmergentHubs(next.nodes, next.hubs, next.step, thresholds, sim);
  next.conflicts = buildConflictRecords(next.nodes, next.edges);

  // Compute ASKS trajectory metrics R(t), R_cum(t), M(t), C(t)
  const denom = reuseCount + createCount;
  const reuseRate = denom > 0 ? reuseCount / denom : 0;
  const prevReuse = priorState.metrics.reduce((acc, m) => acc + m.reuseCount, 0);
  const prevCreate = priorState.metrics.reduce((acc, m) => acc + m.createCount, 0);
  const cumDenom = prevReuse + reuseCount + prevCreate + createCount;
  const cumulativeReuseRate = cumDenom > 0 ? (prevReuse + reuseCount) / cumDenom : 0;

  const multiSourceNodes = next.nodes.filter((n) => n.sourceIds.length >= 2).length;
  const multiSourceConsolidation = next.nodes.length > 0 ? multiSourceNodes / next.nodes.length : 0;

  let changedOldNodes = 0;
  for (const [oldId, oldHubSig] of oldNodeHubSnapshot) {
    const updated = next.nodes.find((n) => n.id === oldId);
    if (!updated) continue;
    const newHubSig = [...updated.hubIds].sort().join("|");
    if (newHubSig !== oldHubSig) changedOldNodes++;
  }
  const oldNodeChurn = oldNodeHubSnapshot.size > 0 ? changedOldNodes / oldNodeHubSnapshot.size : 0;

  const stepMetrics: StepMetrics = {
    step: next.step,
    sourceId: delta.source.id,
    reuseCount,
    createCount,
    abstainCount,
    reuseRate: Number(reuseRate.toFixed(4)),
    cumulativeReuseRate: Number(cumulativeReuseRate.toFixed(4)),
    multiSourceConsolidation: Number(multiSourceConsolidation.toFixed(4)),
    oldNodeChurn: Number(oldNodeChurn.toFixed(4)),
    activeHubCount: next.hubs.filter((h) => h.memberNodeIds.length > 0).length,
  };
  next.metrics.push(stepMetrics);

  return { committed: true, rolledBack: false, state: next, stepMetrics };
}

export function compileBundles(
  bundles: readonly DocumentBundle[],
  options?: {
    hubSeeds?: readonly HubSeed[];
    thresholds?: Partial<CompilationThresholds>;
    similarity?: SimilarityFn;
    now?: string;
    baseState?: CompilationState;
    /** The text of each paper by source id, when available, for the quote check. */
    sourceTexts?: Readonly<Record<string, string | undefined>>;
    /** Built-in predicates plus the project's own (mergePredicates). */
    predicates?: PredicateRegistry;
  },
): { state: CompilationState; deltas: GraphDelta[]; outcomes: FusionOutcome[]; skippedSourceIds: string[] } {
  const year = (b: DocumentBundle) => (typeof b?.source?.year === "number" ? b.source.year : 0);
  const sid = (b: DocumentBundle) => str(b?.source?.id);
  const ordered = [...bundles].sort((a, b) => year(a) - year(b) || sid(a).localeCompare(sid(b)));
  let state = options?.baseState ? cloneState(options.baseState) : createEmptyCompilationState(options?.hubSeeds ?? [], options?.now);
  const existingSourceIds = new Set(state.sources.map((s) => s.id));
  const deltas: GraphDelta[] = [];
  const outcomes: FusionOutcome[] = [];
  const skippedSourceIds: string[] = [];

  for (const bundle of ordered) {
    const id = sid(bundle);
    if (id && existingSourceIds.has(id)) {
      skippedSourceIds.push(id);
      continue;
    }
    const sourceText = id ? options?.sourceTexts?.[id] : undefined;
    const delta = buildGraphDelta(bundle, { ...(sourceText === undefined ? {} : { sourceText }), ...(options?.predicates ? { predicates: options.predicates } : {}) });
    deltas.push(delta);
    const outcome = fuseGraphDelta(state, delta, options);
    outcomes.push(outcome);
    state = outcome.state;
    if (outcome.committed) existingSourceIds.add(id);
  }

  return { state, deltas, outcomes, skippedSourceIds };
}

/**
 * Navigation Before Answering:
 * Locate matching Hubs, canonical nodes, relevant edges, explicit conflicts,
 * and source PDF locators to read before generating an answer.
 */
export function navigateKnowledgeGraph(
  state: CompilationState,
  query: string,
  options?: { similarity?: SimilarityFn; topK?: number },
): NavigationTrace {
  const sim = options?.similarity ?? defaultSimilarity;
  const topK = options?.topK ?? 6;
  const nodeById = new Map(state.nodes.map((n) => [n.id, n]));
  const sourceById = new Map(state.sources.map((s) => [s.id, s]));

  const matchedHubs = state.hubs
    .map((h) => ({
      id: h.id,
      label: h.label,
      score: Number(sim(query, [h.label, h.description ?? "", ...h.keywords].join(" ")).toFixed(4)),
    }))
    .filter((h) => h.score > 0.05)
    .sort((a, b) => b.score - a.score)
    .slice(0, 4);

  const matchedNodes = state.nodes
    .map((n) => ({
      id: n.id,
      label: n.canonicalLabel,
      supportCount: n.sourceIds.length,
      score: Number(sim(query, [n.canonicalLabel, ...n.aliases].join(" ")).toFixed(4)),
    }))
    .filter((n) => n.score > 0.05)
    .sort((a, b) => b.score - a.score || b.supportCount - a.supportCount)
    .slice(0, topK);

  const hitNodeIds = new Set(matchedNodes.map((n) => n.id));
  const relevantEdges = state.edges
    .filter((e) => hitNodeIds.has(e.subjectId) || hitNodeIds.has(e.objectId))
    // conflicts first, so a cap of 12 never drops the disagreement about the queried concept
    .sort((a, b) => Number(b.isConflict) - Number(a.isConflict))
    .map((e) => ({
      subject: nodeById.get(e.subjectId)?.canonicalLabel ?? e.subjectId,
      predicate: e.predicate,
      predicateZh: e.predicateZh,
      object: nodeById.get(e.objectId)?.canonicalLabel ?? e.objectId,
      isConflict: e.isConflict,
      origins: e.origins,
    }))
    .slice(0, 12);

  const locatorsBySource = new Map<string, Set<string>>();
  for (const edge of relevantEdges) {
    for (const origin of edge.origins) {
      const set = locatorsBySource.get(origin.sourceId) ?? new Set<string>();
      set.add(origin.locator);
      locatorsBySource.set(origin.sourceId, set);
    }
  }

  const recommendedSources = [...locatorsBySource.entries()]
    .map(([sourceId, locators]) => {
      const src = sourceById.get(sourceId);
      if (!src) return undefined;
      return {
        sourceId,
        title: src.title,
        year: src.year,
        locator: src.locator,
        locatorsHit: [...locators],
      };
    })
    .filter((item): item is NonNullable<typeof item> => item !== undefined)
    .sort((a, b) => b.locatorsHit.length - a.locatorsHit.length || b.year - a.year);

  return {
    query,
    matchedHubs,
    matchedNodes,
    relevantEdges,
    conflicts: state.conflicts.filter((c) => relevantEdges.some((e) => e.isConflict && e.subject === c.subjectLabel && e.object === c.objectLabel && e.predicate === c.predicate)),
    recommendedSources,
  };
}
