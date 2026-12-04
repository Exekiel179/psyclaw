/**
 * ASKS-inspired Scientific Knowledge Compilation contracts for PsyClaw.
 * Separates source records, Phase-L local bundles, validated GraphDeltas,
 * and Phase-G persistent graph state with bilingual predicate labels.
 */

/** Built-in predicates; a project may add its own (`psyclaw-knowledge/predicates.json`, never replacing these). */
export type BuiltInPredicate =
  | "underpins"
  | "signals"
  | "predicts"
  | "mediates"
  | "moderates"
  | "extends_with"
  | "supports"
  | "challenges"
  | "rebuts_methodologically"
  | "critiques_theory"
  | "antecedes"
  | "uses_method"
  | "uses_statistical_practice"
  | "measures"
  | "controls_for"
  | "limited_by";

/** A predicate code: built-in or added by the project. Edges keep their own label and conflict flag. */
export type ControlledPredicate = BuiltInPredicate | (string & {});

export type PredicateCategory = "mechanism" | "empirical" | "theoretical" | "methodological";
export const PREDICATE_CATEGORIES: readonly PredicateCategory[] = ["mechanism", "empirical", "theoretical", "methodological"];

export interface PredicateSpec {
  readonly code: ControlledPredicate;
  readonly labelZh: string;
  readonly category: PredicateCategory;
  readonly isConflict?: boolean;
  /** Set on predicates the project added. */
  readonly custom?: boolean;
}

export type PredicateRegistry = Readonly<Record<string, PredicateSpec>>;

export const PREDICATE_REGISTRY: Readonly<Record<BuiltInPredicate, PredicateSpec>> = {
  underpins: { code: "underpins", labelZh: "支撑 / 构成心理基础", category: "mechanism" },
  signals: { code: "signals", labelZh: "传递……信号", category: "mechanism" },
  predicts: { code: "predicts", labelZh: "预测（方向见 direction）", category: "empirical" },
  mediates: { code: "mediates", labelZh: "中介于", category: "mechanism" },
  moderates: { code: "moderates", labelZh: "调节", category: "mechanism" },
  extends_with: { code: "extends_with", labelZh: "扩展出新路径", category: "theoretical" },
  supports: { code: "supports", labelZh: "支持 / 重复验证", category: "theoretical" },
  challenges: { code: "challenges", labelZh: "挑战 / 质疑", category: "theoretical", isConflict: true },
  rebuts_methodologically: { code: "rebuts_methodologically", labelZh: "从方法学上反驳", category: "theoretical", isConflict: true },
  critiques_theory: { code: "critiques_theory", labelZh: "指出理论缺点", category: "theoretical", isConflict: true },
  antecedes: { code: "antecedes", labelZh: "前因 / 发育源头指向", category: "mechanism" },
  uses_method: { code: "uses_method", labelZh: "采用方法", category: "methodological" },
  uses_statistical_practice: { code: "uses_statistical_practice", labelZh: "采用通用统计做法", category: "methodological" },
  measures: { code: "measures", labelZh: "测量工具为", category: "methodological" },
  controls_for: { code: "controls_for", labelZh: "控制了（协变量）", category: "methodological" },
  limited_by: { code: "limited_by", labelZh: "局限在于", category: "methodological" },
};

/** Values of the `direction` qualifier on `predicts` (and on any effect a slot reports). */
export const DIRECTION_VALUES = ["positive", "negative", "null", "mixed"] as const;

export function isControlledPredicate(value: string, registry: PredicateRegistry = PREDICATE_REGISTRY): value is ControlledPredicate {
  return Object.prototype.hasOwnProperty.call(registry, value);
}

export function getPredicateLabelZh(predicate: ControlledPredicate, registry: PredicateRegistry = PREDICATE_REGISTRY): string {
  return registry[predicate]?.labelZh ?? predicate;
}

/**
 * Merge project-added predicates into the built-in set. Additions only: a code that is already built in, not
 * snake_case, without a Chinese label or with an unknown category is reported and left out (structure checks only).
 */
