/**
 * ASKS-inspired Scientific Knowledge Compilation contracts for PsyClaw.
 * Separates source records, Phase-L local bundles, validated GraphDeltas,
 * and Phase-G persistent graph state with bilingual predicate labels.
 */

export type ControlledPredicate =
  | "underpins"
  | "signals"
  | "predicts"
  | "mediates"
  | "moderates"
  | "increases_preference_for"
  | "sacrifices_for_rank"
  | "extends_with"
  | "supports"
  | "challenges"
  | "rebuts_methodologically"
  | "critiques_theory"
  | "antecedes"
  | "uses_method"
  | "uses_statistical_practice"
  | "measures"
  | "limited_by";

export interface PredicateSpec {
  readonly code: ControlledPredicate;
  readonly labelZh: string;
  readonly category: "mechanism" | "empirical" | "theoretical" | "methodological";
  readonly isConflict?: boolean;
}

export const PREDICATE_REGISTRY: Readonly<Record<ControlledPredicate, PredicateSpec>> = {
  underpins: { code: "underpins", labelZh: "支撑 / 构成心理基础", category: "mechanism" },
  signals: { code: "signals", labelZh: "传递……信号", category: "mechanism" },
  predicts: { code: "predicts", labelZh: "正向/负向预测", category: "empirical" },
  mediates: { code: "mediates", labelZh: "中介于", category: "mechanism" },
  moderates: { code: "moderates", labelZh: "调节", category: "mechanism" },
  increases_preference_for: { code: "increases_preference_for", labelZh: "提高对……的偏好", category: "empirical" },
  sacrifices_for_rank: { code: "sacrifices_for_rank", labelZh: "为保住地位而牺牲", category: "empirical" },
  extends_with: { code: "extends_with", labelZh: "扩展出新路径", category: "theoretical" },
  supports: { code: "supports", labelZh: "支持 / 重复验证", category: "theoretical" },
  challenges: { code: "challenges", labelZh: "挑战 / 质疑", category: "theoretical", isConflict: true },
  rebuts_methodologically: { code: "rebuts_methodologically", labelZh: "从方法学上反驳", category: "theoretical", isConflict: true },
  critiques_theory: { code: "critiques_theory", labelZh: "指出理论缺点", category: "theoretical", isConflict: true },
  antecedes: { code: "antecedes", labelZh: "前因 / 发育源头指向", category: "mechanism" },
  uses_method: { code: "uses_method", labelZh: "采用方法", category: "methodological" },
  uses_statistical_practice: { code: "uses_statistical_practice", labelZh: "采用通用统计做法", category: "methodological" },
  measures: { code: "measures", labelZh: "测量工具为", category: "methodological" },
  limited_by: { code: "limited_by", labelZh: "局限在于", category: "methodological" },
};

export function isControlledPredicate(value: string): value is ControlledPredicate {
  return Object.prototype.hasOwnProperty.call(PREDICATE_REGISTRY, value);
}

export function getPredicateLabelZh(predicate: ControlledPredicate): string {
  return PREDICATE_REGISTRY[predicate].labelZh;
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

export interface DocumentBundle {
  source: SourceRecord;
  wikiSummary: string;
  keywords?: string[];
  slots: SemanticSlot[];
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
