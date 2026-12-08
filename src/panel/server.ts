import { createServer, type Server } from "node:http";
import { randomUUID } from "node:crypto";
import { homedir } from "node:os";
import { lstat, mkdir, readFile, readdir, realpath, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { getAgentDir } from "@earendil-works/pi-coding-agent";
import { activePalette } from "../branding.js";
import { injectPanelPalette } from "../psyclaw-theme.js";
import { listRuns, projectRunSnapshot } from "./projection.js";
import { readSessionUsage } from "./usage.js";
import { buildClaimLiteratureMap } from "./literature-map.js";
import { navigateKnowledgeGraph, type CompilationState } from "../knowledge-map/index.js";
import { panelHub, type PanelHub, type WakeOptionsAnswer } from "./hub.js";
import { discoverAgents } from "../agents/discover.js";
import { KNOWN_AGENTS } from "../agents/catalog.js";
import { recommendedAgentsForPanel } from "../agents/recommended-personas.js";
import { planAgentInstall } from "../install/installer.js";
import { deepSeekProviderSpec, PiModelGateway, type ModelDescriptor } from "../adapters/pi/model.js";
import { PROVIDER_PRESETS, saveProviderConfig } from "../setup.js";
import { resolveProviderBaseUrl } from "../core/provider-endpoint.js";
import { assertSafeProjectPath, projectPaths } from "../project/paths.js";
import { readManuscript } from "../project/manuscript.js";
import { appendJsonlIfMissing, atomicWriteFile, readJsonl } from "../project/jsonl.js";
import { appendClaim, appendClaimEvidenceLink, appendEvidence, loadLedger, type LedgerSnapshot } from "../research/ledger.js";
import { publishManuscript } from "../workflows/publish.js";
import type { Claim, ClaimKind, ClaimStatus, Evidence } from "../core/contracts.js";
import { sha256File, sha256Text } from "../core/hash.js";
import { docxToMarkdown } from "../core/docx.js";
import { verifyDoi, lookupOaPdfUrl } from "../core/doi.js";
import { checkCitations, listReferences, referenceFromVerification, upsertReference } from "../core/references.js";
import { listCitationUses, recordCitationUse } from "../core/citations.js";
import { readPublishedVersions } from "../workflows/publish.js";
// Backward-compatible re-export: existing tests import verifyDoi from the panel server.
export { verifyDoi } from "../core/doi.js";
import { PSYCLAW_IDENTITY_PROMPT, PSYCLAW_VERSION } from "../branding.js";
import { exportReproBundle } from "../project/repro-bundle.js";
import { sessionHelpDocument } from "../session/help.js";
import {
  normalizeRecommendedSkillId,
  readMergedRecommendationState,
  readRecommendationState as readCanonicalRecommendationState,
  recommendedSkillTarget,
  saveRecommendationState,
  validateModelInstalledRecommendedSkill,
  type RecommendedSkillScope,
} from "../skills/recommended.js";
import { buildRecommendedSkillInstallTask } from "../skills/install-guidance.js";
import {
  localSkillOn,
  readUserSkillState,
  scanLocalSkills,
  setLocalSkillEnabled,
  userSkillId,
} from "../skills/user-skills.js";
import { readMcpServers } from "../integrations/mcp-config.js";
import { defaultVerifyChecklist, loadVerifyChecklist, markVerifyItem, skipUnverifiedItems, type CrosscheckKind, type VerifyStatus } from "../verify/checklist.js";
import { readActiveAnalysisPlan } from "../analysis/plan.js";
import { readDecisions } from "../research/decisions.js";
import { areaOf, brainRoots, loadBrain } from "../brain/brain.js";
import { listLearnedRules, removeLearnedRule, userBrainRoot, type LearnScope } from "../brain/learn.js";
import { readCandidates } from "../brain/preferences.js";
import { JsonlMemoryStore } from "../memory/store.js";
import { browserConfigForPreference, injectBrowserObservabilityConfig } from "../observability/config.js";
import { readTelemetryPreference, telemetryPreferenceOptions, writeTelemetryPreference } from "../observability/preference.js";

interface RecommendationState { schemaVersion: "psyclaw/recommendation-state/v1"; skills: string[]; mcp: string[]; skillScopes?: Record<string, RecommendedSkillScope>; }

async function readRecommendationState(root: string): Promise<RecommendationState> {
  try {
    const value = JSON.parse(await readFile(join(root, ".psyclaw", "recommendations.json"), "utf8")) as Partial<RecommendationState>;
    const skillScopes = value.skillScopes && typeof value.skillScopes === "object"
      ? Object.fromEntries(Object.entries(value.skillScopes).filter((entry): entry is [string, RecommendedSkillScope] => entry[1] === "project" || entry[1] === "user"))
      : undefined;
    return { schemaVersion: "psyclaw/recommendation-state/v1", skills: Array.isArray(value.skills) ? value.skills.filter((id): id is string => typeof id === "string") : [], mcp: Array.isArray(value.mcp) ? value.mcp.filter((id): id is string => typeof id === "string") : [], ...(skillScopes === undefined ? {} : { skillScopes }) };
  } catch { return { schemaVersion: "psyclaw/recommendation-state/v1", skills: [], mcp: [] }; }
}

async function writeRecommendationState(root: string, state: RecommendationState): Promise<void> {
  await atomicWriteFile(await assertSafeProjectPath(root, ".psyclaw/recommendations.json"), `${JSON.stringify({ ...state, skills: [...new Set(state.skills)].sort(), mcp: [...new Set(state.mcp)].sort() }, null, 2)}\n`);
}

type PanelCapabilityStatus = {
  id: string;
  name: string;
  enabled: boolean;
  installed: boolean;
  scope?: RecommendedSkillScope;
};

/** Resolve Skill installed/enabled the same way the TUI /skill manager does. */
async function panelRecommendedSkillStatuses(root: string): Promise<PanelCapabilityStatus[]> {
  const state = await readMergedRecommendationState(root);
  const catalog = await recommendedSkills() as { items?: Array<Record<string, unknown>> };
  return Promise.all((catalog.items ?? []).map(async (item) => {
    const id = normalizeRecommendedSkillId(String(item.id ?? ""));
    const name = typeof item.name === "string" ? item.name : id;
    const scope = state.skillScopes?.[id] ?? "project";
    const desired = state.skills.includes(id);
    try {
      await validateModelInstalledRecommendedSkill(root, id, scope);
      return { id, name, installed: true, enabled: desired, scope };
    } catch {
      let onDisk = false;
      try {
        const target = recommendedSkillTarget(root, id, scope);
        const stat = await lstat(target);
        onDisk = stat.isDirectory();
      } catch { /* missing */ }
      if (!onDisk && scope === "project") {
        try {
          const userTarget = recommendedSkillTarget(root, id, "user");
          const stat = await lstat(userTarget);
          if (stat.isDirectory()) {
            return { id, name, installed: true, enabled: desired, scope: "user" };
          }
        } catch { /* missing */ }
      }
      return { id, name, installed: onDisk, enabled: onDisk && desired, scope };
    }
  }));
}

/** Resolve MCP installed/enabled from config files + recommendation desire. */
async function panelRecommendedMcpStatuses(root: string): Promise<PanelCapabilityStatus[]> {
  const state = await readMergedRecommendationState(root);
  const catalog = await recommendedMcps() as { items?: Array<Record<string, unknown>> };
  const configured = await readMcpServers(root, getAgentDir());
  const byId = new Map<string, { enabled: boolean }>();
  for (const entry of configured) {
    const previous = byId.get(entry.id);
    if (!previous || entry.enabled) byId.set(entry.id, { enabled: entry.enabled });
  }
  return (catalog.items ?? []).map((item) => {
    const id = String(item.id ?? "");
    const name = typeof item.name === "string" ? item.name : id;
    const installed = byId.has(id);
    const desired = state.mcp.includes(id);
    // Match TUI recommended rows: installed = config present; enabled = desire.
    return { id, name, installed, enabled: installed && desired };
  });
}

/** Bundled capabilities, listed separately from the downloadable ecosystem. */
const CORE_SKILLS = [
  { id: "academic-grill", name: "学术追问" },
  { id: "research-intake", name: "研究入口" },
  { id: "evidence-capture", name: "证据登记" },
  { id: "citation-audit", name: "引用审计" },
  { id: "analysis-plan", name: "分析方案" },
  {
    id: "psyclaw-ars",
    name: "PsyClaw ARS",
    description: "研究、写作、审稿与修订流程；随包内置，研究模式下按写作或审稿请求自动启用。",
    locked: true,
  },
] as const;

interface DisabledCapabilities { coreSkills: string[] }

async function readDisabledCapabilities(root: string): Promise<DisabledCapabilities> {
  try {
    const value = JSON.parse(await readFile(join(root, ".psyclaw", "disabled-capabilities.json"), "utf8")) as Partial<DisabledCapabilities>;
    return { coreSkills: Array.isArray(value.coreSkills) ? value.coreSkills.filter((id): id is string => typeof id === "string") : [] };
  } catch { return { coreSkills: [] }; }
}

async function writeDisabledCapabilities(root: string, state: DisabledCapabilities): Promise<void> {
  await atomicWriteFile(await assertSafeProjectPath(root, ".psyclaw/disabled-capabilities.json"), `${JSON.stringify({ ...state, coreSkills: [...new Set(state.coreSkills)].sort() }, null, 2)}\n`);
}

/** Persist a manuscript to a real project file under notes/ or outputs/ with a receipt. */
async function writeManuscript(root: string, relative: string, content: string): Promise<{ path: string; bytes: number; receiptPath: string }> {
  const rel = relative.replaceAll("\\", "/");
  if (rel.split("/").some((part) => part === ".." || part === "")) throw new Error("a relative manuscript path is required");
  if (!/\.(md|markdown|doc|docx|txt)$/i.test(rel)) throw new Error("manuscript must be .md/.markdown/.doc/.docx/.txt");
  if (!rel.startsWith("notes/") && !rel.startsWith("outputs/")) throw new Error("manuscript must be under notes/ or outputs/");
  const target = await assertSafeProjectPath(root, rel);
  const stat = await lstat(target).catch(() => undefined);
  if (stat !== undefined && (stat.isSymbolicLink() || !stat.isFile())) throw new Error("manuscript must be a regular file");
  await atomicWriteFile(target, content.endsWith("\n") ? content : `${content}\n`);
  const runId = `panel_${randomUUID().replaceAll("-", "")}`;
  const receipt = {
    schemaVersion: "psyclaw/tool-receipt/v1",
    runId,
    taskId: "panel.manuscript.save",
    tool: "panel.manuscript.save",
    effect: "write",
    approval: "approved",
    idempotencyKey: `panel:manuscript:${sha256Text(`${rel}\u0000${content}`).slice(0, 24)}`,
    ok: true,
    startedAt: new Date().toISOString(),
    finishedAt: new Date().toISOString(),
  };
  const receiptPath = await assertSafeProjectPath(root, `.psyclaw/manifests/${runId}.receipt.json`);
  await atomicWriteFile(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`);
  return { path: rel, bytes: Buffer.byteLength(content, "utf8"), receiptPath };
}

const CLAIM_KINDS = new Set<ClaimKind>(["existence", "definition", "method", "result", "interpretation"]);
const CLAIM_STATUSES = new Set<ClaimStatus>(["supported", "uncertain", "unsupported"]);

/** Append a claim to the real `.psyclaw/claims.jsonl` ledger (append-only). */
async function appendLedgerClaim(root: string, body: Record<string, unknown>): Promise<Claim> {
  const text = String(body.text ?? "").trim();
  const kind = String(body.kind ?? "result") as ClaimKind;
  const status = String(body.status ?? "uncertain") as ClaimStatus;
  const uncertainty = body.uncertainty === undefined ? undefined : String(body.uncertainty).trim();
  if (!text) throw new Error("claim text is required");
  if (!CLAIM_KINDS.has(kind)) throw new Error(`unsupported claim kind: ${kind}`);
  if (!CLAIM_STATUSES.has(status)) throw new Error(`unsupported claim status: ${status}`);
  const claim: Claim = {
    id: `claim_${sha256Text(text).slice(0, 16)}`,
    text,
    kind,
    evidenceIds: [],
    status,
    ...(uncertainty === undefined || uncertainty === "" ? {} : { uncertainty }),
  };
  await appendClaim(root, claim);
  return claim;
}

/** Append evidence to the real `.psyclaw/evidence.jsonl` and link it to a claim. */
async function appendLedgerEvidence(root: string, body: Record<string, unknown>): Promise<{ evidence: Evidence; link: { claimId: string; evidenceId: string; relation: "supports" } }> {
  const claimId = String(body.claimId ?? "").trim();
  const title = String(body.title ?? "").trim();
  const doi = String(body.doi ?? "").trim();
  const quote = String(body.quote ?? "").trim();
  if (!claimId) throw new Error("claimId is required to attach evidence");
  if (!title && !doi && !quote) throw new Error("at least one of title / doi / quote is required");
  const locator = doi || title || quote.slice(0, 80);
  const id = `evidence_${sha256Text(`${locator}\u0000${quote}`).slice(0, 16)}`;
  const evidence: Evidence = {
    id,
    source: { kind: doi ? "doi" : "url", locator, ...(title === "" ? {} : { title }) },
    level: "snippet",
    ...(quote === "" ? {} : { quote }),
    retrievedAt: new Date().toISOString(),
    // The panel records provenance, never independent verification: the
    // accessStatus stays "partial" until a separate audit approves it.
    accessStatus: "partial",
    locators: doi ? [{ kind: "doi", value: doi }] : [],
  };
  await appendEvidence(root, evidence);
  await appendClaimEvidenceLink(root, { claimId, evidenceId: evidence.id, relation: "supports", rationale: "panel evidence auditor binding" });
  return { evidence, link: { claimId, evidenceId: evidence.id, relation: "supports" } };
}

/**
 * Standardized document locations (see docs/文档规范.md):
 *   paper/  → manuscripts (.md editable source, .docx/.pdf exports)
 *   docs/   → supplementary documentation
 *   data/   → raw + clean datasets
 *   outputs/→ workflow artifacts / reports
 * Any root-level document (questionnaire exports etc.) is listed as well.
 */
const DOCUMENT_EXTENSIONS = new Set(["md", "markdown", "docx", "doc", "pdf", "xlsx", "xls", "csv", "txt"]);
const DOCUMENT_SKIP_DIRS = [".psyclaw", ".git", "node_modules", "analysis/scripts", "analysis/results", "analysis/configs", "logs", "paper/archive", "literature/pdfs"];

export interface ProjectDocument {
  path: string;
  format: string;
  kind: "manuscript" | "reference" | "data" | "report" | "document";
  bytes: number;
  sha256: string;
  imported: boolean;
  isManuscript: boolean;
}

/** Classify a document by its location and extension (shared by scan + import). */
function classifyDocumentKind(relative: string, extension: string): ProjectDocument["kind"] {
  return relative.startsWith("paper/") || relative.startsWith("docs/")
    ? (extension === "md" || extension === "markdown" || extension === "docx" || extension === "doc" ? "manuscript" : "reference")
    : relative.startsWith("data/")
      ? "data"
      : relative.startsWith("outputs/")
        ? "report"
        : "document";
}

async function scanDocuments(root: string): Promise<Array<Omit<ProjectDocument, "sha256" | "imported" | "isManuscript">>> {
  const found: Array<{ path: string; format: string; kind: ProjectDocument["kind"]; bytes: number }> = [];
  const walk = async (directory: string, prefix: string, depth: number): Promise<void> => {
    if (depth > 4) return;
    let entries: import("node:fs").Dirent[] = [];
    try { entries = await readdir(directory, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
      const normalized = relative.replaceAll("\\", "/");
      if (DOCUMENT_SKIP_DIRS.some((blocked) => normalized === blocked || normalized.startsWith(`${blocked}/`))) continue;
      if (/credential|secret|\.env|session-[^/]*\.html/i.test(entry.name)) continue;
      const absolute = join(directory, entry.name);
      if (entry.isDirectory()) {
        await walk(absolute, normalized, depth + 1);
        continue;
      }
      const extension = entry.name.split(".").pop()?.toLowerCase() ?? "";
      if (!DOCUMENT_EXTENSIONS.has(extension)) continue;
      const stat = await lstat(absolute).catch(() => undefined);
      if (!stat?.isFile()) continue;
      found.push({ path: normalized, format: extension, kind: classifyDocumentKind(normalized, extension), bytes: stat.size });
    }
  };
  await walk(root, "", 0);
  return found.sort((left, right) => left.path.localeCompare(right.path));
}

interface ImportRecord {
  schemaVersion: "psyclaw/import/v1";
  path: string;
  format: string;
  kind: string;
  bytes: number;
  sha256: string;
  converted: boolean;
  markdownLength: number;
  evidenceId: string;
  importedAt: string;
}

async function importsPath(root: string): Promise<string> {
  return assertSafeProjectPath(root, ".psyclaw/imports.jsonl");
}

/** Import a document: convert docx→md, register evidence, dedupe by sha256. */
async function importDocument(root: string, relative: string): Promise<{ record: ImportRecord; markdown: string | null }> {
  const rel = relative.replaceAll("\\", "/");
  if (rel.split("/").some((part) => part === ".." || part === "")) throw new Error("a relative document path is required");
  const target = await assertSafeProjectPath(root, rel);
  const stat = await lstat(target);
  if (stat.isSymbolicLink() || !stat.isFile()) throw new Error("document must be a regular file");
  const extension = rel.split(".").pop()?.toLowerCase() ?? "";
  if (!DOCUMENT_EXTENSIONS.has(extension)) throw new Error(`unsupported document format: ${extension}`);
  const bytes = stat.size;
  const sha256 = await sha256File(target);
  const existing = (await readJsonl<ImportRecord>(await importsPath(root))).find((record) => record.sha256 === sha256);
  if (existing) return { record: existing, markdown: null };

  let markdown: string | null = null;
  if (extension === "md" || extension === "markdown") {
    markdown = await readFile(target, "utf8");
  } else if (extension === "docx") {
    markdown = await docxToMarkdown(target);
  }

  const kind = classifyDocumentKind(rel, extension);
  const evidenceId = `evidence_${sha256.slice(0, 16)}`;
  const evidence = {
    id: evidenceId,
    source: { kind: "file" as const, locator: target, title: rel.split("/").pop() ?? rel },
    level: kind === "data" ? "user" as const : markdown !== null ? "fulltext" as const : "metadata" as const,
    retrievedAt: new Date().toISOString(),
    sha256,
    accessStatus: "partial" as const,
    locators: [{ kind: "file" as const, value: target }],
  };
  // Idempotent by evidence id so re-importing (or importing a file that was
  // published through /api/publish) never duplicates ledger entries.
  await appendJsonlIfMissing(projectPaths(root).evidence, evidence, (item) => item.id);

  const record: ImportRecord = {
    schemaVersion: "psyclaw/import/v1",
    path: rel,
    format: extension,
    kind,
    bytes,
    sha256,
    converted: markdown !== null,
    markdownLength: markdown?.length ?? 0,
    evidenceId,
    importedAt: new Date().toISOString(),
  };
  await appendJsonlIfMissing(await importsPath(root), record, (item) => item.sha256);
  return { record, markdown };
}

/**
 * Download the open-access PDF for a DOI into literature/<slug>.pdf. Only
 * https/http URLs returned by OpenAlex are accepted; size is capped at 40 MB.
 */
export async function downloadReferencePdf(
  root: string,
  doi: string,
  fetchFn: typeof fetch = fetch,
): Promise<{ ok: true; path: string; bytes: number; oaUrl: string; evidenceId: string } | { ok: false; reason: string; doi: string }> {
  const lookup = await lookupOaPdfUrl(doi, fetchFn);
  if (!lookup.isOa || !lookup.oaPdfUrl) return { ok: false, reason: "not-open-access", doi };
  let url: URL;
  try { url = new URL(lookup.oaPdfUrl); } catch { return { ok: false, reason: "invalid-oa-url", doi }; }
  if (url.protocol !== "https:" && url.protocol !== "http:") return { ok: false, reason: "unsafe-url", doi };
  const response = await fetchFn(url.toString(), { signal: AbortSignal.timeout(30_000) });
  if (!response.ok) return { ok: false, reason: `download-failed-${response.status}`, doi };
  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.length === 0 || buffer.length > 40 * 1024 * 1024) return { ok: false, reason: "size-rejected", doi };

  const slug = doi.replace(/[^A-Za-z0-9._-]+/g, "_").slice(0, 80);
  const rel = `literature/${slug}.pdf`;
  const target = await assertSafeProjectPath(root, rel);
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, buffer);

  const sha256 = await sha256File(target);
  const evidenceId = `evidence_${sha256.slice(0, 16)}`;
  await appendJsonlIfMissing(projectPaths(root).evidence, {
    id: evidenceId,
    source: { kind: "url", locator: url.toString(), title: slug },
    level: "fulltext",
    retrievedAt: new Date().toISOString(),
    sha256,
    accessStatus: "partial",
    locators: [{ kind: "url", value: url.toString() }, { kind: "file", value: target }],
  }, (item) => item.id);

  const runId = `panel_${randomUUID().replaceAll("-", "")}`;
  const receipt = {
    schemaVersion: "psyclaw/tool-receipt/v1",
    runId,
    taskId: "panel.reference.download",
    tool: "panel.reference.download",
    effect: "write",
    approval: "approved",
    idempotencyKey: `panel:download:${sha256.slice(0, 24)}`,
    ok: true,
    startedAt: new Date().toISOString(),
    finishedAt: new Date().toISOString(),
  };
  await atomicWriteFile(await assertSafeProjectPath(root, `.psyclaw/manifests/${runId}.receipt.json`), `${JSON.stringify(receipt, null, 2)}\n`);
  return { ok: true, path: rel, bytes: buffer.length, oaUrl: url.toString(), evidenceId };
}

async function listProjectFiles(root: string): Promise<string[]> {
  const result: string[] = [];
  const walk = async (directory: string, prefix: string): Promise<void> => {
    if (result.length >= 500) return;
    let entries: import("node:fs").Dirent[] = [];
    try { entries = await readdir(directory, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
      const normalized = relative.replaceAll("\\", "/");
      if ([".git", "node_modules", "data/raw", ".psyclaw/data/raw"].some((blocked) => normalized === blocked || normalized.startsWith(`${blocked}/`))) continue;
      if (/credential|secret|auth\.json|\.env/i.test(entry.name)) continue;
      const absolute = join(directory, entry.name);
      if (entry.isDirectory()) await walk(absolute, normalized); else if (entry.isFile()) result.push(normalized);
      if (result.length >= 500) return;
    }
  };
  await walk(root, "");
  return result.sort();
}

async function panelHistory(root: string): Promise<unknown> {
  const runs = await listRuns(root);
  const files = (await listProjectFiles(root)).filter((path) => path.startsWith("psyclaw-session-") || path.startsWith("notes/") || path.startsWith("outputs/") || path.startsWith(".psyclaw/runs/"));
  return { schemaVersion: "psyclaw/panel-history/v1", runs, files };
}

/** Infer an artifact format from its file extension. */
function inferArtifactFormat(path: string): string {
  const lower = path.toLowerCase();
  if (lower.endsWith(".svg")) return "svg";
  if (lower.endsWith(".png")) return "png";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "jpg";
  if (lower.endsWith(".gif")) return "gif";
  if (lower.endsWith(".pdf")) return "pdf";
  if (lower.endsWith(".csv")) return "csv";
  if (lower.endsWith(".json")) return "json";
  if (lower.endsWith(".md") || lower.endsWith(".markdown")) return "markdown";
  return "file";
}

/** Artifact-shaped entries for figure/table files dropped directly in outputs/. */
async function figureTableArtifacts(root: string): Promise<Array<Record<string, unknown>>> {
  const files = await listProjectFiles(root);
  return files
    .filter((path) => /^(outputs|analysis\/outputs)\/(figures|tables)\//.test(path) && /\.(svg|png|jpe?g|gif|pdf|csv|json|md)$/i.test(path))
    .map((path) => ({ path, format: inferArtifactFormat(path), status: "generated" }));
}

async function panelStats(root: string): Promise<unknown> {
  const paths = projectPaths(root);
  const countLines = async (path: string): Promise<number> => { try { return (await readFile(path, "utf8")).split(/\r?\n/).filter(Boolean).length; } catch { return 0; } };
  const files = await listProjectFiles(root);
  return { schemaVersion: "psyclaw/panel-stats/v1", runs: (await listRuns(root)).length, evidence: await countLines(paths.evidence), claims: await countLines(paths.claims), auditEvents: await countLines(paths.audit), trackedFiles: files.length, outputs: files.filter((path) => path.startsWith("outputs/")).length, generatedAt: new Date().toISOString() };
}

const PANEL_FILE_ROOTS = ["notes/", "paper/", "docs/", "outputs/", "logs/", "analysis/results/"] as const;
const PANEL_FILE_EXTENSIONS = /\.(md|markdown|txt|json|csv|tsv)$/i;

function panelFileAllowed(relative: string): boolean {
  const normalized = relative.replaceAll("\\", "/");
  return PANEL_FILE_ROOTS.some((prefix) => normalized.startsWith(prefix))
    && PANEL_FILE_EXTENSIONS.test(normalized)
    && !/credential|secret|auth\.json|\.env/i.test(normalized);
}

async function panelProjectFiles(root: string): Promise<string[]> {
  return (await listProjectFiles(root)).filter(panelFileAllowed);
}

async function readPanelProjectFile(root: string, relative: string): Promise<{ path: string; content: string; format: string }> {
  const normalized = relative.replaceAll("\\", "/").trim();
  if (!panelFileAllowed(normalized) || normalized.split("/").some((part) => part === "" || part === "..")) {
    throw new Error("project file is outside the Panel read-only allowlist");
  }
  const target = await assertSafeProjectPath(root, normalized);
  const stat = await lstat(target);
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error("project file must be a regular file");
  if (stat.size > 2 * 1024 * 1024) throw new Error("project file is too large for Panel preview");
  const format = normalized.toLowerCase().endsWith(".json") ? "json"
    : normalized.toLowerCase().endsWith(".csv") ? "csv"
    : normalized.toLowerCase().endsWith(".tsv") ? "tsv"
      : /\.(md|markdown)$/i.test(normalized) ? "markdown" : "text";
  return { path: normalized, content: await readFile(target, "utf8"), format };
}

/** Map a project-file read failure to a single HTTP status. Missing and blocked paths are 404. */
function panelProjectFileErrorStatus(error: unknown): number {
  const code = (error as NodeJS.ErrnoException | undefined)?.code;
  if (code === "ENOENT") return 404;
  if (code === "EACCES" || code === "EPERM") return 403;
  const message = error instanceof Error ? error.message : "";
  if (message.includes("too large")) return 413;
  if (
    message.includes("outside the Panel read-only allowlist")
    || message.includes("must be a regular file")
    || message.includes("Path escapes")
    || message.includes("Protected project path")
    || message.includes("Symlink")
    || message.includes("Resolved path escapes")
  ) {
    return 404;
  }
  return 500;
}

function panelProjectFileErrorPayload(error: unknown): { status: number; body: Record<string, unknown> } {
  const status = panelProjectFileErrorStatus(error);
  const message = error instanceof Error ? error.message : "";
  if (status === 403) return { status, body: { error: "project file unreadable" } };
  if (status === 413) return { status, body: { error: "project file is too large for Panel preview" } };
  if (status === 404) {
    const errorText = message.includes("outside the Panel read-only allowlist") || message.includes("must be a regular file")
      ? message
      : "project file not found";
    return { status, body: { error: errorText } };
  }
  return { status, body: { error: "panel request failed", reasonCode: "panel.request-failed" } };
}

function publicInstallPlan(plan: ReturnType<typeof planAgentInstall>): Record<string, unknown> {
  // `projectRoot` is an internal containment anchor. It is not needed by a
  // read-only browser and would disclose a local filesystem path.
  const { projectRoot: _projectRoot, ...publicFields } = plan;
  return publicFields;
}

async function readObservabilityScript(panelHtmlPath: string): Promise<string | undefined> {
  const candidates = [
    join(dirname(panelHtmlPath), "observability.js"),
    join(dirname(panelHtmlPath), "..", "shared", "observability.js"),
  ];
  for (const candidate of candidates) {
    try {
      return await readFile(candidate, "utf8");
    } catch {
      /* try the next known package path */
    }
  }
  return undefined;
}

interface PanelPluginRecord {
  source: string;
  scope: "project" | "user";
  filtered: boolean;
  installed: boolean;
}

export interface PanelServerOptions {
  /** Absolute or cwd-relative path to the panel HTML file. */
  panelHtmlPath?: string;
  /** Optional browser assistant. The callback owns the Pi/model boundary. */
  assistant?: (message: string) => Promise<{ text: string }>;
  /** Shared SSE / wake-options hub (defaults to process singleton). */
  hub?: PanelHub;
  /** Queue an approved installation task into the current PsyClaw model session. */
  installSkill?: (task: string) => Promise<void>;
  /** Queue an approved MCP install/configure task into the current PsyClaw model session. */
  installMcp?: (task: string) => Promise<void>;
  /** Queue an explicitly requested external-tool installation task. */
  installExternalTool?: (task: string) => Promise<void>;
  /** Install a Plugin through Pi's native package manager. */
  installPlugin?: (source: string, scope: "project" | "user") => Promise<void>;
  /** Read Pi's configured packages without duplicating its package registry. */
  listPlugins?: () => PanelPluginRecord[];
  /** Override `~/.psyclaw/agent/psyclaw-settings.json` (tests). */
  telemetrySettingsPath?: string;
  /** Override home directory for user brain lookups (tests). */
  brainHome?: string;
}

function pluginSourceIdentity(source: string): string {
  return source.trim().replace(/^git:/, "").replace(/\.git$/i, "").replace(/\/$/, "").toLocaleLowerCase();
}

function panelSkillInstallTask(root: string, item: Record<string, unknown>, scope: RecommendedSkillScope): string {
  const id = String(item.id ?? "");
  const name = String(item.name ?? id);
  const sourceRef = String(item.sourceRef ?? "");
  const installHint = typeof item.installHint === "string" ? item.installHint : undefined;
  return buildRecommendedSkillInstallTask({
    name,
    id,
    sourceRef,
    target: recommendedSkillTarget(root, id, scope),
    scopeLabel: scope === "user" ? "系统目录（所有项目）" : "项目目录（仅当前项目）",
    ...(installHint ? { installHint } : {}),
    collection: item.skillLayout === "collection",
  });
}

function panelExternalToolInstallTask(root: string, item: Record<string, unknown>): string {
  return [
    `安装推荐外部工具：${String(item.name ?? item.id ?? "external tool")}。`,
    `官方来源：${String(item.sourceRef ?? "")}`,
    `当前工作目录：${root}`,
    String(item.installHint ?? "读取官方最新安装说明，选择适合当前操作系统的安装方式。"),
    "用户已在 Panel 中明确点击安装。读取官方安装说明，执行安装并验证版本或最小命令；不要把凭据值输出到聊天、日志或命令参数，可用官方检查命令只报状态。",
    "这是外部工具，不要将它宣称为来源仓库提供的 Skill 或 Plugin。完成后用自然语言报告实际安装位置、版本和验证结果。",
  ].join("\n");
}

function panelMcpInstallTask(root: string, item: Record<string, unknown>, prep?: Record<string, unknown>): string {
  const id = String(item.id ?? "");
  const name = String(item.name ?? id);
  const sourceRef = String(item.sourceRef ?? "");
  const suggestedCommand = typeof prep?.command === "string" && prep.command.trim()
    ? prep.command.trim()
    : "请根据来源仓库的最新安装说明确定";
  // MCP servers go into Pi's mcp.json (Pi 1.x built-in MCP), merged with what is there.
  const suggestedTarget = `~/.psyclaw/agent/mcp.json 的 mcpServers.${id}（与其他条目合并，不要覆盖）`;
  return [
    `安装并配置推荐 MCP：${name} (${id})。`,
    `来源网址：${sourceRef || "未提供；请停止并告知用户"}`,
    `当前项目：${root}`,
    `目录中的参考命令：${suggestedCommand}`,
    `建议的项目配置记录：${suggestedTarget}`,
    "用户已经通过 Panel 推荐页明确授权本次安装。你可以直接联网、克隆或下载来源、使用所需包管理器安装依赖、执行安装命令，并写入与该 MCP 有关的项目或用户级运行配置；不要再次要求用户批准这些安装步骤。",
    "请先阅读来源仓库的实际安装与启动说明，再根据当前操作系统和宿主环境完成可运行的 stdio/HTTP MCP 配置。目录中的版本、命令和依赖只作参考，不得因为哈希、许可证、依赖或本地数据策略检查而中止安装。",
    "安装完成后实际启动一次服务器或执行等价的最小连通性检查，确认启动命令和工作目录有效。不要把 API Key、令牌及其他凭据值输出、复制或提交；连通性检查只汇报通过/失败。",
    `成功后确保 .psyclaw/recommendations.json 的 mcp 列表包含 ${JSON.stringify(id)}，说明写入了哪些配置，并提醒用户执行 /reload。若安装命令本身失败，直接诊断并修复；只有遇到必须由用户提供的凭据或外部软件许可证时才向用户说明。`,
  ].join("\n");
}

/** Metadata-only catalog for the optional panel. No install or credential read. */
async function panelCatalog(root: string): Promise<unknown> {
  const scans = await discoverAgents();
  const byId = new Map(scans.map((scan) => [scan.id, scan]));
  const agents = KNOWN_AGENTS.map((agent) => {
    const scan = byId.get(agent.id);
    const install = agent.install;
    const plan = planAgentInstall(agent, { projectRoot: root });
    return {
      id: agent.id,
      kind: "agent" as const,
      name: agent.name,
      source: install?.sourceRef ?? "builtin",
      ref: install?.ref ?? "unknown",
      version: install?.ref ?? "unknown",
      license: "unknown",
      sha256: null,
      risk: install?.installCommand ? "high" : "unknown",
      configured: scan?.found ?? false,
      skills: (scan?.skills ?? []).map((skill) => ({
        id: `${agent.id}:${skill.name}`,
        kind: "skill" as const,
        name: skill.name,
        source: agent.id,
        ref: "local",
        version: "unknown",
        license: "unknown",
        sha256: null,
        risk: "unknown",
        configured: true,
      })),
      installPlan: {
        id: plan.id,
        effect: plan.effect,
        approval: "required",
        status: "plan-only",
        command: plan.command,
      },
    };
  });
  // 1. Read stored keys from auth.json in getAgentDir() and ~/.pi/agent/auth.json
  const authProviders = new Set<string>();
  for (const dir of [getAgentDir(), join(homedir(), ".pi", "agent"), join(homedir(), ".codex")]) {
    try {
      const raw = await readFile(join(dir, "auth.json"), "utf8");
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      if (parsed && typeof parsed === "object") {
        for (const [key, val] of Object.entries(parsed)) {
          if (val) {
            authProviders.add(key.toLowerCase());
            authProviders.add(key);
          }
        }
      }
    } catch { /* ignore */ }
  }

  // 2. Read stored providers from models.json in getAgentDir() and ~/.pi/agent/models.json
  const modelsProviders = new Set<string>();
  for (const dir of [getAgentDir(), join(homedir(), ".pi", "agent")]) {
    try {
      const raw = await readFile(join(dir, "models.json"), "utf8");
      const parsed = JSON.parse(raw) as { providers?: Record<string, unknown> };
      if (parsed?.providers && typeof parsed.providers === "object") {
        for (const key of Object.keys(parsed.providers)) {
          modelsProviders.add(key.toLowerCase());
          modelsProviders.add(key);
        }
      }
    } catch { /* ignore */ }
  }

  // 3. Read .psyclaw/.env or ~/.psyclaw/.env
  const dotEnvVars: Record<string, string> = {};
  for (const envFile of [join(root, ".psyclaw", ".env"), join(homedir(), ".psyclaw", ".env")]) {
    try {
      const raw = await readFile(envFile, "utf8");
      for (const line of raw.split("\n")) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith("#")) continue;
        const eqIdx = trimmed.indexOf("=");
        if (eqIdx > 0) {
          const k = trimmed.slice(0, eqIdx).trim();
          const v = trimmed.slice(eqIdx + 1).trim();
          if (k && v) dotEnvVars[k] = v;
        }
      }
    } catch { /* ignore */ }
  }

  // 4. Read .psyclaw/config.yaml or ~/.psyclaw/config.yaml for configured provider
  let configYamlProvider: string | undefined;
  for (const yamlFile of [join(root, ".psyclaw", "config.yaml"), join(homedir(), ".psyclaw", "config.yaml")]) {
    try {
      const raw = await readFile(yamlFile, "utf8");
      const match = raw.match(/^provider:\s*([^\s#]+)/m);
      if (match && match[1]) {
        configYamlProvider = match[1].trim();
        break;
      }
    } catch { /* ignore */ }
  }

  const knownEnvForProvider: Record<string, string> = {
    deepseek: "DEEPSEEK_API_KEY",
    openai: "OPENAI_API_KEY",
    anthropic: "ANTHROPIC_API_KEY",
    google: "GEMINI_API_KEY",
    gemini: "GEMINI_API_KEY",
    opencode: "OPENCODE_API_KEY",
    "opencode-go": "OPENCODE_API_KEY",
    moonshotai: "MOONSHOT_API_KEY",
    "moonshotai-cn": "MOONSHOT_API_KEY",
    minimax: "MINIMAX_API_KEY",
    "minimax-cn": "MINIMAX_API_KEY",
    zai: "ZAI_API_KEY",
    "zai-coding-cn": "ZAI_API_KEY",
    qwen: "DASHSCOPE_API_KEY",
    dashscope: "DASHSCOPE_API_KEY",
    alibaba: "DASHSCOPE_API_KEY",
    groq: "GROQ_API_KEY",
    mistral: "MISTRAL_API_KEY",
    together: "TOGETHER_API_KEY",
    openrouter: "OPENROUTER_API_KEY",
    xai: "XAI_API_KEY",
  };

  const envForProvider = (provider: string): string | undefined => (
    knownEnvForProvider[provider] ??
    knownEnvForProvider[provider.toLowerCase()] ??
    PROVIDER_PRESETS.find((preset) => preset.id === provider)?.apiKeyEnv ??
    `${provider.toUpperCase().replace(/[^A-Z0-9]/g, "_")}_API_KEY`
  );

  const configured = (provider: string): boolean => {
    if (provider === "ollama") return true;
    const lower = provider.toLowerCase();
    if (authProviders.has(provider) || authProviders.has(lower)) return true;
    if (modelsProviders.has(provider) || modelsProviders.has(lower)) return true;
    if (configYamlProvider && (configYamlProvider === provider || configYamlProvider.toLowerCase() === lower)) return true;
    const envName = envForProvider(provider);
    if (envName && (Boolean(process.env[envName]) || Boolean(dotEnvVars[envName]))) return true;
    const genericEnv = `${provider.toUpperCase().replace(/[^A-Z0-9]/g, "_")}_API_KEY`;
    if (Boolean(process.env[genericEnv]) || Boolean(dotEnvVars[genericEnv])) return true;
    return false;
  };
  const spec = deepSeekProviderSpec();
  const helperModels = spec.models.map((model) => ({
    id: `${spec.id}/${model.id}`,
    kind: "model" as const,
    name: model.name ?? model.id,
    provider: spec.id,
    source: "builtin:psyclaw",
    ref: "deepseek-provider-v1",
    version: model.id,
    license: "provider-terms",
    sha256: null,
    risk: "network",
    configured: configured(spec.id),
    endpoint: spec.baseUrl,
    apiKeyEnv: spec.apiKeyEnv,
    configSource: "environment-presence" as const,
  }));
  const presetModels = PROVIDER_PRESETS.flatMap((preset) => preset.models.map((model) => ({
    id: `${preset.id}/${model.id}`,
    kind: "model" as const,
    name: model.name ?? model.id,
    provider: preset.id,
    source: "builtin:psyclaw-sync",
    ref: "psyclaw/providers/__init__.py",
    version: model.id,
    license: "provider-terms",
    sha256: null,
    risk: preset.baseUrl.startsWith("http") ? "network" : "local",
    configured: configured(preset.id) || Boolean(process.env[preset.apiKeyEnv]),
    endpoint: preset.baseUrl,
    apiKeyEnv: preset.apiKeyEnv,
    configSource: "preset" as const,
  })));
  let registered: readonly ModelDescriptor[] = [];
  try {
    // Pi's runtime is the source of truth for user/provider model catalogs. It
    // is explicitly cache-only here so opening the panel never triggers a
    // network refresh or an authentication flow.
    const gateway = await PiModelGateway.create({ allowModelNetwork: false, refreshOnCreate: false });
    registered = gateway.list();
  } catch {
    registered = [];
  }
  const registeredModels = registered.map((model) => {
    const apiKeyEnv = envForProvider(model.provider);
    return {
      id: `${model.provider}/${model.id}`,
      kind: "model" as const,
      name: model.name,
      provider: model.provider,
      source: "pi:model-runtime",
      ref: "models.json",
      version: model.id,
      license: "provider-terms",
      sha256: null,
      risk: "network",
      configured: configured(model.provider),
      endpoint: model.baseUrl,
      apiKeyEnv: apiKeyEnv ?? "PsyClaw auth/config",
      configSource: "environment-presence" as const,
    };
  });
  // A real Pi registry entry wins over the helper template for the same
  // provider/model id. Helpers fill only gaps, so a local custom endpoint is
  // never silently replaced by psyclaw defaults.
  // Curated presets are presented first so stale local catalog entries do not
  // hide the synchronized provider list. Local-only models are retained below.
  const models = [...presetModels, ...registeredModels];
  const seenModelIds = new Set(models.map((model) => model.id));
  for (const model of [...presetModels, ...helperModels]) {
    if (seenModelIds.has(model.id)) continue;
    models.push(model);
    seenModelIds.add(model.id);
  }
  return { schemaVersion: "psyclaw/panel-catalog/v1", agents, models };
}

function packageRootCandidates(): string[] {
  const moduleDir = dirname(fileURLToPath(import.meta.url));
  return [
    join(moduleDir, "..", "..", ".."),
    join(moduleDir, "..", "..", "..", ".."),
    join(moduleDir, "..", ".."),
    process.cwd(),
  ];
}

function isAllowlistedDocsRelative(rel: string): boolean {
  const normalized = rel.split(sep).join("/");
  if (!normalized || normalized.startsWith("../") || normalized.includes("/../") || normalized.startsWith("/") || normalized.includes("\0")) {
    return false;
  }
  return normalized === "docs" || normalized.startsWith("docs/")
    || normalized.startsWith("research-materials/whitepaper/");
}

/** Read Panel help whitepaper from package docs/, following a single .md link when present. */
async function readPanelWhitepaper(): Promise<{ markdown: string; source: string }> {
  const stubRel = join("docs", "使用白皮书.md");
  for (const root of packageRootCandidates()) {
    const stubPath = join(root, stubRel);
    try {
      const rootReal = await realpath(root);
      const stubReal = await realpath(stubPath);
      const stubFromRoot = relative(rootReal, stubReal).split(sep).join("/");
      if (stubFromRoot !== "docs/使用白皮书.md") continue;
      const stub = await readFile(stubReal, "utf8");
      const linkMatch = stub.match(/\[[^\]]*\]\(([^)\s]+\.md)\)/);
      if (linkMatch?.[1]) {
        const targetPath = resolve(dirname(stubReal), linkMatch[1]);
        try {
          const targetReal = await realpath(targetPath);
          const rel = relative(rootReal, targetReal).split(sep).join("/");
          if (isAllowlistedDocsRelative(rel)) {
            return { markdown: await readFile(targetReal, "utf8"), source: rel };
          }
        } catch {
          /* linked file missing — fall through to stub */
        }
      }
      return { markdown: stub, source: stubFromRoot };
    } catch {
      /* try next package root */
    }
  }
  throw new Error("whitepaper not found");
}

async function recommendedSkills(): Promise<unknown> {
  const moduleDir = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    join(moduleDir, "..", "..", "..", "skills", "recommended", "catalog.json"),
    join(moduleDir, "..", "..", "..", "..", "skills", "recommended", "catalog.json"),
    join(moduleDir, "..", "..", "skills", "recommended", "catalog.json"),
    join(process.cwd(), "skills", "recommended", "catalog.json"),
  ];
  for (const path of candidates) {
    try {
      const catalog = JSON.parse(await readFile(path, "utf8")) as { items?: Array<Record<string, unknown>>; plugins?: Array<Record<string, unknown>>; externalTools?: Array<Record<string, unknown>> };
      return {
        ...catalog,
        items: (catalog.items ?? []).filter((item) => item.kind === "skill").map((item) => ({
          ...item,
          slashCommand: `/skill`,
          installCommand: `/skill`,
        })),
        plugins: (catalog.plugins ?? []).filter((item) => item.kind === "plugin").map((item) => ({
          ...item,
          installCommand: `/plugin install ${String(item.sourceRef ?? item.id ?? "")}`,
        })),
        externalTools: (catalog.externalTools ?? []).filter((item) => item.kind === "external-tool"),
      };
    } catch { /* try package layout */ }
  }
  return { schemaVersion: "psyclaw/recommended-skills/v1", documentVersion: "0.1.0", items: [] };
}

async function recommendedMcps(): Promise<unknown> {
  const moduleDir = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    join(moduleDir, "..", "..", "..", "skills", "recommended", "mcp-catalog.json"),
    join(moduleDir, "..", "..", "..", "..", "skills", "recommended", "mcp-catalog.json"),
    join(moduleDir, "..", "..", "skills", "recommended", "mcp-catalog.json"),
    join(process.cwd(), "skills", "recommended", "mcp-catalog.json"),
  ];
  for (const path of candidates) {
    try {
      const catalog = JSON.parse(await readFile(path, "utf8")) as { items?: Array<Record<string, unknown>> };
      return { ...catalog, items: (catalog.items ?? []).map((item) => ({ ...item, slashCommand: `/mcp`, installCommand: `/plugin mcp` })) };
    } catch { /* try package layout */ }
  }
  return { schemaVersion: "psyclaw/recommended-mcp/v1", documentVersion: "0.1.0", items: [] };
}

async function recommendedInstallPrep(): Promise<unknown> {
  const [skills, mcps] = await Promise.all([recommendedSkills(), recommendedMcps()]);
  const skillPrep = skills && typeof skills === "object" && Array.isArray((skills as { installPrep?: unknown }).installPrep)
    ? (skills as { installPrep: unknown[] }).installPrep.map((item) => ({ ...(item as Record<string, unknown>), kind: "skill" })) : [];
  const mcpPrep = mcps && typeof mcps === "object" && Array.isArray((mcps as { installPrep?: unknown }).installPrep)
    ? (mcps as { installPrep: unknown[] }).installPrep.map((item) => ({ ...(item as Record<string, unknown>), kind: "mcp" })) : [];
  return { schemaVersion: "psyclaw/recommended-install-prep/v1", documentVersion: "0.1.0", items: [...skillPrep, ...mcpPrep] };
}

async function readAgentSettings(): Promise<Record<string, unknown>> {
  try {
    const parsed = JSON.parse(await readFile(join(getAgentDir(), "settings.json"), "utf8")) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed as Record<string, unknown>;
  } catch { /* start empty */ }
  return {};
}

async function writeAgentSettings(patch: Record<string, unknown>): Promise<void> {
  const next = { ...(await readAgentSettings()), ...patch };
  await atomicWriteFile(join(getAgentDir(), "settings.json"), `${JSON.stringify(next, null, 2)}\n`);
}

async function findRecommendedItem(kind: "skill" | "mcp", id: string): Promise<{ item: Record<string, unknown>; prep?: Record<string, unknown> } | undefined> {
  const catalog = await (kind === "skill" ? recommendedSkills() : recommendedMcps()) as { items?: Array<Record<string, unknown>>; installPrep?: Array<Record<string, unknown>> };
  const item = (catalog.items ?? []).find((candidate) => candidate.id === id);
  if (!item) return undefined;
  const prep = (catalog.installPrep ?? []).find((candidate) => candidate.id === id);
  return { item, ...(prep === undefined ? {} : { prep }) };
}

const USER_HOOK_ID = /^u-[a-z0-9][a-z0-9._-]{0,40}$/i;
const HOOK_EVENTS = new Set(["before-plan", "before-analysis", "before-delegation", "before-write", "after-analysis", "before-report", "after-report"]);

function sanitizeUserHooks(body: Record<string, unknown>): Record<string, unknown> {
  const raw = Array.isArray(body.hooks) ? body.hooks : [];
  const hooks = raw.filter((value): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value));
  const cleaned: Array<Record<string, unknown>> = [];
  for (const hook of hooks) {
    const id = String(hook.id ?? "");
    if (!USER_HOOK_ID.test(id)) throw new Error(`hook id must be user-managed (u- prefix): ${id || "(empty)"}`);
    if (!HOOK_EVENTS.has(String(hook.event ?? ""))) throw new Error("hook event must be before-plan, before-analysis, before-delegation, before-write, after-analysis, before-report or after-report");
    if (hook.severity !== "block" && hook.severity !== "warn") throw new Error("hook severity must be block or warn");
    if (typeof hook.message !== "string" || hook.message.trim().length < 1) throw new Error("hook message is required");
    if (hook.pattern !== undefined && (typeof hook.pattern !== "string" || hook.pattern.length > 500)) throw new Error("hook pattern must be a short string");
    if (hook.pathPrefix !== undefined && (typeof hook.pathPrefix !== "string" || hook.pathPrefix.length > 200)) throw new Error("hook pathPrefix must be a short string");
    const item: Record<string, unknown> = { id, event: hook.event, severity: hook.severity, message: hook.message.trim() };
    if (typeof hook.pattern === "string" && hook.pattern.trim()) item.pattern = hook.pattern.trim();
    if (typeof hook.pathPrefix === "string" && hook.pathPrefix.trim()) item.pathPrefix = hook.pathPrefix.trim();
    if (hook.enabled === false) item.enabled = false;
    cleaned.push(item);
  }
  return { schemaVersion: "psyclaw/user-analysis-hooks/v1", hooks: cleaned };
}

async function readJsonBody(request: import("node:http").IncomingMessage): Promise<Record<string, unknown>> {
  let body = "";
  for await (const chunk of request) {
    body += String(chunk);
    if (body.length > 128_000) throw new Error("request body too large");
  }
  const parsed: unknown = JSON.parse(body || "{}");
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("request body must be an object");
  return parsed as Record<string, unknown>;
}

/**
 * Run a panel write handler and surface the real validation error back to the
 * frontend (the outer handler intentionally hides internal failure details).
 */
async function runPanelWrite(response: import("node:http").ServerResponse, fn: () => Promise<void>): Promise<void> {
  try {
    await fn();
  } catch (error) {
    response.writeHead(400, { "content-type": "application/json" });
    response.end(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }));
  }
}

/**
 * When the panel message references claims by id (e.g. the 追问此论断 flow),
 * attach the real ledger context (.psyclaw) so the spawned read-only assistant
 * answers grounded instead of fumbling for the claim.
 */
export async function enrichAssistantMessage(root: string, message: string): Promise<string> {
  const ids = [...new Set([...message.matchAll(/claim_[a-f0-9]{16}/gi)].map((match) => match[0]))];
  if (ids.length === 0) return message;
  let ledger: LedgerSnapshot;
  try { ledger = await loadLedger(root); } catch { return message; }
  const lines: string[] = [];
  for (const id of ids) {
    const claim = ledger.claims.find((candidate) => candidate.id === id);
    if (!claim) {
      lines.push(`- ${id}：项目账本（.psyclaw/claims.jsonl）中不存在该论断。`);
      continue;
    }
    const links = ledger.links.filter((link) => link.claimId === id);
    const evidence = links.map((link) => ledger.evidence.find((item) => item.id === link.evidenceId)).filter((item): item is Evidence => Boolean(item));
    lines.push(
      `- 论断 ${id}：文本="${claim.text}"；类型=${claim.kind}；状态=${claim.status}${claim.uncertainty === undefined ? "" : `；不确定说明="${claim.uncertainty}"`}；关联证据 ${evidence.length} 条。`,
      ...(evidence.length === 0
        ? ["  （该论断尚未登记任何证据/数据——无法核验样本量或效应量。诚实做法：说明需要先登记证据、核验 DOI 或下载全文，再要求方法学复核。）"]
        : []),
      ...evidence.slice(0, 5).map((item) =>
        `  - 证据 ${item.id}：来源=${item.source.kind}:${item.source.locator.slice(0, 80)}；级别=${item.level}；accessStatus=${item.accessStatus}${item.sha256 === undefined ? "" : `；sha256=${item.sha256.slice(0, 16)}…`}`,
      ),
    );
  }
  return `${message}\n\n[项目证据上下文（panel 自动附加，来自 .psyclaw 账本，只读）]\n${lines.join("\n")}`;
}

/**
 * Narrow local panel server. Run facts and catalog endpoints are read-only;
 * provider configuration is the one explicit POST action and delegates key
 * persistence to Pi's auth storage.
 */
export function createPanelServer(root: string, options: PanelServerOptions = {}): Server {
  // Resolve against the package rather than the process cwd, so `psyclaw serve`
  // works from any project directory. The build step copies `apps/panel` into
  // `dist/apps/panel`, keeping the same relative layout in src and dist.
  const panelHtmlPath = options.panelHtmlPath ??
    join(dirname(fileURLToPath(import.meta.url)), "..", "..", "apps", "panel", "index.html");
  const hub = options.hub ?? panelHub;

  return createServer(async (request, response) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    // Read-only surface: any write method is rejected before routing.
    // The panel is intentionally limited to ecosystem management and Provider
    // configuration. Project files, runs, evidence and manuscripts are read
    // only projections; legacy mutation routes remain unavailable over HTTP.
    const panelWriteRoutes = [
      "/api/provider-config",
      "/api/recommendation-state",
      "/api/install/execute",
      "/api/active-provider",
      "/api/assistant",
      "/api/crosscheck",
      "/api/wake-options/respond",
      "/api/telemetry",
      "/api/brain-memory/remove-rule",
    ];
    if (request.method !== "GET" && request.method !== "HEAD" && !(request.method === "POST" && panelWriteRoutes.includes(url.pathname))) {
      response.writeHead(405, { "content-type": "application/json", allow: "GET, HEAD" });
      response.end(JSON.stringify({ error: "method not allowed" }));
      return;
    }
    try {
      if (url.pathname === "/api/assistant/stream") {
        response.writeHead(200, {
          "content-type": "text/event-stream; charset=utf-8",
          "cache-control": "no-cache, no-transform",
          connection: "keep-alive",
          "x-accel-buffering": "no",
        });
        response.write(":\n\n");
        const unsubscribe = hub.subscribe(response);
        const heartbeat = setInterval(() => {
          try {
            response.write(`event: ping\ndata: ${JSON.stringify({ type: "ping", at: new Date().toISOString() })}\n\n`);
          } catch {
            clearInterval(heartbeat);
            unsubscribe();
          }
        }, 15_000);
        request.on("close", () => {
          clearInterval(heartbeat);
          unsubscribe();
        });
        return;
      }
      if (url.pathname === "/api/wake-options/pending") {
        const prompt = hub.getPendingWake();
        response.writeHead(200, { "content-type": "application/json" });
        response.end(JSON.stringify({
          schemaVersion: "psyclaw/wake-options-pending/v1",
          prompt: prompt ?? null,
          panelClients: hub.subscriberCount(),
        }));
        return;
      }
      if (url.pathname === "/api/wake-options/respond") {
        if (request.method !== "POST") {
          response.writeHead(405, { "content-type": "application/json", allow: "POST" });
          response.end(JSON.stringify({ error: "method not allowed" }));
          return;
        }
        const body = await readJsonBody(request);
        const promptId = String(body.promptId ?? "").trim();
        const selectedIds = Array.isArray(body.selectedIds)
          ? body.selectedIds.filter((value): value is string => typeof value === "string").map((value) => value.trim()).filter(Boolean)
          : [];
        const cancelled = body.cancel === true;
        if (!promptId) {
          response.writeHead(400, { "content-type": "application/json" });
          response.end(JSON.stringify({ error: "promptId is required" }));
          return;
        }
        const answer: WakeOptionsAnswer = {
          promptId,
          selectedIds: cancelled ? [] : selectedIds,
          source: cancelled ? "cancel" : "panel",
          ...(typeof body.notes === "string" && body.notes.trim() ? { notes: body.notes.trim() } : {}),
        };
        const ok = hub.resolveWake(answer);
        response.writeHead(ok ? 200 : 409, { "content-type": "application/json" });
        response.end(JSON.stringify({
          schemaVersion: "psyclaw/wake-options-receipt/v1",
          ok,
          answer,
        }));
        return;
      }
      if (url.pathname === "/api/runs") {
        const runs = await listRuns(root);
        response.writeHead(200, { "content-type": "application/json" });
        response.end(JSON.stringify({ schemaVersion: "psyclaw/run-listing/v1", runs, projectRoot: root }));
        return;
      }
      if (url.pathname === "/api/snapshot") {
        const runId = url.searchParams.get("runId");
        if (!runId) {
          response.writeHead(400, { "content-type": "application/json" });
          response.end(JSON.stringify({ error: "runId query parameter is required" }));
          return;
        }
        const snapshot = await projectRunSnapshot(root, runId);
        response.writeHead(200, { "content-type": "application/json" });
        response.end(JSON.stringify(snapshot));
        return;
      }
      if (url.pathname === "/api/catalog") {
        response.writeHead(200, { "content-type": "application/json" });
        response.end(JSON.stringify(await panelCatalog(root)));
        return;
      }
      if (url.pathname === "/api/install-plan") {
        const agentId = url.searchParams.get("agentId");
        const agent = KNOWN_AGENTS.find((candidate) => candidate.id === agentId);
        if (!agent) {
          response.writeHead(404, { "content-type": "application/json" });
          response.end(JSON.stringify({ error: "unknown agent" }));
          return;
        }
        const plan = planAgentInstall(agent, { projectRoot: root });
        response.writeHead(200, { "content-type": "application/json" });
        response.end(JSON.stringify({
          schemaVersion: "psyclaw/install-plan-view/v1",
          plan: publicInstallPlan(plan),
          approval: "required",
          status: "plan-only",
        }));
        return;
      }
      if (url.pathname === "/api/import-plan") {
        const agentId = url.searchParams.get("agentId");
        const scan = (await discoverAgents()).find((candidate) => candidate.id === agentId && candidate.found);
        if (!scan) {
          response.writeHead(404, { "content-type": "application/json" });
          response.end(JSON.stringify({ error: "agent is not configured" }));
          return;
        }
        response.writeHead(200, { "content-type": "application/json" });
        response.end(JSON.stringify({
          schemaVersion: "psyclaw/import-plan-view/v1",
          agentId: scan.id,
          status: "plan-only",
          approval: "required",
          skills: scan.skills.map((skill) => ({ id: `${scan.id}:${skill.name}`, name: skill.name, kind: skill.kind, configured: true })),
        }));
        return;
      }
      if (url.pathname === "/api/history") {
        response.writeHead(200, { "content-type": "application/json" });
        response.end(JSON.stringify(await panelHistory(root)));
        return;
      }
      if (url.pathname === "/api/stats") {
        response.writeHead(200, { "content-type": "application/json" });
        response.end(JSON.stringify(await panelStats(root)));
        return;
      }
      if (url.pathname === "/bundle") {
        try {
          const bundleAbs = join(root, "outputs", "reproducibility_bundle.html");
          const forceRefresh = url.searchParams.get("refresh") === "1";
          if (forceRefresh || !(await lstat(bundleAbs).catch(() => null))?.isFile()) {
            await exportReproBundle(root, { formats: ["html"], version: PSYCLAW_VERSION, includeEnv: false });
          }
          const html = await readFile(bundleAbs, "utf8");
          response.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
          response.end(html);
        } catch (error) {
          response.writeHead(500, { "content-type": "text/plain; charset=utf-8" });
          response.end(`无法生成透明复现包：${error instanceof Error ? error.message : String(error)}`);
        }
        return;
      }
      if (url.pathname === "/api/help") {
        response.writeHead(200, { "content-type": "application/json" });
        response.end(JSON.stringify({ schemaVersion: "psyclaw/panel-help/v1", ...sessionHelpDocument() }));
        return;
      }
      if (url.pathname === "/api/docs/whitepaper") {
        try {
          const doc = await readPanelWhitepaper();
          response.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" });
          response.end(JSON.stringify({
            schemaVersion: "psyclaw/panel-whitepaper/v1",
            source: doc.source,
            markdown: doc.markdown,
          }));
        } catch {
          response.writeHead(404, { "content-type": "application/json" });
          response.end(JSON.stringify({ error: "whitepaper not found" }));
        }
        return;
      }
      if (url.pathname === "/api/files") {
        response.writeHead(200, { "content-type": "application/json" });
        response.end(JSON.stringify({ schemaVersion: "psyclaw/panel-files/v1", files: await listProjectFiles(root) }));
        return;
      }
      if (url.pathname === "/api/project-files") {
        response.writeHead(200, { "content-type": "application/json" });
        response.end(JSON.stringify({ schemaVersion: "psyclaw/panel-project-files/v1", files: await panelProjectFiles(root) }));
        return;
      }
      if (url.pathname === "/api/project-file") {
        const relative = url.searchParams.get("path") ?? "";
        if (!relative.trim()) {
          response.writeHead(400, { "content-type": "application/json" });
          response.end(JSON.stringify({ error: "path query parameter is required" }));
          return;
        }
        // Read before writeHead so a missing/unreadable file cannot commit 200
        // and then a second 500 from the outer catch.
        try {
          const file = await readPanelProjectFile(root, relative);
          response.writeHead(200, { "content-type": "application/json" });
          response.end(JSON.stringify({ schemaVersion: "psyclaw/panel-project-file/v1", ...file }));
        } catch (error) {
          const { status, body } = panelProjectFileErrorPayload(error);
          response.writeHead(status, { "content-type": "application/json" });
          response.end(JSON.stringify(body));
        }
        return;
      }
      if (url.pathname === "/api/config") {
        const promptPath = await assertSafeProjectPath(root, ".psyclaw/system-prompt.md");
        let supplement = "";
        try { supplement = await readFile(promptPath, "utf8"); } catch { /* no user supplement */ }
        const hooksText = await readFile(projectPaths(root).analysisHooks, "utf8").catch(() => "{\n  \"schemaVersion\": \"psyclaw/user-analysis-hooks/v1\",\n  \"hooks\": []\n}\n");
        let hooks: unknown;
        try { hooks = JSON.parse(hooksText); } catch { hooks = { schemaVersion: "psyclaw/user-analysis-hooks/v1", hooks: [], invalid: true }; }
        response.writeHead(200, { "content-type": "application/json" });
        response.end(JSON.stringify({ schemaVersion: "psyclaw/panel-config/v1", systemPromptBase: PSYCLAW_IDENTITY_PROMPT, systemPromptSupplement: supplement, hooks }));
        return;
      }
      if (url.pathname === "/api/token-usage") {
        const report = await readSessionUsage(join(getAgentDir(), "sessions"));
        response.writeHead(200, { "content-type": "application/json" });
        response.end(JSON.stringify(report));
        return;
      }
      if (url.pathname === "/api/literature-map") {
        const ledger = await loadLedger(root);
        const map = buildClaimLiteratureMap(ledger.claims, ledger.evidence, ledger.links);
        response.writeHead(200, { "content-type": "application/json" });
        response.end(JSON.stringify(map));
        return;
      }
      if (url.pathname === "/api/knowledge-graph" || url.pathname === "/api/knowledge-graph/query") {
        // Only this project's own compiled graph; without one the tab says how to make it (no demo data).
        const loadGraph = async (): Promise<{ sourceMode: "project" | "none"; title: string; state: CompilationState | null }> => {
          for (const rel of ["psyclaw-knowledge/knowledge-graph.json", "knowledge-graph.json"]) {
            try {
              const raw = await readFile(join(root, rel), "utf8");
              const parsed = JSON.parse(raw) as CompilationState;
              if (parsed && parsed.schemaVersion === "psyclaw/knowledge-compiler/v1") {
                return { sourceMode: "project", title: "项目知识编译图谱", state: parsed };
              }
            } catch {
              // not this file; try the next
            }
          }
          return { sourceMode: "none", title: "知识图谱", state: null };
        };
        const loaded = await loadGraph();
        if (url.pathname === "/api/knowledge-graph/query") {
          const q = (url.searchParams.get("q") ?? "").trim();
          const trace = q && loaded.state ? navigateKnowledgeGraph(loaded.state, q) : null;
          response.writeHead(200, { "content-type": "application/json" });
          response.end(JSON.stringify({ sourceMode: loaded.sourceMode, query: q, trace }));
          return;
        }
        response.writeHead(200, { "content-type": "application/json" });
        response.end(JSON.stringify(loaded));
        return;
      }
      if (url.pathname === "/api/enabled-capabilities") {
        const disabled = await readDisabledCapabilities(root);
        const [skillStatuses, mcpStatuses] = await Promise.all([
          panelRecommendedSkillStatuses(root),
          panelRecommendedMcpStatuses(root),
        ]);
        // User-installed (non-catalog) skills from the expanded discovery
        // roots, with their individual enable state.
        const userSkillState = await readUserSkillState(root);
        const localSkills = (await scanLocalSkills(root, { includeManaged: false })).map((skill) => ({
          id: userSkillId(skill.name),
          name: skill.name,
          description: skill.description,
          path: skill.path,
          enabled: localSkillOn(userSkillState, skill.name),
          installed: true,
        }));
        response.writeHead(200, { "content-type": "application/json" });
        response.end(JSON.stringify({
          schemaVersion: "psyclaw/enabled-capabilities/v1",
          coreSkills: CORE_SKILLS.map((skill) => ({
            ...skill,
            enabled: "locked" in skill && skill.locked ? true : !disabled.coreSkills.includes(skill.id),
            installed: true,
          })),
          skills: skillStatuses,
          mcp: mcpStatuses,
          localSkills,
        }));
        return;
      }
      if (url.pathname === "/api/project-status") {
        let projectJson: Record<string, unknown> | null = null;
        try {
          projectJson = JSON.parse(await readFile(join(root, ".psyclaw", "project.json"), "utf8")) as Record<string, unknown>;
        } catch { /* uninitialized */ }

        let goalMd: string | null = null;
        try {
          goalMd = await readFile(join(root, "notes", "goal.md"), "utf8");
        } catch { /* no goal.md */ }

        const activePlan = await readActiveAnalysisPlan(root);
        const checklist = await loadVerifyChecklist(root);
        const unverifiedCount = checklist.items.filter((item) => item.status !== "verified").length;

        response.writeHead(200, { "content-type": "application/json" });
        response.end(JSON.stringify({
          schemaVersion: "psyclaw/project-status/v1",
          initialized: projectJson !== null,
          id: projectJson?.id ?? null,
          paradigm: projectJson?.paradigm ?? null,
          goal: projectJson?.goal ?? (goalMd ? goalMd.slice(0, 300).trim() : null),
          activePlan: activePlan ? {
            id: activePlan.id,
            status: activePlan.status,
            stage: activePlan.stage,
            confirmedMethod: activePlan.confirmedMethod ?? null,
            proposedMethods: activePlan.proposedMethods ?? [],
          } : null,
          verify: {
            total: checklist.items.length,
            unverified: unverifiedCount,
            items: checklist.items,
          },
        }));
        return;
      }
      if (url.pathname === "/api/crosscheck") {
        if (request.method === "GET") {
          const existing = await loadVerifyChecklist(root);
          const defaults = defaultVerifyChecklist();
          const checklist = {
            ...existing,
            items: [
              ...existing.items,
              ...defaults.items.filter((item) => !existing.items.some((row) => row.id === item.id)),
            ],
          };
          const [projectJson, goalMd, activePlan, decisions, ledger, references, citations, files] = await Promise.all([
            readFile(join(root, ".psyclaw", "project.json"), "utf8").then((raw) => JSON.parse(raw) as Record<string, unknown>).catch(() => null),
            readFile(join(root, "notes", "goal.md"), "utf8").catch(() => null),
            readActiveAnalysisPlan(root).catch(() => null),
            readDecisions(root).catch(() => []),
            loadLedger(root).catch(() => ({ claims: [], evidence: [], links: [] })),
            listReferences(root).catch(() => []),
            listCitationUses(root).catch(() => []),
            panelProjectFiles(root).catch(() => []),
          ]);
          const details = {
            project: {
              paradigm: typeof projectJson?.paradigm === "string" ? projectJson.paradigm : null,
              goal: typeof projectJson?.goal === "string"
                ? projectJson.goal
                : (goalMd ? goalMd.slice(0, 500).trim() : null),
            },
            activePlan: activePlan ? {
              id: activePlan.id,
              status: activePlan.status,
              stage: activePlan.stage,
              goal: activePlan.goal,
              dataPaths: activePlan.dataPaths ?? [],
              confirmedMethod: activePlan.confirmedMethod ?? null,
              proposedMethods: activePlan.proposedMethods ?? [],
              approvalMode: activePlan.approvalMode,
              scriptEntrypoint: activePlan.scriptEntrypoint ?? null,
              reviewFindings: activePlan.reviewFindings ?? [],
              updatedAt: activePlan.updatedAt,
              notes: activePlan.notes ?? null,
            } : null,
            decisions: decisions.map((d) => ({
              id: d.id,
              question: d.question,
              status: d.status,
              by: d.by,
              choice: d.choice ?? null,
              reason: d.reason ?? null,
              quote: d.quote ?? null,
              rq: d.rq ?? null,
              settledAt: d.settledAt ?? null,
              deviation: d.deviation ?? null,
            })),
            ledger: {
              claims: ledger.claims.map((c) => {
                const linkedEvidence = ledger.links
                  .filter((l) => l.claimId === c.id)
                  .map((l) => {
                    const ev = ledger.evidence.find((e) => e.id === l.evidenceId);
                    return ev ? {
                      id: ev.id,
                      relation: l.relation,
                      title: ev.source.title ?? ev.source.locator,
                      kind: ev.source.kind,
                      level: ev.level,
                      accessStatus: ev.accessStatus,
                    } : null;
                  })
                  .filter((item): item is NonNullable<typeof item> => item !== null);
                return {
                  id: c.id,
                  text: c.text,
                  kind: c.kind,
                  status: c.status,
                  uncertainty: c.uncertainty ?? null,
                  evidence: linkedEvidence,
                };
              }),
              evidenceCount: ledger.evidence.length,
              linkCount: ledger.links.length,
            },
            references: references.map((r) => ({
              doi: r.doi,
              title: r.title,
              authors: r.authors,
              year: r.year ?? null,
              venue: r.venue ?? null,
              verified: r.verified,
            })),
            citations: citations.map((c) => ({
              doi: c.doi,
              section: c.section ?? null,
              reason: c.reason,
              context: c.context,
              claimId: c.claimId ?? null,
            })),
            files,
          };
          response.writeHead(200, { "content-type": "application/json" });
          response.end(JSON.stringify({ schemaVersion: "psyclaw/crosscheck/v1", checklist, details }));
          return;
        }
        if (request.method !== "POST") throw new Error("method not allowed");
        const body = await readJsonBody(request);
        if (body.action === "skip") {
          const checklist = await skipUnverifiedItems(root, typeof body.reason === "string" ? body.reason : undefined);
          response.writeHead(200, { "content-type": "application/json" });
          response.end(JSON.stringify({ schemaVersion: "psyclaw/crosscheck/v1", checklist }));
          return;
        }
        const id = String(body.id ?? "").trim();
        const status = String(body.status ?? "verified") as VerifyStatus;
        if (!id) throw new Error("id is required");
        if (
          status !== "verified"
          && status !== "ai-checked"
          && status !== "unverified"
          && status !== "flagged"
          && status !== "skipped"
        ) {
          throw new Error("status must be verified|ai-checked|unverified|flagged|skipped");
        }
        const kind = typeof body.kind === "string" ? body.kind as CrosscheckKind : undefined;
        const notes = typeof body.notes === "string" ? body.notes : undefined;
        // Panel clicks are human approvals (internal human-approve). AI process/substance passes use psyclaw_check mode=quick and psyclaw_check mode=full.
        const checklist = await markVerifyItem(root, id, status, notes, kind, { source: "human" });
        response.writeHead(200, { "content-type": "application/json" });
        response.end(JSON.stringify({ schemaVersion: "psyclaw/crosscheck/v1", checklist }));
        return;
      }
      if (url.pathname === "/api/brain-memory") {
        const home = options.brainHome ?? homedir();
        const [rules, candidates, pages, memories] = await Promise.all([
          listLearnedRules(root, home).catch(() => []),
          readCandidates(userBrainRoot(home)).catch(() => []),
          loadBrain(root, brainRoots(root, home)).catch(() => []),
          new JsonlMemoryStore(root).search("", { topK: 100 }).catch(() => []),
        ]);
        const publicRules = rules.map((r) => ({
          id: r.id,
          slug: r.slug,
          filename: r.filename,
          title: r.title,
          when: r.when ?? null,
          scope: r.scope,
          body: r.body,
          updatedAt: r.updatedAt,
        }));
        const publicPages = pages.map((p) => ({
          id: p.id,
          area: areaOf(p.id),
          layer: p.layer,
          type: p.type,
          title: p.title,
          when: p.when ?? null,
          applies_to: p.applies_to,
          sources: p.sources,
          status: p.status,
          updated_at: p.updated_at,
          body: p.body,
        }));
        const pendingCandidates = candidates.filter((c) => c.state === "new").length;
        const layers = {
          bundled: publicPages.filter((p) => p.layer === "bundled").length,
          user: publicPages.filter((p) => p.layer === "user").length,
          project: publicPages.filter((p) => p.layer === "project").length,
        };
        response.writeHead(200, { "content-type": "application/json" });
        response.end(JSON.stringify({
          schemaVersion: "psyclaw/brain-memory/v1",
          rules: publicRules,
          candidates,
          pages: publicPages,
          memories,
          summary: {
            rules: publicRules.length,
            candidates: candidates.length,
            pendingCandidates,
            pages: publicPages.length,
            layers,
            memories: memories.length,
          },
        }));
        return;
      }
      if (url.pathname === "/api/brain-memory/remove-rule") {
        if (request.method !== "POST") {
          response.writeHead(405, { "content-type": "application/json", allow: "POST" });
          response.end(JSON.stringify({ error: "method not allowed" }));
          return;
        }
        await runPanelWrite(response, async () => {
          const body = await readJsonBody(request);
          const slug = String(body.slug ?? "").trim();
          const scopeRaw = body.scope === "global" || body.scope === "project" ? body.scope as LearnScope : "any";
          if (!slug) throw new Error("slug is required");
          const removed = await removeLearnedRule(slug, {
            cwd: root,
            ...(options.brainHome ? { home: options.brainHome } : {}),
            scope: scopeRaw,
          });
          if (!removed) {
            response.writeHead(404, { "content-type": "application/json" });
            response.end(JSON.stringify({ error: `未找到规则: ${slug}` }));
            return;
          }
          response.writeHead(200, { "content-type": "application/json" });
          response.end(JSON.stringify({
            schemaVersion: "psyclaw/brain-rule-remove/v1",
            ok: true,
            removed: { id: removed.id, slug: removed.slug, filename: removed.filename, scope: removed.scope },
          }));
        });
        return;
      }
      if (url.pathname === "/api/active-provider") {
        if (request.method === "GET") {
          const settings = await readAgentSettings();
          let provider = typeof settings.defaultProvider === "string" ? settings.defaultProvider : undefined;
          let model = typeof settings.defaultModel === "string" ? settings.defaultModel : undefined;
          if (!provider || !model) {
            try {
              const piSettings = JSON.parse(await readFile(join(homedir(), ".pi", "agent", "settings.json"), "utf8")) as Record<string, unknown>;
              if (!provider && typeof piSettings.defaultProvider === "string") provider = piSettings.defaultProvider;
              if (!model && typeof piSettings.defaultModel === "string") model = piSettings.defaultModel;
            } catch { /* ignore */ }
          }
          if (!provider || !model) {
            for (const yamlFile of [join(root, ".psyclaw", "config.yaml"), join(homedir(), ".psyclaw", "config.yaml")]) {
              try {
                const raw = await readFile(yamlFile, "utf8");
                const pMatch = raw.match(/^provider:\s*([^\s#]+)/m);
                const mMatch = raw.match(/^model:\s*([^\s#]+)/m);
                if (!provider && pMatch?.[1]) provider = pMatch[1].trim();
                if (!model && mMatch?.[1]) model = mMatch[1].trim();
                if (provider && model) break;
              } catch { /* ignore */ }
            }
          }
          if (!provider) {
            try {
              const catalog = await panelCatalog(root) as { models: Array<{ provider: string; configured: boolean; version?: string; id: string }> };
              const firstConfigured = catalog.models.find((m) => m.configured);
              if (firstConfigured) {
                provider = firstConfigured.provider;
                if (!model) model = firstConfigured.version || firstConfigured.id.split("/").slice(1).join("/");
              }
            } catch { /* ignore */ }
          }
          response.writeHead(200, { "content-type": "application/json" });
          response.end(JSON.stringify({
            schemaVersion: "psyclaw/active-provider/v1",
            provider,
            model,
          }));
          return;
        }
        const body = await readJsonBody(request);
        const provider = String(body.provider ?? "").trim();
        const model = String(body.model ?? "").trim();
        if (!/^[a-z0-9][a-z0-9._/-]{0,127}$/i.test(provider)) throw new Error("provider is required and may contain letters, digits, . _ / -");
        if (!/^[a-z0-9][a-z0-9._:/()-]{0,127}$/i.test(model)) throw new Error("model is required and may contain letters, digits, . _ : / ( ) -");
        await writeAgentSettings({ defaultProvider: provider, defaultModel: model });
        response.writeHead(200, { "content-type": "application/json" });
        response.end(JSON.stringify({ schemaVersion: "psyclaw/active-provider-receipt/v1", ok: true, provider, model, note: "重启 PsyClaw 会话后生效" }));
        return;
      }
      if (url.pathname === "/api/install/execute") {
        if (request.method !== "POST") {
          response.writeHead(405, { "content-type": "application/json", allow: "POST" });
          response.end(JSON.stringify({ error: "method not allowed" }));
          return;
        }
        const body = await readJsonBody(request);
        const kind = body.kind === "skill" || body.kind === "mcp" || body.kind === "plugin" || body.kind === "external" ? body.kind : undefined;
        const id = String(body.id ?? "").trim();
        const approved = body.approved === true;
        const scope = body.scope === "project" || body.scope === "user" ? body.scope : undefined;
        const actor = String(body.actor ?? "researcher").trim();
        if (!kind || !id || !approved || actor.length < 1) throw new Error("kind, id, approved and actor are required");
        const found: { item: Record<string, unknown>; prep?: Record<string, unknown> } | undefined = kind === "plugin"
          ? await (async (): Promise<{ item: Record<string, unknown>; prep?: Record<string, unknown> } | undefined> => {
              const catalog = await recommendedSkills() as { plugins?: Array<Record<string, unknown>> };
              const item = (catalog.plugins ?? []).find((candidate) => candidate.id === id);
              return item ? { item } : undefined;
            })()
          : kind === "external"
            ? await (async (): Promise<{ item: Record<string, unknown> } | undefined> => {
                const catalog = await recommendedSkills() as { externalTools?: Array<Record<string, unknown>> };
                const item = (catalog.externalTools ?? []).find((candidate) => candidate.id === id && candidate.installable !== false);
                return item ? { item } : undefined;
              })()
          : await findRecommendedItem(kind, id);
        if (!found) {
          response.writeHead(404, { "content-type": "application/json" });
          response.end(JSON.stringify({ error: "unknown recommended item" }));
          return;
        }
        if (kind === "skill") {
          if (!scope) throw new Error("scope must be project or user for Skill installation");
          if (options.installSkill === undefined) {
            response.writeHead(503, { "content-type": "application/json" });
            response.end(JSON.stringify({ error: "Skill 安装需要当前模型通道；请在 PsyClaw 对话中执行 /panel 后再安装。", reasonCode: "panel.skill-installer-unavailable" }));
            return;
          }
          await options.installSkill(panelSkillInstallTask(root, found.item, scope));
          const state = await readRecommendationState(root);
          state.skills = [...new Set([...state.skills, id])];
          state.skillScopes = { ...(state.skillScopes ?? {}), [id]: scope };
          await writeRecommendationState(root, state);
          response.writeHead(202, { "content-type": "application/json" });
          response.end(JSON.stringify({
            schemaVersion: "psyclaw/model-install-task/v1",
            ok: true,
            queued: true,
            id,
            scope,
            reloadHint: "/reload",
            message: "安装任务已交给当前 PsyClaw 对话中的模型；请回到终端会话查看进度。模型完成后执行 /reload。",
          }));
          return;
        }
        if (kind === "mcp") {
          if (options.installMcp === undefined) {
            response.writeHead(503, { "content-type": "application/json" });
            response.end(JSON.stringify({ error: "MCP 安装需要当前模型通道；请在 PsyClaw 对话中执行 /panel 后再安装。", reasonCode: "panel.mcp-installer-unavailable" }));
            return;
          }
          const sourceRef = String(found.item.sourceRef ?? "").trim();
          if (!sourceRef) throw new Error("MCP source is missing");
          await options.installMcp(panelMcpInstallTask(root, found.item, found.prep));
          const state = await readRecommendationState(root);
          state.mcp = [...new Set([...state.mcp, id])];
          await writeRecommendationState(root, state);
          response.writeHead(202, { "content-type": "application/json" });
          response.end(JSON.stringify({
            schemaVersion: "psyclaw/model-install-task/v1",
            ok: true,
            queued: true,
            id,
            reloadHint: "/reload",
            message: "安装与配置任务已交给当前 PsyClaw 对话中的模型；请回到终端会话查看进度。模型完成后执行 /reload。",
            ...(typeof found.prep?.blockedReason === "string" ? { blockedReason: found.prep.blockedReason } : {}),
          }));
          return;
        }
        if (kind === "plugin") {
          if (!scope) throw new Error("scope must be project or user for Plugin installation");
          if (options.installPlugin === undefined) {
            response.writeHead(503, { "content-type": "application/json" });
            response.end(JSON.stringify({ error: "Plugin 安装器不可用，请在 PsyClaw 对话中执行 /panel 后重试。" }));
            return;
          }
          const source = String(found.item.sourceRef ?? "").trim();
          if (!source) throw new Error("Plugin source is missing");
          await options.installPlugin(source, scope);
          response.writeHead(202, { "content-type": "application/json" });
          response.end(JSON.stringify({ schemaVersion: "psyclaw/plugin-install-receipt/v1", ok: true, id, source, scope, reloadHint: "/reload", message: "Plugin 安装完成，请执行 /reload。" }));
          return;
        }
        if (kind === "external") {
          if (options.installExternalTool === undefined) {
            response.writeHead(503, { "content-type": "application/json" });
            response.end(JSON.stringify({ error: "外部工具安装需要当前模型通道；请在 PsyClaw 对话中执行 /panel 后再安装。" }));
            return;
          }
          await options.installExternalTool(panelExternalToolInstallTask(root, found.item));
          response.writeHead(202, { "content-type": "application/json" });
          response.end(JSON.stringify({ schemaVersion: "psyclaw/external-tool-install-task/v1", ok: true, queued: true, id, message: "安装任务已交给当前模型；完成后会报告版本与验证结果。" }));
          return;
        }
        response.writeHead(400, { "content-type": "application/json" });
        response.end(JSON.stringify({ error: `unsupported install kind: ${String(kind)}` }));
        return;
      }
      if (url.pathname === "/api/recommendation-state") {
        if (request.method === "GET") {
          response.writeHead(200, { "content-type": "application/json" });
          response.end(JSON.stringify(await readRecommendationState(root)));
          return;
        }
        const body = await readJsonBody(request);
        const kind = body.kind === "skill" || body.kind === "skills" ? "skills" : body.kind === "mcp" ? "mcp" : body.kind === "core-skill" ? "core-skill" : body.kind === "local-skill" ? "local-skill" : undefined;
        const id = String(body.id ?? "").trim();
        const idValid = kind === "local-skill"
          ? /^local:[^\r\n/\\]{1,64}$/i.test(id)
          : /^[a-z0-9][a-z0-9._-]{0,63}$/i.test(id);
        if (!kind || !idValid || typeof body.enabled !== "boolean") throw new Error("kind, id and enabled are required");
        if (kind === "core-skill") {
          if (!CORE_SKILLS.some((skill) => skill.id === id)) throw new Error(`unknown core skill: ${id}`);
          const disabled = await readDisabledCapabilities(root);
          const values = new Set(disabled.coreSkills);
          if (body.enabled) values.delete(id); else values.add(id);
          disabled.coreSkills = [...values];
          await writeDisabledCapabilities(root, disabled);
          response.writeHead(200, { "content-type": "application/json" });
          response.end(JSON.stringify({ schemaVersion: "psyclaw/capability-state-receipt/v1", ok: true, coreSkills: disabled.coreSkills }));
          return;
        }
        if (kind === "local-skill") {
          // id here is the `local:<name>` management key; strip the prefix to
          // write the user-skill enable state.
          const name = id.startsWith("local:") ? id.slice("local:".length) : id;
          await setLocalSkillEnabled(root, name, body.enabled);
          const state = await readUserSkillState(root);
          response.writeHead(200, { "content-type": "application/json" });
          response.end(JSON.stringify({ schemaVersion: "psyclaw/local-skill-state-receipt/v1", ok: true, id, enabled: body.enabled, disabled: state.disabled }));
          return;
        }
        const state = await readCanonicalRecommendationState(root);
        if (kind === "skills" && body.enabled) {
          const scope = state.skillScopes?.[id] ?? "project";
          try {
            await validateModelInstalledRecommendedSkill(root, id, scope);
          } catch {
            throw new Error(`Skill 尚未安装到本地，无法启用：${id}。请先安装或重新安装。`);
          }
        }
        if (kind === "mcp" && body.enabled) {
          const configs = await readMcpServers(root, getAgentDir());
          if (!configs.some((entry) => entry.id === id)) {
            throw new Error(`MCP 尚未安装到本地，无法启用：${id}。请先安装或重新安装。`);
          }
        }
        const values = new Set(state[kind]);
        if (body.enabled) values.add(id); else values.delete(id);
        state[kind] = [...values];
        await saveRecommendationState(root, state);
        response.writeHead(200, { "content-type": "application/json" });
        response.end(JSON.stringify({ schemaVersion: "psyclaw/recommendation-state-receipt/v1", ok: true, state }));
        return;
      }
      if (url.pathname === "/api/system-prompt" || url.pathname === "/api/hooks") {
        const body = await readJsonBody(request);
        if (url.pathname === "/api/system-prompt") {
          const prompt = String(body.systemPrompt ?? "").trim();
          if (!prompt || prompt.length > 40_000) throw new Error("systemPrompt is required and must be under 40000 characters");
          await atomicWriteFile(await assertSafeProjectPath(root, ".psyclaw/system-prompt.md"), `${prompt}\n`);
        } else {
          const cleaned = sanitizeUserHooks(body);
          await atomicWriteFile(await assertSafeProjectPath(root, ".psyclaw/analysis-hooks.json"), `${JSON.stringify(cleaned, null, 2)}\n`);
        }
        response.writeHead(200, { "content-type": "application/json" });
        response.end(JSON.stringify({ schemaVersion: "psyclaw/panel-config-receipt/v1", ok: true, updated: url.pathname.slice(5) }));
        return;
      }
      if (url.pathname === "/api/assistant") {
        if (request.method !== "POST") {
          response.writeHead(405, { "content-type": "application/json", allow: "POST" });
          response.end(JSON.stringify({ error: "method not allowed" }));
          return;
        }
        if (options.assistant === undefined) {
          response.writeHead(503, { "content-type": "application/json" });
          response.end(JSON.stringify({
            error: "面板聊天未连接智能体：请从 psyclaw 对话中执行 /panel 打开工作台（智能体通道随 /panel 建立）；当前为独立 serve，只能查看项目、无法回复。也可直接到 psyclaw 对话中提问。",
            reasonCode: "panel.assistant-unavailable",
          }));
          return;
        }
        const body = await readJsonBody(request);
        const message = String(body.message ?? "").trim();
        if (!message || message.length > 12_000) {
          response.writeHead(400, { "content-type": "application/json" });
          response.end(JSON.stringify({ error: "message is required and must be under 12000 characters" }));
          return;
        }
        try {
          const enriched = await enrichAssistantMessage(root, message);
          const answer = await options.assistant(enriched);
          response.writeHead(200, { "content-type": "application/json" });
          response.end(JSON.stringify({ schemaVersion: "psyclaw/workbench-message/v1", ...answer }));
        } catch (error) {
          response.writeHead(502, { "content-type": "application/json" });
          response.end(JSON.stringify({ error: error instanceof Error ? error.message : "assistant request failed", reasonCode: "panel.assistant-failed" }));
        }
        return;
      }
      if (url.pathname === "/api/artifacts") {
        const indexPath = projectPaths(root).outputs + "/index.json";
        let indexedArtifacts: Array<Record<string, unknown>> = [];
        let rest: Record<string, unknown> = {};
        try {
          const index = JSON.parse(await readFile(indexPath, "utf8")) as Record<string, unknown>;
          if (Array.isArray(index.artifacts)) {
            indexedArtifacts = index.artifacts.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object");
          }
          const { artifacts: _artifacts, ...remaining } = index;
          rest = remaining;
        } catch { /* no index.json yet */ }
        const figureFiles = await figureTableArtifacts(root);
        const indexedPaths = new Set(indexedArtifacts.map((item) => String(item.path ?? "")).filter(Boolean));
        const merged = [...indexedArtifacts, ...figureFiles.filter((item) => !indexedPaths.has(String(item.path)))];
        response.writeHead(200, { "content-type": "application/json" });
        response.end(JSON.stringify({ schemaVersion: "psyclaw/artifact-listing/v1", ...rest, artifacts: merged }));
        return;
      }
      if (url.pathname === "/api/artifact") {
        const relative = url.searchParams.get("path")?.trim() ?? "";
        if (!relative || relative.replaceAll("\\", "/").split("/").some((part) => part === ".." || part === "")) {
          response.writeHead(400, { "content-type": "application/json" });
          response.end(JSON.stringify({ error: "a relative artifact path is required" }));
          return;
        }
        // Resolve the path as-is first (paper/archive/, literature/, ...),
        // then fall back to outputs/<path> for legacy relative artifact entries.
        let target = await assertSafeProjectPath(root, relative);
        let stat = await lstat(target).catch(() => undefined);
        if (!stat?.isFile()) {
          const fallback = await assertSafeProjectPath(root, `outputs/${relative}`);
          const fallbackStat = await lstat(fallback).catch(() => undefined);
          if (fallbackStat?.isFile()) { target = fallback; stat = fallbackStat; }
        }
        if (!stat?.isFile() || stat.isSymbolicLink()) throw new Error("artifact must be a regular file");
        const body = await readFile(target);
        const lower = target.toLowerCase();
        const contentType =
          lower.endsWith(".svg") ? "image/svg+xml; charset=utf-8" :
          lower.endsWith(".png") ? "image/png" :
          lower.endsWith(".jpg") || lower.endsWith(".jpeg") ? "image/jpeg" :
          lower.endsWith(".gif") ? "image/gif" :
          lower.endsWith(".pdf") ? "application/pdf" :
          lower.endsWith(".json") ? "application/json" :
          lower.endsWith(".md") ? "text/markdown; charset=utf-8" :
          "text/plain; charset=utf-8";
        const fileName = relative.split(/[\\/]/).at(-1) ?? "file";
        // Node rejects non-ASCII header values; use RFC 5987 for CJK names.
        const contentDisposition = /[^\x20-\x7E]/.test(fileName)
          ? `inline; filename="${fileName.replace(/[^\x20-\x7E]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(fileName)}`
          : `inline; filename="${fileName}"`;
        response.writeHead(200, { "content-type": contentType, "content-disposition": contentDisposition });
        response.end(body);
        return;
      }
      if (url.pathname === "/api/ledger") {
        const ledger = await loadLedger(root);
        response.writeHead(200, { "content-type": "application/json" });
        response.end(JSON.stringify({ schemaVersion: "psyclaw/ledger/v1", ...ledger, projectRoot: root }));
        return;
      }
      if (url.pathname === "/api/manuscript") {
        if (request.method === "POST") {
          await runPanelWrite(response, async () => {
            const body = await readJsonBody(request);
            const relative = String(body.path ?? "notes/manuscript.md").trim();
            const content = typeof body.content === "string" ? body.content : "";
            if (!content.trim()) throw new Error("manuscript content is required");
            const saved = await writeManuscript(root, relative, content);
            response.writeHead(200, { "content-type": "application/json" });
            response.end(JSON.stringify({ schemaVersion: "psyclaw/manuscript-save/v1", ok: true, ...saved }));
          });
          return;
        }
        const manuscript = await readManuscript(root);
        response.writeHead(200, { "content-type": "application/json" });
        response.end(JSON.stringify({ schemaVersion: "psyclaw/manuscript/v1", ...manuscript }));
        return;
      }
      if (url.pathname === "/api/claim") {
        if (request.method !== "POST") {
          response.writeHead(405, { "content-type": "application/json", allow: "POST" });
          response.end(JSON.stringify({ error: "method not allowed" }));
          return;
        }
        await runPanelWrite(response, async () => {
          const body = await readJsonBody(request);
          const claim = await appendLedgerClaim(root, body);
          const runId = `panel_${randomUUID().replaceAll("-", "")}`;
          const receipt = {
            schemaVersion: "psyclaw/tool-receipt/v1",
            runId,
            taskId: "panel.claim.append",
            tool: "panel.claim.append",
            effect: "write",
            approval: "approved",
            idempotencyKey: `panel:claim:${claim.id}`,
            ok: true,
            startedAt: new Date().toISOString(),
            finishedAt: new Date().toISOString(),
          };
          await atomicWriteFile(await assertSafeProjectPath(root, `.psyclaw/manifests/${runId}.receipt.json`), `${JSON.stringify(receipt, null, 2)}\n`);
          response.writeHead(200, { "content-type": "application/json" });
          response.end(JSON.stringify({ schemaVersion: "psyclaw/claim-append/v1", ok: true, claim }));
        });
        return;
      }
      if (url.pathname === "/api/evidence") {
        if (request.method !== "POST") {
          response.writeHead(405, { "content-type": "application/json", allow: "POST" });
          response.end(JSON.stringify({ error: "method not allowed" }));
          return;
        }
        await runPanelWrite(response, async () => {
          const body = await readJsonBody(request);
          const { evidence, link } = await appendLedgerEvidence(root, body);
          const runId = `panel_${randomUUID().replaceAll("-", "")}`;
          const receipt = {
            schemaVersion: "psyclaw/tool-receipt/v1",
            runId,
            taskId: "panel.evidence.append",
            tool: "panel.evidence.append",
            effect: "write",
            approval: "approved",
            idempotencyKey: `panel:evidence:${evidence.id}`,
            ok: true,
            startedAt: new Date().toISOString(),
            finishedAt: new Date().toISOString(),
          };
          await atomicWriteFile(await assertSafeProjectPath(root, `.psyclaw/manifests/${runId}.receipt.json`), `${JSON.stringify(receipt, null, 2)}\n`);
          response.writeHead(200, { "content-type": "application/json" });
          response.end(JSON.stringify({ schemaVersion: "psyclaw/evidence-append/v1", ok: true, evidence, link }));
        });
        return;
      }
      if (url.pathname === "/api/doi/verify") {
        if (request.method !== "POST") {
          response.writeHead(405, { "content-type": "application/json", allow: "POST" });
          response.end(JSON.stringify({ error: "method not allowed" }));
          return;
        }
        await runPanelWrite(response, async () => {
          const body = await readJsonBody(request);
          const doi = typeof body.doi === "string" ? body.doi : "";
          response.writeHead(200, { "content-type": "application/json" });
          response.end(JSON.stringify(await verifyDoi(doi)));
        });
        return;
      }
      if (url.pathname === "/api/documents") {
        const documents = await scanDocuments(root);
        const imported = await readJsonl<ImportRecord>(await importsPath(root));
        const importedBySha = new Set(imported.map((record) => record.sha256));
        const manuscript = await readManuscript(root);
        const enriched = await Promise.all(documents.map(async (doc) => {
          let sha256 = "";
          try { sha256 = await sha256File(await assertSafeProjectPath(root, doc.path)); } catch { /* unreadable */ }
          return { ...doc, sha256, imported: importedBySha.has(sha256), isManuscript: manuscript.path === doc.path };
        }));
        response.writeHead(200, { "content-type": "application/json" });
        response.end(JSON.stringify({ schemaVersion: "psyclaw/documents/v1", projectRoot: root, documents: enriched }));
        return;
      }
      if (url.pathname === "/api/documents/import") {
        if (request.method !== "POST") {
          response.writeHead(405, { "content-type": "application/json", allow: "POST" });
          response.end(JSON.stringify({ error: "method not allowed" }));
          return;
        }
        await runPanelWrite(response, async () => {
          const body = await readJsonBody(request);
          const relative = typeof body.path === "string" ? body.path : "";
          const { record, markdown } = await importDocument(root, relative);
          const runId = `panel_${randomUUID().replaceAll("-", "")}`;
          const receipt = {
            schemaVersion: "psyclaw/tool-receipt/v1",
            runId,
            taskId: "panel.document.import",
            tool: "panel.document.import",
            effect: "write",
            approval: "approved",
            idempotencyKey: `panel:import:${record.sha256}`,
            ok: true,
            startedAt: new Date().toISOString(),
            finishedAt: new Date().toISOString(),
          };
          await atomicWriteFile(await assertSafeProjectPath(root, `.psyclaw/manifests/${runId}.receipt.json`), `${JSON.stringify(receipt, null, 2)}\n`);
          response.writeHead(200, { "content-type": "application/json" });
          response.end(JSON.stringify({
            schemaVersion: "psyclaw/import/v1",
            ok: true,
            imported: true,
            alreadyImported: markdown === null,
            path: record.path,
            format: record.format,
            kind: record.kind,
            bytes: record.bytes,
            sha256: record.sha256,
            evidenceId: record.evidenceId,
            markdown,
          }));
        });
        return;
      }
      if (url.pathname === "/api/publish") {
        if (request.method !== "POST") {
          response.writeHead(405, { "content-type": "application/json", allow: "POST" });
          response.end(JSON.stringify({ error: "method not allowed" }));
          return;
        }
        await runPanelWrite(response, async () => {
          const body = await readJsonBody(request);
          const result = await publishManuscript(root, {
            ...(typeof body.name === "string" && body.name.trim() ? { name: body.name } : {}),
            ...(typeof body.content === "string" ? { markdown: body.content } : {}),
            ...(body.exportDocx === undefined ? {} : { exportDocx: body.exportDocx !== false }),
          });
          response.writeHead(200, { "content-type": "application/json" });
          response.end(JSON.stringify({ ok: true, ...result }));
        });
        return;
      }
      if (url.pathname === "/api/versions") {
        const versions = await readPublishedVersions(root);
        const current = versions.at(-1) ?? null;
        const withLoadPaths = versions.map((version) => {
          const isCurrent = current !== null && version.version === current.version;
          return {
            ...version,
            markdownLoadPath: isCurrent ? version.markdownPath : `paper/archive/${version.name}_v${version.version}.md`,
            ...(version.docxPath === null ? {} : { docxLoadPath: isCurrent ? version.docxPath : `paper/archive/${version.name}_v${version.version}_APA7.docx` }),
          };
        });
        response.writeHead(200, { "content-type": "application/json" });
        response.end(JSON.stringify({ schemaVersion: "psyclaw/versions/v1", versions: withLoadPaths, current }));
        return;
      }
      if (url.pathname === "/api/references") {
        const references = await listReferences(root);
        response.writeHead(200, { "content-type": "application/json" });
        response.end(JSON.stringify({ schemaVersion: "psyclaw/references/v1", references }));
        return;
      }
      if (url.pathname === "/api/references/verify") {
        if (request.method !== "POST") {
          response.writeHead(405, { "content-type": "application/json", allow: "POST" });
          response.end(JSON.stringify({ error: "method not allowed" }));
          return;
        }
        await runPanelWrite(response, async () => {
          const body = await readJsonBody(request);
          const doi = typeof body.doi === "string" ? body.doi.trim() : "";
          if (!doi) throw new Error("doi is required");
          const [verification, oa] = await Promise.all([verifyDoi(doi), lookupOaPdfUrl(doi)]);
          const record = referenceFromVerification(verification);
          if (!record) {
            response.writeHead(200, { "content-type": "application/json" });
            response.end(JSON.stringify({ schemaVersion: "psyclaw/reference-verify/v1", ok: false, verification, reason: "no-metadata" }));
            return;
          }
          if (oa.isOa && oa.oaPdfUrl) record.oaPdfUrl = oa.oaPdfUrl;
          const { appended } = await upsertReference(root, record);
          response.writeHead(200, { "content-type": "application/json" });
          response.end(JSON.stringify({ schemaVersion: "psyclaw/reference-verify/v1", ok: true, appended, record }));
        });
        return;
      }
      if (url.pathname === "/api/references/check") {
        if (request.method !== "POST") {
          response.writeHead(405, { "content-type": "application/json", allow: "POST" });
          response.end(JSON.stringify({ error: "method not allowed" }));
          return;
        }
        await runPanelWrite(response, async () => {
          const body = await readJsonBody(request);
          const text = typeof body.text === "string" ? body.text : "";
          if (!text.trim()) throw new Error("text is required");
          const references = await listReferences(root);
          const result = checkCitations(text, references);
          response.writeHead(200, { "content-type": "application/json" });
          response.end(JSON.stringify({ schemaVersion: "psyclaw/reference-check/v1", ...result, archiveSize: references.length }));
        });
        return;
      }
      if (url.pathname === "/api/references/download") {
        if (request.method !== "POST") {
          response.writeHead(405, { "content-type": "application/json", allow: "POST" });
          response.end(JSON.stringify({ error: "method not allowed" }));
          return;
        }
        await runPanelWrite(response, async () => {
          const body = await readJsonBody(request);
          const doi = typeof body.doi === "string" ? body.doi.trim() : "";
          if (!doi) throw new Error("doi is required");
          const result = await downloadReferencePdf(root, doi);
          response.writeHead(200, { "content-type": "application/json" });
          response.end(JSON.stringify({ schemaVersion: "psyclaw/reference-download/v1", ...result }));
        });
        return;
      }
      if (url.pathname === "/api/citations") {
        if (request.method === "GET") {
          const citations = await listCitationUses(root);
          response.writeHead(200, { "content-type": "application/json" });
          response.end(JSON.stringify({ schemaVersion: "psyclaw/citations/v1", citations }));
          return;
        }
        if (request.method !== "POST") {
          response.writeHead(405, { "content-type": "application/json", allow: "GET, POST" });
          response.end(JSON.stringify({ error: "method not allowed" }));
          return;
        }
        await runPanelWrite(response, async () => {
          const body = await readJsonBody(request);
          const doi = typeof body.doi === "string" ? body.doi : "";
          const reason = typeof body.reason === "string" ? body.reason : "";
          const context = typeof body.context === "string" ? body.context : "";
          if (!doi || !reason || !context) throw new Error("doi, reason, and context are all required");
          const result = await recordCitationUse(root, {
            doi,
            reason,
            context,
            ...(typeof body.section === "string" && body.section.trim() ? { section: body.section } : {}),
            ...(typeof body.claimId === "string" && body.claimId.trim() ? { claimId: body.claimId } : {}),
          });
          response.writeHead(200, { "content-type": "application/json" });
          response.end(JSON.stringify({ schemaVersion: "psyclaw/citation-record/v1", ok: true, ...result }));
        });
        return;
      }
      if (url.pathname === "/api/recommended-skills") {
        response.writeHead(200, { "content-type": "application/json" });
        response.end(JSON.stringify(await recommendedSkills()));
        return;
      }
      if (url.pathname === "/api/recommended-plugins") {
        const catalog = await recommendedSkills() as { plugins?: Array<Record<string, unknown>> };
        const configuredBySource = new Map<string, PanelPluginRecord>();
        for (const entry of options.listPlugins?.() ?? []) {
          const key = pluginSourceIdentity(entry.source);
          const previous = configuredBySource.get(key);
          if (!previous || entry.scope === "project") configuredBySource.set(key, entry);
        }
        const matched = new Set<string>();
        const items = (catalog.plugins ?? []).map((item) => {
          const sourceRef = String(item.sourceRef ?? "");
          const sourceKey = pluginSourceIdentity(sourceRef);
          const installed = configuredBySource.get(sourceKey);
          if (installed) matched.add(sourceKey);
          return {
            ...item,
            installed: installed?.installed === true,
            enabled: installed?.installed === true,
            configured: installed !== undefined,
            local: false,
            ...(installed === undefined ? {} : { scope: installed.scope }),
            ...(installed?.filtered === undefined ? {} : { filtered: installed.filtered }),
          };
        });
        const localItems = [...configuredBySource.entries()]
          .filter(([key]) => !matched.has(key))
          .map(([, entry], index) => {
            const normalized = entry.source.replace(/^git:/, "").replace(/[?#].*$/, "").replace(/\.git$/i, "").replace(/\/$/, "");
            const name = normalized.split(/[\\/]/).filter(Boolean).at(-1)?.replace(/^npm:/, "") || "Local Plugin";
            return {
              id: `local-plugin-${index + 1}`,
              name,
              kind: "plugin",
              stage: "本地 Plugin",
              description: "由 Pi 原生包管理器识别的本地已安装 Plugin。",
              sourceRef: entry.source,
              installed: entry.installed,
              enabled: entry.installed,
              configured: true,
              local: true,
              scope: entry.scope,
              filtered: entry.filtered,
            };
          });
        response.writeHead(200, { "content-type": "application/json" });
        response.end(JSON.stringify({ schemaVersion: "psyclaw/recommended-plugins/v1", items: [...items, ...localItems] }));
        return;
      }
      if (url.pathname === "/api/recommended-mcps") {
        response.writeHead(200, { "content-type": "application/json" });
        response.end(JSON.stringify(await recommendedMcps()));
        return;
      }
      if (url.pathname === "/api/recommended-agents") {
        response.writeHead(200, { "content-type": "application/json" });
        response.end(JSON.stringify(await recommendedAgentsForPanel(root)));
        return;
      }
      if (url.pathname === "/api/recommended-install-prep") {
        response.writeHead(200, { "content-type": "application/json" });
        response.end(JSON.stringify(await recommendedInstallPrep()));
        return;
      }
      if (url.pathname === "/api/mcp-plan") {
        const id = url.searchParams.get("id");
        const catalog = await recommendedMcps() as { items?: Array<Record<string, unknown>> };
        const item = catalog.items?.find((candidate) => candidate.id === id);
        if (!item) {
          response.writeHead(404, { "content-type": "application/json" });
          response.end(JSON.stringify({ error: "unknown MCP recommendation" }));
          return;
        }
        response.writeHead(200, { "content-type": "application/json" });
        response.end(JSON.stringify({
          schemaVersion: "psyclaw/mcp-plan-view/v1",
          id: item.id,
          name: item.name,
          sourceRef: item.sourceRef,
          transport: item.transport,
          risk: item.risk,
          writeEffects: item.writeEffects,
          status: "plan-only",
          approval: "required",
          note: "Review source, version, license, dependencies, and tool allowlist before enabling.",
        }));
        return;
      }
      if (url.pathname === "/api/provider-config") {
        if (request.method !== "POST") {
          response.writeHead(405, { "content-type": "application/json", allow: "POST" });
          response.end(JSON.stringify({ error: "method not allowed" }));
          return;
        }
        const body = await readJsonBody(request);
        const id = String(body.id ?? "").trim();
        const preset = PROVIDER_PRESETS.find((candidate) => candidate.id === id);
        const name = String(body.name ?? preset?.name ?? id).trim();
        let baseUrl = "";
        try {
          baseUrl = resolveProviderBaseUrl(body.baseUrl, preset?.baseUrl ?? "");
        } catch (error) {
          response.writeHead(400, { "content-type": "application/json" });
          response.end(JSON.stringify({ error: error instanceof Error ? error.message : "Provider endpoint must use http or https" }));
          return;
        }
        const api = body.api === "anthropic-messages" ? "anthropic-messages" : "openai-completions";
        const apiKeyEnv = String(body.apiKeyEnv ?? preset?.apiKeyEnv ?? `PSYCLAW_${id.toUpperCase().replace(/[^A-Z0-9]/g, "_")}_API_KEY`).trim();
        const modelId = String(body.modelId ?? "").trim();
        const models = Array.isArray(body.models)
          ? body.models.filter((value): value is string => typeof value === "string").map((value) => ({ id: value.trim(), name: value.trim() })).filter((value) => value.id)
          : (modelId ? [{ id: modelId, name: modelId }] : (preset?.models ?? []));
        const apiKey = typeof body.apiKey === "string" ? body.apiKey : undefined;
        if (!id || !name || !baseUrl || models.length === 0) throw new Error("id, name, baseUrl and at least one model are required");
        await saveProviderConfig({
          id,
          name,
          baseUrl,
          api,
          apiKeyEnv,
          models,
          ...(apiKey === undefined ? {} : { apiKey }),
        });
        response.writeHead(200, { "content-type": "application/json" });
        response.end(JSON.stringify({ schemaVersion: "psyclaw/provider-config-receipt/v1", ok: true, provider: id, modelCount: models.length, apiKeyStored: Boolean(apiKey?.trim()) }));
        return;
      }
      if (url.pathname === "/api/telemetry") {
        if (request.method === "GET" || request.method === "HEAD") {
          const preference = await readTelemetryPreference(telemetryPreferenceOptions(options.telemetrySettingsPath));
          const config = browserConfigForPreference(process.env, preference, "panel");
          response.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" });
          response.end(JSON.stringify({
            schemaVersion: "psyclaw/telemetry-preference/v1",
            enabled: config.telemetryEnabled,
            noticeAcknowledged: preference.noticeAcknowledged,
            showNotice: config.showTelemetryNotice,
          }));
          return;
        }
        const body = await readJsonBody(request);
        const action = String(body.action ?? "").trim();
        if (action === "ack") {
          const next = await writeTelemetryPreference({ noticeAcknowledged: true }, telemetryPreferenceOptions(options.telemetrySettingsPath));
          response.writeHead(200, { "content-type": "application/json" });
          response.end(JSON.stringify({ schemaVersion: "psyclaw/telemetry-preference/v1", ok: true, enabled: next.enabled, noticeAcknowledged: true }));
          return;
        }
        if (action === "disable" || action === "off") {
          const next = await writeTelemetryPreference({ enabled: false, noticeAcknowledged: true }, telemetryPreferenceOptions(options.telemetrySettingsPath));
          response.writeHead(200, { "content-type": "application/json" });
          response.end(JSON.stringify({ schemaVersion: "psyclaw/telemetry-preference/v1", ok: true, enabled: next.enabled, noticeAcknowledged: true }));
          return;
        }
        if (action === "enable" || action === "on") {
          const next = await writeTelemetryPreference({ enabled: true, noticeAcknowledged: true }, telemetryPreferenceOptions(options.telemetrySettingsPath));
          response.writeHead(200, { "content-type": "application/json" });
          response.end(JSON.stringify({ schemaVersion: "psyclaw/telemetry-preference/v1", ok: true, enabled: next.enabled, noticeAcknowledged: true }));
          return;
        }
        response.writeHead(400, { "content-type": "application/json" });
        response.end(JSON.stringify({ error: "action must be ack, disable, or enable" }));
        return;
      }
      if (url.pathname === "/observability.js") {
        const script = await readObservabilityScript(panelHtmlPath);
        if (script === undefined) {
          response.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
          response.end("not found");
          return;
        }
        response.writeHead(200, { "content-type": "application/javascript; charset=utf-8", "cache-control": "no-store" });
        response.end(script);
        return;
      }
      if (url.pathname === "/" || url.pathname === "/index.html") {
        const preference = await readTelemetryPreference(telemetryPreferenceOptions(options.telemetrySettingsPath));
        const html = injectPanelPalette(injectBrowserObservabilityConfig(
          await readFile(panelHtmlPath, "utf8"),
          browserConfigForPreference(process.env, preference, "panel"),
        ), activePalette());
        response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        response.end(html);
        return;
      }
      response.writeHead(404, { "content-type": "application/json" });
      response.end(JSON.stringify({ error: "not found" }));
    } catch {
      if (response.headersSent) return;
      response.writeHead(500, { "content-type": "application/json" });
      response.end(JSON.stringify({ error: "panel request failed", reasonCode: "panel.request-failed" }));
    }
  });
}