export function mergePredicates(extra: unknown): { registry: PredicateRegistry; added: string[]; errors: string[] } {
  const registry: Record<string, PredicateSpec> = { ...PREDICATE_REGISTRY };
  const added: string[] = [];
  const errors: string[] = [];
  const list = Array.isArray(extra) ? extra : Array.isArray((extra as { predicates?: unknown })?.predicates) ? (extra as { predicates: unknown[] }).predicates : [];
  list.forEach((raw, i) => {
    const p = (raw ?? {}) as Record<string, unknown>;
    const code = typeof p.code === "string" ? p.code.trim() : "";
    const where = code || `#${i + 1}`;
    if (!/^[a-z][a-z0-9_]{1,40}$/.test(code)) { errors.push(`${where}: code must be snake_case (a-z, 0-9, _)`); return; }
    if (Object.prototype.hasOwnProperty.call(registry, code)) { errors.push(`${code}: already defined; built-in predicates cannot be replaced`); return; }
    const labelZh = typeof p.labelZh === "string" ? p.labelZh.trim() : "";
    if (!labelZh) { errors.push(`${code}: labelZh is required`); return; }
    const category = p.category as PredicateCategory;
    if (!PREDICATE_CATEGORIES.includes(category)) { errors.push(`${code}: category must be one of ${PREDICATE_CATEGORIES.join(", ")}`); return; }
    registry[code] = { code, labelZh, category, ...(p.isConflict === true ? { isConflict: true } : {}), custom: true };
    added.push(code);
  });
  return { registry, added, errors };
}

export interface SourceRecord {
  id: string;
  title: string;
  year: number;
  authors: string[];
  venue?: string;
  locator: string;
  sha256?: string;
  /** Optional plain-text copy of the paper (relative to the project), used to check quotes word for word. */
  textPath?: string;
}

/**
 * Whether a slot's quote was found word for word in the paper's text (checked by code, no judgment):
 * quote-found; no-quote (the slot gave none); source-unreadable (no text of the paper was available).
 * A quote that is not in a readable text is rejected, not stored.
 */
export type QuoteCheck = "quote-found" | "no-quote" | "source-unreadable";

export interface SemanticSlot {
  subject: string;
  predicate: string;
  object: string;
  qualifiers?: Record<string, string>;
  evidenceLocator: string;
  quote?: string;
}

/**
 * Per-paper record of how the study was done (user, 12-04), kept next to the graph: every analytic step the paper
 * reports, including the ones it treats as obvious (reverse-scoring, listwise deletion, centring, two-tailed α = .05).
 */
export const METHOD_ASPECTS = {
  design: "研究设计",
  sample: "样本与入选",
  measure: "测量工具",
  scoring: "计分与合成",
  data_cleaning: "数据清理与排除",
  missing_data: "缺失值处理",
  assumption_check: "前提检验",
  model: "模型设定",
  inference: "推断与检验",
  effect_size: "效应量与区间",
  multiple_comparison: "多重比较校正",
  robustness: "稳健性与补充分析",
  software: "软件与包",
  reporting: "报告做法",
  other: "其他",
} as const;
export type MethodAspect = keyof typeof METHOD_ASPECTS;

export interface MethodNote {
  aspect: MethodAspect;
  /** What the paper did, concretely (e.g. "items 3 and 7 reverse-scored, mean of 10 items"). */
  practice: string;
  /** True when the paper does it without giving a reason, as if it were the obvious default. */
  routine?: boolean;
  evidenceLocator: string;
  quote?: string;
}

export interface ValidatedMethod extends MethodNote {
  quoteCheck: QuoteCheck;
}

export interface DocumentBundle {
  source: SourceRecord;
  wikiSummary: string;
  keywords?: string[];
  slots: SemanticSlot[];
  /** How the study was done; optional so older bundles still compile. */
  methods?: MethodNote[];
}

export interface RejectedSlot {
  slot: SemanticSlot;
  reason: string;
}

export interface ValidatedSlot {
  subject: string;
  predicate: ControlledPredicate;
  object: string;
  qualifiers?: Record<string, string>;
  evidenceLocator: string;
  quote?: string;
  quoteCheck: QuoteCheck;
}

export interface GraphDelta {
  source: SourceRecord;
  wikiSummary: string;
  acceptedSlots: ValidatedSlot[];
  rejectedSlots: RejectedSlot[];
  acceptedMethods: ValidatedMethod[];
  rejectedMethods: Array<{ method: MethodNote; reason: string }>;
  hardErrors: string[];
}

export interface EdgeOriginRecord {
  sourceId: string;
  locator: string;
  qualifiers?: Record<string, string>;
  quote?: string;
  /** Absent in graphs written before the check existed: read as not checked. */
  quoteCheck?: QuoteCheck;
}

export interface CompiledNode {
  id: string;
  canonicalLabel: string;
  aliases: string[];
  sourceIds: string[];
  hubIds: string[];
}

export interface CompiledEdge {
  id: string;
  subjectId: string;
  predicate: ControlledPredicate;
  predicateZh: string;
  objectId: string;
  isConflict: boolean;
  origins: EdgeOriginRecord[];
}

export interface KnowledgeHub {
  id: string;
  label: string;
  description?: string;
  keywords: string[];
  memberNodeIds: string[];
  supportingWorkIds: string[];
  bornAtStep: number;
  parentHubId?: string;
}

export interface StepMetrics {
  step: number;
  sourceId: string;
  reuseCount: number;
  createCount: number;
  abstainCount: number;
  /** R(t): reuse fraction for this step */
  reuseRate: number;
  /** R_cum(t): cumulative reuse fraction through this step */
  cumulativeReuseRate: number;
  /** M(t): fraction of canonical nodes supported by >= 2 works */
  multiSourceConsolidation: number;
  /** C(t): fraction of previously existing nodes whose Hub set changed */
  oldNodeChurn: number;
  activeHubCount: number;
}

export interface ConflictRecord {
  edgeId: string;
  predicate: ControlledPredicate;
  predicateZh: string;
  subjectLabel: string;
  objectLabel: string;
  origins: EdgeOriginRecord[];
}

export interface CompilationState {
  schemaVersion: "psyclaw/knowledge-compiler/v1";
  generatedAt: string;
  step: number;
  sources: SourceRecord[];
  wikiBySourceId: Record<string, string>;
  /** Methods record per paper; absent in graphs written before it existed. */
  methodsBySourceId?: Record<string, ValidatedMethod[]>;
  nodes: CompiledNode[];
  edges: CompiledEdge[];
  hubs: KnowledgeHub[];
  conflicts: ConflictRecord[];
  metrics: StepMetrics[];
}

export interface CompilationThresholds {
  /** Minimum similarity to reuse an existing canonical node */
  nodeReuseThreshold: number;
  /** Minimum margin between top-1 and top-2 node candidates to avoid ambiguity */
  nodeWinnerMargin: number;
  /** Hysteresis: higher threshold required to ENTER a Hub */
  hubEnterThreshold: number;
  /** Hysteresis: lower threshold required to RETAIN membership in an existing Hub */
  hubRetainThreshold: number;
  /** Maximum Hubs a single node may belong to */
  maxHubsPerNode: number;
  /** Minimum unassigned nodes required to birth a new emergent Hub */
  hubBirthMinMembers: number;
  /** Pairwise similarity floor for emergent Hub birth */
  hubBirthPairwiseThreshold: number;
}

export const DEFAULT_COMPILATION_THRESHOLDS: Readonly<CompilationThresholds> = {
  nodeReuseThreshold: 0.86,
  nodeWinnerMargin: 0.04,
  hubEnterThreshold: 0.66,
  hubRetainThreshold: 0.58,
  maxHubsPerNode: 3,
  hubBirthMinMembers: 3,
  hubBirthPairwiseThreshold: 0.45,
};

export interface HubSeed {
  id: string;
  label: string;
  description?: string;
  keywords: string[];
  parentHubId?: string;
}

export type SimilarityFn = (a: string, b: string) => number;

export interface FusionOutcome {
  committed: boolean;
  rolledBack: boolean;
  reason?: string;
  state: CompilationState;
  stepMetrics?: StepMetrics;
}

export interface NavigationTrace {
  query: string;
  matchedHubs: Array<{ id: string; label: string; score: number }>;
  matchedNodes: Array<{ id: string; label: string; supportCount: number; score: number }>;
  relevantEdges: Array<{
    subject: string;
    predicate: ControlledPredicate;
    predicateZh: string;
    object: string;
    isConflict: boolean;
    origins: EdgeOriginRecord[];
  }>;
  conflicts: ConflictRecord[];
  recommendedSources: Array<{
    sourceId: string;
    title: string;
    year: number;
    locator: string;
    locatorsHit: string[];
  }>;
}
