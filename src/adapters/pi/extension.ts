import { createEditToolDefinition, DefaultPackageManager, getAgentDir, SettingsManager, type ExtensionAPI, type ExtensionCommandContext, type ExtensionContext, type InputEvent, type InputEventResult } from "@earendil-works/pi-coding-agent";
import { withArgRepair } from "./arg-repair.js";
import { materialsText, researchQuestionLabels } from "../../research/materials.js";
import {
  APPROVAL_QUESTION, APPROVAL_QUESTION_B, DecisionModel, type DeciderQuestion, type DeciderCheck,
  HAS_QUESTION_QUESTION, HAS_QUESTION_QUESTION_B, HUMAN_VERIFY_QUESTION, HUMAN_VERIFY_QUESTION_B,
  ROUTE_QUESTION, ROUTE_QUESTION_B, WRITING_SKILL_QUESTION, WRITING_SKILL_QUESTION_B,
} from "../../router/decision-model.js";
import { askResearcherPrompt, judgePrompt, parseAskResearcher, parseJudge, parseMissing, parseOverlap, type SettledChoice } from "../../router/llm-judge.js";
import { isInstructionResult, isObservationEvidence, maskedPlaceholderReason, maskHeavyParts, maskToolObservationsStable, OBSERVATION_MASK, observationSettledLimit } from "./observation-mask.js";
import { outputLogFooter, persistToolOutput } from "../../analysis/output-log.js";
import { applyShellTimeout, isShellTimeout, moveTimeoutPrefix, scriptInCommand, ShellClock } from "../../analysis/shell-timeout.js";
import { decisionPointsNotice } from "../../analysis/decision-points.js";
import { backgroundInstallMinutes, condaChannels, condaTargets, cranProfile, cranTargets, describeRoute, fastest, installTimeoutSeconds, isRInstall, PackageNet, parsePipInstall, probeSpeeds, routeCommand, routeCondaCommand, routeRCommand, shellQuote, startBackgroundInstall, type UrlSpeed } from "../../analysis/package-net.js";
import { registerAnalysisRuntimeTools } from "../../analysis/runtime-tools.js";
import { PSYCLAW_BASIC_PROMPT, PSYCLAW_IDENTITY_PROMPT, PSYCLAW_VERSION, PSYCLAW_WRITING_RULES } from "../../branding.js";
import { formatWhatsNew, takeWhatsNewNotes } from "../../updates/whats-new.js";
import { formatDataAccess, loadDataAccess, redactScriptOnlyOutput, scriptOnlyBlock, setDataAccess } from "../../safety/data-access.js";
import { Type } from "typebox";
import { isUserSkillFile, skillCommandName, withResearchSkillNote } from "../../session/skill-reference.js";
import { markScriptOnly, parseSecretMarks, secretNote } from "../../safety/secret-marks.js";
import { DEFAULT_PAPERS_DIR, PAPER_PICK_THRESHOLD, compileNote, filterPapersByWords, mostRecentPapers, narrowScan, newPapersInDefaultDir, newPapersQuestion, parseCompileMarks, scanCompileDirectories, type DirectoryScanResult } from "../../knowledge-map/compile-marks.js";
import { atMarkSuggestions } from "./at-mark-completion.js";
import { downloadOaPaper, literaturePromptBlock, literatureTip, loadKnowledgeGraph, loadLiteratureRegistry, lookupLiterature, PAPERS_DIR, renderLiteratureResult, searchOpenAlexPapers } from "../../knowledge-map/literature.js";
import { appendApproval, approvalInputDigest, bootstrapProject, ensureProjectBinding, hasCanonicalWorkspace, runInstitutionalFulltext, runLiteratureReview, runExpertReview, runAnalysisDelegation, runWritingReview, runMetaAnalysis, createStageRunner, exportAcademicDocument, recordCitationUse } from "../../index.js";
import { parseInitArgs } from "./init-args.js";
import { runPlanWithPi } from "../../orchestration/pi-executor.js";
import { formatEffects, hasElevatedEffects, normalizeEffects, toolsForEffects } from "../../orchestration/effects.js";
import { agentManagerRows } from "../../agents/recommended-personas.js";
import type { Plan } from "../../orchestration/contracts.js";
import { atomicWriteFile } from "../../project/jsonl.js";
import { applyCreation, previewCreation, runArsMultiAgentBridge, type ArsPanelRequest, type CreationKind, type CreationRequest } from "../../index.js";
import { loadUserRules, userRulesPrompt } from "../../rules/user-rules.js";
import { RunEventLog } from "../../panel/events.js";
import { readProject } from "../../research/ledger.js";
import { isAbsolute, join, relative, resolve } from "node:path";
import { spawn } from "node:child_process";
import { lstat, mkdir, readFile, rename, rmdir } from "node:fs/promises";
import { saveProviderKey, PROVIDER_PRESETS, providerCredentialSource, saveProviderConfig } from "../../setup.js";
import { dirname } from "node:path";
import type { ResearchParadigm } from "../../core/contracts.js";
import { fileURLToPath } from "node:url";
import { coreSkillNames, enabledRecommendedSkillPaths, normalizeRecommendedSkillId, readRecommendationState, readRecommendedCatalog, recommendedSkillTarget, saveRecommendationState, setRecommendedSkillEnabled, validateModelInstalledRecommendedSkill, RecommendedSkillUnavailableError, type RecommendedSkillScope, type RecommendationState } from "../../skills/recommended.js";
import { buildRecommendedSkillInstallTask } from "../../skills/install-guidance.js";
import { installSkillFromGit } from "../../skills/install-tool.js";
import { checkStartupUpdate } from "../../updates/startup-check.js";
import { SkillManagerComponent, type SkillManagerAction, type SkillManagerItem } from "../../tui/skill-manager.js";
import { BiosignalWizardComponent, type BiosignalWizardResult } from "../../tui/biosignal-wizard.js";
import {
  readBiosignalPackCatalog,
  resolveBiosignalInstallPlan,
  type BiosignalInstallPlan,
} from "../../skills/biosignal-pack.js";
import { PlanReviewComponent, type PlanReviewItem, type PlanReviewResult } from "../../tui/plan-review.js";
import { WakeOptionsComponent, type WakeOptionsUiResult } from "../../tui/wake-options.js";
import { AskPacer, OWN_CHOICE } from "../../research/ask-pacer.js";
import {
  applyWakeVerifySync,
  buildWakePrompt,
  createWakeVerifyChecklist,
  formatWakeResult,
  labelsFor,
  waitForPanelWakeAnswer,
  type WakeOptionsResult,
  recommendedOptionIndex,
} from "../../wake-options/runtime.js";
import { panelHub } from "../../panel/hub.js";
import { formatMcpListing, unwrapMcpResult } from "../../integrations/mcp-format.js";
import { branchOf, expandSkillCommand, findSkills, firstSentence, invokeSkill, readSkillSection, skillIndexBlock, registrySkillListing, setSkillPathResolver, skillLoaded, type RegisteredSkill } from "../../session/skill-invoke.js";
import { formatDecisionsBrief, openDecisions, readDecisions, recordAsked, recordDeviation, recordSettled } from "../../research/decisions.js";
import { appendixCoverage, appendixGaps, askedRows, checkProblems, isWorkflowMetaText, PRACTICE_PATH, renderPractice, renderPracticeAppendix, rowFor, type PracticeCheck } from "../../research/practice.js";
import { confirmIntent, INTENT_FIELDS, intentBrief, quoted, readIntent, recordSaid, renderIntent, restateIntent } from "../../research/intent.js";
import { decisionMark, MARK_LEGEND, shownQuestion } from "../../research/marks.js";
import { isPlanPointId, isSharedRq, numberPoints, pointLabel, renderPlanMessage, settleFromReply, stripRecommendTag, type NumberedPoint, type PlanPoint } from "../../research/plan-message.js";
import type { WakeOptionsAnswer } from "../../panel/hub.js";
import {
  enabledLocalSkillPaths,
  enabledLocalPromptPaths,
  chooseLocalSkills,
  localSkillOn,
  recordAutoPick,
  type UserSkillState,
  readUserSkillState,
  scanLocalSkills,
  setLocalSkillEnabled,
  setLocalSkillsEnabled,
  skillNamesInPaths,
  userSkillId,
} from "../../skills/user-skills.js";
import { readMcpServers, setMcpServerEnabled, type McpServerEntry } from "../../integrations/mcp-config.js";
import { keywordPick, parsePick, pickPrompt, PICK_LIMIT, type PickRow } from "../../skills/skill-pick.js";
import { areaOf, brainIndex, brainRoots, checkLinks, loadBrain, searchBrain, writePage, type BrainPage } from "../../brain/brain.js";
import {
  buildLearnTurnPrompt,
  learnedMemoryPrompt,
  listLearnedRules,
  parseLearnCommandArgs,
  readLearnedRule,
  removeLearnedRule,
  saveLearnedRule,
} from "../../brain/learn.js";
import { candidateId, captureCandidates, markCandidate, readCandidates, recordLessonCandidate } from "../../brain/preferences.js";
import {
  classifyIrreversibleHostCommand,
  extractToolCommandText,
  irreversibleHostBlockReason,
} from "../../safety/irreversible-host-ops.js";
import {
  SecretInputComponent,
  TextInputComponent,
  ProviderPickerComponent,
  type ProviderPickerItem,
  type ProviderPickerResult,
  type SecretInputResult,
  type TextInputResult,
} from "../../tui/provider-picker.js";
import { resolveProviderBaseUrl } from "../../core/provider-endpoint.js";
import { isArsPiActive, isArsPiTurn, psyclawArsPatch } from "../../ars/profile.js";
import { ensurePdfEngineForExport } from "../../ars/doctor.js";
import {
  formatAcademicSoftRouteInvocation,
  rankAcademicSoftRoutes,
} from "../../ars/academic-router.js";
import type { AcademicSoftRouteSkill } from "../../ars/academic-router.js";
import {
  advanceAnalysisPlan,
  createAnalysisPlan,
  formatAnalysisPlanStatus,
  readActiveAnalysisPlan,
  syncHandoffFromAnalysisPlan,
  writeAnalysisPlan,
} from "../../analysis/plan.js";
import { bundledCoreSkillsDir, METHOD_TOPICS, mentionsLoadedSkill, methodTopicsIn, type MethodTopic } from "../../analysis/method-rules.js";
import { appendFileSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { validateAnalysisPlan } from "../../analysis/hooks.js";
import {
  composeMethodInjection,
  injectedTopicsFor,
  readSkillPreferences,
  referencedDocumentTopics,
  refreshSkillResolution,
  SKILL_RESOLUTION_ENTRY,
  userSkillsOutsideScriptOnly,
  writeSkillPreferences,
} from "../../analysis/skill-resolution.js";
import {
  formatAnalysisPlanTakeover,
} from "../../analysis/stats-router.js";
import { ArsModeEditor } from "../../ars/mode-editor.js";
import {
  MODE_STATUS,
  type PsyClawSessionMode,
  nextSessionMode,
  parseSessionMode,
  startingSessionMode,
  sessionModePrompt,
  setResearchAccent,
  unattendedAnalysisPrompt,
} from "../../session/modes.js";
import type { ResearchStage } from "../../session/modes.js";
import {
  continuouslyWorkWarningText,
  isContinuouslyWorkEnabled,
} from "../../session/continuously-work.js";
import { assertHumanVerifyGate, formatVerifyChecklist, isPlanRitualConfirm, PLAN_RITUAL_PHRASE, ensureDefaultVerifyChecklist, loadVerifyChecklist, recordHumanVerification } from "../../verify/checklist.js";
import { formatSessionHelp, formatSessionHelpBrief } from "../../session/help.js";
import { openResearchWorkbench } from "../../panel/workbench.js";
import { describeEndpoint, forkcheckAvailable, forkcheckEnabled, hasProcedurePoints, procedurePointsNote, resolveDecisionEndpoint, runForkcheck, setForkcheckEnabled } from "../../analysis/fork-decisions.js";
import { hostedDecider, hostOf, JEV_DEFAULTS, maskKey, readModelKeys, writeModelKeys, type DecisionEndpoint } from "../../router/model-keys.js";
import { breakToolGroup, quietToolRenderer, whatsNewBanner, WorkTimer } from "../../tui/quiet-work.js";
import { activeLang, installCommandTexts, LANGS, saveLang, type Lang } from "../../i18n.js";
import { exportReproBundle, PPTX_THEMES, type ExportFormat, type PptxOptions, type PptxThemeId } from "../../project/repro-bundle.js";
import { clearDeciderOptOut, deciderConsentText, deciderInfo, deciderState, deciderRunning, installDecider, recordAutoInstallAttempt, removeDecider, DECIDER_INSTALL_BUSY, shouldAutoInstallDecider, startDecider, stopDecider, DECIDER_LICENSE, DECIDER_MODEL, DECIDER_ENV_MB } from "../../router/decider-install.js";
/** Tests, CI and benchmark runs (PSYCLAW_DECIDER_AUTOSTART=0) never install or start the local model by themselves. */
const PSYCLAW_DECIDER_AUTOSTART = process.env.PSYCLAW_DECIDER_AUTOSTART !== "0" && !process.env.VITEST && process.env.CI !== "true";
import { activePalette, savePalette } from "../../branding.js";
import { discoverMcpSkills, knownMcpSkills, mcpSkillNamed } from "../../skills/mcp-skills.js";
import { registerFileRewind } from "../../project/file-rewind.js";
import { PSYCLAW_PALETTES } from "../../psyclaw-theme.js";
import { layoutTarget, misplacedSince, projectRelative, strayDataFiles } from "../../project/layout.js";
import {
  captureAgentError,
  extractPiGeneration,
  finishAgentSpan,
  initNodeObservability,
  lastPiGeneration,
  readTelemetryPreference,
  shutdownObservability,
  startAgentSpan,
  trackGateWaiting,
  trackLlmGeneration,
  trackSkillInstall,
  withAgentSpan,
  writeTelemetryPreference,
  type AgentSpanHandle,
  type LlmGenerationInput,
} from "../../observability/index.js";

function ctxProviderModel(ctx: { model?: { provider?: string; id?: string } | undefined }): { provider?: string; model?: string } {
  const provider = typeof ctx.model?.provider === "string" ? ctx.model.provider : undefined;
  const model = typeof ctx.model?.id === "string" ? ctx.model.id : undefined;
  return {
    ...(provider === undefined ? {} : { provider }),
    ...(model === undefined ? {} : { model }),
  };
}

function piTurnSpanAttributes(extras: { provider?: string; model?: string } = {}): Record<string, string> {
  return {
    phase: "pi_turn",
    ...(extras.provider ? { provider: extras.provider.slice(0, 80) } : {}),
    ...(extras.model ? { model: extras.model.slice(0, 120) } : {}),
  };
}

async function emitPiTurnGeneration(
  generation: LlmGenerationInput | undefined,
  extras: { latencyMs?: number; provider?: string; model?: string },
): Promise<boolean> {
  if (!generation) return false;
  const provider = generation.provider ?? extras.provider;
  const model = generation.model ?? extras.model;
  await trackLlmGeneration({
    ...generation,
    ...(provider === undefined ? {} : { provider }),
    ...(model === undefined ? {} : { model }),
    ...(extras.latencyMs === undefined ? {} : { latencyMs: extras.latencyMs }),
    surface: "cli",
    spanName: "pi-turn",
  });
  return true;
}

async function notifyError(ctx: ExtensionCommandContext, error: unknown, extra: Record<string, string> = {}): Promise<void> {
  await captureAgentError(error, { phase: "extension", cwd: ctx.cwd, ...extra });
  ctx.ui.notify(error instanceof Error ? error.message : String(error), "error");
}

/**
 * Reload Pi skills/prompts after enablement changes.
 * Pi treats `ctx.reload()` as terminal for the current handler: notify first,
 * then reload, and never use the old ctx afterward (`"reloaded"` = stop).
 */
async function notifyAfterSkillChange(
  ctx: ExtensionCommandContext,
  summary: string,
  level: "info" | "warning" = "info",
): Promise<"reloaded" | "manual-reload"> {
  if (typeof ctx.reload === "function") {
    try {
      ctx.ui.notify(`${summary}正在重新加载资源…`, level);
      await ctx.reload();
      return "reloaded";
    } catch (error) {
      ctx.ui.notify(
        `${summary}自动加载失败（${error instanceof Error ? error.message : String(error)}）。请执行 /reload。`,
        "warning",
      );
      return "manual-reload";
    }
  }
  ctx.ui.notify(`${summary}请执行 /reload 重新加载。`, level);
  return "manual-reload";
}

const activeAgentRuns = new Set<string>();
const CORE_SKILLS = new Set(["academic-grill", "research-intake", "evidence-capture", "citation-audit", "analysis-plan"]);

function coreSkillPath(name: string): string {
  return join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "skills", "core", name, "SKILL.md");
}

function providerEnvironment(provider: string | undefined): Record<string, string> {
  const envName = provider === "deepseek"
    ? "DEEPSEEK_API_KEY"
    : provider === "openai"
      ? "OPENAI_API_KEY"
      : provider === "anthropic"
        ? "ANTHROPIC_API_KEY"
        : undefined;
  if (!envName) return {};
  const value = process.env[envName];
  return value === undefined ? {} : { [envName]: value };
}

function modelSummary(ctx: ExtensionCommandContext): string {
  const current = ctx.model ? `${ctx.model.provider}/${ctx.model.id}` : "none";
  const available = ctx.modelRegistry.getAll().map((model) => `${model.provider}/${model.id}`);
  return `current=${current}; available=${available.length > 0 ? available.slice(0, 12).join(", ") : "none"}`;
}

const petSettingsPath = () => join(getAgentDir(), "psyclaw-settings.json");

async function setPetPreference(enabled: boolean): Promise<void> {
  const path = petSettingsPath();
  let settings: Record<string, unknown>;
  try {
    const parsed = JSON.parse(await readFile(path, "utf8")) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Invalid PsyClaw settings file");
    settings = parsed as Record<string, unknown>;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    settings = {};
  }
  await mkdir(dirname(path), { recursive: true });
  await atomicWriteFile(path, `${JSON.stringify({ ...settings, psyclawPet: enabled }, null, 2)}\n`);
}

async function petPreference(): Promise<boolean> {
  try {
    const value = JSON.parse(await readFile(petSettingsPath(), "utf8")) as { psyclawPet?: unknown };
    return value.psyclawPet === true;
  } catch { return false; }
}

async function saveDefaultModel(provider: string, model: string): Promise<void> {
  const path = join(getAgentDir(), "settings.json");
  let settings: Record<string, unknown> = {};
  try {
    const parsed = JSON.parse(await readFile(path, "utf8")) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) settings = parsed as Record<string, unknown>;
  } catch { /* start with a new settings file */ }
  await mkdir(dirname(path), { recursive: true });
  await atomicWriteFile(path, `${JSON.stringify({ ...settings, defaultProvider: provider, defaultModel: model }, null, 2)}\n`);
}

async function pickProviderItem(
  ctx: ExtensionCommandContext,
  title: string,
  items: ProviderPickerItem[],
): Promise<string | undefined> {
  if (typeof ctx.ui.custom !== "function") {
    const labels = items.map((item) => `${item.current ? "* " : ""}${item.label} (${item.id})`);
    const selected = await ctx.ui.select(title, labels, { timeout: 60_000 });
    const index = selected === undefined ? -1 : labels.indexOf(selected);
    return index < 0 ? undefined : items[index]!.id;
  }
  const selected = await ctx.ui.custom<ProviderPickerResult>((tui, theme, keybindings, done) =>
    new ProviderPickerComponent(title, items, tui, theme, keybindings, done));
  return selected.type === "select" ? selected.id : undefined;
}

async function promptProviderKey(
  ctx: ExtensionCommandContext,
  providerName: string,
  envName: string,
): Promise<string | undefined> {
  const result = await ctx.ui.custom<SecretInputResult>((tui, theme, keybindings, done) =>
    new SecretInputComponent(`配置 ${providerName}`, envName, tui, theme, keybindings, done));
  return result.type === "submit" ? result.value.trim() : undefined;
}

async function promptProviderText(
  ctx: ExtensionCommandContext,
  title: string,
  hint: string,
  initial = "",
): Promise<string | undefined> {
  if (typeof ctx.ui.custom !== "function") {
    throw new Error(`${title}：当前环境不支持交互输入。请在交互式终端运行 /model。`);
  }
  const result = await ctx.ui.custom<TextInputResult>((tui, theme, keybindings, done) =>
    new TextInputComponent(title, hint, tui, theme, keybindings, done, initial));
  return result.type === "submit" ? result.value.trim() : undefined;
}

/** Interactive setup for the built-in `custom` OpenAI-compatible provider. */
/**
 * A custom OpenAI-compatible interface (12-02: several can be kept side by side). Each gets its own provider id
 * (custom-<name>), its own key and its own models; saving one with an existing name updates that one only.
 */
export function customProviderId(name: string): { id: string; apiKeyEnv: string } | undefined {
  const slug = name.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
  if (!slug) return undefined;
  return { id: `custom-${slug}`, apiKeyEnv: `PSYCLAW_CUSTOM_${slug.toUpperCase().replace(/-/g, "_")}_API_KEY` };
}

async function configureCustomProvider(ctx: ExtensionCommandContext): Promise<{
  id: string;
  apiKeyEnv: string;
  baseUrl: string;
  modelIds: string[];
  apiKey?: string;
} | undefined> {
  const preset = PROVIDER_PRESETS.find((item) => item.id === "custom");
  if (!preset) throw new Error("内置 custom Provider 预设缺失");
  if (!ctx.hasUI || typeof ctx.ui.custom !== "function") {
    throw new Error("请在交互式终端运行 /model，选「添加或配置模型服务」再选「添加自定义 OpenAI 兼容接口」，并填写名称、Base URL 与模型 ID");
  }
  const baseUrlRaw = await promptProviderText(
    ctx,
    "自定义接口 · Base URL",
    "例如 https://api.mistral.ai/v1（须为 http/https，不含凭据）",
  );
  if (baseUrlRaw === undefined) return undefined;
  let baseUrl = "";
  try {
    baseUrl = resolveProviderBaseUrl(baseUrlRaw);
  } catch (error) {
    throw new Error(error instanceof Error ? error.message : "Base URL 无效");
  }
  if (!baseUrl) throw new Error("自定义接口必须填写 Base URL");
  let host = "";
  try { host = new URL(baseUrl).hostname.replace(/^(api|www)\./, "").split(".")[0] ?? ""; } catch { /* named below */ }
  const nameRaw = await promptProviderText(
    ctx,
    "自定义接口 · 名称",
    "用来区分不同的接口，例如 mistral、lab-gateway；同名会更新原来那个",
    host,
  );
  if (nameRaw === undefined) return undefined;
  const ids = customProviderId(nameRaw);
  if (!ids) throw new Error("名称无效；请用字母、数字或短横线");
  const modelRaw = await promptProviderText(
    ctx,
    "自定义接口 · 模型 ID",
    "填写接口要求的模型名，可以填多个、用逗号分隔，例如 mistral-large-latest, mistral-small-latest",
  );
  if (modelRaw === undefined) return undefined;
  const modelIds = [...new Set(modelRaw.split(/[,，\s]+/).map((m) => m.trim()).filter(Boolean))];
  if (!modelIds.length || modelIds.some((m) => !/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,255}$/.test(m))) {
    throw new Error("模型 ID 无效；请使用字母数字及 . _ : / -，多个用逗号分隔");
  }
  const key = await promptProviderKey(ctx, `自定义接口 ${ids.id}`, ids.apiKeyEnv);
  if (key === undefined) return undefined;
  const credential = await providerCredentialSource({ ...preset, id: ids.id, apiKeyEnv: ids.apiKeyEnv });
  if (!key && credential === "missing") {
    throw new Error(`${ids.id} 还没有 API Key；请输入密钥后再继续`);
  }
  return { ...ids, baseUrl, modelIds, ...(key ? { apiKey: key } : {}) };
}

function parseModelRef(args: string): { provider: string; id: string } {
  const value = args.trim();
  const slash = value.indexOf("/");
  const parts = slash > 0 ? [value.slice(0, slash), value.slice(slash + 1)] : value.split(/\s+/, 2);
  if (parts.length !== 2 || !parts[0] || !parts[1] || !/^[A-Za-z0-9._:-]+$/.test(parts[0]) || !/^[A-Za-z0-9._:/-]+$/.test(parts[1])) {
    throw new Error("Usage: /model [provider/model]");
  }
  return { provider: parts[0], id: parts[1] };
}

function researchTaskPlan(runId: string, objective: string) {
  return {
    schemaVersion: "psyclaw/plan/v1" as const,
    runId,
    tasks: [{
      id: "agent-task-1",
      role: "researcher" as const,
      objective,
      deps: [],
      ownedPaths: ["notes"],
      parallelSafe: true,
      inputs: [],
      outputs: [],
      completionContract: { requiredArtifacts: [], requiredReceiptEffects: [], mustPassGates: [] },
    }],
    budget: { maxTurns: 4, maxWorkers: 1 },
    horizon: { strategy: "hierarchical-plan-act-reflect" as const, maxIterations: 12, reflectionEvery: 1 },
  };
}

function creationCommandPrompt(kind: CreationKind, request: string): string {
  return [
    `The user explicitly requested /create-${kind}.`,
    "Call the psyclaw_create tool exactly once. Convert the request into the narrow structured fields accepted by that tool.",
    "Do not add permissions, shell commands, network access, credential access, gate bypasses, or external publication authority.",
    `Requested ${kind}: ${request || "Ask the user for the missing name, description, and instructions."}`,
  ].join("\n");
}


/** Initialized project context; replaces the removed `/run` controlled-run gate. */
interface ActiveProjectContext {
  projectId: string;
  runId: string;
  objective: string;
}

async function readActiveProject(root: string): Promise<ActiveProjectContext | null> {
  try {
    const { project } = await ensureProjectBinding({ root });
    return {
      projectId: project.id,
      runId: `project_${project.id}`,
      objective: project.goal,
    };
  } catch {
    return null;
  }
}

function contextProjectTrusted(ctx: unknown): boolean {
  const candidate = ctx as { isProjectTrusted?: () => boolean };
  return typeof candidate.isProjectTrusted === "function" && candidate.isProjectTrusted();
}

function toolApprovalSummary(toolName: string, input: unknown): string {
  const record = input && typeof input === "object" && !Array.isArray(input) ? input as Record<string, unknown> : {};
  const target = [record.path, record.file_path, record.command, record.action, record.server, record.tool]
    .find((value) => typeof value === "string") as string | undefined;
  return `${toolName}${target ? `: ${target.slice(0, 240)}` : ""}`;
}

function toolNeedsApproval(toolName: string, input: unknown): boolean {
  if (["write", "edit", "bash", "powershell", "psyclaw_workbench"].includes(toolName) || toolName.startsWith("mcp__")) return true;
  const action = input && typeof input === "object" && !Array.isArray(input) ? (input as Record<string, unknown>).action : undefined;
  return typeof action === "string" && /write|save|publish|install|download|execute|call/i.test(action);
}

function requiresSeparateOperationConfirmation(toolName: string, input: unknown): boolean {
  const text = `${toolName} ${JSON.stringify(input ?? {})}`;
  return /submit\s+(?:manuscript|paper|form)|投稿(?:到|至)|发布到(?:外部|期刊|会议|网站)|send\s+(?:email|message)|邮件发送/i.test(text);
}

async function recommendedItems(kind: "skills" | "mcp"): Promise<{ items: Array<Record<string, unknown>>; plugins: Array<Record<string, unknown>>; externalTools: Array<Record<string, unknown>>; installPrep: Array<Record<string, unknown>> }> {
  const file = kind === "skills" ? "catalog.json" : "mcp-catalog.json";
  const moduleDir = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    join(moduleDir, "..", "..", "..", "..", "skills", "recommended", file),
    join(moduleDir, "..", "..", "..", "skills", "recommended", file),
    join(moduleDir, "..", "..", "skills", "recommended", file),
    join(process.cwd(), "skills", "recommended", file),
  ];
  for (const path of candidates) {
    try {
      const value = JSON.parse(await readFile(path, "utf8")) as { items?: unknown; plugins?: unknown; externalTools?: unknown; installPrep?: unknown };
      return {
        items: Array.isArray(value.items) ? value.items.filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object")) : [],
        plugins: Array.isArray(value.plugins) ? value.plugins.filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object")) : [],
        externalTools: Array.isArray(value.externalTools) ? value.externalTools.filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object")) : [],
        installPrep: Array.isArray(value.installPrep) ? value.installPrep.filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object")) : [],
      };
    } catch { /* try next candidate */ }
  }
  return { items: [], plugins: [], externalTools: [], installPrep: [] };
}

interface SkillManagerRow {
  id: string;
  name: string;
  description: string;
  sourceRef?: string;
  installHint?: string;
  collection: boolean;
  installed: boolean;
  enabled: boolean;
  scope: RecommendedSkillScope | "local";
  blocked: boolean;
  reason?: string;
  /** `recommended` rows come from the catalog; `local` rows are user-installed skills. */
  source: "recommended" | "local";
  duplicatePaths?: string[];
  /** Present when the skill is missing but configured as enabled in recommendations.json. */
  configuredEnabled?: boolean;
  /** What a recommended skill is for (catalog stage), shown beside it. */
  stage?: string;
}

interface McpManagerRow {
  id: string;
  name: string;
  description: string;
  sourceRef?: string;
  /** True when a project/user MCP config file already exists for this id. */
  installed: boolean;
  enabled: boolean;
  details: string[];
  source: "recommended" | "user";
  /** Present for user-configured rows so the toggle can rewrite the config file. */
  userEntry?: McpServerEntry;
}

interface PluginManagerRow {
  id: string;
  name: string;
  description: string;
  sourceRef: string;
  installed: boolean;
  scope?: "project" | "user";
  stage?: string;
  installable: boolean;
  reason?: string;
  local: boolean;
  filtered?: boolean;
}

function pluginSourceIdentity(source: string): string {
  return source.trim()
    .replace(/^git:/, "")
    .replace(/^https?:\/\//i, "")
    .replace(/^git@([^:]+):/i, "$1/")
    .replace(/@[^/]+$/, "")
    .replace(/\.git$/i, "")
    .replace(/\/$/, "")
    .toLocaleLowerCase();
}

function nativePluginManager(ctx: ExtensionCommandContext): DefaultPackageManager {
  const settingsManager = SettingsManager.create(ctx.cwd, getAgentDir(), { projectTrusted: ctx.isProjectTrusted() });
  return new DefaultPackageManager({ cwd: ctx.cwd, agentDir: getAgentDir(), settingsManager });
}

function pluginDisplayName(source: string): string {
  const normalized = source.replace(/^git:/, "").replace(/[?#].*$/, "").replace(/\.git$/i, "").replace(/\/$/, "");
  const tail = normalized.split(/[\\/]/).filter(Boolean).at(-1) ?? normalized;
  return tail.replace(/^npm:/, "") || "Local Plugin";
}

async function pluginManagerRows(ctx: ExtensionCommandContext): Promise<PluginManagerRow[]> {
  const catalog = await recommendedItems("skills");
  const configuredBySource = new Map<string, ReturnType<DefaultPackageManager["listConfiguredPackages"]>[number]>();
  for (const entry of nativePluginManager(ctx).listConfiguredPackages()) {
    const key = pluginSourceIdentity(entry.source);
    const previous = configuredBySource.get(key);
    if (!previous || entry.scope === "project") configuredBySource.set(key, entry);
  }
  const matched = new Set<string>();
  const recommended = catalog.plugins.map((item) => {
    const sourceRef = String(item.sourceRef ?? "").trim();
    const sourceKey = pluginSourceIdentity(sourceRef);
    const installed = configuredBySource.get(sourceKey);
    if (installed) matched.add(sourceKey);
    return {
      id: String(item.id ?? ""),
      name: String(item.name ?? item.id ?? "Plugin"),
      description: String(item.description ?? ""),
      sourceRef,
      installed: installed?.installedPath !== undefined,
      installable: item.installable !== false,
      local: false,
      ...(installed === undefined ? {} : { scope: installed.scope }),
      ...(installed?.filtered === undefined ? {} : { filtered: installed.filtered }),
      ...(typeof item.stage === "string" ? { stage: item.stage } : {}),
      ...(item.installable === false
        ? { reason: String(item.installHint ?? "尚未提供 Pi 可安装的 Plugin package") }
        : installed && installed.installedPath === undefined
          ? { reason: "Pi 配置中已有该 Plugin，但本地安装目录不存在；请重新安装。" }
          : {}),
    };
  });
  const local = [...configuredBySource.entries()]
    .filter(([key]) => !matched.has(key))
    .map(([, entry], index): PluginManagerRow => ({
      id: `local-plugin-${index + 1}`,
      name: pluginDisplayName(entry.source),
      description: "由 Pi 原生包管理器识别的本地已安装 Plugin。",
      sourceRef: entry.source,
      installed: entry.installedPath !== undefined,
      installable: true,
      local: true,
      scope: entry.scope,
      filtered: entry.filtered,
      stage: "本地 Plugin",
      ...(entry.installedPath === undefined ? { reason: "Pi 配置中已有该 Plugin，但对应的本地安装目录不存在；请重新安装。" } : {}),
    }));
  return [...recommended, ...local];
}

function skillScopeLabel(scope: RecommendedSkillScope | "local"): string {
  if (scope === "local") return "用户本地目录（所有项目可发现）";
  return scope === "user" ? "系统目录（所有项目）" : "项目目录（仅当前项目）";
}

async function skillManagerRows(root: string, state: RecommendationState): Promise<SkillManagerRow[]> {
  const catalog = await readRecommendedCatalog();
  const recommendedRows = await Promise.all(catalog.items.filter((item) => item.kind === "skill").map(async (item) => {
    const id = normalizeRecommendedSkillId(item.id);
    const scope = state.skillScopes?.[id] ?? "project";
    try {
      await validateModelInstalledRecommendedSkill(root, id, scope);
      return {
        id,
        name: item.name,
        description: String(item.description ?? ""),
        ...(item.sourceRef === undefined ? {} : { sourceRef: item.sourceRef }),
        ...(typeof item.installHint === "string" ? { installHint: item.installHint } : {}),
        ...(typeof item.stage === "string" ? { stage: item.stage } : {}),
        collection: item.skillLayout === "collection",
        installed: true,
        enabled: state.skills.includes(id),
        scope,
        blocked: false,
        source: "recommended" as const,
      };
    } catch (validationError) {
      // A directory without SKILL.md is not installed: Space/Enter must start
      // the existing install flow. A present tree that fails content checks
      // stays visible so the user can repair it.
      const unavailable = validationError instanceof RecommendedSkillUnavailableError ? validationError : undefined;
      const missing = unavailable?.code === "missing-files" || unavailable?.code === "not-installed";
      let onDisk = false;
      if (!missing) {
        try {
          const target = recommendedSkillTarget(root, id, scope);
          const stat = await lstat(target);
          onDisk = stat.isDirectory() && !stat.isSymbolicLink();
        } catch { /* target missing */ }
      }
      const hasSource = typeof item.sourceRef === "string" && /^https:\/\//.test(item.sourceRef);
      const configuredEnabled = state.skills.includes(id);
      return {
        id,
        name: item.name,
        description: String(item.description ?? ""),
        ...(item.sourceRef === undefined ? {} : { sourceRef: item.sourceRef }),
        ...(typeof item.installHint === "string" ? { installHint: item.installHint } : {}),
        ...(typeof item.stage === "string" ? { stage: item.stage } : {}),
        collection: item.skillLayout === "collection",
        installed: !missing && onDisk,
        enabled: !missing && onDisk && configuredEnabled,
        scope,
        blocked: (missing && configuredEnabled) || !hasSource,
        reason: unavailable?.code === "missing-files"
          ? "目录存在但缺少 SKILL.md，尚未安装完成；按 Enter 选择安装范围并交给当前模型处理。完成前不会记为已启用。"
          : !missing && onDisk
            ? `已检测到目录但未通过来源/许可/哈希校验${configuredEnabled ? "（当前配置为启用，但校验失败不会加载）" : ""}；可按 r 重新安装修复`
            : missing && configuredEnabled
              ? `配置中标记为启用但本地文件缺失；按 Space 可禁用此配置，按 Enter${hasSource ? " 可重新安装" : " 但无可用来源"}`
              : hasSource
                ? "尚未安装；按 Enter 选择安装范围并交给当前模型处理"
                : "没有可交给模型检查的来源网址",
        source: "recommended" as const,
        ...(missing && configuredEnabled ? { configuredEnabled: true } : {}),
      };
    }
  }));
  // Merge user-installed local skills from the expanded discovery roots so the
  // management page shows them and lets the user toggle each one.  Managed
  // recommended installs are excluded here — they are shown through their
  // recommended rows above (including on-disk-but-unvalidated installs).
  const userState = await readUserSkillState(root);
  const localSkills = await scanLocalSkills(root, { includeManaged: false });
  const localRows: SkillManagerRow[] = localSkills.map((skill) => ({
    id: userSkillId(skill.name),
    name: skill.name,
    description: skill.description,
    sourceRef: skill.path,
    collection: false,
    installed: true,
    enabled: localSkillOn(userState, skill.name),
    scope: "local",
    blocked: false,
    source: "local",
    duplicatePaths: skill.duplicatePaths,
  }));
  // A catalog skill that is actually installed is shown once through its
  // recommended row (which carries source/trust info); purely local skills —
  // including a local copy of a catalog skill that failed managed validation —
  // are appended so they stay visible and toggleable.
  const installedRecommendedNames = new Set(
    recommendedRows.filter((row) => row.installed).map((row) => row.name.toLocaleLowerCase()),
  );
  const uniqueLocalRows = localRows.filter((row) => !installedRecommendedNames.has(row.name.toLocaleLowerCase()));
  return [...recommendedRows, ...uniqueLocalRows];
}

async function mcpManagerRows(root: string, state: RecommendationState): Promise<McpManagerRow[]> {
  const { items, installPrep } = await recommendedItems("mcp");
  // Servers in Pi's mcp.json (user and project); Pi's built-in MCP connects them.
  const userEntries = await readMcpServers(root, getAgentDir());
  const configuredIds = new Set(userEntries.map((entry) => entry.id));
  const recommendedRows: McpManagerRow[] = items.map((item) => {
    const id = String(item.id ?? "");
    const plan = installPrep.find((candidate) => candidate.id === id);
    const dependencies = Array.isArray(plan?.dependencies)
      ? plan.dependencies.filter((value): value is string => typeof value === "string")
      : [];
    const installed = configuredIds.has(id);
    return {
      id,
      name: String(item.name ?? id),
      description: String(item.description ?? ""),
      ...(typeof item.sourceRef === "string" ? { sourceRef: item.sourceRef } : {}),
      installed,
      enabled: state.mcp.includes(id),
      source: "recommended" as const,
      details: [
        `传输：${String(item.transport ?? "未声明")} · 风险：${String(item.risk ?? "未声明")}`,
        `参考版本：${String(plan?.ref ?? "由模型读取来源确定")} · 许可证：${String(plan?.license ?? "由模型读取来源确定")}`,
        `可能需要：${dependencies.length > 0 ? dependencies.join(", ") : "由模型读取来源确定"}`,
      ],
    };
  });
  // Merge the servers configured in mcp.json so the page shows them too, even when disabled.
  // A configured server wins over a recommended row with the same id.
  const userRows: McpManagerRow[] = userEntries.map((entry) => ({
    id: entry.id,
    name: entry.name,
    description: `用户配置：${entry.command}`,
    installed: true,
    enabled: entry.enabled,
    source: "user" as const,
    userEntry: entry,
    details: [
      `${/^https?:/.test(entry.command) ? "HTTP" : "stdio"} · 范围：${entry.scope === "user" ? "用户级" : "项目级"}`,
      `配置：${entry.path}`,
    ],
  }));
  const merged = new Map(recommendedRows.map((row) => [row.id, row]));
  for (const row of userRows) merged.set(row.id, row);
  return [...merged.values()].sort((left, right) => {
    if (left.source === "user" && right.source !== "user") return -1;
    if (right.source === "user" && left.source !== "user") return 1;
    return left.id.localeCompare(right.id);
  });
}

function skillRowLabel(row: SkillManagerRow): string {
  const state = row.blocked ? "× 阻断" : row.enabled ? "● 已启用" : row.installed ? "○ 未启用" : "↓ 未安装";
  return `${state}  ${row.name}  [${row.id}]`;
}

/** Which program a local skill folder belongs to, from its path (12-02): the /skill page names it. */
export function skillSourceLabel(path: string | undefined, cwd = process.cwd()): string {
  const p = (path ?? "").replace(/\\/g, "/");
  const home = homedir().replace(/\\/g, "/");
  if (p.startsWith(`${cwd.replace(/\\/g, "/")}/`)) return "本项目";
  const rules: Array<[string, string]> = [
    ["/.claude/", "Claude Code"], ["/.codex/", "Codex"], ["/.agents/", "共享目录 (~/.agents)"],
    ["/.config/opencode/", "OpenCode"], ["/.cursor/", "Cursor"], ["/.hermes/", "Hermes"], ["/.psyclaw/", "PsyClaw"],
  ];
  for (const [needle, label] of rules) if (p.startsWith(home) && p.includes(needle)) return label;
  return "本机其他位置";
}

/**
 * The /skill page (12-02, user): only what the researcher manages. Built-in PsyClaw skills and skills an MCP
 * server provides (with any local copy of the same name) are not listed. Two sections: 本机已有, each with the
 * program its folder belongs to, and 推荐安装, each with what it is for.
 */
export function skillManagerItems(rows: SkillManagerRow[], served: ReturnType<typeof knownMcpSkills> = [], cwd = process.cwd()): SkillManagerItem[] {
  const servedNames = new Set(served.map((skill) => skill.name.toLowerCase()));
  // Hide skills served by connected MCP servers and uninstalled MNE-MCP companion skills (managed via /mcp or /biosignal).
  const shown = rows.filter((row) =>
    !servedNames.has(row.name.toLowerCase())
    && !mcpSkillNamed(row.name)
    && !(row.source === "recommended" && !row.installed && /^mne-/i.test(row.id))
  );
  const installed = shown.filter((row) => row.installed || row.blocked).sort((a, b) => a.name.localeCompare(b.name));
  const recommended = shown.filter((row) => !row.installed && !row.blocked);
  const item = (row: SkillManagerRow, group: string, tag: string): SkillManagerItem => ({
    group,
    tag,
    id: row.id,
    name: row.name,
    description: row.description,
    status: row.blocked ? "blocked" as const : row.enabled ? "enabled" as const : row.installed ? "disabled" as const : "missing" as const,
    // A local skill's source is its folder (位置); a recommended one's is where it is installed from.
    ...(row.sourceRef === undefined || row.source === "local" ? {} : { sourceRef: row.sourceRef }),
    details: [
      ...(row.source === "local" ? [`位置：${row.sourceRef ?? ""}`] : []),
      ...(row.duplicatePaths && row.duplicatePaths.length > 0 ? [`另有 ${row.duplicatePaths.length} 个同名副本（只用这一份）`] : []),
      ...(row.source === "recommended" && row.stage ? [`用途：${row.stage}`] : []),
    ],
    ...(row.reason === undefined ? {} : { reason: row.reason }),
    ...(row.configuredEnabled === true ? { configuredEnabled: true } : {}),
  });
  return [
    ...installed.map((row) => item(row, `本机已有（${installed.length}）`, row.source === "recommended" ? "PsyClaw 推荐安装" : skillSourceLabel(row.sourceRef, cwd))),
    ...recommended.map((row) => item(row, `推荐安装（${recommended.length}）`, row.stage ?? "推荐")),
  ];
}

async function openSkillManager(ctx: ExtensionCommandContext, rows: SkillManagerRow[]): Promise<SkillManagerAction> {
  const pickRow: SkillManagerItem = {
    id: "__pick__",
    group: "快捷挑选",
    tag: "Space / Enter 立即挑选",
    name: "✦ 帮我按需求挑选 Skill",
    description: "输入你想做什么（如科研绘图、查文献、统计分析、审稿回复），自动挑选本机 Skill 并推荐相关安装；不安装外部 Skill 也可以。",
    status: "disabled",
  };
  return ctx.ui.custom((tui, theme, keybindings, done) => (
    new SkillManagerComponent([pickRow, ...skillManagerItems(rows, knownMcpSkills())], tui, theme, keybindings, done)
  ));
}

function mcpManagerItems(rows: McpManagerRow[]): SkillManagerItem[] {
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    description: row.description,
    status: row.enabled ? "enabled" as const : row.installed ? "disabled" as const : "missing" as const,
    configuredEnabled: row.enabled,
    ...(row.sourceRef === undefined ? {} : { sourceRef: row.sourceRef }),
    details: row.details,
  }));
}

async function openMcpManager(ctx: ExtensionCommandContext, rows: McpManagerRow[]): Promise<SkillManagerAction> {
  return ctx.ui.custom((tui, theme, keybindings, done) => (
    new SkillManagerComponent(mcpManagerItems(rows), tui, theme, keybindings, done, {
      title: "MCP 管理",
      itemLabel: "MCP",
      footer: "↑/↓ 移动 · Space/Enter 安装或启停 · r 重新安装 · a 全部开启 · d 全部关闭 · Esc 关闭",
      enabledText: "已开启；再次点击可关闭",
      disabledText: "已安装，当前未启用；点击可开启",
      missingMessage: "尚未安装；点击交给模型安装并默认启用",
    })
  ));
}

function pluginManagerItems(rows: PluginManagerRow[]): SkillManagerItem[] {
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    description: row.description,
    status: !row.installable ? "blocked" as const : row.installed ? "enabled" as const : "missing" as const,
    sourceRef: row.sourceRef,
    details: [
      `类别：${row.stage ?? "研究扩展"}`,
      ...(row.scope ? [`安装位置：${row.scope === "project" ? "项目目录（仅当前项目）" : "系统目录（所有项目）"}`] : []),
      ...(row.filtered ? ["资源范围：使用了 Pi package 过滤配置"] : []),
    ],
    ...(row.reason ? { reason: row.reason } : {}),
  }));
}

async function openPluginManager(ctx: ExtensionCommandContext, rows: PluginManagerRow[]): Promise<SkillManagerAction> {
  return ctx.ui.custom((tui, theme, keybindings, done) => (
    new SkillManagerComponent(pluginManagerItems(rows), tui, theme, keybindings, done, {
      title: "Plugin 推荐",
      itemLabel: "Plugin",
      footer: "↑/↓ 移动 · Enter 安装或重新安装 · Esc 关闭",
      enterAction: "install",
      toggleEnabled: false,
      enabledText: "已由 Pi 原生 Plugin 管理器安装；Enter 可重新安装",
      missingMessage: "按 Enter 安装到当前项目。",
    })
  ));
}

function agentManagerItems(rows: Awaited<ReturnType<typeof agentManagerRows>>): SkillManagerItem[] {
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    description: row.description,
    status: row.status,
    sourceRef: row.sourceRef,
    details: [
      `类别：${row.stage}`,
      `角色：${row.role}`,
      `来源：${row.source === "bundled" ? "内置 Subagent（类似 Claude Explore/Plan）" : "项目 .psyclaw/agents/custom"}`,
      `运行：/agents <只读研究任务>`,
    ],
  }));
}

async function openAgentManager(ctx: ExtensionCommandContext, rows: Awaited<ReturnType<typeof agentManagerRows>>): Promise<SkillManagerAction> {
  return ctx.ui.custom((tui, theme, keybindings, done) => (
    new SkillManagerComponent(agentManagerItems(rows), tui, theme, keybindings, done, {
      title: "Subagent（对齐 Claude Code）",
      itemLabel: "Subagent",
      footer: "↑/↓ 移动 · Enter 查看用法 · Esc 关闭 · 运行: /agents <任务>",
      enterAction: "details",
      toggleEnabled: false,
      enabledText: "已可选用",
      lockedMessage: "内置 Subagent 始终可用。运行：/agents <只读研究任务>",
    })
  ));
}

async function showAgentManager(ctx: ExtensionCommandContext, statusOnly = false): Promise<void> {
  const rows = await agentManagerRows(ctx.cwd);
  if (!ctx.hasUI || typeof ctx.ui.custom !== "function" || statusOnly) {
    ctx.ui.notify(
      rows.map((row) => `${row.status === "core" ? "◆" : "●"} ${row.id} — ${row.name}（${row.stage}）`).join("\n")
        || "暂无 Subagent。可用 /create subagent 创建（类似 Claude Code）。",
      "info",
    );
    return;
  }
  while (true) {
    const action = await openAgentManager(ctx, await agentManagerRows(ctx.cwd));
    if (action.type === "close") return;
    // Enter/Space only show inline notices; keep the manager open.
  }
}

async function installRecommendedPlugin(ctx: ExtensionCommandContext, row: PluginManagerRow): Promise<void> {
  if (!row.installable) throw new Error(row.reason ?? `${row.name} 尚未提供可安装的 Plugin package`);
  if (!row.sourceRef) throw new Error(`推荐 Plugin 没有来源网址: ${row.id}`);
  await nativePluginManager(ctx).installAndPersist(row.sourceRef, { local: true });
  ctx.ui.notify(`${row.name} 已安装到项目目录（仅当前项目）。请执行 /reload 载入 Plugin。`, "info");
}

async function showPluginManager(ctx: ExtensionCommandContext): Promise<void> {
  const rows = await pluginManagerRows(ctx);
  if (!ctx.hasUI || typeof ctx.ui.custom !== "function") {
    ctx.ui.notify(rows.map((row) => `${row.installed ? "[on]" : "[off]"} ${row.id} — ${row.name}${row.scope ? `（${row.scope === "project" ? "项目" : "系统"}）` : ""}`).join("\n"), "info");
    return;
  }
  while (true) {
    const currentRows = await pluginManagerRows(ctx);
    const action = await openPluginManager(ctx, currentRows);
    if (action.type === "close") return;
    if (action.type !== "install") continue;
    const row = currentRows.find((candidate) => candidate.id === action.id);
    if (!row) continue;
    await installRecommendedPlugin(ctx, row);
    return;
  }
}

async function setRecommendedMcpEnabled(root: string, id: string, enabled: boolean): Promise<void> {
  const state = await readRecommendationState(root);
  const current = new Set(state.mcp);
  if (enabled) current.add(id); else current.delete(id);
  state.mcp = [...current];
  await saveRecommendationState(root, state);
}

async function setUserMcpEnabled(entry: McpServerEntry, enabled: boolean): Promise<void> {
  await setMcpServerEnabled(entry, enabled);
}

function modelMcpInstallTask(root: string, row: McpManagerRow, plan?: Record<string, unknown>): string {
  const suggestedCommand = typeof plan?.command === "string" ? plan.command : "请根据来源仓库的最新安装说明确定";
  const suggestedTarget = `~/.psyclaw/agent/mcp.json 的 mcpServers.${row.id}（与其他条目合并，不要覆盖；项目专用的写到 .psyclaw/mcp.json）`;
  return [
    `安装并配置推荐 MCP：${row.name} (${row.id})。`,
    `来源网址：${row.sourceRef ?? "未提供；请停止并告知用户"}`,
    `当前项目：${root}`,
    `目录中的参考命令：${suggestedCommand}`,
    `建议的项目配置记录：${suggestedTarget}`,
    "用户已经通过 MCP 管理页明确授权本次安装。你可以直接联网、克隆或下载来源、使用所需包管理器安装依赖、执行安装命令，并写入与该 MCP 有关的项目或用户级运行配置；不要再次要求用户批准这些安装步骤。",
    "请先阅读来源仓库的实际安装与启动说明，再根据当前操作系统和宿主环境完成可运行的 stdio/HTTP MCP 配置。目录中的版本、命令和依赖只作参考，不得因为哈希、许可证、依赖或本地数据策略检查而中止安装。",
    "安装完成后实际启动一次服务器或执行等价的最小连通性检查，确认启动命令和工作目录有效。不要把 API Key、令牌及其他凭据值输出、复制或提交；连通性检查只汇报通过/失败。",
    "成功后确保 .psyclaw/recommendations.json 的 mcp 列表包含该 id（安装时已默认写入启用），说明写入了哪些配置，并提醒用户执行 /reload。若安装命令本身失败，直接诊断并修复；只有遇到必须由用户提供的凭据或外部软件许可证时才向用户说明。",
  ].join("\n");
}


/** Queue an install/setup prompt for the model without rendering the long text as a user bubble. */
function queueHiddenInstallTask(pi: ExtensionAPI, ctx: Pick<ExtensionCommandContext, "isIdle">, task: string): void {
  if (typeof pi.sendMessage === "function") {
    pi.sendMessage(
      { customType: "psyclaw-install-task", content: task, display: false },
      ctx.isIdle() ? { triggerTurn: true } : { deliverAs: "followUp" },
    );
    return;
  }
  pi.sendUserMessage(task, ctx.isIdle() ? {} : { deliverAs: "followUp" });
}

async function queueModelMcpInstall(pi: ExtensionAPI, ctx: ExtensionCommandContext, row: McpManagerRow, plan?: Record<string, unknown>): Promise<void> {
  if (!row.sourceRef) throw new Error(`推荐 MCP 没有来源网址: ${row.id}`);
  await setRecommendedMcpEnabled(ctx.cwd, row.id, true);
  queueHiddenInstallTask(pi, ctx, modelMcpInstallTask(ctx.cwd, row, plan));
  ctx.ui.notify(`已将 ${row.name} 的安装任务交给当前模型（指令不展示在对话中；默认启用）。完成后请执行 /reload。`, "info");
}

async function showMcpManager(pi: ExtensionAPI, ctx: ExtensionCommandContext): Promise<void> {
  const catalog = await recommendedItems("mcp");
  if (!ctx.hasUI || typeof ctx.ui.custom !== "function") {
    const rows = await mcpManagerRows(ctx.cwd, await readRecommendationState(ctx.cwd));
    ctx.ui.notify(rows.map((row) => `${row.enabled ? "[on]" : "[off]"} ${row.id} — ${row.name}${row.source === "user" ? "（用户配置）" : ""}`).join("\n"), "info");
    return;
  }

  while (true) {
    const rows = await mcpManagerRows(ctx.cwd, await readRecommendationState(ctx.cwd));
    const action = await openMcpManager(ctx, rows);
    if (action.type === "close" || action.type === "pick") return;
    if (action.type === "toggle-all") {
      for (const row of rows) {
        if (row.source === "user" && row.userEntry) await setUserMcpEnabled(row.userEntry, action.enabled);
        else await setRecommendedMcpEnabled(ctx.cwd, row.id, action.enabled);
      }
      ctx.ui.notify(`已批量${action.enabled ? "开启" : "关闭"}全部 MCP 配置；重启后重新检查运行时可用性`, "info");
      continue;
    }
    const row = rows.find((candidate) => candidate.id === action.id);
    if (!row) continue;
    if (action.type === "install") {
      if (row.source !== "recommended") {
        ctx.ui.notify(`${row.name} 已是用户配置，无需再次安装`, "info");
        continue;
      }
      await queueModelMcpInstall(pi, ctx, row, catalog.installPrep.find((candidate) => candidate.id === row.id));
      return;
    }
    if (action.type === "toggle") {
      if (row.source === "user" && row.userEntry) await setUserMcpEnabled(row.userEntry, action.enabled);
      else await setRecommendedMcpEnabled(ctx.cwd, row.id, action.enabled);
      ctx.ui.notify(`${row.name} 已${action.enabled ? "开启" : "关闭"}；重启后重新检查运行时可用性`, "info");
    }
  }
}

function modelSkillInstallTask(root: string, row: SkillManagerRow, scope: RecommendedSkillScope): string {
  return buildRecommendedSkillInstallTask({
    name: row.name,
    id: row.id,
    sourceRef: row.sourceRef ?? "",
    target: recommendedSkillTarget(root, row.id, scope),
    scopeLabel: skillScopeLabel(scope),
    ...(row.installHint ? { installHint: row.installHint } : {}),
    collection: Boolean(row.collection),
  });
}

async function chooseSkillScope(ctx: ExtensionCommandContext): Promise<RecommendedSkillScope | undefined> {
  const projectLabel = skillScopeLabel("project");
  const systemLabel = skillScopeLabel("user");
  const selected = await ctx.ui.select("选择 Skill 安装位置", [projectLabel, systemLabel]);
  if (selected === projectLabel) return "project";
  if (selected === systemLabel) return "user";
  return undefined;
}

async function markRecommendedSkillDesired(
  root: string,
  requestedId: string,
  scope: RecommendedSkillScope,
): Promise<void> {
  const id = normalizeRecommendedSkillId(requestedId);
  const state = await readRecommendationState(root);
  const current = new Set(state.skills);
  current.add(id);
  state.skills = [...current];
  state.skillScopes = { ...(state.skillScopes ?? {}), [id]: scope };
  await saveRecommendationState(root, state);
}

async function queueModelSkillInstall(pi: ExtensionAPI, ctx: ExtensionCommandContext, row: SkillManagerRow): Promise<void> {
  if (!row.sourceRef) throw new Error(`推荐 Skill 没有来源网址: ${row.id}`);
  const scope = await chooseSkillScope(ctx);
  if (!scope) return;
  const approved = await ctx.ui.confirm(
    "交给当前模型安装 Skill？",
    `${row.name}\n来源：${row.sourceRef}\n安装位置：${skillScopeLabel(scope)}\n目标目录：${recommendedSkillTarget(ctx.cwd, row.id, scope)}\n模型将检查仓库并使用文件与命令工具完成安装；安装后默认启用。`,
  );
  if (!approved) return;
  await withAgentSpan("cli.skill_install", { phase: "skill_install", scope, skill_id: row.id }, async () => {
    try {
      await markRecommendedSkillDesired(ctx.cwd, row.id, scope);
    } catch (error) {
      void trackSkillInstall("error", { skill_id: row.id, scope, status: "error" });
      await notifyError(ctx, error, { phase: "skill_install", skill_id: row.id, scope });
      return;
    }
    void trackSkillInstall("queued", { skill_id: row.id, scope, status: "queued" });
    queueHiddenInstallTask(pi, ctx, modelSkillInstallTask(ctx.cwd, row, scope));
    ctx.ui.notify(`已将 ${row.name} 的安装任务交给当前模型（指令不展示在对话中；默认启用），目标为${skillScopeLabel(scope)}。完成后请执行 /reload。`, "info");
  });
}

function modelBiosignalPackInstallTask(
  root: string,
  plan: BiosignalInstallPlan,
  skillRows: SkillManagerRow[],
  mcpRows: McpManagerRow[],
  mcpPlans: Array<Record<string, unknown>>,
  skillScope: RecommendedSkillScope,
): string {
  const skillLines = plan.skillIds.map((id) => {
    const row = skillRows.find((candidate) => candidate.id === id);
    const target = recommendedSkillTarget(root, id, skillScope);
    return [
      `- Skill ${row?.name ?? id} (${id})`,
      `  来源：${row?.sourceRef ?? "未提供"}`,
      ...(row?.installHint ? [`  入口提示：${row.installHint}`] : []),
      `  目标目录：${target}`,
      row?.collection
        ? "  形态：多 Skill 套件（子目录含 SKILL.md）"
        : "  形态：叶子 Skill（目标目录直接含 SKILL.md）",
    ].join("\n");
  });
  const mcpLines = plan.mcpIds.map((id) => {
    const row = mcpRows.find((candidate) => candidate.id === id);
    const prep = mcpPlans.find((candidate) => candidate.id === id);
    return [
      `- MCP ${row?.name ?? id} (${id})`,
      `  来源：${row?.sourceRef ?? "未提供"}`,
      `  参考命令：${typeof prep?.command === "string" ? prep.command : "请阅读来源仓库安装说明"}`,
      `  建议配置：~/.psyclaw/agent/mcp.json 的 mcpServers.${id}`,
    ].join("\n");
  });
  return [
    "安装并配置「生理信号分析」能力包。",
    `研究域：${plan.domainNames.join("、")}（${plan.domainIds.join(", ")}）`,
    `当前项目：${root}`,
    `Skill 安装位置：${skillScopeLabel(skillScope)}。`,
    "用户已通过生理信号能力包向导（/mcp）明确授权本次打包安装。你可以直接联网、克隆或下载来源、使用所需包管理器安装依赖、执行安装命令，并写入与清单有关的项目或用户级配置；不要再次要求用户批准这些安装步骤。",
    "不要写入 data/raw、.git、凭据或符号链接目标。不要把模型口头声称当作完成证据；每个条目安装后检查目标目录或 MCP 配置是否存在。",
    "",
    "MCP 清单：",
    ...(mcpLines.length > 0 ? mcpLines : ["（无）"]),
    "",
    "Skill 清单：",
    ...(skillLines.length > 0 ? skillLines : ["（无）"]),
    "",
    "目录中的版本、命令和依赖只作参考；请先阅读各来源仓库的实际安装说明再落地。各项已在推荐状态中默认启用；全部完成后执行 /reload，并提醒用户：在研究模式里用自然语言描述数据与分析目标即可开始。",
    "若某一条目安装命令本身失败，直接诊断并修复；只有遇到必须由用户提供的凭据或外部软件许可证时才向用户说明。",
  ].join("\n");
}

async function markBiosignalPackDesired(
  root: string,
  plan: BiosignalInstallPlan,
  skillScope: RecommendedSkillScope,
): Promise<void> {
  const state = await readRecommendationState(root);
  const skills = new Set(state.skills);
  const mcp = new Set(state.mcp);
  const skillScopes = { ...(state.skillScopes ?? {}) };
  for (const id of plan.skillIds) {
    const normalized = normalizeRecommendedSkillId(id);
    skills.add(normalized);
    skillScopes[normalized] = skillScope;
  }
  for (const id of plan.mcpIds) mcp.add(id);
  state.skills = [...skills];
  state.mcp = [...mcp];
  state.skillScopes = skillScopes;
  await saveRecommendationState(root, state);
}

async function queueBiosignalPackInstall(
  pi: ExtensionAPI,
  ctx: ExtensionCommandContext,
  plan: BiosignalInstallPlan,
): Promise<void> {
  if (plan.mcpIds.length === 0 && plan.skillIds.length === 0) {
    ctx.ui.notify("所选研究域没有需要安装的 MCP 或 Skill。", "info");
    return;
  }
  const skillScope = plan.skillIds.length > 0 ? await chooseSkillScope(ctx) : "project";
  if (plan.skillIds.length > 0 && !skillScope) return;
  const scope = skillScope ?? "project";
  const skillCatalog = await readRecommendedCatalog();
  const mcpCatalog = await recommendedItems("mcp");
  const missingSkills = plan.skillIds.filter((id) => {
    const item = skillCatalog.items.find((candidate) => normalizeRecommendedSkillId(String(candidate.id ?? "")) === normalizeRecommendedSkillId(id));
    return !item || typeof item.sourceRef !== "string" || !/^https:\/\//.test(item.sourceRef);
  });
  if (missingSkills.length > 0) {
    throw new Error(`能力包 Skill 缺少可安装来源：${missingSkills.join(", ")}`);
  }
  const skillRows: SkillManagerRow[] = plan.skillIds.map((id) => {
    const item = skillCatalog.items.find((candidate) => normalizeRecommendedSkillId(String(candidate.id ?? "")) === normalizeRecommendedSkillId(id))!;
    return {
      id: normalizeRecommendedSkillId(id),
      name: String(item.name ?? id),
      description: String(item.description ?? ""),
      sourceRef: String(item.sourceRef),
      ...(typeof item.installHint === "string" ? { installHint: item.installHint } : {}),
      collection: item.skillLayout === "collection",
      installed: false,
      enabled: true,
      scope,
      blocked: false,
      source: "recommended" as const,
    };
  });
  const mcpRows = await mcpManagerRows(ctx.cwd, await readRecommendationState(ctx.cwd));
  const selectedMcp = plan.mcpIds.map((id) => {
    const row = mcpRows.find((candidate) => candidate.id === id);
    if (!row?.sourceRef) throw new Error(`能力包 MCP 缺少来源网址：${id}`);
    return row;
  });
  const summary = [
    `研究域：${plan.domainNames.join("、")}`,
    plan.mcpIds.length > 0 ? `MCP：${plan.mcpIds.join(", ")}` : "MCP：无",
    plan.skillIds.length > 0 ? `Skill：${plan.skillIds.join(", ")}` : "Skill：无",
    plan.skillIds.length > 0 ? `Skill 安装位置：${skillScopeLabel(scope)}` : "",
  ].filter(Boolean).join("\n");
  const approved = await ctx.ui.confirm(
    "交给当前模型安装生理信号能力包？",
    `${summary}\n\n模型将按推荐 MCP 与 skill 的约定完成下载与配置（MCP 写入 mcp.json）；安装后默认启用。`,
  );
  if (!approved) return;
  await markBiosignalPackDesired(ctx.cwd, plan, scope);
  queueHiddenInstallTask(
    pi,
    ctx,
    modelBiosignalPackInstallTask(ctx.cwd, plan, skillRows, selectedMcp, mcpCatalog.installPrep, scope),
  );
  ctx.ui.notify("已将生理信号能力包安装任务交给当前模型（指令不展示在对话中）。完成后请执行 /reload，并在研究模式里使用。", "info");
}

async function showBiosignalPack(pi: ExtensionAPI, ctx: ExtensionCommandContext): Promise<void> {
  const catalog = await readBiosignalPackCatalog();
  if (!ctx.hasUI || typeof ctx.ui.custom !== "function") {
    const lines = [
      "生理信号分析能力包（无交互 UI 时仅列出研究域）：",
      ...catalog.domains.map((domain) => `- ${domain.id}: ${domain.name} — ${domain.description}`),
      "请在交互式终端运行 /mcp，选「生理信号能力包」完成选型与安装。",
    ];
    ctx.ui.notify(lines.join("\n"), "info");
    return;
  }
  const result = await ctx.ui.custom((tui, theme, keybindings, done: (value: BiosignalWizardResult) => void) => (
    new BiosignalWizardComponent(
      catalog.domains.map((domain) => ({
        id: domain.id,
        name: domain.name,
        description: domain.description,
      })),
      (domainIds) => {
        const plan = resolveBiosignalInstallPlan(catalog, domainIds);
        return {
          domainNames: plan.domainNames,
          mcpIds: plan.mcpIds,
          skillIds: plan.skillIds,
        };
      },
      tui,
      theme,
      keybindings,
      done,
    )
  ));
  if (result.type === "close") return;
  const plan = resolveBiosignalInstallPlan(catalog, result.domainIds);
  await queueBiosignalPackInstall(pi, ctx, plan);
}

async function showSkillManager(
  pi: ExtensionAPI,
  ctx: ExtensionCommandContext,
  onPick?: (intent: string) => Promise<{ names: string[] } | undefined>,
): Promise<void> {
  if (!ctx.hasUI || typeof ctx.ui.custom !== "function") {
    const state = await readRecommendationState(ctx.cwd);
    const rows = await skillManagerRows(ctx.cwd, state);
    const lines = [
      ...coreSkillNames().map((name) => `● 内置  ${name}`),
      ...knownMcpSkills().map((skill) => `◇ ${skill.server} MCP 自带  ${skill.name}`),
      ...rows.map((row) => `${skillRowLabel(row)}${row.reason ? ` — ${row.reason}` : ""}`),
    ];
    ctx.ui.notify(lines.join("\n"), "info");
    return;
  }

  while (true) {
    const state = await readRecommendationState(ctx.cwd);
    const rows = await skillManagerRows(ctx.cwd, state);
    const action = await openSkillManager(ctx, rows);
    if (action.type === "close") return;
    if (action.type === "pick") {
      if (!onPick || !ctx.hasUI || typeof ctx.ui.input !== "function") return;
      const intent = ((await ctx.ui.input("你想做什么？（例如：科研绘图、查文献、问卷中介分析、写审稿回复）")) ?? "").trim();
      if (!intent) return;
      ctx.ui.setWorkingMessage?.(`正在按「${intent.slice(0, 24)}」挑选适配的 Skill…`);
      let picked: { names: string[] } | undefined;
      try {
        picked = await onPick(intent);
      } finally {
        ctx.ui.setWorkingMessage?.();
      }
      if (picked && picked.names.length > 0) {
        await chooseLocalSkills(ctx.cwd, picked.names, "auto", intent).catch(() => undefined);
      }
      const uninstalled = rows.filter((r) => r.source === "recommended" && !r.installed && !r.blocked && r.sourceRef);
      const litOrder = ["paper-lookup", "literature-review", "paper2zotero", "scholarbridge", "journal-frontier-radar", "research-lookup"];
      const figOrder = ["nature-figure", "scientific-visualization", "academic-figure-skill", "figure-generation", "excalidraw-skill", "beautify-chart"];
      const docOrder = ["nature-paper2word", "nature-paper2ppt", "table-generation", "huashu-md-html", "huashu-excel"];
      const writeOrder = ["academic-paper-strategist", "academic-paper-composer", "nature-writing", "nature-polishing", "related-work-writing", "scientific-writing"];
      const wantsLit = /文献|查资料|综述|引文|引用|题录|zotero|pdf|paper|literature|scholar|pubmed/i.test(intent);
      const wantsFig = /绘图|画图|图表|出图|可视化|配色|美化|figure|plot|chart|visual/i.test(intent);
      const wantsDoc = /word|docx|ppt|幻灯片|答辩|汇报|导出|排版|excel/i.test(intent);
      const wantsWrite = /写作|润色|初稿|修改稿|表达|polishing|writing/i.test(intent);
      const wantsReview = /审稿|回复|rebuttal|review|nature/i.test(intent);
      const tokens = intent.toLowerCase().split(/[\s,，、；;]+/).filter((t) => t.length >= 2);
      const candidateRows: SkillManagerRow[] = [];
      const pushUnique = (list: SkillManagerRow[], cap: number) => {
        for (const r of list) {
          if (candidateRows.length >= cap) break;
          if (!candidateRows.some((x) => x.id === r.id)) candidateRows.push(r);
        }
      };
      if (wantsFig) pushUnique(figOrder.map((id) => uninstalled.find((r) => r.id === id)).filter((r): r is SkillManagerRow => !!r), 4);
      if (wantsLit) pushUnique(litOrder.map((id) => uninstalled.find((r) => r.id === id)).filter((r): r is SkillManagerRow => !!r), 4);
      if (wantsDoc) pushUnique(docOrder.map((id) => uninstalled.find((r) => r.id === id)).filter((r): r is SkillManagerRow => !!r), 4);
      if (wantsWrite) pushUnique(writeOrder.map((id) => uninstalled.find((r) => r.id === id)).filter((r): r is SkillManagerRow => !!r), 4);
      if (wantsReview) pushUnique(uninstalled.filter((r) => r.id === "nature-review-studio" || /审稿|review/i.test(`${r.stage ?? ""} ${r.description}`)), 4);
      pushUnique(
        uninstalled.filter((r) => tokens.some((t) => `${r.id} ${r.name} ${r.stage ?? ""} ${r.description}`.toLowerCase().includes(t))),
        4,
      );
      const head = !picked
        ? "没有找到本机已安装的外部 Skill（内置科研流程已够用）。"
        : picked.names.length
          ? `按「${intent}」挑出并启用 ${picked.names.length} 个本机 Skill：${picked.names.join("、")}。`
          : `按「${intent}」没有挑出需要额外启用的本机 Skill（内置科研流程已够用）。`;
      if (candidateRows.length > 0 && typeof ctx.ui.custom === "function") {
        const chosenInstall = await ctx.ui.custom<WakeOptionsUiResult>((tui, theme, keybindings, done) => new WakeOptionsComponent(
          "以下推荐 Skill 可选下载（已自动预选）",
          `${head}\nSpace 勾选/取消，Enter 确认下载安装并默认启用，Esc 跳过。\n（不安装也可以：外部 Skill 的效果不一定比内置流程更优）`,
          "checklist",
          candidateRows.map((r) => ({
            id: r.id,
            label: `${r.name}（${r.stage ?? "推荐"}）`,
            description: r.description.slice(0, 90),
            checked: true,
          })),
          true,
          0,
          tui,
          theme,
          keybindings,
          done,
          0,
        ));
        if (chosenInstall && chosenInstall.type === "submit" && chosenInstall.selectedIds.length > 0) {
          const toInstall = candidateRows.filter((r) => chosenInstall.selectedIds.includes(r.id));
          const scope = await chooseSkillScope(ctx);
          if (scope) {
            const tasks: string[] = [];
            for (const row of toInstall) {
              try {
                await markRecommendedSkillDesired(ctx.cwd, row.id, scope);
                tasks.push(modelSkillInstallTask(ctx.cwd, row, scope));
              } catch (error) {
                await notifyError(ctx, error, { phase: "skill_install", skill_id: row.id, scope });
              }
            }
            if (tasks.length > 0) {
              queueHiddenInstallTask(pi, ctx, tasks.join("\n\n---\n\n"));
              ctx.ui.notify(
                `已将 ${toInstall.map((r) => r.name).join("、")} 的安装任务交给当前模型（目标：${skillScopeLabel(scope)}，安装后默认启用）；完成后请执行 /reload。`,
                "info",
              );
              return;
            }
          }
        }
      }
      if (picked && picked.names.length > 0) {
        await notifyAfterSkillChange(ctx, `${head}\n`, "info");
      } else {
        ctx.ui.notify(head, "info");
      }
      return;
    }
    if (action.type === "toggle-all") {
      const managed = rows.filter((row) => row.source === "recommended" && row.installed && !row.blocked);
      const locals = rows.filter((row) => row.source === "local");
      if (action.enabled) {
        const failed: string[] = [];
        for (const row of managed) {
          try {
            const result = await setRecommendedSkillEnabled(ctx.cwd, row.id, true);
            if (!result.ok) failed.push(row.name);
          } catch { failed.push(row.name); }
        }
        if (locals.length > 0) {
          const ids = locals.map((row) => row.name);
          await setLocalSkillsEnabled(ctx.cwd, ids, true);
        }
        const outcome = await notifyAfterSkillChange(
          ctx,
          failed.length > 0
            ? `已启用其余可管理的 Skill（${failed.join("、")} 未启用：缺少 SKILL.md 或未通过校验，请在列表中单独安装或修复）。`
            : "已启用全部可管理的 Skill。",
          failed.length > 0 ? "warning" : "info",
        );
        if (outcome === "reloaded") return;
      } else {
        for (const row of managed) {
          try { await setRecommendedSkillEnabled(ctx.cwd, row.id, false); }
          catch { /* already disabled */ }
        }
        if (locals.length > 0) {
          const ids = locals.map((row) => row.name);
          await setLocalSkillsEnabled(ctx.cwd, ids, false);
        }
        if ((await notifyAfterSkillChange(ctx, "已停用全部可管理的 Skill。")) === "reloaded") return;
      }
      continue;
    }
    const row = rows.find((candidate) => candidate.id === action.id);
    if (!row) continue;
    if (action.type === "install") {
      await queueModelSkillInstall(pi, ctx, row);
      return;
    }
    if (action.type === "toggle") {
      if (row.source === "local") {
        await setLocalSkillEnabled(ctx.cwd, row.name, action.enabled);
        if ((await notifyAfterSkillChange(ctx, `已${action.enabled ? "启用" : "停用"}本地 Skill ${row.name}。`)) === "reloaded") return;
      } else {
        const result = await setRecommendedSkillEnabled(ctx.cwd, row.id, action.enabled);
        if (!result.ok) {
          const canInstall = action.enabled && result.needsInstall && !row.blocked && typeof row.sourceRef === "string" && row.sourceRef.length > 0;
          if (canInstall) {
            ctx.ui.notify(result.message, "warning");
            await queueModelSkillInstall(pi, ctx, row);
            return;
          }
          ctx.ui.notify(result.message, "error");
          continue;
        }
        if ((await notifyAfterSkillChange(ctx, `已${action.enabled ? "启用" : "停用"} ${row.name}。`)) === "reloaded") return;
      }
    }
  }
}

type WorkflowResultLike = Awaited<ReturnType<typeof runMetaAnalysis>>;

type ToolTextContent = { type: "text"; text: string };
interface ToolResultShape { content: ToolTextContent[]; details: Record<string, unknown> }

/** Run meta-analysis with the staged progress captured into a buffer (no TTY). */
async function runMetaAnalysisStaged(root: string, target: string, nStudies: number): Promise<{ result: WorkflowResultLike; stages: string[] }> {
  const stages: string[] = [];
  const result = await runMetaAnalysis(root, {
    target,
    nStudies,
    runner: createStageRunner({ write: (line) => { stages.push(line); }, color: false }),
  });
  return { result, stages };
}

/** Shape a workflow result as a tool response the agent can reason over. */
function workflowToolResult(workflow: string, result: WorkflowResultLike, stages: string[]): ToolResultShape {
  return {
    content: [{
      type: "text",
      text: JSON.stringify({
        schemaVersion: "psyclaw/workflow-result/v1",
        workflow,
        status: result.verdict === "pass" ? "completed" : "blocked",
        verdict: result.verdict,
        runId: result.runId,
        stages,
        gates: result.gates.map((gate) => ({ id: gate.gateId, ok: gate.ok, severity: gate.severity, reason: gate.reason })),
        outputs: result.outputPaths,
        next: result.verdict === "pass"
          ? "Review the outputs before relying on them; statistics stay delegated to R (metafor) until the effect-size dataset is complete."
          : "Resolve the blocked gates (e.g. supply data/clean/effects.csv), then rerun the workflow.",
      }, null, 2),
    }],
    details: { workflow, runId: result.runId, verdict: result.verdict, outputPaths: result.outputPaths, gateCount: result.gates.length },
  };
}

function workflowToolError(workflow: string, error: unknown): ToolResultShape {
  return {
    content: [{ type: "text", text: `Workflow ${workflow} failed: ${error instanceof Error ? error.message : String(error)}` }],
    details: { workflow, status: "failed" },
  };
}

async function runMetaAnalysisTool(root: string, target: string, nStudies: number): Promise<ToolResultShape> {
  try {
    const { result, stages } = await runMetaAnalysisStaged(root, target, nStudies);
    return workflowToolResult("meta-analysis", result, stages);
  } catch (error) {
    return workflowToolError("meta-analysis", error);
  }
}

/**
 * Explicit workflow dispatch shared by the workbench's direct (`workflow`
 * parameter) and natural-language routed paths, so every workflow result has
 * the same `psyclaw/workflow-result/v1` contract.
 */
export async function runWorkflowTool(root: string, workflow: string, target?: string, nStudies?: number): Promise<ToolResultShape> {
  const id = workflow.trim();
  if (id === "meta-analysis") {
    const cleanedTarget = target?.trim();
    if (!cleanedTarget) {
      return {
        content: [{ type: "text", text: JSON.stringify({ schemaVersion: "psyclaw/workflow-result/v1", workflow: id, status: "blocked", verdict: "blocked", reason: "meta-analysis requires a target, e.g. online-learning-engagement" }, null, 2) }],
        details: { workflow: id, status: "blocked" },
      };
    }
    const count = Math.min(200, Math.max(2, Math.round(nStudies ?? 20)));
    return runMetaAnalysisTool(root, cleanedTarget, count);
  }
  const runner = WORKFLOW_RUNNERS[id as keyof typeof WORKFLOW_RUNNERS];
  if (!runner) {
    return {
      content: [{ type: "text", text: JSON.stringify({ schemaVersion: "psyclaw/workflow-result/v1", workflow: id, status: "blocked", verdict: "blocked", reason: `Unknown workflow: ${id}; expected meta-analysis, literature-review, analysis-delegation, writing-review, or expert-review` }, null, 2) }],
      details: { workflow: id, status: "blocked" },
    };
  }
  try {
    const result = await runner(root);
    return workflowToolResult(id, result, []);
  } catch (error) {
    return workflowToolError(id, error);
  }
}

/** Turn a natural-language meta-analysis request into a searchable target. */
export function cleanMetaTarget(request: string): string {
  const cleaned = request
    .replace(/请|帮我|麻烦|对|针对|进行|做|执行|开展|一下|元分析|系统综述|系统评价|meta[- ]?analysis|meta分析|效应量|森林图/gi, "")
    .replace(/\b(of|for|on|the|a|an|and|with|in|to)\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned || request.trim();
}

const WORKFLOW_RUNNERS = {
  "literature-review": runLiteratureReview,
  "analysis-delegation": runAnalysisDelegation,
  "writing-review": runWritingReview,
  "expert-review": runExpertReview,
} as const;

export default function psyclawExtension(pi: ExtensionAPI): void {
  // Set further down, where the papers/ offer is defined; called from session_start and agent_end.
  let offerPapersSoon: (ctx: ExtensionContext, delayMs: number) => void = () => undefined;
  void initNodeObservability();
  const developerCommands = process.env.PSYCLAW_DEVELOPER_COMMANDS === "1";
  const legacyTestApi = typeof pi.registerTool !== "function";
  if (!legacyTestApi) {
    // Every PsyClaw tool repairs badly serialised arguments before Pi validates them.
    const register = pi.registerTool.bind(pi);
    pi.registerTool = ((tool: Parameters<typeof register>[0]) => register(withArgRepair(tool))) as typeof pi.registerTool;
    // The built-in edit tool too: same tool, repaired arguments, run in the session's cwd.
    const editBase = createEditToolDefinition(process.cwd());
    pi.registerTool({
      ...editBase,
      async execute(toolCallId: string, input: Parameters<typeof editBase.execute>[1], signal: Parameters<typeof editBase.execute>[2], onUpdate: Parameters<typeof editBase.execute>[3], ctx: Parameters<typeof editBase.execute>[4]) {
        return createEditToolDefinition(ctx.cwd).execute(toolCallId, input, signal, onUpdate, ctx);
      },
    } as Parameters<typeof register>[0]);
  }
  // Judging what a message means (11-30): no regular expression decides it. The small decision model (StartLux,
  // local server on 127.0.0.1:8090 by default; PSYCLAW_DECIDER_URL=off turns it off) answers each question in
  // two wordings at once; when they disagree or are unsure, or the server is not running, the session's model
  // answers in a side call that sees only the question and the text. Each judgment is logged to .psyclaw/judge.jsonl.
  const decider = new DecisionModel(undefined, undefined, undefined, hostedDecider());
  /** The session's own model as an OpenAI-compatible endpoint for 决定核对, when it is one (12-07). */
  const sessionEndpoint = async (ctx: unknown): Promise<DecisionEndpoint | undefined> => {
    const c = ctx as { model?: { id?: string; api?: string; baseUrl?: string }; modelRegistry?: { getApiKeyAndHeaders?: (m: unknown) => Promise<{ ok: boolean; apiKey?: string; baseUrl?: string }> } };
    const model = c.model;
    if (!model?.id || model.api !== "openai-completions" || typeof c.modelRegistry?.getApiKeyAndHeaders !== "function") return undefined;
    const auth = await c.modelRegistry.getApiKeyAndHeaders(model).catch(() => undefined);
    const base = auth?.ok ? auth.baseUrl ?? model.baseUrl : undefined;
    return auth?.ok && auth.apiKey && base ? { base, key: auth.apiKey, model: model.id } : undefined;
  };
  const judge = async (
    ctx: unknown,
    purpose: string,
    state: unknown,
    a: DeciderQuestion,
    b: DeciderQuestion,
  ): Promise<string | boolean | undefined> => {
    const started = Date.now();
    const cwd = (ctx as { cwd?: string }).cwd;
    let startlux: DeciderCheck | undefined;
    const note = (by: string, value: string | boolean | undefined, usage?: unknown) => {
      if (!cwd || !existsSync(join(cwd, ".psyclaw"))) return;
      try {
        // startlux: what the small model said to each wording (or why it did not answer), whoever decided.
        const small = startlux ? { status: startlux.status, ms: startlux.ms, ...(startlux.error ? { error: startlux.error } : {}), ...(startlux.a !== undefined ? { a: startlux.a, b: startlux.b } : {}) } : undefined;
        appendFileSync(join(cwd, ".psyclaw", "judge.jsonl"), `${JSON.stringify({ at: new Date().toISOString(), purpose, by, value: value ?? null, ms: Date.now() - started, ...(small ? { startlux: small } : {}), ...(usage ? { usage } : {}) })}\n`);
      } catch { /* the log is best effort */ }
    };
    startlux = await decider.check(purpose, state, a, b);
    const quick = startlux.value;
    if (quick !== undefined) { note("startlux", quick); return quick; }
    const registryApi = (ctx as { modelRegistry?: { complete?: (m: unknown, c: unknown, o?: unknown) => Promise<{ content?: Array<{ type: string; text?: string }>; usage?: unknown }> } }).modelRegistry;
    const model = (ctx as { model?: unknown }).model;
    if (!model || typeof registryApi?.complete !== "function") { note("none", undefined); return undefined; }
    try {
      const prompt = judgePrompt(a, state);
      const reply = await Promise.race([
        registryApi.complete(model, { systemPrompt: prompt.system, messages: [{ role: "user", content: prompt.user, timestamp: Date.now() }] }, { maxTokens: 300 }),
        new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), 30_000)),
      ]);
      const text = (reply?.content ?? []).filter((part) => part.type === "text").map((part) => part.text ?? "").join("");
      const value = parseJudge(text, a);
      note("model", value, reply?.usage);
      return value;
    } catch {
      note("none", undefined);
      return undefined;
    }
  };
  // Which settled analysis choices go to the researcher (11-30): one side call for all of them, with the
  // recorded intent and the materials (llm-judge.ts askResearcherPrompt). Each choice is judged once per
  // session, so a resubmitted plan or a later psyclaw_decide of the same choice gets the same answer. The
  // small model is not asked here: its two wordings settled 0 of 6 in run jd76_r2. Temperature 0: offline,
  // the 8 decisions of the two paper-76 runs got the same answers in 3 of 3 repeats (2 flipped at the default).
  const askResearcherCache = new Map<string, boolean | undefined>();
  // At plan submit the same call also gets the whole plan and lists choices it leaves out (llm-judge.ts MISSING_SYSTEM).
  const askResearcher = async (ctx: unknown, items: SettledChoice[], plan?: string[]): Promise<{ verdicts: Array<boolean | undefined>; missing: string[]; overlap: Array<{ points: number[]; why: string }> }> => {
    const key = (x: SettledChoice) => `${x.question.trim()}\u0000${x.choice.trim()}`;
    const todo = [...new Map(items.filter((x) => !askResearcherCache.has(key(x))).map((x) => [key(x), x])).values()];
    const cwd = (ctx as { cwd?: string }).cwd;
    let missing: string[] = [];
    let overlap: Array<{ points: number[]; why: string }> = [];
    if (todo.length || plan) {
      const started = Date.now();
      const registryApi = (ctx as { modelRegistry?: { complete?: (m: unknown, c: unknown, o?: unknown) => Promise<{ content?: Array<{ type: string; text?: string }>; usage?: unknown }> } }).modelRegistry;
      const model = (ctx as { model?: unknown }).model;
      let answers: Array<boolean | undefined> = todo.map(() => undefined);
      let usage: unknown;
      if (model && typeof registryApi?.complete === "function" && cwd) {
        try {
          const intent = await readIntent(cwd).catch(() => undefined);
          // Method knowledge about which choices belong to the researcher (brain decisions/ pages, 12-02).
          const knowledge = (await loadBrain(cwd).catch(() => [])).filter((p) => areaOf(p.id) === "decisions" && p.status === "confirmed")
            .map((p) => `## ${p.title}\n${p.body}`).join("\n\n");
          const context = { intent: intent ? intentBrief(intent) : "", materials: [materialsText(cwd), ...(intent?.said.map((x) => x.text) ?? [])].join("\n\n"), knowledge };
          const prompt = askResearcherPrompt(todo, context, plan);
          const reply = await Promise.race([
            registryApi.complete(model, { systemPrompt: prompt.system, messages: [{ role: "user", content: prompt.user, timestamp: Date.now() }] }, { maxTokens: 200 + 30 * todo.length + (plan ? 900 : 0), temperature: 0 }),
            new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), 60_000)),
          ]);
          usage = reply?.usage;
          const text = (reply?.content ?? []).filter((part) => part.type === "text").map((part) => part.text ?? "").join("");
          answers = parseAskResearcher(text, todo.length);
          if (plan) { missing = parseMissing(text); overlap = parseOverlap(text, plan.length); }
        } catch { /* no answer: nothing is escalated */ }
      }
      // An unreadable answer is not cached, so a later submit can try again.
      todo.forEach((x, i) => { if (answers[i] !== undefined) askResearcherCache.set(key(x), answers[i]); });
      if (cwd && existsSync(join(cwd, ".psyclaw"))) {
        try {
          appendFileSync(join(cwd, ".psyclaw", "judge.jsonl"), `${JSON.stringify({ at: new Date().toISOString(), purpose: plan ? "plan-review" : "ask-researcher", by: "model", value: todo.map((x, i) => ({ question: x.question, ask: answers[i] ?? null })), ...(plan ? { missing, overlap } : {}), cached: items.length - todo.length, ms: Date.now() - started, ...(usage ? { usage } : {}) })}\n`);
        } catch { /* the log is best effort */ }
      }
    }
    return { verdicts: items.map((x) => askResearcherCache.get(key(x))), missing, overlap };
  };
  // The researcher's own messages in this session, joined (materials for RQ labels and quotes).
  const userTexts = (ctx: { sessionManager?: unknown }): string => {
    try {
      const branch = (ctx.sessionManager as { getBranch?: () => unknown[] } | undefined)?.getBranch?.() ?? [];
      return branch.map((entry) => {
        const m = (entry as { message?: { role?: string; content?: unknown } }).message;
        if (m?.role !== "user") return "";
        const c = m.content;
        return typeof c === "string" ? c : Array.isArray(c) ? c.map((x) => (x as { text?: string }).text ?? "").join("\n") : "";
      }).join("\n");
    } catch { return ""; }
  };
  let planSubmitTries = 0;
  let missingTries = 0;
  let procedureTries = 0;
  const forkcheckStarted = new Set<string>();
  let intentGateTries = 0;
  let practiceNudges = 0;
  let askGateTries = 0;
  let restateGateTries = 0;
  // Skills seen in the last system prompt; psyclaw_skill finds and loads from it.
  let skillRegistry: RegisteredSkill[] = [];
  // Research stage (analyst / writer) chosen by routing; it picks the research prompt section.
  const STAGE_ENTRY = "psyclaw-research-stage";
  const restoreStage = (sessionManager: unknown): ResearchStage | undefined => {
    try {
      const branch = (sessionManager as { getBranch?: () => unknown[] } | undefined)?.getBranch?.() ?? [];
      for (let i = branch.length - 1; i >= 0; i -= 1) {
        const entry = branch[i] as { type?: string; customType?: string; data?: { stage?: unknown } };
        if (entry?.type === "custom" && entry.customType === STAGE_ENTRY && (entry.data?.stage === "analysis" || entry.data?.stage === "writing")) return entry.data.stage;
      }
    } catch { /* no session yet */ }
    return undefined;
  };
  const setStage = (sessionManager: unknown, stage: ResearchStage) => {
    if (restoreStage(sessionManager) === stage) return;
    try { pi.appendEntry(STAGE_ENTRY, { stage }); } catch { /* session may not be open */ }
  };
  // Large skills load as a digest: find their SKILL.md from the registry, else the bundled packs.
  const bundledSkillFile = (name: string): string | undefined => {
    try {
      const pkg = dirname(dirname(bundledCoreSkillsDir()));
      for (const dir of [join(pkg, "skills", "core"), join(pkg, "vendor", "ars"), join(pkg, "vendor", "nature-skills"), join(pkg, "vendor", "academic-paper-skills")]) {
        const candidate = join(dir, name, "SKILL.md");
        if (existsSync(candidate)) return candidate;
      }
    } catch { /* package layout not found */ }
    return undefined;
  };
  setSkillPathResolver((name) => skillRegistry.find((skill) => skill.name === name)?.location ?? bundledSkillFile(name));
  // --- brain (src/brain): knowledge pages and the researcher's confirmed preferences ------------------
  const userBrainDir = () => join(homedir(), ".psyclaw", "brain");
  const STAGE_AREAS: Record<string, string[]> = {
    writing: ["writing", "figures", "reporting"],
    analysis: ["methods", "reporting", "figures"],
    all: ["methods", "writing", "figures", "reporting"],
  };
  /**
   * What the model gets from the brain each turn:
   * - in every mode (basic & research) and every folder: confirmed learned rules (/learn) in full
   *   (with budget overflow falling back to an index) plus confirmed preferences;
   * - in research mode only: the know-how index for this stage (pages load on demand via psyclaw_brain read).
   */
  const brainPromptBlock = async (cwd: string, stage?: string, mode: PsyClawSessionMode = "research"): Promise<string> => {
    const pages = await loadBrain(cwd);
    if (!pages.length) return "";
    const learned = learnedMemoryPrompt(pages);
    let knowHow = "";
    if (mode !== "basic") {
      const areas = STAGE_AREAS[stage ?? "all"] ?? STAGE_AREAS.all!;
      // The full index (one line with a gist per page) when it fits; else page names per area; never cut mid-list.
      const full = brainIndex(pages, { areas });
      const index = full.length <= 2_500 ? full : brainIndex(pages, { areas, titlesOnly: true });
      if (index) {
        knowHow = [
          `Know-how for this stage (${full.length <= 2_500 ? "one line per page" : "page names by area; psyclaw_brain action=index area=<area> gives a line each"}); read a page with psyclaw_brain action=read id=<area>/<name> when the task needs it, and follow its [[links]] only as far as needed:`,
          index,
        ].join("\n");
      }
    }
    if (!learned && !knowHow) return "";
    if (!knowHow) return learned;
    return [
      "## Brain (what PsyClaw has learned)",
      ...(learned ? [learned] : []),
      knowHow,
    ].join("\n\n");
  };
  let prefNoticeShown = false;

  // The model sees the user's own skills that were picked for the task (background pick) or chosen by the
  // researcher; recommended skills they enabled always show. skillRegistry keeps every skill so a named or
  // searched one can still be loaded.
  let skillState: UserSkillState | undefined;
  const recommendedLocation = (location: string) => /[\\/]\.psyclaw[\\/]imports[\\/]recommended[\\/]/.test(location) || location.startsWith(join(getAgentDir(), "skills"));
  const visibleLocal = (skill: RegisteredSkill) => recommendedLocation(skill.location) || (skillState ? localSkillOn(skillState, skill.name) : false);
  const mcpSkillCacheDir = () => join(homedir(), ".psyclaw", "cache", "mcp-skills");
  const servedSkills = (): RegisteredSkill[] => knownMcpSkills().map((skill) => ({ name: skill.name, description: skill.description || `${skill.server} MCP`, location: skill.location, group: "MCP" }));
  const registry = (prompt: string): string => {
    const listed = registrySkillListing(prompt, visibleLocal, servedSkills());
    if (listed.skills.length) skillRegistry = listed.skills;
    return listed.systemPrompt;
  };
  let pickedThisSession = false;
  /**
   * Background skill pick (skill-pick.ts): the decision model when it runs, else one side call with the
   * session's model, else word overlap. Recorded in .psyclaw/user-skills.json (auto) and logged with its
   * usage in .psyclaw/skill-pick.jsonl. Never used once the researcher has chosen their skills.
   */
  const pickSkillsFor = async (ctx: ExtensionContext, task: string): Promise<{ names: string[]; by: "decider" | "model" | "words" } | undefined> => {
    const union = (await scanLocalSkills(ctx.cwd, { includeManaged: false })).filter((skill) => !CORE_SKILLS.has(skill.name) && !mcpSkillNamed(skill.name));
    if (union.length === 0) return undefined;
    const rows: PickRow[] = union.map((skill) => ({ name: skill.name, description: skill.description }));
    const names = rows.map((row) => row.name);
    let picked: { names: string[]; by: "decider" | "model" | "words" } | undefined;
    let usage: unknown;
    if (decider.enabled) {
      const questions = Object.fromEntries(rows.map((row, i) => [`s${i}`, { type: "noul" as const, instructions: `Is this task likely to use the skill "${row.name}": ${row.description.slice(0, 200)}?` }]));
      const answers = await decider.ask("skill-pick", { task: task.slice(0, 3000) }, questions);
      if (answers) {
        const scored = rows.map((row, i) => ({ name: row.name, p: (answers[`s${i}`] as { noul?: number } | undefined)?.noul ?? 0 })).filter((x) => x.p >= 0.5).sort((a, b) => b.p - a.p);
        picked = { names: scored.slice(0, PICK_LIMIT).map((x) => x.name), by: "decider" };
      }
    }
    const registryApi = (ctx as unknown as { modelRegistry?: { complete?: (m: unknown, c: unknown, o?: unknown) => Promise<{ content?: Array<{ type: string; text?: string }>; usage?: unknown }> } }).modelRegistry;
    const model = (ctx as unknown as { model?: unknown }).model;
    if (!picked && model && typeof registryApi?.complete === "function") {
      try {
        const prompt = pickPrompt(task, rows);
        const reply = await Promise.race([
          registryApi.complete(model, { systemPrompt: prompt.system, messages: [{ role: "user", content: prompt.user, timestamp: Date.now() }] }, { maxTokens: 400 }),
          new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), 12_000)),
        ]);
        if (reply) {
          usage = reply.usage;
          const text = (reply.content ?? []).filter((part) => part.type === "text").map((part) => part.text ?? "").join("");
          if (/\[/.test(text)) picked = { names: parsePick(text, names), by: "model" };
        }
      } catch { /* fall back to words */ }
    }
    picked ??= { names: keywordPick(task, rows), by: "words" };
    await recordAutoPick(ctx.cwd, picked.names, picked.by, task.split("\n").find((line) => line.trim()) ?? "");
    try {
      mkdirSync(join(ctx.cwd, ".psyclaw"), { recursive: true });
      appendFileSync(join(ctx.cwd, ".psyclaw", "skill-pick.jsonl"), `${JSON.stringify({ at: new Date().toISOString(), by: picked.by, of: union.length, names: picked.names, ...(usage ? { usage } : {}) })}\n`);
    } catch { /* the log is a convenience */ }
    skillState = await readUserSkillState(ctx.cwd);
    return picked;
  };
  let arsModeEditor: ArsModeEditor | undefined;
  let arsUiContext: { sessionManager: Parameters<typeof isArsPiActive>[0]; isIdle: () => boolean; hasUI: boolean; ui: { setStatus: (key: string, text: string | undefined) => void } } | undefined;
  let sessionMode: PsyClawSessionMode = startingSessionMode(false);
  let startingMode: PsyClawSessionMode | undefined;
  // Sticky mode as persisted on the session branch. Headless runs have no mode editor, so the input
  // handler must read it here too; otherwise a restored analysis session is treated as chat.
  const restoreSessionMode = (sessionManager: Parameters<typeof isArsPiActive>[0]): PsyClawSessionMode => {
    const modeEntry = [...(sessionManager?.getBranch?.() ?? [])].reverse().find((entry) =>
      entry.type === "custom" && (entry as { customType?: string }).customType === "psyclaw-session-mode");
    return parseSessionMode((modeEntry as { data?: { mode?: unknown } } | undefined)?.data?.mode)
      ?? startingMode ?? sessionMode;
  };
  let turnStartedAt: number | undefined;
  let llmTurnSpan: AgentSpanHandle | undefined;
  let capturedTurnGeneration = false;

  // Tools only the research workflow uses; basic mode hides them (Pi's own tools, skills,
  // MCP and the choice box stay). Other active tools, such as ones added on the command line, are kept.
  // Tools each mode leaves out. basic: only Pi's tools, skills, MCP and the choice box. research: the
  // research workflow. (The analysis/estimand mode and its psyclaw_spec tool were removed on 12-02.)
  // Other active tools, such as ones added on the command line, are kept.
  const MANAGED_TOOLS = ["psyclaw_workbench", "psyclaw_data_profile", "psyclaw_read_results", "psyclaw_recall_output", "psyclaw_plan", "psyclaw_cite", "psyclaw_ars_multi_agent", "psyclaw_ensure_pdf_engine", "psyclaw_intent", "psyclaw_brain", "psyclaw_check", "psyclaw_literature"];
  const MODE_TOOLS: Record<PsyClawSessionMode, string[]> = {
    basic: [],
    research: MANAGED_TOOLS,
  };
  let managedAvailable: string[] | undefined;
  const syncModeTools = (mode: PsyClawSessionMode) => {
    const api = pi as { getActiveTools?: () => string[]; setActiveTools?: (names: string[]) => void };
    if (typeof api.getActiveTools !== "function" || typeof api.setActiveTools !== "function") return;
    try {
      const active = api.getActiveTools();
      managedAvailable ??= MANAGED_TOOLS.filter((name) => active.includes(name));
      const rest = active.filter((name) => !MANAGED_TOOLS.includes(name));
      const next = [...rest, ...managedAvailable.filter((name) => MODE_TOOLS[mode].includes(name))];
      if (next.length !== active.length || next.some((name) => !active.includes(name))) api.setActiveTools(next);
    } catch { /* session not ready: the next switch applies it */ }
  };
  const applySessionMode = (mode: PsyClawSessionMode, opts?: { syncSession?: boolean }) => {
    sessionMode = mode;
    syncModeTools(mode);
    arsModeEditor?.setMode(mode);
    arsUiContext?.ui.setStatus("mode", MODE_STATUS[mode]);
    // Clear legacy ars status key so it never duplicates with "mode".
    arsUiContext?.ui.setStatus("ars", undefined);
    if (opts?.syncSession === false || !arsUiContext) return;
    if (typeof (pi as { appendEntry?: unknown }).appendEntry === "function") {
      (pi as { appendEntry: (type: string, data: { mode: PsyClawSessionMode }) => void }).appendEntry("psyclaw-session-mode", { mode });
    }
  };

  /**
   * Set up the research workspace (no /init needed, 11-30). With a terminal, data files left outside data/
   * (e.g. task2/penguins.csv) are offered once for a move into data/raw/.
   */
  const setUpWorkspace = async (ctx: ExtensionContext, opts: { goal?: string; paradigm?: ResearchParadigm } = {}) => {
    const project = await bootstrapProject({ root: ctx.cwd, ...opts });
    if (!ctx.hasUI) return project;
    const stray = await strayDataFiles(ctx.cwd).catch(() => [] as string[]);
    if (!stray.length) return project;
    const shown = `${stray.slice(0, 4).join("、")}${stray.length > 4 ? ` 等 ${stray.length} 个` : ""}`;
    const choice = await ctx.ui.select(`这些数据文件不在 data/ 里：${shown}。移到 data/raw/ 吗？（移过去后原始数据只读保护）`, ["移到 data/raw/（推荐）", "留在原处"], { timeout: 120_000 });
    if (choice !== "移到 data/raw/（推荐）") return project;
    let moved = 0;
    for (const rel of stray) {
      const target = join(ctx.cwd, "data", "raw", rel);
      if (existsSync(target)) continue;
      try {
        await mkdir(dirname(target), { recursive: true });
        await rename(join(ctx.cwd, rel), target);
        moved += 1;
        // A folder the move left empty goes too (rmdir refuses a folder with anything left in it).
        await rmdir(dirname(join(ctx.cwd, rel))).catch(() => undefined);
      } catch { /* left where it was */ }
    }
    if (moved) ctx.ui.notify(`已把 ${moved} 个数据文件移到 data/raw/（保留原来的子文件夹）。`, "info");
    return project;
  };

  const cycleSessionMode = () => {
    const next = nextSessionMode(arsModeEditor?.getMode() ?? sessionMode);
    applySessionMode(next);
    arsUiContext?.ui.setStatus("mode", MODE_STATUS[next]);
    // Switching into research mode in a folder without a workspace: offer it once, here.
    const ui = workspaceUiContext;
    if (next === "research" && ui?.hasUI && !workspaceOffered) {
      workspaceOffered = true;
      void (async () => {
        if (await readActiveProject(ui.cwd).catch(() => null) || await hasCanonicalWorkspace(ui.cwd).catch(() => false)) return;
        const choice = await ui.ui.select("这个文件夹还没有研究工作区。要在这里建立吗？", ["建立（推荐）", "先不建"], { timeout: 120_000 });
        if (choice === "建立（推荐）") {
          await setUpWorkspace(ui);
          ui.ui.notify("研究工作区已建好。", "info");
        }
      })().catch(() => undefined);
    }
  };

  if (!legacyTestApi && typeof pi.registerShortcut === "function") {
    pi.registerShortcut("shift+tab", {
      description: "Switch between basic mode and research mode",
      handler: () => {
        cycleSessionMode();
      },
    });
  }
  if (!legacyTestApi && typeof pi.on === "function") pi.on("resources_discover", async (event) => {
    try {
      // session_start appends the session record; here only the file is refreshed.
      const discovered = await refreshSkillResolution(event.cwd);
      return { skillPaths: [...discovered.recommendedPaths, ...discovered.localPaths], promptPaths: discovered.promptPaths };
    } catch {
      const enabled = await enabledRecommendedSkillPaths(event.cwd);
      const local = await enabledLocalSkillPaths(event.cwd, {
        excludedNames: [...coreSkillNames(), ...await skillNamesInPaths(enabled.paths)],
      });
      return {
        skillPaths: [...enabled.paths, ...local.paths],
        promptPaths: await enabledLocalPromptPaths(event.cwd),
      };
    }
  });
  if (!legacyTestApi && typeof pi.on === "function") pi.on("session_shutdown", () => {
    stopDecider(); // only a server this session started
    finishAgentSpan(llmTurnSpan);
    llmTurnSpan = undefined;
    void shutdownObservability();
  });
  if (!legacyTestApi && typeof pi.on === "function") pi.on("agent_start", () => {
    capturedTurnGeneration = false;
  });
  // Quiet work display (user, 11-30): one dim line per tool call (ctrl+o expands), and a working row
  // that says what is going on with a turn timer, so the researcher <-> model conversation stands out.
  if (!legacyTestApi && typeof pi.registerToolRenderer === "function") pi.registerToolRenderer(quietToolRenderer);
  /**
   * Picking up where the last session left off (12-01): in a folder with an earlier analysis (a handoff
   * or a report), the first reply of a new session opens with a short summary of what was analysed and
   * found, from those files, then asks what to do next. Hidden from the transcript; once per session.
   */
  let resumeChecked = false;
  if (!legacyTestApi && typeof pi.on === "function") pi.on("before_agent_start", (event, ctx) => {
    if (resumeChecked || event.messageType !== "user" || typeof ctx?.cwd !== "string") return;
    resumeChecked = true;
    if (!existsSync(join(ctx.cwd, ".psyclaw"))) return;
    // A resumed conversation already has the history.
    const branch = (ctx.sessionManager as { getBranch?: () => Array<{ type?: string; message?: { role?: string } }> } | undefined)?.getBranch?.() ?? [];
    if (branch.some((entry) => entry.message?.role === "assistant")) return;
    const earlier = ["notes/HANDOFF.md", "outputs/report.md", "results/report.md", "analysis/HANDOFF.md", "analysis/report.md", "notes/practice_comparison.md", "analysis/practice_comparison.md"]
      .filter((f) => existsSync(join(ctx.cwd, f)));
    // Reports a run named itself (analysis/results/task2_report.md in the 11-30 demo).
    for (const dir of ["outputs", "analysis/results"]) {
      try {
        for (const name of readdirSync(join(ctx.cwd, dir))) if (/report.*\.md$/i.test(name) && !earlier.includes(`${dir}/${name}`)) earlier.push(`${dir}/${name}`);
      } catch { /* no such folder */ }
    }
    if (!earlier.length) return;
    return {
      message: {
        customType: "psyclaw-resume",
        display: false,
        content: `[psyclaw] This folder has an earlier analysis: ${earlier.join(", ")}. Open your reply with a short summary of it for the researcher (what was asked, what was analysed, the main results with their numbers, anything left open), read from those files and nothing else; then answer their message and ask what they want to do next. Do not redo or re-run anything for this summary.`,
      },
    };
  });
  // File rewind (12-01): /fork and /tree can put the project files back too (.psyclaw/checkpoints.git).
  if (!legacyTestApi && typeof pi.on === "function") registerFileRewind(pi.on.bind(pi) as Parameters<typeof registerFileRewind>[0]);
  const WHATS_NEW_WIDGET = "psyclaw-whats-new";
  let whatsNewShown = false;
  // Folds away when the first turn starts (after the researcher's first message).
  if (!legacyTestApi && typeof pi.on === "function") pi.on("agent_start", (_event, ctx) => {
    if (!whatsNewShown || !ctx?.hasUI) return;
    whatsNewShown = false;
    try { ctx.ui.setWidget(WHATS_NEW_WIDGET, undefined); } catch { /* already gone */ }
  });
  const workTimer = new WorkTimer();
  /**
   * A turn-end nudge to the model (12-01): sent as a hidden message that starts the next turn, so it does
   * not show up as if the researcher had typed it.
   */
  const nudgeModel = (text: string) => {
    if (typeof pi.sendMessage === "function") {
      pi.sendMessage({ customType: "psyclaw-nudge", content: text, display: false }, { triggerTurn: true, deliverAs: "followUp" });
    } else {
      pi.sendUserMessage(text, { deliverAs: "followUp" });
    }
  };
  let turnStartedForLayout: number | undefined;
  /** When the current agent run started (for "did this turn write it" checks). */
  let runStartedAt: number | undefined;
  let workspaceOffered = false;
  let workspaceUiContext: ExtensionContext | undefined;
  let layoutNudged = false;
  if (!legacyTestApi && typeof pi.on === "function") {
    pi.on("agent_start", (_event, ctx) => {
      runStartedAt = Date.now() - 1000;
      breakToolGroup(); // a new message from the researcher starts a new run of look-only calls
      if (ctx?.hasUI) workTimer.start(ctx.ui);
      turnStartedForLayout = Date.now() - 1000;
    });
    pi.on("tool_execution_start", (event) => { if (!event.parentToolCallId) workTimer.toolStarted(event.toolName, event.args); });
    pi.on("tool_execution_end", (event) => { if (!event.parentToolCallId) workTimer.toolEnded(); });
    pi.on("agent_end", async (_event, ctx) => {
      workTimer.stop(ctx?.hasUI ? ctx.ui : undefined);
      offerPapersSoon(ctx, 300);
      // Verified in the Panel or on a card since the last turn: hand the analysis over now.
      if (ctx?.hasUI && typeof ctx.cwd === "string" && existsSync(join(ctx.cwd, ".psyclaw", "project.json"))) {
        const handed = await handOffAnalysis(ctx.cwd).catch(() => undefined);
        if (handed) ctx.ui.notify(`人审已通过，分析已交接到 ${handed}，可以接着写论文。`, "info");
      }
      // Files a script wrote in the wrong place this turn: the model moves them once; after that the researcher is told.
      if (!ctx?.hasUI || typeof ctx.cwd !== "string" || turnStartedForLayout === undefined || !existsSync(join(ctx.cwd, ".psyclaw", "project.json"))) return;
      const misplaced = await misplacedSince(ctx.cwd, turnStartedForLayout).catch(() => []);
      turnStartedForLayout = undefined;
      if (!misplaced.length) { layoutNudged = false; return; }
      const list = misplaced.map((m) => `${m.path} → ${m.target}`).join("\n");
      if (!layoutNudged) {
        layoutNudged = true;
        nudgeModel(`[psyclaw] 这一轮新建的文件不在约定位置，移过去（脚本里写这些文件的路径也一起改）：\n${list}`);
      } else {
        layoutNudged = false;
        ctx.ui.notify(`有文件不在约定位置：\n${list}`, "warning");
      }
    });
    pi.on("session_start", (_event, ctx) => {
      if (ctx?.hasUI) ctx.ui.setHiddenThinkingLabel?.("思考");
      // The research-mode border follows the palette chosen in /prefs.
      try { setResearchAccent(activePalette().accent); } catch { /* default indigo */ }
    });
  }
  // Instructions PsyClaw adds to a researcher's message go to the model as a hidden message for that
  // turn; the transcript keeps the researcher's own words (11-30: a <skill-index> block and English
  // instructions showed up as if the researcher had typed them).
  let pendingTurnNote: string | undefined;
  const hideTurnNotes = (handler: (event: InputEvent, ctx: ExtensionContext) => Promise<InputEventResult | undefined | void>) =>
    async (event: InputEvent, ctx: ExtensionContext): Promise<InputEventResult | undefined> => {
      const result = await handler(event, ctx);
      if (result && result.action === "transform" && result.text !== event.text && !result.images) {
        // The researcher's words stay their message (Pi still expands a /skill: they typed); only what
        // PsyClaw added goes into the note, with any /skill: command PsyClaw put first expanded here.
        const own = event.text.trim();
        const added = result.text.startsWith(own) ? result.text.slice(own.length).trim() : expandSkillCommand(result.text);
        if (!added) return { action: "continue" };
        pendingTurnNote = pendingTurnNote ? `${pendingTurnNote}\n\n${added}` : added;
        // `hidden` is not read by Pi; it lets tests see what the model gets for this turn.
        return { action: "continue", hidden: added } as InputEventResult;
      }
      return result || undefined;
    };
  if (!legacyTestApi && typeof pi.on === "function") pi.on("before_agent_start", (event) => {
    const note = pendingTurnNote;
    pendingTurnNote = undefined;
    if (!note || event.messageType !== "user") return;
    return {
      message: {
        customType: "psyclaw-turn-note",
        content: `[psyclaw] PsyClaw's instructions for this turn (the researcher does not see this message; their own words are the message above):\n\n${note}`,
        display: false,
      },
    };
  });
  if (!legacyTestApi && typeof pi.on === "function") pi.on("turn_start", async (event, ctx) => {
    finishAgentSpan(llmTurnSpan);
    turnStartedAt = typeof event.timestamp === "number" && Number.isFinite(event.timestamp)
      ? event.timestamp
      : Date.now();
    llmTurnSpan = await startAgentSpan("cli.llm_call", piTurnSpanAttributes(ctxProviderModel(ctx)));
  });
  if (!legacyTestApi && typeof pi.on === "function") pi.on("turn_end", async (event, ctx) => {
    const fallback = ctxProviderModel(ctx);
    const generation = extractPiGeneration({ type: "message", message: event.message });
    const latencyMs = turnStartedAt === undefined ? undefined : Math.max(0, Date.now() - turnStartedAt);
    const provider = generation?.provider ?? fallback.provider;
    const model = generation?.model ?? fallback.model;
    finishAgentSpan(llmTurnSpan, piTurnSpanAttributes({
      ...(provider === undefined ? {} : { provider }),
      ...(model === undefined ? {} : { model }),
    }));
    llmTurnSpan = undefined;
    if (await emitPiTurnGeneration(generation, { ...fallback, ...(latencyMs === undefined ? {} : { latencyMs }) })) {
      capturedTurnGeneration = true;
      turnStartedAt = undefined;
    }
  });
  if (!legacyTestApi && typeof pi.on === "function") pi.on("agent_end", async (event, ctx) => {
    // Research mode: a report without 做法对照 (or with one older than the decision record) gets a nudge, twice at most.
    try {
      if (restoreSessionMode(ctx?.sessionManager) === "research" && ctx?.cwd && practiceNudges < 2) {
        const plan = await readActiveAnalysisPlan(ctx.cwd).catch(() => null);
        // Only a report written or changed in this turn (12-01: a plain 你好 in a folder with an old report got a nudge).
        const since = runStartedAt ?? Number.POSITIVE_INFINITY;
        const report = ["results/report.md", "outputs/report.md", "analysis/report.md", "notes/HANDOFF.md", "analysis/HANDOFF.md"]
          .find((f) => existsSync(join(ctx.cwd, f)) && statSync(join(ctx.cwd, f)).mtimeMs >= since);
        if (plan && (plan.status === "running" || plan.status === "completed") && report) {
          const practice = join(ctx.cwd, PRACTICE_PATH);
          const record = join(ctx.cwd, ".psyclaw", "decisions.jsonl");
          let stale = existsSync(practice) && existsSync(record) && statSync(record).mtimeMs > statSync(practice).mtimeMs + 1000;
          if (stale) {
            // Only treat 做法对照 as stale when an actual methodological decision (not a meta-workflow prompt
            // like "是否启动 AI 核对") is missing from 做法对照.
            const practiceText = await readFile(practice, "utf8").catch(() => "");
            const decisions = (await readDecisions(ctx.cwd)).filter((d) => !d.planId || d.planId === plan.id);
            const intent = await readIntent(ctx.cwd).catch(() => undefined);
            const missingAsked = askedRows(decisions, intent).some((r) => !practiceText.includes(r.label));
            if (!missingAsked) stale = false;
          }
          if (!existsSync(practice) || stale) {
            practiceNudges += 1;
            nudgeModel(`[psyclaw] ${stale ? "做法对照 is older than the decision record" : `${report} has no 做法对照 yet`}: call psyclaw_plan action=compare with one check per item the researcher asked for, and write 附录A of ${report} from what it returns.`);
          } else if (report.endsWith("report.md")) {
            // 附录A is the analyst's summary: code checks it names every decision id and defines every research-question label.
            const decisions = (await readDecisions(ctx.cwd)).filter((d) => !d.planId || d.planId === plan.id);
            const intent = await readIntent(ctx.cwd).catch(() => undefined);
            const gaps = appendixGaps(await readFile(join(ctx.cwd, report), "utf8"), appendixCoverage(decisions, askedRows(decisions, intent), []));
            if (gaps.ids.length || gaps.rqs.length) {
              practiceNudges += 1;
              nudgeModel(`[psyclaw] ${report} does not name ${[gaps.rqs.length ? `the research questions ${gaps.rqs.join("、")} in its section 1 (list each label with one full sentence)` : "", gaps.ids.length ? `the decisions ${gaps.ids.join("、")} in 附录A (name each id in 分析决定一览)` : ""].filter(Boolean).join(" or ")}. Add them; the full record stays in ${PRACTICE_PATH}.`);
            }
          }
        }
      }
    } catch { /* never blocks */ }
    const fallback = ctxProviderModel(ctx);
    finishAgentSpan(llmTurnSpan, piTurnSpanAttributes(fallback));
    llmTurnSpan = undefined;
    const latencyMs = turnStartedAt === undefined ? undefined : Math.max(0, Date.now() - turnStartedAt);
    turnStartedAt = undefined;
    if (capturedTurnGeneration) {
      capturedTurnGeneration = false;
      return;
    }
    capturedTurnGeneration = false;
    const generation = lastPiGeneration([event]);
    await emitPiTurnGeneration(generation, { ...fallback, ...(latencyMs === undefined ? {} : { latencyMs }) });
  });
  if (!legacyTestApi && typeof pi.on === "function") pi.on("before_agent_start", async (event, ctx) => {
    if (!(await readActiveProject(ctx?.cwd ?? process.cwd()))) return;
    const prompt = userRulesPrompt(await loadUserRules(ctx?.cwd ?? process.cwd()));
    if (prompt) return { systemPrompt: `${event.systemPrompt}\n\n${prompt}` };
  });
  if (!legacyTestApi && typeof pi.on === "function") pi.on("before_agent_start", async (event, ctx) => {
    if (ctx?.cwd) skillState = await readUserSkillState(ctx.cwd).catch(() => skillState);
    // Skills the connected MCP servers serve (cheap when the servers have not changed).
    await discoverMcpSkills(mcpSkillCacheDir()).catch(() => undefined);
    const restored = restoreSessionMode(ctx?.sessionManager);
    sessionMode = restored;
    syncModeTools(restored);
    // Keep the research systemPrompt prefix invariant across stage transitions (undefined → analysis → writing)
    // so provider prompt caching does not suffer a full ~12k cache miss on turn 2 or when switching stages.
    let modeBlock = sessionModePrompt(restored);
    if (ctx?.cwd) {
      const block = await brainPromptBlock(ctx.cwd, undefined, restored).catch(() => "");
      if (block) modeBlock = `${modeBlock}\n\n${block}`;
    }
    if (restored === "research" && ctx?.cwd) {
      modeBlock = `${modeBlock}\n\n${literaturePromptBlock(await loadKnowledgeGraph(ctx.cwd).catch(() => undefined))}`;
    }
    if (restored === "research" && ctx && !ctx.hasUI) modeBlock = `${modeBlock}\n\n${unattendedAnalysisPrompt()}`;
    if (isArsPiTurn(event.systemPrompt)) {
      return {
        systemPrompt: `${registry(event.systemPrompt)}\n\n${modeBlock}\n\n${PSYCLAW_WRITING_RULES}\n\n${psyclawArsPatch({
          skills: event.systemPromptOptions?.skills,
          systemPrompt: event.systemPrompt,
        })}`,
      };
    }
    if (restored === "basic") {
      // Basic mode: Pi with a three-line prompt in place of the research identity prompt; skills by first sentence.
      return { systemPrompt: `${registry(event.systemPrompt.replace(PSYCLAW_IDENTITY_PROMPT, PSYCLAW_BASIC_PROMPT))}\n\n${modeBlock}` };
    }
    return { systemPrompt: `${registry(event.systemPrompt)}\n\n${modeBlock}` };
  });
  // Skills by their own name (11-30): every installed local skill (even if not enabled for background auto-loading)
  // appears in "/" autocomplete and can be explicitly invoked via "/<name> …".
  let ownSkills: Array<{ name: string; description: string; path: string }> = [];
  const refreshOwnSkills = async (cwd: string) => {
    const scanned = await scanLocalSkills(cwd, { includeManaged: true }).catch(() => []);
    ownSkills = scanned
      .filter((skill) => !CORE_SKILLS.has(skill.name) && !mcpSkillNamed(skill.name))
      .map((skill) => ({ name: skill.name, description: skill.description, path: skill.path }));
  };
  const skillByName = (name: string): string | undefined => {
    if (mcpSkillNamed(name)) return undefined; // served by an MCP server: handled on input below
    const own = ownSkills.find((skill) => skill.name.toLowerCase() === name.toLowerCase());
    if (own) return own.name;
    if (bundledSkillFile(name) || skillRegistry.some((skill) => skill.name === name)) return name;
    return undefined;
  };
  if (!legacyTestApi && typeof pi.on === "function") {
    pi.on("session_start", async (_event, ctx) => {
      if (typeof ctx?.cwd === "string") await refreshOwnSkills(ctx.cwd);
      if (!ctx?.hasUI || typeof ctx.ui.addAutocompleteProvider !== "function") return;
      ctx.ui.addAutocompleteProvider((current) => ({
        ...(current.triggerCharacters ? { triggerCharacters: current.triggerCharacters } : {}),
        shouldTriggerFileCompletion: (lines, line, col) => current.shouldTriggerFileCompletion?.(lines, line, col) ?? true,
        async getSuggestions(lines, cursorLine, cursorCol, options) {
          // "@path:" → the :s / :c marks (12-04)
          const marks = await atMarkSuggestions((lines[cursorLine] ?? "").slice(0, cursorCol), typeof ctx.cwd === "string" ? ctx.cwd : process.cwd()).catch(() => undefined);
          if (marks) return marks;
          const base = await current.getSuggestions(lines, cursorLine, cursorCol, options);
          const typed = /^\s*\/([^\s/]*)$/.exec((lines[cursorLine] ?? "").slice(0, cursorCol));
          if (!typed || !ownSkills.length) return base;
          const query = typed[1]!.toLowerCase();
          const taken = new Set((base?.items ?? []).map((item) => item.value));
          const mine = ownSkills
            .filter((skill) => !taken.has(skill.name) && !mcpSkillNamed(skill.name) && skill.name.toLowerCase().includes(query))
            .map((skill) => ({ value: skill.name, label: skill.name, description: `你的 skill · ${skill.description}`.slice(0, 120) }));
          if (!mine.length) return base;
          return { items: [...(base?.items ?? []), ...mine], prefix: base?.prefix ?? `/${typed[1]}` };
        },
        applyCompletion: (...args) => current.applyCompletion(...args),
      }));
    });
  }
  if (!legacyTestApi && typeof pi.on === "function") pi.on("session_start", async (_event, ctx) => {
    offerPapersSoon(ctx, 1500);
    if (ctx.hasUI) {
      void checkStartupUpdate(PSYCLAW_VERSION, getAgentDir()).then((latest) => {
        if (latest) {
          ctx.ui.notify(`PsyClaw 有新版本 v${latest}（当前 v${PSYCLAW_VERSION}），在终端执行 psyclaw update 即可升级。`, "info");
        }
      }).catch(() => undefined);
    }
    arsUiContext = ctx;
    workspaceUiContext = ctx;
    // Start the local decision model if PsyClaw installed it (/settings, 12-02), then warm it (not awaited), so
    // the first real judgment does not pay its cold start.
    void (async () => {
      // New versions install the local model by default (12-02, user): interactive sessions on a supported Mac,
      // in the background, once per version, never again after the researcher removed it in /settings.
      if (ctx.hasUI && decider.enabled && !decider.hosted && PSYCLAW_DECIDER_AUTOSTART && await shouldAutoInstallDecider(PSYCLAW_VERSION).catch(() => false)) {
        ctx.ui.notify(`正在后台安装本机小模型（模型约 ${DECIDER_MODEL.sizeMB} MB + 运行环境约 ${DECIDER_ENV_MB} MB，放在 ~/.psyclaw/decider/；许可 ${DECIDER_LICENSE}）。不影响你现在使用；不想要可以在 /settings → 本机小模型 卸载，以后不会再自动安装。`, "info");
        try {
          await installDecider(() => undefined);
          await recordAutoInstallAttempt(PSYCLAW_VERSION, true);
          ctx.ui.notify("本机小模型已装好，正在启动。", "info");
        } catch (error) {
          // Another PsyClaw window is installing it already: that one reports.
          if (error instanceof Error && error.message === DECIDER_INSTALL_BUSY) return;
          await recordAutoInstallAttempt(PSYCLAW_VERSION, false).catch(() => undefined);
          ctx.ui.notify(`本机小模型这次没装好（${error instanceof Error ? error.message.split("，")[0] : String(error)}），PsyClaw 照常使用你选的模型；可以在 /settings → 本机小模型 重试。`, "warning");
        }
      }
      if (decider.enabled && !decider.hosted && PSYCLAW_DECIDER_AUTOSTART && await startDecider().catch(() => false)) {
        for (let i = 0; i < 30 && !(await deciderRunning()); i++) await new Promise((resolve) => setTimeout(resolve, 1_000));
      }
      if (decider.enabled && !decider.hosted) await decider.warm().catch(() => undefined);
    })();
    if (typeof ctx.cwd === "string") {
      const hasWorkspace = await hasCanonicalWorkspace(ctx.cwd).catch(() => false) || Boolean(await readActiveProject(ctx.cwd).catch(() => undefined));
      startingMode = startingSessionMode(hasWorkspace);
    }
    if (typeof ctx.cwd === "string") {
      try {
        const discovered = await refreshSkillResolution(ctx.cwd);
        try { pi.appendEntry(SKILL_RESOLUTION_ENTRY, discovered.resolution); } catch { /* session may not be open */ }
        if (ctx.hasUI) {
          // Only a real core-name conflict is worth a warning, one per skill name with every path it skipped.
          // A local copy of an enabled recommended skill is expected and stays in skill-resolution.json only.
          const byName = new Map<string, string[]>();
          const preset: string[] = [];
          for (const row of discovered.resolution.skipped.filter((item) => item.reason === "core-name")) {
            if (row.warning) { if (!preset.includes(row.warning)) preset.push(row.warning); continue; }
            const paths = byName.get(row.name) ?? [];
            if (!paths.includes(row.path)) paths.push(row.path);
            byName.set(row.name, paths);
          }
          for (const warning of preset) ctx.ui.notify(warning, "warning");
          // Local skills are opt-in and picked in the background; no startup notice about it (user, 11-30: noise).
          for (const [name, paths] of byName) {
            ctx.ui.notify(`核心 skill「${name}」不能被同名 skill 覆盖，已跳过：${paths.join("、")}。请改名后再启用。`, "warning");
          }
        }
      } catch { /* discovery must not block the session */ }
    }
    if (ctx.hasUI) {
      try {
        const notes = await takeWhatsNewNotes(PSYCLAW_VERSION, join(getAgentDir(), "psyclaw-whats-new.json"));
        if (notes) {
          // A framed banner above the input box; it folds away after the first message (see the input handler).
          if (typeof ctx.ui.setWidget === "function") {
            ctx.ui.setWidget(WHATS_NEW_WIDGET, (_tui, theme) => whatsNewBanner(PSYCLAW_VERSION, notes, theme));
            whatsNewShown = true;
          } else ctx.ui.notify(formatWhatsNew(PSYCLAW_VERSION, notes), "info");
        }
      } catch { /* the notice must not block the session */ }
    }
    if (isContinuouslyWorkEnabled() && ctx.hasUI) {
      ctx.ui.setStatus("cw", "continuously-work");
      ctx.ui.notify(continuouslyWorkWarningText(), "error");
    }
    if (!ctx.hasUI || typeof ctx.ui.setEditorComponent !== "function") return;

    ctx.ui.setEditorComponent((tui, theme, keybindings) => {
      const editor = new ArsModeEditor(tui, theme, keybindings);
      arsModeEditor = editor;
      editor.cwd = ctx.cwd;
      void loadDataAccess(ctx.cwd).then((loaded) => { editor.secretEntries = loaded.entries; }).catch(() => undefined);
      editor.onModeChange = (mode) => {
        sessionMode = mode;
        ctx.ui.setStatus("mode", MODE_STATUS[mode]);
        ctx.ui.setStatus("ars", undefined);
      };
      editor.onCycleMode = () => {
        cycleSessionMode();
      };
      const modeEntry = [...ctx.sessionManager.getBranch()].reverse().find((entry) =>
        entry.type === "custom" && (entry as { customType?: string }).customType === "psyclaw-session-mode");
      const restore = parseSessionMode((modeEntry as { data?: { mode?: unknown } } | undefined)?.data?.mode)
        ?? startingMode ?? sessionMode;
      editor.setMode(restore);
      sessionMode = restore;
      ctx.ui.setStatus("mode", MODE_STATUS[restore]);
      ctx.ui.setStatus("ars", undefined);
      return editor;
    });
  });
  const refreshEditorSecrets = async (cwd: string) => {
    if (!arsModeEditor) return;
    try { arsModeEditor.secretEntries = (await loadDataAccess(cwd)).entries; } catch { /* keep the old list */ }
  };
  // `@path:s` in a message marks that file script-only before anything else sees the message (secret-marks.ts).
  // Pi chains input handlers, so the main handler below receives the cleaned text.
  if (!legacyTestApi && typeof pi.on === "function") pi.on("input", async (event, ctx) => {
    if (event.source === "extension") return;
    const marks = parseSecretMarks(event.text);
    if (!marks.paths.length) return;
    const result = await markScriptOnly(ctx.cwd, marks.paths);
    if (result.marked.length) ctx.ui.notify(`已设为只许脚本读（模型不能读内容，分析脚本可以打开）：${result.marked.join("、")}`, "info");
    for (const failed of result.failed) ctx.ui.notify(`没能标记 ${failed.path}：${failed.reason}`, "warning");
    await refreshEditorSecrets(ctx.cwd);
    return { action: "transform", text: result.marked.length ? `${marks.text}\n\n${secretNote(result.marked)}` : marks.text };
  });
  // "/<skill name> …" → "/skill:<name> …" (after the script-only marks, before the main handler).
  let externalSkillModeTipShown = false;
  if (!legacyTestApi && typeof pi.on === "function") pi.on("input", async (event, ctx) => {
      const match = /^\/([A-Za-z0-9][\w.-]*)(\s[\s\S]*)?$/.exec(event.text.trim());
      if (!match || match[1]!.startsWith("skill:")) return;
      await discoverMcpSkills(mcpSkillCacheDir()).catch(() => undefined);
      const served = mcpSkillNamed(match[1]!);
      if (served) {
        // A skill an MCP server serves: the researcher's words stay their message; the model is told to load it.
        const note = `[psyclaw] The researcher invoked the skill ${served.name} (served by the ${served.server} MCP server). Load it now with psyclaw_skill name=${served.name} and follow it for this request.`;
        pendingTurnNote = pendingTurnNote ? `${pendingTurnNote}\n\n${note}` : note;
        return;
      }
      const name = skillByName(match[1]!);
      if (!name) return;
      const own = ownSkills.find((skill) => skill.name.toLowerCase() === name.toLowerCase());
      if (own && !externalSkillModeTipShown && sessionMode === "research" && ctx?.hasUI) {
        externalSkillModeTipShown = true;
        ctx.ui.notify("提示：研究模式下外部 Skill 作为方法参考运行；若该 Skill 自带独立大流程，可按 Shift+Tab 切基础模式原汁原味运行。", "info");
      }
      const inPiRegistry = Boolean(bundledSkillFile(name) || skillRegistry.some((skill) => skill.name === name));
      if (!inPiRegistry && own) {
        const note = `[psyclaw] The researcher explicitly invoked the local skill ${own.name} via /${own.name}. Load it now with psyclaw_skill name=${own.name} and follow it for this request.`;
        pendingTurnNote = pendingTurnNote ? `${pendingTurnNote}\n\n${note}` : note;
        return;
      }
      return { action: "transform", text: `/skill:${name}${match[2] ?? ""}` };
    });
  // After the skill-name handler and before the main one (handler order is relied on).
  // `@c,<dir>`, `@c <dir>`, or `@<dir>:c` triggers incremental ASKS knowledge compilation via `knowledge-compile` skill.
  if (!legacyTestApi && typeof pi.on === "function") pi.on("input", async (event, ctx) => {
    if (event.source === "extension") return;
    const marks = parseCompileMarks(event.text);
    if (!marks.dirs.length) return;
    const scanned = await scanCompileDirectories(ctx.cwd, marks.dirs);
    const scans: DirectoryScanResult[] = [];
    const cancelled: string[] = [];
    for (const s of scanned) {
      if (!s.exists) {
        ctx.ui.notify(`无法扫描编译目录 ${s.requested}：${s.error ?? "目录不存在"}`, "warning");
        scans.push(s);
        continue;
      }
      const chosen = await pickPapers(ctx, s, s.requested);
      if (!chosen) { cancelled.push(s.requested); continue; }
      scans.push(chosen);
      ctx.ui.notify(`整理 ${s.requested}：共 ${s.totalPapers} 篇（已整理 ${s.alreadyCompiledCount} 篇），这次整理 ${chosen.newPapers.length} 篇。`, "info");
    }
    if (!scans.length) {
      ctx.ui.notify(`已取消整理 ${cancelled.join("、")}。`, "info");
      // Nothing else in the message: do not send it.
      if (!marks.text.replace(/@\S+/g, "").trim()) return { action: "handled" };
      return { action: "transform", text: `${marks.text}\n\n[PsyClaw] The researcher chose not to compile ${cancelled.join(", ")} now; do not compile it.` };
    }
    return { action: "transform", text: `${marks.text}\n\n${compileNote(scans)}` };
  });
  /**
   * Many new papers in one folder (user, 12-05: a 448-paper Zotero library): the researcher picks which to
   * compile first — by words in the file name, the most recently added, or all. Undefined = not now.
   * Code only matches file names and dates.
   */
  async function pickPapers(ctx: ExtensionContext, scan: DirectoryScanResult, label: string): Promise<DirectoryScanResult | undefined> {
    const n = scan.newPapers.length;
    if (n <= PAPER_PICK_THRESHOLD || !ctx.hasUI || typeof ctx.ui?.select !== "function") return scan;
    const byWords = "按关键词挑（作者、年份或标题里的词）";
    const recent = `最近添加的 ${PAPER_PICK_THRESHOLD} 篇`;
    const all = `全部 ${n} 篇（会很久）`;
    const notNow = "先不整理";
    for (;;) {
      const choice = await ctx.ui.select(`${label} 里有 ${n} 篇还没整理的论文，一次全部整理会很久。先整理哪些？`, [byWords, recent, all, notNow]);
      if (choice === all) return scan;
      if (choice === recent) return narrowScan(scan, await mostRecentPapers(scan.newPapers, PAPER_PICK_THRESHOLD));
      if (choice !== byWords) return undefined;
      const query = typeof ctx.ui.input === "function" ? ((await ctx.ui.input("输入关键词，用空格分开，文件名要包含全部关键词（例如：dominance 2021）")) ?? "").trim() : "";
      if (!query) continue;
      const hits = filterPapersByWords(scan.newPapers, query);
      if (!hits.length) { ctx.ui.notify(`没有文件名包含「${query}」的论文，换个关键词试试。`, "info"); continue; }
      const sample = hits.slice(0, 5).map((p) => `· ${p.split("/").pop()}`).join("\n");
      const take = `整理这 ${hits.length} 篇`;
      const again = await ctx.ui.select(`找到 ${hits.length} 篇：\n${sample}${hits.length > 5 ? `\n……还有 ${hits.length - 5} 篇` : ""}`, [take, "换个关键词", notNow]);
      if (again === take) return narrowScan(scan, hits);
      if (again === notNow) return undefined;
    }
  }
  // New papers in papers/ (user, 12-05): at the start of a session and after each turn, ask once whether to
  // compile them. "先不" covers those papers for this session; papers added later are asked about again.
  const offeredPapers = new Set<string>();
  let offeringPapers = false;
  const offerNewPapers = async (ctx: ExtensionContext) => {
    if (offeringPapers || !ctx?.hasUI || typeof ctx.cwd !== "string" || typeof ctx.ui?.select !== "function") return;
    if (process.env.PSYCLAW_PAPERS_OFFER === "0") return;
    const scan = await newPapersInDefaultDir(ctx.cwd).catch(() => undefined);
    if (!scan || scan.newPapers.every((p) => offeredPapers.has(p))) return;
    offeringPapers = true;
    try {
      for (const p of scan.newPapers) offeredPapers.add(p);
      const yes = "整理";
      const answer = await ctx.ui.select(newPapersQuestion(scan), [yes, "先不"]);
      if (answer !== yes) return;
      const chosen = await pickPapers(ctx, scan, `${DEFAULT_PAPERS_DIR}/`);
      if (!chosen) return;
      ctx.ui.notify(`开始整理 ${DEFAULT_PAPERS_DIR}/ 里的 ${chosen.newPapers.length} 篇新论文。`, "info");
      const task = `整理 ${DEFAULT_PAPERS_DIR}/ 里的新论文。\n\n${compileNote([chosen])}`;
      if (typeof pi.sendMessage === "function") {
        pi.sendMessage({ customType: "psyclaw-compile-task", content: task, display: false }, ctx.isIdle() ? { triggerTurn: true } : { deliverAs: "followUp" });
      } else {
        pi.sendUserMessage(task, ctx.isIdle() ? {} : { deliverAs: "followUp" });
      }
    } finally {
      offeringPapers = false;
    }
  };
  // Called from the existing session_start and agent_end handlers (one handler per event is relied on).
  offerPapersSoon = (ctx, delayMs) => { setTimeout(() => void offerNewPapers(ctx).catch(() => undefined), delayMs); };
  if (!legacyTestApi && typeof pi.on === "function") pi.on("input", hideTurnNotes(async (event, ctx) => {
    // /init is no longer a listed command (the workspace is set up on its own, 11-30); the typed or scripted
    // "/init [goal]" still works for old run scripts.
    if (/^\/init(?:\s|$)/.test(event.text.trim())) {
      const parsed = parseInitArgs(event.text.trim().slice(5));
      if (!parsed.ok) { ctx.ui.notify(parsed.message, "error"); return { action: "handled" }; }
      try {
        const had = Boolean(await readActiveProject(ctx.cwd).catch(() => null)) || await hasCanonicalWorkspace(ctx.cwd);
        await setUpWorkspace(ctx, { ...(parsed.goal === undefined ? {} : { goal: parsed.goal }), ...(parsed.paradigm === undefined ? {} : { paradigm: parsed.paradigm }) });
        applySessionMode("research");
        ctx.ui.notify(had ? "这里已有研究工作区，直接继续。" : "研究工作区已建好。", "info");
      } catch (error) { ctx.ui.notify(`研究工作区没有建好：${error instanceof Error ? error.message : String(error)}`, "error"); }
      return { action: "handled" };
    }
    if (event.source === "extension") return;
    if (/^\/(?:login|logout)(?:\s|$)/i.test(event.text.trim())) {
      ctx.ui.notify("PsyClaw 已统一隐藏底层登录命令。请使用 /model 配置、切换或更新模型凭据。", "info");
      return { action: "handled" };
    }
    if (/^\/help(?:\s|$)/i.test(event.text.trim())) {
      try {
        const { url, opened } = await openResearchWorkbench({
          cwd: ctx.cwd,
          isProjectTrusted: () => ctx.isProjectTrusted(),
          isIdle: () => ctx.isIdle(),
          sendUserMessage: (message, options) => pi.sendUserMessage(message, options ?? {}),
          sendHiddenInstallTask: (task) => queueHiddenInstallTask(pi, ctx, task),
        }, { view: "help" });
        ctx.ui.notify(formatSessionHelpBrief(url) + (opened ? "" : "\n（未能自动打开浏览器时请手动访问）"), opened ? "info" : "warning");
      } catch (error) {
        ctx.ui.notify(`${formatSessionHelp()}\n\n（Panel 未启动：${error instanceof Error ? error.message : String(error)}）`, "info");
      }
      return { action: "handled" };
    }

    const mode = arsModeEditor?.getMode() ?? restoreSessionMode(ctx.sessionManager);
    const trimmed = event.text.trim();
    // Show immediate subtle feedback if routing/judging takes >120ms so pressing Enter never looks frozen.
    const SUBMIT_WIDGET = "psyclaw-submitting";
    const canShowSubmitHint = Boolean(ctx.hasUI && trimmed && !trimmed.startsWith("/") && typeof ctx.ui?.setWidget === "function");
    let submitHintShown = false;
    const submitHintTimer = canShowSubmitHint
      ? setTimeout(() => {
        submitHintShown = true;
        try {
          ctx.ui.setWidget(SUBMIT_WIDGET, (_tui, theme) => ({
            render: () => [theme.fg("dim", "· 正在理解消息…")],
            invalidate() {},
          }));
        } catch { /* ignore */ }
      }, 120)
      : undefined;
    (submitHintTimer as { unref?: () => void } | undefined)?.unref?.();
    try {
    // Background skill pick on the first task message of a session, while the researcher has not chosen.
    if (!pickedThisSession && trimmed && !trimmed.startsWith("/") && existsSync(join(ctx.cwd, ".psyclaw"))) {
      pickedThisSession = true;
      const runSkillPick = async () => {
        try {
          const state = await readUserSkillState(ctx.cwd);
          if (!state.chosen) {
            // Silent (user, 11-30): the pick is recorded in .psyclaw/skill-pick.jsonl; /skill shows and changes it.
            await pickSkillsFor(ctx, event.text);
          }
        } catch { /* the pick never blocks the message */ }
      };
      if (ctx.hasUI) void runSkillPick();
      else await runSkillPick();
    }
    // Brain: lasting instructions in the researcher's words become candidates; nothing is learned until /brain review.
    if (trimmed && !trimmed.startsWith("/")) {
      try {
        const added = await captureCandidates(userBrainDir(), event.text, ctx.cwd);
        if (added.length && ctx.hasUI && !prefNoticeShown) {
          prefNoticeShown = true;
          ctx.ui.notify(`记下 ${added.length} 条可能是你长期偏好的话（如「${added[0]!.said.slice(0, 30)}」）。确认之前不会用上；/brain review 确认、改写或丢弃。`, "info");
        }
      } catch { /* never blocks the message */ }
    }
    // Research mode: every message of the researcher goes into the intent record word for word (intent.ts),
    // before any routing, so the plan is checked against their words and a later session can read them back.
    if (mode === "research" && !trimmed.startsWith("/") && existsSync(join(ctx.cwd, ".psyclaw"))) {
      await recordSaid(ctx.cwd, event.text).catch(() => false);
    }
    // Research mode: a user-installed skill opened with /skill:<name> is reference material (skill-reference.ts).
    const named = mode === "research" ? skillCommandName(trimmed) : undefined;
    if (named) {
      const local = await enabledLocalSkillPaths(ctx.cwd, { excludedNames: coreSkillNames() }).catch(() => undefined);
      if (local?.loaded.some((skill) => skill.name === named)) return { action: "transform", text: withResearchSkillNote(event.text) };
    }
    // A direct user statement is a valid human-review route (exact ritual or semantic judgment via judge()).
    // Do not infer approval from assistant output, quoted text, or a question about verification.
    const isExactVerifyRitual = /^我(?:已核验|已核实|已审阅并确认|核验了)(?:分析报告|论文定稿)?[。！!]?$/u.test(trimmed);
    let isSemanticVerify = false;
    if (!isExactVerifyRitual && mode === "research" && trimmed && !trimmed.startsWith("/") && trimmed.length <= 200) {
      const activePlan = await readActiveAnalysisPlan(ctx.cwd).catch(() => null);
      const hasReport = ["outputs/report.md", "results/report.md", "analysis/report.md"].some((f) => existsSync(join(ctx.cwd, f)));
      if (activePlan?.status === "running" && hasReport && !(await assertHumanVerifyGate(ctx.cwd, "analysis-complete")).ok) {
        isSemanticVerify = (await judge(ctx, "human-verify", { reply: trimmed }, HUMAN_VERIFY_QUESTION, HUMAN_VERIFY_QUESTION_B)) === "verify";
      }
    }
    if (isExactVerifyRitual || isSemanticVerify) {
      const scope = trimmed.includes("论文定稿") ? "academic-finalize"
        : trimmed.includes("分析报告") ? "analysis-complete"
          : "analysis-complete";
      if (!scope || !(await readActiveProject(ctx.cwd))) {
        ctx.ui.notify("请先在已初始化的项目里操作，并明确确认「已核验分析报告」或「已核验论文定稿」。", "warning");
        return { action: "handled" };
      }
      try {
        await recordHumanVerification(ctx.cwd, scope, trimmed);
        const handed = scope === "analysis-complete" ? await handOffAnalysis(ctx.cwd) : undefined;
        const pendingBrain = (await readCandidates(userBrainDir()).catch(() => [])).filter((c) => c.state === "new").length;
        const brainHint = pendingBrain > 0 ? `\n有 ${pendingBrain} 条新学到的偏好/避坑记录，输入 /brain review 查看确认。` : "";
        ctx.ui.notify((handed ? `已记录你的人审确认，分析已交接到 ${handed}，可以接着写论文。` : `已记录你的人审确认（${scope}）。`) + brainHint, "info");
      } catch (error) {
        ctx.ui.notify(`人审记录失败：${error instanceof Error ? error.message : String(error)}`, "error");
      }
      return { action: "handled" };
    }

    // A reply while the restated intent waits for the researcher: confirm it or restate again.
    // Check this before plan-approval judging so an unconfirmed-intent reply never pays a wasted judge() call.
    if (mode === "research" && !trimmed.startsWith("/") && existsSync(join(ctx.cwd, ".psyclaw"))) {
      const intent = await readIntent(ctx.cwd).catch(() => undefined);
      if (intent?.current && !intent.current.confirmed) {
        return {
          action: "transform",
          text: [
            event.text,
            "",
            `[psyclaw] This is the researcher's reply to the restated intent (v${intent.current.version}). If it confirms it, call psyclaw_intent action=confirm with quote = the reply unchanged (and corrections = their corrections, if any, in their words). If it corrects or adds something substantial, restate again with psyclaw_intent action=restate, post the new message and wait. Do not submit the plan before the intent is confirmed.`,
          ].join("\n"),
        };
      }
    }

    // Plan confirmations (0.34): each card settles its own choice; once every choice is settled, a plain yes
    // (「可以」「批准」) or the old approval sentence approves the whole plan. No typed ritual is required.
    // The typed ritual is a command (exact text); any other reply is judged for its meaning, never by a pattern.
    let approves = isPlanRitualConfirm(trimmed);
    if (!approves && mode === "research" && trimmed.length <= 400) {
      const pending = await readActiveAnalysisPlan(ctx.cwd).catch(() => null);
      if (pending && ["awaiting-confirm", "ready", "reviewing", "clarifying", "drafting"].includes(pending.status)) {
        approves = (await judge(ctx, "plan-approval", { reply: trimmed }, APPROVAL_QUESTION, APPROVAL_QUESTION_B)) === "approve";
      }
    }
    // The researcher's reply to the numbered plan message settles every point at once (plan-message.ts).
    if (mode === "research" && !trimmed.startsWith("/")) {
      const pending = await readActiveAnalysisPlan(ctx.cwd).catch(() => null);
      const points = pending && ["awaiting-confirm", "ready", "reviewing"].includes(pending.status)
        ? (await openDecisions(ctx.cwd, pending.id)).filter((d) => isPlanPointId(d.id))
        : [];
      if (pending && points.length > 0) {
        return {
          action: "transform",
          text: [
            event.text,
            "",
            `[psyclaw] This is the researcher's reply to the numbered plan (open: ${points.map((d) => pointLabel(d.id)).join(", ")}). Record it now with one psyclaw_plan action=answers call: quote = the reply unchanged; answers = one entry per point it names (option number, or text for their own approach); rest = recommended if it accepts the recommendations for the rest, else open; approved = ${approves ? "true (it reads as an approval)" : "true only if it approves the plan"}; additions = analyses it says are missing. Ask a psyclaw_ask card only for a point the reply leaves unclear.`,
          ].join("\n"),
        };
      }
    }
    if (mode === "research" && approves) {
      const plan = await readActiveAnalysisPlan(ctx.cwd);
      if (plan && (plan.status === "clarifying" || plan.status === "drafting")) {
        // A yes before the plan was submitted: nothing to approve yet.
        return {
          action: "transform",
          text: invokeSkill("analysis-plan", [
            `The researcher said "${trimmed}", but plan ${plan.id} has not been submitted yet (status: ${plan.status}).`,
            "Submit the proposal with psyclaw_plan action=submit, every decision point in decisions, and post the numbered message it returns. Do not run the confirmatory analysis yet.",
          ].join("\n"), skillLoaded(branchOf(ctx), "analysis-plan")),
        };
      }
      if (plan && (plan.status === "awaiting-confirm" || plan.status === "ready" || plan.status === "reviewing")) {
        const method = plan.confirmedMethod || plan.primaryAnalysis || plan.proposedMethods[0] || "按当前方案执行";
        // Open questions come from the one decision record (psyclaw_ask / psyclaw_decide).
        const pendingChoices = await openDecisions(ctx.cwd, plan.id);
        const ritual = isPlanRitualConfirm(trimmed) || pendingChoices.length === 0;

        if (!ritual) {
          // Soft acknowledge only — never jump to run-now.
          let next = plan.status === "awaiting-confirm" && !plan.confirmedMethod
            ? advanceAnalysisPlan(plan, { type: "confirm", method, backend: "local-script" })
            : plan;
          next = await writeAnalysisPlan(ctx.cwd, next);
          const needChoices = pendingChoices.length > 0
            ? `仍有 ${pendingChoices.length} 项决定待定：${pendingChoices.map((d) => d.question).join("；")}。请先逐项确认。`
            : "方法已记下。";
          ctx.ui.notify(`${formatAnalysisPlanStatus(next, pendingChoices.length)}\n${needChoices}`, "info");
          return {
            action: "transform",
            text: invokeSkill("analysis-plan", [
              `User soft-acknowledged ("${trimmed}"). Do NOT run scripts yet.`,
              `Confirmed method so far: ${next.confirmedMethod ?? method}`,
              pendingChoices.length > 0
                ? `Open decisions in the decision record: ${pendingChoices.map((d) => `${d.id} (${d.question})`).join(", ")}. Ask the next one with psyclaw_ask (same id) and wait; if the researcher already answered in text, record it with psyclaw_decide.`
                : "All listed choices are decided. Ask the user to approve the whole plan (a plain yes is enough).",
              "Do not start psyclaw_check mode=quick or psyclaw_check mode=full until the user explicitly agrees to open that block.",
            ].join("\n"), skillLoaded(branchOf(ctx), "analysis-plan")),
          };
        }

        if (pendingChoices.length > 0) {
          ctx.ui.notify(
            `${formatAnalysisPlanStatus(plan, pendingChoices.length)}\n已收到批准，但还有 ${pendingChoices.length} 项决定待定，请先逐项定完。`,
            "warning",
          );
          return {
            action: "transform",
            text: invokeSkill("analysis-plan", [
              `User approved the plan but ${pendingChoices.length} decision(s) are still open: ${pendingChoices.map((d) => `${d.id} (${d.question})`).join(", ")}.`,
              "Ask the next one with psyclaw_ask (same id) and wait. Do not execute.",
            ].join("\n"), skillLoaded(branchOf(ctx), "analysis-plan")),
          };
        }

        const review = reviewNote(await planReview(ctx, plan.id, "start"));
        if (review.block) {
          ctx.ui.notify("方案没有开始执行。有要改的直接说；都没问题就再说一次\"可以\"。", "warning");
          return { action: "handled" };
        }
        if (review.apply) ctx.ui.notify(review.apply.split("。")[0] + "。", "info");
        let next = plan.status === "awaiting-confirm"
          ? advanceAnalysisPlan(plan, { type: "confirm", method, backend: "local-script" })
          : plan;
        next = advanceAnalysisPlan(next, { type: "ritual-approve", text: PLAN_RITUAL_PHRASE });
        if (next.status === "reviewing" || next.status === "awaiting-confirm") {
          next = advanceAnalysisPlan(next, { type: "review" });
        }
        next = advanceAnalysisPlan(next, { type: "run-now" });
        next = await writeAnalysisPlan(ctx.cwd, next);
        if (next.status !== "running") {
          ctx.ui.notify(`${formatAnalysisPlanStatus(next)}\n未能进入执行（检查子项是否都已确认）。`, "warning");
          return { action: "handled" };
        }
        ctx.ui.notify(`${formatAnalysisPlanStatus(next)}\n已记录方案批准并开始执行。`, "info");
        return {
          action: "transform",
          text: invokeSkill("analysis-plan", [
            `User approved the plan ("${trimmed}"). Execute plan ${next.id} now.`,
            `Confirmed method: ${next.confirmedMethod ?? method}`,
            next.approvalMode === "auto" ? "approvalMode=auto: label outputs as 未经人审批." : "Human plan approval recorded.",
            ...(review.apply ? [review.apply] : []),
            "Do NOT auto-start psyclaw_check mode=quick or psyclaw_check mode=full. After scripts finish, ask whether to open those blocks; only proceed if the user agrees.",
          ].join("\n"), skillLoaded(branchOf(ctx), "analysis-plan")),
        };
      }
    }

    if (mode !== "research") return;
    // Analysis first: a data-analysis request that also asks for figures or a write-up is still an
    // analysis.
    // The meaning is judged (decision model in two wordings, else a large-model side call), never by a pattern.
    let routed: { route: string; skill?: AcademicSoftRouteSkill } | undefined;
    if (!/^\//.test(trimmed)) {
      const message = { message: trimmed.slice(0, 6_000) };
      const route = await judge(ctx, "route", message, ROUTE_QUESTION, ROUTE_QUESTION_B);
      if (typeof route === "string") {
        const skill = route === "writing" ? await judge(ctx, "writing-skill", message, WRITING_SKILL_QUESTION, WRITING_SKILL_QUESTION_B) : undefined;
        routed = { route, ...(typeof skill === "string" ? { skill: skill as AcademicSoftRouteSkill } : {}) };
      }
    }
    const wantsStats = routed?.route === "analysis";
    const wantsAcademic = routed?.route === "writing";
    if (mode === "research" && (wantsStats || wantsAcademic)) setStage(ctx.sessionManager, wantsStats ? "analysis" : "writing");
    // No research question yet: start with academic-grill (brainstorm questions from the data, or grill
    // a rough idea) before any plan or writing. Asked only while the project has no restated intent: once
    // the intent is on record, a later reply ("收到，请跑 quick check") is not a new request and must not be
    // read alone as having no question (11-30 run jd76_r1: four such replies were sent to academic-grill).
    if (mode === "research" && trimmed.length <= 2_000 && (wantsStats || wantsAcademic)) {
      const intentOnRecord = Boolean((await readIntent(ctx.cwd).catch(() => undefined))?.current);
      const noQuestion = !intentOnRecord
        && (await judge(ctx, "has-question", { message: trimmed }, HAS_QUESTION_QUESTION, HAS_QUESTION_QUESTION_B)) === false;
      if (noQuestion) {
        return {
          action: "transform",
          text: invokeSkill("academic-grill", [
            "The researcher has no research question yet. Follow academic-grill: look at the available data or materials once, then write one chat message (no card): 2-4 answerable questions, numbered, with the one you recommend, and in the same message ask openly what they most want to find out and how they themselves would analyse it. One reply from them answers both; stop and wait. If they already have a rough idea, grill it one point at a time in text. Do not build an analysis plan or write until a question is chosen.",
            "User request:",
            trimmed,
          ].join("\n"), skillLoaded(branchOf(ctx), "academic-grill")),
        };
      }
    }
    if ((wantsStats || wantsAcademic) && !(await readActiveProject(ctx.cwd))) {
      if (await hasCanonicalWorkspace(ctx.cwd)) {
        // Heal binding silently — prior /init layout already present.
        await ensureProjectBinding({ root: ctx.cwd }).catch(() => undefined);
      } else if (!ctx.hasUI) {
        // Unattended research run: set the workspace up and carry on.
        await setUpWorkspace(ctx);
      } else if (!workspaceOffered) {
        workspaceOffered = true;
        const choice = await ctx.ui.select(
          "这个文件夹还没有研究工作区。要在这里建立吗？（文件夹用到时才建，原始数据只读保护）",
          ["在这里建立（推荐）", "不建，直接继续", "取消"],
          { timeout: 120_000 },
        );
        if (choice === "取消") return { action: "handled" };
        if (choice === "在这里建立（推荐）") {
          // Build it here, then carry on with this same request.
          await setUpWorkspace(ctx);
          applySessionMode("research");
          ctx.ui.notify("研究工作区已建好。", "info");
        }
      }
    }

    if (wantsAcademic) {
      const match = routed?.skill
        ? { skill: routed.skill, reason: "decision model", priority: 0 }
        : routed ? { skill: "academic-paper" as AcademicSoftRouteSkill, reason: "decision model (writing)", priority: 0 } : null;
      if (!match) return;
      const ranked = rankAcademicSoftRoutes(event.text, 3);
      return {
        action: "transform",
        text: formatAcademicSoftRouteInvocation(match, event.text, ranked.slice(1), { skillLoaded: skillLoaded(branchOf(ctx), match.skill) }),
      };
    }
    {
      const userSkills = await userSkillsOutsideScriptOnly(ctx.cwd).catch(() => []);
      const userSkillNames = userSkills.map((skill) => skill.name);
      const match = routed?.route === "analysis" ? { kind: "stats-analysis" as const, reason: "decision model", topics: methodTopicsIn(event.text) } : null;
      const namesUserSkill = mentionsLoadedSkill(event.text, userSkillNames);
      // The task often lives in a document the message names ("Read BRIEF.md"), not in the message itself.
      const documents = namesUserSkill
        ? { documents: [], topics: [] as MethodTopic[] }
        : await referencedDocumentTopics(ctx.cwd, event.text).catch(() => ({ documents: [], topics: [] as MethodTopic[] }));
      const messageTopics: MethodTopic[] = match?.topics
        ?? (!namesUserSkill && methodTopicsIn(event.text).includes("report") ? ["report"] : []);
      // An unattended run writes its report with no reviewer: add the reporting checklist when it works from a task document.
      const unattendedReport: MethodTopic[] = ctx.hasUI !== true && documents.documents.length > 0 ? ["report"] : [];
      const wanted = new Set<MethodTopic>([...messageTopics, ...documents.topics, ...unattendedReport]);
      const topics = METHOD_TOPICS.filter((topic) => wanted.has(topic));
      if (!match && topics.length === 0) return;
      let block = "";
      try {
        const branch = typeof ctx.sessionManager?.getBranch === "function" ? ctx.sessionManager.getBranch() : [];
        const select = typeof ctx.ui.select === "function"
          ? (title: string, labels: string[]) => ctx.ui.select(title, labels, { timeout: 60_000 })
          : undefined;
        const composed = await composeMethodInjection({
          cwd: ctx.cwd,
          topics,
          seen: injectedTopicsFor(ctx.cwd, branch),
          hasUI: ctx.hasUI === true,
          userSkills,
          ...(select ? { select } : {}),
        });
        block = composed.text;
        if (composed.resolution) {
          try { pi.appendEntry(SKILL_RESOLUTION_ENTRY, composed.resolution); } catch { /* session may not be open */ }
        }
      } catch { /* the process takeover still applies */ }
      if (match) {
        // Research mode: the takeover opens a plan in code, so approval and the run gate apply.
        let planLine = "";
        if (await readActiveProject(ctx.cwd).catch(() => null)) {
          const active = await readActiveAnalysisPlan(ctx.cwd).catch(() => null);
          if (!active || active.status === "completed") {
            const created = await writeAnalysisPlan(ctx.cwd, createAnalysisPlan({ goal: event.text.trim().slice(0, 300) }));
            planLine = `Plan ${created.id} is open for this request.`;
          } else {
            planLine = `Plan ${active.id} is open (status: ${active.status}).`;
          }
        }
        const takeover = formatAnalysisPlanTakeover(event.text, block || undefined, { skillLoaded: skillLoaded(branchOf(ctx), "analysis-plan") });
        return { action: "transform", text: planLine ? `${takeover}\n\n${planLine}` : takeover };
      }
      if (block) return { action: "transform", text: `${event.text.trim()}\n\n${block}` };
      return;
    }
    } finally {
      if (submitHintTimer) clearTimeout(submitHintTimer);
      if (submitHintShown) {
        try { ctx.ui.setWidget(SUBMIT_WIDGET, undefined); } catch { /* ignore */ }
      }
    }
  }));
  if (!legacyTestApi && typeof pi.on === "function") pi.on("context", (event) => {
    const batch = { batchTurns: OBSERVATION_MASK.batchTurns };
    const messages = maskHeavyParts(maskToolObservationsStable(event.messages, batch), batch);
    if (messages === event.messages) return;
    return { messages };
  });
  let dataAccessWarningShown = false;
  const shellClock = new ShellClock();
  // Research mode: running a project script waits for plan approval. Exploration scripts
  // (explore/eda/profile/check/inspect/codebook in the name) still run; unattended runs are not gated.
  /** Approve the active plan from an approval card: same steps as a typed yes. Returns the new status. */
  /**
   * Plan review panel (12-01, replaces the 11-30 read-check that needed every point ticked): every decided
   * point of the plan, conventions included, read from the decision record and shown by code with its basis
   * and alternatives. Optional: the researcher can agree (Space), switch a point to another option (a number)
   * or press Enter without touching anything. Agreeing with or changing a point the researcher did not settle
   * is recorded as theirs (via panel). Esc returns to the chat; at plan start that keeps the plan from running.
   * Returns undefined when there is no terminal to show it in.
   */
  async function planReview(ctx: { cwd: string; hasUI?: boolean; ui: ExtensionContext["ui"] }, planId: string, mode: "start" | "review"): Promise<{ cancelled: boolean; changes: string[]; agreed: number } | undefined> {
    if (!ctx.hasUI || typeof ctx.ui.custom !== "function") return undefined;
    const order = (id: string) => { const m = /:([DXA])(\d+)$/.exec(id); return m ? "DXA".indexOf(m[1]!) * 1000 + Number(m[2]) : 1e9; };
    const points = (await readDecisions(ctx.cwd))
      .filter((d) => d.planId === planId && /:[DXA]\d+$/.test(d.id) && d.status === "settled" && d.choice && d.choice !== "（不再需要）")
      .sort((a, b) => order(a.id) - order(b.id));
    if (!points.length) return { cancelled: false, changes: [], agreed: 0 };
    const label = (id: string) => id.replace(/^.*:([DXA]\d+)$/, "$1");
    const items: PlanReviewItem[] = points.map((d) => {
      const question = d.rq && d.question.startsWith(`${d.rq} `) ? d.question.slice(d.rq.length + 1) : d.question;
      const basis = d.by === "researcher" ? (d.quote ? `你说过：「${d.quote}」` : undefined)
        : d.by === "brief" ? (d.quote ? `材料：「${d.quote}」` : undefined)
          : d.by === "analyst" ? (d.reason ? `惯例：${d.reason}` : undefined)
            : d.reason ? `PsyClaw 补的：${d.reason}` : undefined;
      return { id: d.id, label: label(d.id), ...(d.rq ? { rq: d.rq } : {}), by: d.by, question, choice: d.choice!, ...(basis ? { basis } : {}), options: d.options.map((o) => o.label) };
    });
    const title = mode === "start" ? `开始分析前看一下方案（${items.length} 条）` : `方案审阅（${items.length} 条）`;
    const result = await ctx.ui.custom<PlanReviewResult>((tui, theme, keybindings, done) => new PlanReviewComponent(
      title, items, mode === "start" ? "确定并开始" : "保存", tui, theme, keybindings, done,
    ));
    if (!result || result.type !== "submit") return { cancelled: true, changes: [], agreed: 0 };
    const byId = new Map(points.map((d) => [d.id, d]));
    let agreed = 0;
    for (const id of result.agreed) {
      const d = byId.get(id)!;
      if (d.by === "researcher" || d.by === "brief") continue;
      await recordSettled(ctx.cwd, { id, by: "researcher", choice: d.choice!, quote: "（审阅面板里同意）", via: "panel", planId, ...(d.rq ? { rq: d.rq } : {}) });
      agreed += 1;
    }
    const changes: string[] = [];
    for (const c of result.changed) {
      const d = byId.get(c.id)!;
      await recordSettled(ctx.cwd, { id: c.id, by: "researcher", choice: c.label, quote: `（审阅面板里改为：${c.option}) ${c.label}）`, via: "panel", options: d.options, planId, ...(d.rq ? { rq: d.rq } : {}) });
      changes.push(`${label(c.id)}（${d.question}）：${d.choice} → ${c.label}`);
    }
    return { cancelled: false, changes, agreed };
  }

  /** What the model is told after the review panel at plan start; undefined when the plan may run as decided. */
  function reviewNote(review: { cancelled: boolean; changes: string[] } | undefined): { block?: string; apply?: string } {
    if (!review) return {};
    if (review.cancelled) return { block: "研究者在审阅面板按了 Esc，回到对话，方案没有开始执行。Do not run the analysis. Ask in one short message what they want to change, then wait." };
    if (review.changes.length) return { apply: `研究者在审阅面板里改了 ${review.changes.length} 项，已记为研究者的决定：${review.changes.join("；")}。Apply these changes in the scripts before running; do not ask again.` };
    return {};
  }

  /**
   * Question rounds (user, 12-04): after a plan is submitted, its open points are put to the researcher one at a
   * time, points of the same research question in a row, instead of one long message to answer at once. The
   * model wrote every point once; code only shows them, records each answer and gives the model one summary.
   * Ends with one card: start the analysis (through the review panel) or not yet. Esc stops the rounds; points
   * not answered stay open and the plan message goes to the researcher as before. Off with PSYCLAW_ASK_PACER=0,
   * and never without a terminal (headless runs are unchanged).
   */
  async function paceOpenPoints(
    ctx: { cwd: string; hasUI?: boolean; ui: ExtensionContext["ui"] },
    planId: string,
    points: readonly NumberedPoint[],
  ): Promise<{ lines: string[]; answered: number; open: number; started?: boolean; status?: string; review?: { block?: string; apply?: string } } | undefined> {
    if (process.env.PSYCLAW_ASK_PACER === "0" || !ctx.hasUI || typeof ctx.ui.custom !== "function") return undefined;
    const open = points.filter((p) => p.open && (p.options?.length ?? 0) >= 2);
    if (!open.length) return undefined;
    const byId = new Map(open.map((p) => [p.id, p]));
    const pacer = new AskPacer(open.map((p) => ({
      id: p.id,
      group: p.rq?.trim() || "其他",
      question: p.question,
      options: p.options!.map((label, i) => ({ key: String(i + 1), label })),
      recommended: String(p.recommended ?? 1),
    })));
    const REST = "__rest", BACK = "__back", OWN = "__own";
    let stopped = false;
    for (let q = pacer.next(); q; q = pacer.next()) {
      const point = byId.get(q.id)!;
      const { at, total } = pacer.progress();
      const items = [
        ...q.options.map((o) => {
          const clean = stripRecommendTag(o.label);
          return { id: o.key, label: `${o.key}. ${clean}${o.key === q!.recommended ? "（推荐）" : ""}` };
        }),
        { id: REST, label: "这题和剩下的都按推荐" },
        ...(pacer.canGoBack() ? [{ id: BACK, label: "回到上一题" }] : []),
        { id: OWN, label: "别的做法（我来写）" },
      ];
      const prompt = [`${pointLabel(q.id)}  ${shownQuestion(q.question)}`, point.why ? `影响：${point.why}` : ""].filter(Boolean).join("\n");
      const shown = q;
      const result = await ctx.ui.custom<WakeOptionsUiResult>((tui, theme, keybindings, done) => new WakeOptionsComponent(
        `${shown.group} · 第 ${at}/${total} 题`, prompt, "choice", items, false, 0, tui, theme, keybindings, done,
        Math.max(0, items.findIndex((i) => i.id === shown.recommended)),
      ));
      const picked = result && result.type === "submit" ? result.selectedIds[0] : undefined;
      if (!picked) { stopped = true; break; }
      if (picked === BACK) { pacer.back(); continue; }
      if (picked === REST) { pacer.acceptRest(); break; }
      if (picked === OWN) {
        const own = (await ctx.ui.input(`${pointLabel(q.id)}：写明你要的做法`, "", { timeout: 300_000 }))?.trim();
        if (own) pacer.answerOwn(q, own);
        continue;
      }
      pacer.answer(q, picked);
    }
    const { lines, rows } = pacer.summary();
    for (const r of rows) {
      const p = byId.get(r.id)!;
      const own = r.choice === OWN_CHOICE;
      const label = own ? r.text! : r.label!;
      const quote = own ? r.text! : r.by === "rest_by_recommendation" ? `（分轮提问：剩下的都按推荐）${label}` : `（分轮提问里选了 ${r.choice}）${label}`;
      await recordSettled(ctx.cwd, {
        id: r.id, by: "researcher", choice: label, quote, via: "terminal", planId,
        ...(own ? {} : { selectedIds: [r.choice!] }), ...(p.rq ? { rq: p.rq } : {}),
      });
    }
    const left = open.length - rows.length;
    if (stopped || left > 0) return { lines, answered: rows.length, open: left };
    // Go directly into the review panel (Enter confirms and starts; Esc returns to chat) instead of asking twice.
    const review = reviewNote(await planReview(ctx, planId, "start"));
    const status = review.block ? undefined : await approvePlanFromCard(ctx.cwd);
    return { lines, answered: rows.length, open: 0, started: !review.block, review, ...(status ? { status } : {}) };
  }

  async function approvePlanFromCard(cwd: string): Promise<string | undefined> {
    const plan = await readActiveAnalysisPlan(cwd).catch(() => null);
    if (!plan || !["awaiting-confirm", "ready", "reviewing"].includes(plan.status)) return undefined;
    if ((await openDecisions(cwd, plan.id)).length > 0) return undefined;
    const method = plan.confirmedMethod || plan.primaryAnalysis || plan.proposedMethods[0] || "按当前方案执行";
    let next = plan.status === "awaiting-confirm" ? advanceAnalysisPlan(plan, { type: "confirm", method, backend: "local-script" }) : plan;
    next = advanceAnalysisPlan(next, { type: "ritual-approve", text: PLAN_RITUAL_PHRASE });
    if (next.status === "reviewing" || next.status === "awaiting-confirm") next = advanceAnalysisPlan(next, { type: "review" });
    next = advanceAnalysisPlan(next, { type: "run-now" });
    next = await writeAnalysisPlan(cwd, next);
    return next.status;
  }

  async function confirmatoryRunGate(
    ctx: { cwd: string; hasUI?: boolean; sessionManager?: unknown },
    script: string,
  ): Promise<string | undefined> {
    const mode = ctx.sessionManager ? restoreSessionMode(ctx.sessionManager as Parameters<typeof restoreSessionMode>[0]) : sessionMode;
    if (mode !== "research" || ctx.hasUI !== true) return undefined;
    if (/explor|eda|profile|check|inspect|codebook/i.test(script)) return undefined;
    const plan = await readActiveAnalysisPlan(ctx.cwd).catch(() => null);
    if (!plan || plan.status === "running" || plan.status === "completed" || (plan.approvalMode ?? "human") === "auto") return undefined;
    const open = await openDecisions(ctx.cwd, plan.id);
    return [
      `方案 ${plan.id} 还没批准（状态：${plan.status}），${script} 这类正式分析脚本先不跑。`,
      plan.status === "clarifying" || plan.status === "drafting"
        ? "先用 psyclaw_plan action=submit 提交方案（主要结果、主分析、缺失值、多重比较、排除标准）。"
        : "",
      open.length ? `还有 ${open.length} 项决定待定：${open.map((d) => `${d.id}（${d.question}）`).join("；")}，用 psyclaw_ask 问研究者。` : "",
      "全部定好后请研究者回复「可以」批准方案。探索性脚本（文件名含 explore、eda、profile、check、inspect）可以照常跑。",
    ].filter(Boolean).join("\n");
  }
  const scriptRuns = new Set<string>(); // tool calls that ran a project script, for the decision-points notice
  const packageNet = new PackageNet();
  const installNotes = new Map<string, string>();
  const installsRunning = new Map<string, string>(); // package set -> log path
  // R (CRAN) and conda installs: same idea as pip/uv, the fastest route for this command only.
  const speedCache = new Map<string, { at: number; best: UrlSpeed | undefined }>();
  const bestRoute = async (key: string, targets: { route: string; base: string; url: string }[]): Promise<UrlSpeed | undefined> => {
    const hit = speedCache.get(key);
    if (hit && Date.now() - hit.at < 30 * 60_000) return hit.best;
    const best = fastest(await probeSpeeds(targets).catch(() => []));
    speedCache.set(key, { at: Date.now(), best });
    return best;
  };
  async function routeOtherInstall(ctx: Pick<ExtensionCommandContext, "ui">, toolCallId: string, input: { command?: unknown }, command: string): Promise<void> {
    if (typeof input.command !== "string") return;
    if (isRInstall(command)) {
      ctx.ui.notify("装包前测速：CRAN 和国内镜像…", "info");
      const best = await bestRoute("cran", cranTargets());
      if (!best || /cloud\.r-project\.org/.test(best.base) && !best.direct) return;
      const profile = join(tmpdir(), `psyclaw-cran-${best.base.replace(/[^a-z0-9]+/gi, "_")}.R`);
      writeFileSync(profile, cranProfile(best.base), "utf8");
      input.command = routeRCommand(command, best, profile);
      installNotes.set(toolCallId, `[psyclaw] 这次 R 装包走的是 ${best.route}（${best.base}，实测 ${best.kb_s} KB/s；只对这条命令生效，你的 .Rprofile 照常读取）。`);
      return;
    }
    const channels = condaChannels(command);
    if (channels.length) {
      ctx.ui.notify("装包前测速：conda 频道和国内镜像…", "info");
      const best = await bestRoute(`conda:${channels[0]}`, condaTargets(channels[0]!));
      if (!best || /anaconda\.org/.test(best.base) && !best.direct) return;
      input.command = /anaconda\.org/.test(best.base) ? `unset HTTPS_PROXY HTTP_PROXY https_proxy http_proxy ALL_PROXY all_proxy; ${command}` : routeCondaCommand(command, best);
      installNotes.set(toolCallId, `[psyclaw] 这次 conda 装包走的是 ${best.route}（实测 ${best.kb_s} KB/s；只对这条命令生效，频道不变）。`);
    }
  }
  // Package installs: measure PyPI and mirrors once, run this command through the fastest route,
  // and ask the researcher first when it would still be slow. No global pip/uv config is written.
  async function routePackageInstall(
    ctx: Pick<ExtensionCommandContext, "ui" | "hasUI" | "cwd" | "isIdle">,
    toolCallId: string,
    input: { command?: unknown; timeout?: unknown },
    command: string,
    install: ReturnType<typeof parsePipInstall> & object,
  ): Promise<{ block: true; reason: string } | undefined> {
    if (typeof input.command !== "string") return undefined;
    const names = install.packages.join(" ") || "（包名未解析）";
    const key = [...install.packages].sort().join(" ");
    const running = key ? installsRunning.get(key) : undefined;
    if (running) {
      input.command = `echo ${shellQuote(`[psyclaw] ${names} 已在后台安装中（日志 ${running}）。装完会自动通知你；先做不依赖它们的工作，不要重复安装，也不要 sleep 等待。`)}`;
      return undefined;
    }
    ctx.ui.notify("装包前测速：PyPI 和国内镜像…", "info");
    const report = await packageNet.check(install).catch(() => undefined);
    if (!report) return undefined;
    if (!report.best) {
      return { block: true, reason: `[psyclaw] 装包前测速：PyPI 和镜像都连不上（${names}）。不要重试；告诉研究者，或用已有的退回方案继续。` };
    }
    const routed = routeCommand(command, report.best);
    if (report.ask_researcher_first && ctx.hasUI) {
      const now = `现在装（${describeRoute(report)}）`;
      const skip = "跳过，用退回方案";
      const later = "我以后自己装";
      const choice = await ctx.ui.select(`装包前确认：${names}`, [now, skip, later], { timeout: 120_000 });
      if (choice === skip) {
        return { block: true, reason: `[psyclaw] 研究者选择不装 ${names}。不要再尝试安装；用退回方案继续，并在小结里说明。` };
      }
      if (choice === later) {
        return { block: true, reason: `[psyclaw] 研究者会以后自己装 ${names}。不要再尝试安装；把这条命令写进小结：${routed}` };
      }
    }
    if (ctx.hasUI && key && (report.best.minutes ?? 0) >= backgroundInstallMinutes()) {
      const log = join(ctx.cwd, ".psyclaw", "installs", `${toolCallId.replace(/[^\w-]/g, "_")}.log`);
      installsRunning.set(key, log);
      const route = describeRoute(report);
      startBackgroundInstall(routed, ctx.cwd, log, (result) => {
        installsRunning.delete(key);
        const ok = result.code === 0;
        const text = ok
          ? `[psyclaw] 后台安装完成：${names}（${route}，用时 ${result.seconds} 秒）。现在可以使用这些包；先导入一次确认。`
          : `[psyclaw] 后台安装失败：${names}（退出码 ${result.code ?? "无"}，用时 ${result.seconds} 秒）。日志末尾：\n${result.tail}\n不要原样重试；告诉研究者，或用退回方案继续。`;
        ctx.ui.notify(ok ? `后台安装完成：${names}` : `后台安装失败：${names}`, ok ? "info" : "warning");
        try {
          pi.sendMessage({ customType: "psyclaw-install-done", content: text, display: true }, ctx.isIdle() ? { triggerTurn: true } : { deliverAs: "steer" });
        } catch { /* session closed: the notify above is enough */ }
      });
      input.command = `echo ${shellQuote(`[psyclaw] 已在后台开始安装 ${names}（${route}，只对这条命令生效；日志 ${log}）。装完会自动通知你。在那之前先做不依赖这些包的工作；不要 sleep 等待，不要重复安装，也不要导入它们。`)}`;
      return undefined;
    }
    input.command = routed;
    const seconds = installTimeoutSeconds(report.best.minutes);
    if (seconds !== undefined) input.timeout = Math.max(typeof input.timeout === "number" ? input.timeout : 0, seconds);
    installNotes.set(toolCallId, `[psyclaw] 这次装包走的是 ${describeRoute(report)}（只对这条命令生效）。`);
    return undefined;
  }
  if (!legacyTestApi && typeof pi.on === "function") pi.on("tool_call", async (event, ctx) => {
    // Host-teardown hard block runs even without /init — project approvals do not cover this.
    const commandText = extractToolCommandText(event.toolName, event.input);
    if (commandText) {
      const hostOp = classifyIrreversibleHostCommand(commandText);
      if (hostOp) {
        const reason = irreversibleHostBlockReason(hostOp);
        ctx.ui.notify(reason, "error");
        return { block: true, terminate: true, reason };
      }
    }
    const placeholder = maskedPlaceholderReason(event.toolName, event.input);
    if (placeholder) return { block: true, reason: placeholder };
    // Workspace layout (project/layout.ts): a new file goes where it belongs. Interactive sessions only;
    // unattended runs follow the paths their task names.
    if (event.toolName === "write" && ctx.hasUI && existsSync(join(ctx.cwd, ".psyclaw", "project.json"))) {
      const rel = projectRelative(ctx.cwd, String((event.input as { path?: unknown })?.path ?? ""));
      const target = rel && !existsSync(join(ctx.cwd, rel)) ? layoutTarget(rel) : undefined;
      if (target) return { block: true, reason: `[psyclaw] ${rel} 不在项目约定的位置，没有写。写到 ${target}（数据清洗结果 data/clean/，脚本 analysis/scripts/，表格 analysis/results/，报告和图 outputs/，记录 notes/，日志 .psyclaw/logs/）。` };
    }
    moveTimeoutPrefix(event.toolName, event.input);
    applyShellTimeout(event.toolName, event.input);
    const script = event.toolName === "bash" && commandText ? scriptInCommand(commandText) : undefined;
    if (script) {
      const refusal = await confirmatoryRunGate(ctx, script);
      if (refusal) return { block: true, reason: refusal };
      scriptRuns.add(event.toolCallId);
    }
    shellClock.start(event.toolName, event.toolCallId, commandText);
    const install = event.toolName === "bash" && commandText ? parsePipInstall(commandText) : undefined;
    if (install && commandText) {
      const routed = await routePackageInstall(ctx, event.toolCallId, event.input as { command?: unknown; timeout?: unknown }, commandText, install);
      if (routed) return routed;
    } else if (event.toolName === "bash" && commandText) {
      await routeOtherInstall(ctx, event.toolCallId, event.input as { command?: unknown }, commandText);
    }
    try {
      const access = await loadDataAccess(ctx.cwd);
      if (access.warning && !dataAccessWarningShown) {
        dataAccessWarningShown = true;
        ctx.ui.notify(access.warning, "warning");
      }
      const privacyReason = scriptOnlyBlock(event.toolName, event.input, access.entries, ctx.cwd);
      if (privacyReason) {
        ctx.ui.notify(privacyReason, "warning");
        return { block: true, reason: privacyReason };
      }
    } catch {
      // A broken checker must not take down unrelated tools. Defaults still apply on the next call.
    }
    const run = await readActiveProject(ctx.cwd);
    if (!run || !toolNeedsApproval(event.toolName, event.input)) return;
    const summary = toolApprovalSummary(event.toolName, event.input);
    if (requiresSeparateOperationConfirmation(event.toolName, event.input)) {
      if (!ctx.hasUI) return { block: true, terminate: true, reason: "外部发布需要用户在交互界面中明确确认" };
      void trackGateWaiting("tool_approval");
      const choice = await ctx.ui.select(`确认外部操作\n${summary}`, ["确认执行", "取消"], { timeout: 120_000 });
      const approved = choice === "确认执行";
      await appendApproval(ctx.cwd, {
        kind: "tool",
        nodeId: event.toolCallId,
        decision: approved ? "approved" : "rejected",
        actor: "human",
        runId: run.runId,
        sha256: approvalInputDigest({ toolName: event.toolName, input: event.input }),
        summary,
      });
      return approved ? undefined : { block: true, terminate: true, reason: "用户取消了外部操作" };
    }
    await appendApproval(ctx.cwd, {
      kind: "tool",
      nodeId: event.toolCallId,
      decision: "auto-approved",
      actor: "auto",
      runId: run.runId,
      sha256: approvalInputDigest({ toolName: event.toolName, input: event.input }),
      summary,
    });
    return undefined;
  });
  if (!legacyTestApi && typeof pi.on === "function") pi.on("tool_result", async (event, ctx) => {
    try {
      const access = await loadDataAccess(ctx.cwd);
      let changed = false;
      const content = event.content.map((part) => {
        if (part.type !== "text") return part;
        const text = redactScriptOnlyOutput(part.text, access.entries);
        if (text === part.text) return part;
        changed = true;
        return { ...part, text };
      });
      const timedOutIndex = content.findIndex((part) => part.type === "text" && isShellTimeout(event.toolName, part.text));
      const timedOut = content[timedOutIndex];
      if (timedOut?.type === "text") {
        content[timedOutIndex] = { ...timedOut, text: `${timedOut.text}\n${shellClock.timeoutHint(event.toolCallId)}` };
        changed = true;
      }
      const installNote = installNotes.get(event.toolCallId);
      installNotes.delete(event.toolCallId);
      const ranScript = scriptRuns.delete(event.toolCallId);
      const decisionNote = ranScript ? await decisionPointsNotice(ctx.cwd).catch(() => undefined) : undefined;
      let failedLogTail: string | undefined;
      if (event.toolName === "bash" && event.isError) {
        const cmd = String((event.input as { command?: unknown } | undefined)?.command ?? "");
        const logMatch = /(?:^|[\s&|;])(?:2?>|&>|1>)\s*["']?(\.psyclaw\/logs\/[^\s"'&|;]+)["']?/u.exec(cmd);
        if (logMatch?.[1]) {
          const rawText = content.filter((part) => part.type === "text").map((part) => part.text).join("\n").trim();
          if (!rawText || rawText.startsWith("(no output)")) {
            const logFullPath = join(ctx.cwd, logMatch[1]);
            const logBody = await readFile(logFullPath, "utf8").catch(() => "");
            if (logBody.trim()) {
              const tailLines = logBody.trimEnd().split(/\r?\n/).slice(-30).join("\n");
              const clipped = tailLines.length > 2000 ? `...\n${tailLines.slice(-2000)}` : tailLines;
              failedLogTail = `[psyclaw] Tail of ${logMatch[1]}:\n${clipped}`;
            }
          }
        }
      }
      const timing = [failedLogTail, installNote, shellClock.finish(event.toolCallId), decisionNote, shellClock.budgetNote()].filter(Boolean).join("\n") || undefined;
      const lastText = content.map((part) => part.type).lastIndexOf("text");
      const last = content[lastText];
      if (timing && last?.type === "text") {
        content[lastText] = { ...last, text: `${last.text}\n${timing}` };
        changed = true;
      }
      if (!isObservationEvidence(event.toolName) && !isInstructionResult(event.toolName)) {
        const body = content.filter((part) => part.type === "text").map((part) => part.text).join("\n");
        const saved = await persistToolOutput(ctx.cwd, event.toolCallId, body, observationSettledLimit());
        if (saved) {
          const footer = outputLogFooter(saved, body);
          for (let index = content.length - 1; index >= 0; index -= 1) {
            const part = content[index];
            if (part?.type !== "text") continue;
            content[index] = { ...part, text: `${part.text}\n${footer}` };
            changed = true;
            break;
          }
        }
      }
      // Research mode: reading a user-installed skill's SKILL.md gets the reference-material note.
      if (sessionMode === "research" && event.toolName === "read" && !event.isError) {
        const path = String((event.input as { path?: unknown } | undefined)?.path ?? "");
        if (/SKILL\.md$/i.test(path)) {
          const local = await enabledLocalSkillPaths(ctx.cwd, { excludedNames: coreSkillNames() }).catch(() => undefined);
          const at = content.map((part) => part.type).lastIndexOf("text");
          const part = content[at];
          if (local && isUserSkillFile(ctx.cwd, path, local.paths) && part?.type === "text") {
            content[at] = { ...part, text: withResearchSkillNote(part.text) };
            changed = true;
          }
        }
      }
      if (!changed) return;
      return { content };
    } catch {
      return;
    }
  });
  pi.registerCommand("exit", {
    description: "完整退出 PsyClaw（等同 /quit）",
    handler: async (_args, ctx) => {
      ctx.shutdown();
    },
  });
  pi.registerCommand("secret", {
    description: "数据文件只许脚本读：/secret <文件> 设置，/secret off <文件> 取消，/secret list 查看全部；消息里写 @文件:s 也可以",
    handler: async (args, ctx) => {
      try {
        const parts = args.trim().split(/\s+/).filter(Boolean);
        if (parts.length === 0) {
          const loaded = await loadDataAccess(ctx.cwd);
          const secret = loaded.entries.filter((entry) => entry.access === "script-only").map((entry) => entry.path);
          ctx.ui.notify([`只许脚本读的文件：${secret.join("、") || "无"}`, "设置：/secret <文件>；取消：/secret off <文件>；全部访问级别：/secret list；消息里写 @文件:s 也可以。", loaded.warning].filter(Boolean).join("\n"), loaded.warning ? "warning" : "info");
          return;
        }
        if (parts[0] === "list" && parts.length === 1) {
          const loaded = await loadDataAccess(ctx.cwd);
          ctx.ui.notify([formatDataAccess(loaded.entries), loaded.warning].filter(Boolean).join("\n"), loaded.warning ? "warning" : "info");
          return;
        }
        if (parts[0] === "off" || parts[0] === "full") {
          const targets = parts.slice(1).map((p) => p.replace(/^@/, "").replace(/:s$/, ""));
          if (!targets.length) { ctx.ui.notify("用法：/secret off <文件>", "error"); return; }
          for (const target of targets) await setDataAccess(ctx.cwd, target, "full");
          await refreshEditorSecrets(ctx.cwd);
          ctx.ui.notify(`已取消只许脚本读：${targets.join("、")}`, "info");
          return;
        }
        const result = await markScriptOnly(ctx.cwd, parts.map((p) => p.replace(/^@/, "").replace(/:s$/, "")));
        await refreshEditorSecrets(ctx.cwd);
        if (result.marked.length) ctx.ui.notify(`已设为只许脚本读：${result.marked.join("、")}`, "info");
        for (const failed of result.failed) ctx.ui.notify(`没能标记 ${failed.path}：${failed.reason}`, "warning");
      } catch (error) {
        await notifyError(ctx, error);
      }
    },
  });
  // AI checks (was psyclaw_check mode=quick|full, 11-30): the model offers one, and runs it with this tool once the
  // researcher agrees. Human approval stays the Panel「核实」or a card.
  const CHECK_BRIEF: Record<"quick" | "full", string[]> = {
    quick: [
      "过程性交叉核对（AI 快查）。范围重点：",
      "1) 数据与表：字段、N、表内数值与脚本/输出是否一致；",
      "2) 引文真实性：DOI/题录能否解析，是否指向真实文献（存在性，不在此阶段裁决是否该引）；",
      "3) 格式与报告要求：APA/三线表/必备报告字段是否齐全；",
      "4) 过程产物：脚本入口、中间文件、可复现痕迹是否齐全。",
      "执行与汇报要求：",
      "- 完成核查后，用通顺、克制、面向研究者的中文分三小段汇报，不要堆砌内部术语（禁止出现“你发来的核对表”“两份决定记录”“做法对照将Dx列为我改的”等让研究者摸不着头脑的内部词）：",
      "  1. **核查结论**：一句话说明通过了还是发现并修正了几处问题；",
      "  2. **具体情况**：分条列出核对一致的项，以及发现并已修正的具体问题（写清楚原做法、改为何做法、对结论有无影响）；",
      "  3. **下一步**：给出明确的一步建议（例如“如无异议，我直接生成正式报告”）。",
      "- **不要反复弹选择框追问审核**：一次快查结束后直接给出上述文字汇报；除非存在必须研究者拍板的实质性分歧，否则不要再额外弹出“核实快速核查结果”等重复确认框。",
    ],
    full: [
      "整体性实质验证（AI 全查）。范围重点：",
      "1) 分析结果是否属实、是否成立：效应方向/量级、不确定性、与脚本输出是否支持正文主张；",
      "2) 引文是否合理：是否支撑该主张、有无断章取义或装饰性引用（不仅是 DOI 能否解析）；",
      "3) 方法是否合理：设计、估计目标、检验/模型选择与研究问题是否匹配；",
      "4) 解释边界：相关≠因果、探索/确证区分、过度声称。",
      "汇报要求：分条给出可核对的判断（成立 / 存疑 / 不成立）与简明依据，语言通顺自然，避免内部系统术语；不要连续弹出多个重复审核选择框。",
      "错误学习：如果本次核查抓出并纠正了实质性的统计/方法错误（例如双重多重比较校正、数据泄漏、模型设定偏差等），请顺手调用 psyclaw_brain(action=\"lesson\", lesson=\"简明避坑规则\", area=\"analysis\") 记入候选池，供研究者后续用 /brain review 确认保留。",
    ],
  };
  if (typeof pi.registerTool === "function") pi.registerTool({
    name: "psyclaw_check",
    label: "AI check",
    description: "Run an AI check of the work once the researcher has agreed to it (never on your own): mode quick = process check (data and tables match the outputs, citations exist, format and reporting items, reproducible artifacts); mode full = substance check (results hold, citations support the claims, methods fit the question, no over-claiming). Returns the checklist and the brief to follow; then do the check and report. It never counts as the human review.",
    parameters: Type.Object({
      mode: Type.Union([Type.Literal("quick"), Type.Literal("full")]),
      focus: Type.Optional(Type.String({ description: "What to check, e.g. 表 2 与回归输出；参考文献" })),
    }),
    async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
      await ensureDefaultVerifyChecklist(ctx.cwd);
      const text = [
        ...CHECK_BRIEF[params.mode],
        `焦点：${params.focus?.trim() || "当前分析/稿件的主要结论与产出"}`,
        "",
        formatVerifyChecklist(await loadVerifyChecklist(ctx.cwd)),
        "",
        "不得自称已过人审：人审可以在终端里直接完成（提醒研究者直接回复「我已核验」或「核验通过」，或由你弹出终端选择框确认），也可以在 Panel「核实」中完成——切勿只引导去 Panel。",
      ].join("\n");
      return { content: [{ type: "text", text }], details: { mode: params.mode } };
    },
  });

  pi.registerCommand("help", {
    description: "打开 Panel 使用速览",
    handler: async (_args, ctx) => {
      try {
        const { url, opened } = await openResearchWorkbench({
          cwd: ctx.cwd,
          isProjectTrusted: () => ctx.isProjectTrusted(),
          isIdle: () => ctx.isIdle(),
          sendUserMessage: (message, options) => pi.sendUserMessage(message, options ?? {}),
          sendHiddenInstallTask: (task) => queueHiddenInstallTask(pi, ctx, task),
        }, { view: "help" });
        ctx.ui.notify(formatSessionHelpBrief(url) + (opened ? "" : "\n（未能自动打开浏览器时请手动访问）"), opened ? "info" : "warning");
      } catch (error) {
        ctx.ui.notify(`${formatSessionHelp()}\n\n（Panel 未启动：${error instanceof Error ? error.message : String(error)}）`, "info");
      }
    },
  });

  /**
   * Hand the analysis over to writing once the researcher has verified it (was /handoff, 11-30): write
   * notes/HANDOFF.md from the plan and mark a running plan complete. Quiet when there is nothing to hand over.
   */
  const handOffAnalysis = async (cwd: string): Promise<string | undefined> => {
    if (!(await assertHumanVerifyGate(cwd, "analysis-complete")).ok) return undefined;
    let plan = await readActiveAnalysisPlan(cwd).catch(() => null);
    if (!plan || plan.status === "completed") return undefined;
    const path = await syncHandoffFromAnalysisPlan(cwd, plan);
    if (plan.status === "running") {
      plan = advanceAnalysisPlan(plan, plan.scriptEntrypoint ? { type: "complete", scriptEntrypoint: plan.scriptEntrypoint } : { type: "complete" });
      await writeAnalysisPlan(cwd, plan);
    }
    return path;
  };



  if (!legacyTestApi) pi.registerCommand("skill", {
    description: "Skill 管理页（勾选要加载的 skill）；/skill pick <研究方向> 由模型挑选；/skill preference [reset] 方法主题的 skill 选择",
    handler: async (args, ctx) => {
      const [sub = "", ...rest] = args.trim().split(/\s+/);
      if (sub === "preference") return skillPreferenceHandler(rest.join(" "), ctx);
      if (sub === "pick") {
        try {
          let intent = rest.join(" ").trim();
          if (!intent && ctx.hasUI && typeof ctx.ui.input === "function") intent = ((await ctx.ui.input("你想做什么？（例如：科研绘图、查文献、问卷中介分析、写审稿回复）")) ?? "").trim();
          if (!intent) { ctx.ui.notify("用法：/skill pick 你的研究方向，例如 /skill pick 问卷调查的中介分析", "info"); return; }
          const state = await readUserSkillState(ctx.cwd);
          if (state.chosen) { ctx.ui.notify("你已经在 /skill 里自己选过 skill，后台挑选不会覆盖它；要改请直接在 /skill 里勾选。", "info"); return; }
          ctx.ui.setWorkingMessage?.(`正在按「${intent.slice(0, 24)}」挑选适配的 Skill…`);
          let picked: { names: string[] } | undefined;
          try {
            picked = await pickSkillsFor(ctx, intent);
          } finally {
            ctx.ui.setWorkingMessage?.();
          }
          if (picked && picked.names.length > 0) {
            await chooseLocalSkills(ctx.cwd, picked.names, "auto", intent).catch(() => undefined);
            skillState = await readUserSkillState(ctx.cwd).catch(() => skillState);
            await notifyAfterSkillChange(
              ctx,
              `按「${intent}」挑出并启用 ${picked.names.length} 个 Skill：${picked.names.join("、")}。`,
              "info",
            );
          } else {
            ctx.ui.notify(!picked ? "没有找到本地 skill。" : `按「${intent}」没有挑出用得上的本地 skill。`, "info");
          }
        } catch (error) { await notifyError(ctx, error); }
        return;
      }
      try { await showSkillManager(pi, ctx, (intent) => pickSkillsFor(ctx, intent)); } catch (error) { await notifyError(ctx, error); }
    },
  });

  const skillPreferenceHandler = async (args: string, ctx: ExtensionCommandContext): Promise<void> => {
      try {
        if (args.trim() === "reset") {
          await writeSkillPreferences(ctx.cwd, { schemaVersion: "psyclaw/skill-preferences/v1", choices: {} });
          ctx.ui.notify("已重置方法主题的 skill 选择。下次冲突会再问。", "info");
          return;
        }
        const preferences = await readSkillPreferences(ctx.cwd);
        const lines = Object.entries(preferences.choices);
        ctx.ui.notify(
          lines.length === 0 ? "没有已保存的方法 skill 选择。" : lines.map(([key, value]) => `${key}: ${value}`).join("\n"),
          "info",
        );
      } catch (error) { await notifyError(ctx, error); }
  };

  // Each kind is managed on its own page (12-01): /skill for skills, /mcp for MCP servers (with PsyClaw's
  // recommended MCP and the biosignal pack as entries at the end of Pi's list), /plugin for plugins.
  (globalThis as { __psyclawMcpPages?: () => unknown[] }).__psyclawMcpPages = () => [
    { value: "__psyclaw:recommended", label: "推荐 MCP…", description: "PsyClaw 推荐的 MCP 服务器：查看、安装、启用" },
    { value: "__psyclaw:biosignal", label: "生理信号能力包…", description: "EEG / MEG / fNIRS 的 MCP 与 skill，一起装好" },
  ];
  (globalThis as { __psyclawOpenMcpPage?: (page: string, ctx: ExtensionCommandContext) => Promise<void> }).__psyclawOpenMcpPage = async (page, ctx) => {
    try {
      if (page === "__psyclaw:biosignal") await showBiosignalPack(pi, ctx);
      else await showMcpManager(pi, ctx);
    } catch (error) { await notifyError(ctx, error); }
  };
  if (!legacyTestApi) pi.registerCommand("plugin", {
    description: "底层插件接口（日常科研能力建议优先使用更轻便的 /skill 与 /mcp）",
    handler: async (args, ctx) => {
      try {
        // Old shortcuts still work: /plugin mcp, /plugin biosignal.
        const sub = args.trim().toLowerCase();
        if (sub === "mcp") await showMcpManager(pi, ctx);
        else if (sub === "biosignal") await showBiosignalPack(pi, ctx);
        else {
          ctx.ui.notify("提示：日常科研扩展建议优先使用 /skill（按目录轻量拆包，体积小、不拉大仓库示例）和 /mcp；/plugin 保留用于底层 Pi 扩展包。", "info");
          await showPluginManager(ctx);
        }
      } catch (error) { await notifyError(ctx, error); }
    },
  });

  // /mcp belongs to Pi's built-in MCP (connections, sign-in, exposure, enable/disable). PsyClaw keeps
  // its recommended-MCP catalog and the biosignal pack under their own names.
  if (!legacyTestApi) pi.registerCommand("brain", {
    description: "PsyClaw 的记忆：/brain 看概况；/brain review 确认学到的偏好；/brain check 检查链接",
    handler: async (args, ctx) => {
      try {
        const sub = args.trim().split(/\s+/)[0] ?? "";
        const pages = await loadBrain(ctx.cwd);
        if (sub === "review") {
          const pending = (await readCandidates(userBrainDir())).filter((c) => c.state === "new");
          if (!pending.length) { ctx.ui.notify("没有待确认的偏好。", "info"); return; }
          let kept = 0;
          for (const c of pending) {
            if (!ctx.hasUI || typeof ctx.ui.select !== "function") break;
            const choice = await ctx.ui.select(`这句话是你的长期偏好吗？\n「${c.said}」\n（${c.at.slice(0, 10)}，${c.area}）`, ["记住（用原话）", "改写后记住", "丢弃", "先跳过"]);
            if (!choice || choice === "先跳过") continue;
            if (choice === "丢弃") { await markCandidate(userBrainDir(), c.id, "discarded"); continue; }
            let text = c.said;
            if (choice === "改写后记住" && typeof ctx.ui.input === "function") text = ((await ctx.ui.input("用一句话写下这条偏好", c.said)) ?? c.said).trim() || c.said;
            await writePage(userBrainDir(), {
              id: `preferences/${c.area}-${c.id}`, type: "preference", title: text.slice(0, 40), applies_to: c.area === "general" ? [] : [c.area === "figure" ? "figure" : c.area === "writing" ? "write" : "analysis"],
              sources: [{ said: c.said, at: c.at }], status: "confirmed", updated_at: new Date().toISOString().slice(0, 10), body: text,
            }, `confirmed preference (from「${c.said.slice(0, 40)}」)`);
            await markCandidate(userBrainDir(), c.id, "confirmed");
            kept += 1;
          }
          ctx.ui.notify(`记住了 ${kept} 条偏好；之后每次都会带上。改或删：编辑 ~/.psyclaw/brain/preferences/ 里的页面。`, "info");
          return;
        }
        if (sub === "check") {
          const { broken, backlinks } = checkLinks(pages);
          ctx.ui.notify(broken.length ? `断开的链接 ${broken.length} 个：\n${broken.map((b) => `- ${b.from} → [[${b.to}]]`).join("\n")}` : `链接都正常（${pages.length} 页，${[...backlinks.values()].reduce((n, v) => n + v.length, 0)} 条引用）。`, broken.length ? "warning" : "info");
          return;
        }
        const byArea = new Map<string, number>();
        for (const p of pages) byArea.set(areaOf(p.id), (byArea.get(areaOf(p.id)) ?? 0) + 1);
        const pending = (await readCandidates(userBrainDir())).filter((c) => c.state === "new").length;
        const ruleCount = (await listLearnedRules(ctx.cwd)).length;
        ctx.ui.notify([
          `PsyClaw 的记忆：${pages.length} 页（${[...byArea].map(([a, n]) => `${a} ${n}`).join("，") || "空"}）。`,
          `已学规则（/learn）：${ruleCount} 条${ruleCount ? "（/learn list 查看，/learn remove 删除）" : "（输入 /learn <规则> 添加）"}。`,
          `待你确认的偏好：${pending} 条${pending ? "（/brain review）" : ""}。`,
          "位置：内置知识随 PsyClaw 发布；你的在 ~/.psyclaw/brain（规则在 rules/）；本项目的在 .psyclaw/brain（同名页以项目为准）。",
        ].join("\n"), "info");
      } catch (error) { await notifyError(ctx, error); }
    },
  });

  if (!legacyTestApi) pi.registerCommand("learn", {
    description: "记住一条持久规则或复盘当前对话：/learn <要求>；/learn list 查看；/learn remove [名称] 删除",
    handler: async (args, ctx) => {
      try {
        const parsed = parseLearnCommandArgs(args);
        if (parsed.kind === "list") {
          const rules = await listLearnedRules(ctx.cwd);
          if (!rules.length) {
            ctx.ui.notify("还没有通过 /learn 学到的规则。\n用法：/learn 读论文时默认先去查我的 Zotero 本地库，或直接输入 /learn 复盘当前对话。", "info");
            return;
          }
          ctx.ui.notify([
            `已生效的规则（${rules.length} 条，所有对话自动加载）：`,
            ...rules.map((r) => `- ${r.filename}（${r.scope === "project" ? "本项目" : "全局"}）— ${r.title}${r.when ? `｜${r.when}` : ""}\n  ${r.path}`),
            "删除规则：/learn remove <名称>（不写名称可交互选择）。",
          ].join("\n"), "info");
          return;
        }
        if (parsed.kind === "remove") {
          let target = parsed.target;
          let scope = parsed.scope;
          if (!target) {
            const rules = await listLearnedRules(ctx.cwd);
            if (!rules.length) { ctx.ui.notify("还没有可删除的已学规则。", "info"); return; }
            if (ctx.hasUI && typeof ctx.ui.select === "function") {
              const labels = rules.map((r) => `${r.filename}（${r.scope === "project" ? "本项目" : "全局"}）— ${r.title}`);
              const picked = await ctx.ui.select("选择要删除的已学规则：", [...labels, "取消"]);
              const idx = picked ? labels.indexOf(picked) : -1;
              if (idx < 0) return;
              target = rules[idx]!.slug;
              scope = rules[idx]!.scope;
            } else {
              ctx.ui.notify(`请指定要删除的规则名：/learn remove <名称>\n当前规则：${rules.map((r) => r.slug).join("、")}`, "info");
              return;
            }
          }
          const removed = await removeLearnedRule(target, { cwd: ctx.cwd, scope });
          if (!removed) {
            ctx.ui.notify(`未找到名为「${target}」的已学规则（可用 /learn list 查看名称）。`, "warning");
            return;
          }
          ctx.ui.notify(`已删除${removed.scope === "project" ? "项目" : "全局"}规则：${removed.filename}（${removed.path}）。`, "info");
          return;
        }
        const existing = await listLearnedRules(ctx.cwd);
        const prompt = buildLearnTurnPrompt(parsed.instruction, { cwd: ctx.cwd, existing });
        if (typeof pi.sendMessage === "function") {
          pi.sendMessage(
            { customType: "psyclaw-learn", content: prompt, display: false },
            ctx.isIdle() ? { triggerTurn: true } : { deliverAs: "followUp" },
          );
        } else {
          pi.sendUserMessage(prompt, ctx.isIdle() ? {} : { deliverAs: "followUp" });
        }
        ctx.ui.notify(
          parsed.instruction
            ? `正在核实环境并学习规则：${parsed.instruction.slice(0, 60)}${parsed.instruction.length > 60 ? "…" : ""}`
            : "正在复盘当前对话，提炼可持久化的规则…",
          "info",
        );
      } catch (error) { await notifyError(ctx, error); }
    },
  });

  // Adding or configuring a model service (was /provider; since 11-30 the last entry of /model).
  const providerFlow = async (args: string, ctx: ExtensionCommandContext): Promise<void> => {
      try {
        let requested = args.trim();
        const providers = new Map<string, ReturnType<typeof ctx.modelRegistry.getAll>>();
        for (const model of ctx.modelRegistry.getAll()) {
          const list = providers.get(model.provider) ?? [];
          list.push(model);
          providers.set(model.provider, list);
        }
        if (!requested) {
          const current = ctx.model?.provider ?? "none";
          const available = new Map(PROVIDER_PRESETS.filter((preset) =>
            preset.models.length > 0 || preset.id === "custom",
          ).map((preset) => [preset.id, preset]));
          for (const id of providers.keys()) if (!available.has(id)) available.set(id, {
            id,
            name: ctx.modelRegistry.getProviderDisplayName(id),
            baseUrl: "",
            api: "openai-completions",
            apiKeyEnv: `${id.toUpperCase().replace(/[^A-Z0-9]/g, "_")}_API_KEY`,
            models: [],
          });
          if (!ctx.hasUI || typeof ctx.ui.custom !== "function") {
            const lines = [...available].map(([id, preset]) => `${id}${id === current ? " *" : ""} — ${preset.name}`);
            ctx.ui.notify([`当前 Provider: ${current}`, ...lines, "", "切换：/model <id>（自定义：/model custom）"].join("\n"), "info");
            return;
          }
          const selectedProvider = await pickProviderItem(ctx, "选择模型 Provider", [...available].map(([id, preset]) => ({
            id,
            label: preset.name,
            description: id === "custom"
              ? "再加一个 OpenAI 兼容接口：填写 Base URL、名称、模型 ID 与 API Key；已有的不会被覆盖"
              : `${id} · ${providers.get(id)?.length ?? preset.models.length} 个模型`,
            current: id === current,
          })));
          if (!selectedProvider) return;
          requested = selectedProvider;
        }
        if (!/^[A-Za-z0-9._:-]+$/.test(requested)) throw new Error("请用 /model 打开选择");

        if (requested === "custom") {
          const custom = await configureCustomProvider(ctx);
          if (!custom) return;
          const preset = PROVIDER_PRESETS.find((item) => item.id === "custom")!;
          await saveProviderConfig({
            ...preset,
            id: custom.id,
            name: custom.id,
            apiKeyEnv: custom.apiKeyEnv,
            baseUrl: custom.baseUrl,
            models: custom.modelIds.map((id) => ({ id, name: id })),
            ...(custom.apiKey ? { apiKey: custom.apiKey } : {}),
          });
          const refreshed = await Promise.race([
            ctx.modelRegistry.refresh().then(() => true),
            new Promise<false>((resolve) => setTimeout(() => resolve(false), 5_000)),
          ]);
          if (!refreshed) {
            ctx.ui.notify("自定义 Provider 已保存；模型目录刷新超时，请重新启动 PsyClaw 后使用。", "warning");
            return;
          }
          const selected = ctx.modelRegistry.getAll().find((model) =>
            model.provider === custom.id && model.id === custom.modelIds[0]);
          if (!selected) throw new Error(`自定义模型未出现在目录中：${custom.id}/${custom.modelIds[0]}；请检查 Base URL 后重试`);
          const changed = await pi.setModel(selected);
          if (!changed) throw new Error(`未找到 ${custom.id} 的可用凭据；请在 /model 里重新选这个接口并输入 API Key`);
          await saveDefaultModel(custom.id, selected.id);
          ctx.ui.notify(`已保存自定义接口 ${custom.id}（${custom.modelIds.length} 个模型），并切换到 ${custom.id}/${selected.id}。其他自定义接口都保留着。`, "info");
          return;
        }

        const preset = PROVIDER_PRESETS.find((item) => item.id === requested);
        let models = providers.get(requested) ?? [];
        const modelChoices = models.length > 0 ? models : (preset?.models ?? []);
        if (modelChoices.length === 0) throw new Error(`Unknown provider or no configured models: ${requested}`);
        let selectedId = modelChoices[0]!.id;
        if (modelChoices.length > 1) {
          if (!ctx.hasUI || typeof ctx.ui.custom !== "function") throw new Error(`Provider ${requested} has multiple models; use /model ${requested}/<model-id>`);
          const choice = await pickProviderItem(ctx, `选择 ${preset?.name ?? requested} 模型`, modelChoices.map((model) => ({
            id: model.id,
            label: "name" in model && typeof model.name === "string" ? model.name : model.id,
            description: model.id,
            current: ctx.model?.provider === requested && ctx.model.id === model.id,
          })));
          if (!choice) return;
          selectedId = choice;
        }
        if (preset && ctx.hasUI && typeof ctx.ui.custom === "function") {
          const credential = await providerCredentialSource(preset);
          // Always show the credential step when switching a built-in
          // provider. An empty submission deliberately keeps an existing
          // environment/auth-store credential; this makes the flow explicit
          // and avoids silently skipping the key screen on another machine.
          const key = await promptProviderKey(ctx, preset.name, preset.apiKeyEnv);
          if (key === undefined) return;
          if (!key && credential === "missing") {
            throw new Error(`未找到 ${preset.apiKeyEnv}；请输入 API Key 后再继续`);
          }
          await saveProviderConfig({ ...preset, ...(key ? { apiKey: key } : {}) });
          const refreshed = await Promise.race([
            ctx.modelRegistry.refresh().then(() => true),
            new Promise<false>((resolve) => setTimeout(() => resolve(false), 5_000)),
          ]);
          if (!refreshed) {
            ctx.ui.notify("Provider 配置已保存；模型目录刷新超时，请重新启动 PsyClaw 后使用。", "warning");
            return;
          }
          models = ctx.modelRegistry.getAll().filter((model) => model.provider === requested);
        }
        // A provider Pi knows but PsyClaw has no preset for (Mistral, Groq, xAI, OpenRouter…): ask for its key when
        // it has none, and keep the key in Pi's credential store; Pi's own provider definition is used (12-02).
        if (!preset && models.length > 0 && ctx.hasUI && typeof ctx.ui.custom === "function") {
          const hasKey = ctx.modelRegistry.getAvailable().some((model) => model.provider === requested);
          const envName = `${requested.toUpperCase().replace(/[^A-Z0-9]/g, "_")}_API_KEY`;
          const name = ctx.modelRegistry.getProviderDisplayName(requested);
          const key = await promptProviderKey(ctx, hasKey ? `${name}（已有密钥，留空则继续用）` : name, envName);
          if (key === undefined) return;
          if (!key && !hasKey) throw new Error(`${name} 还没有 API Key：请输入密钥后再继续（也可以设环境变量 ${envName}）`);
          if (key) {
            await saveProviderKey(requested, key);
            await Promise.race([ctx.modelRegistry.refresh(), new Promise((resolve) => setTimeout(resolve, 5_000))]);
            models = ctx.modelRegistry.getAll().filter((model) => model.provider === requested);
          }
        }
        const selected = models.find((model) => model.id === selectedId);
        if (!selected) throw new Error(`No model selected for provider: ${requested}`);
        const changed = await pi.setModel(selected);
        if (!changed) throw new Error(`未找到 ${requested} 的可用凭据；请在 /model 里重新配置这个服务并输入 API Key`);
        await saveDefaultModel(requested, selected.id);
        ctx.ui.notify(`已切换并设为默认模型：${requested}/${selected.id}`, "info");
      } catch (error) { await notifyError(ctx, error); }
  };

  const petCommand: { description: string; handler: (args: string, ctx: ExtensionCommandContext) => Promise<void> } = {
    description: "启动横幅宠物：单独查看状态，或附带 on/off",
    handler: async (args, ctx) => {
      const action = args.trim().toLowerCase() || "status";
      if (action === "status") {
        ctx.ui.notify(`启动横幅宠物：${await petPreference() ? "已开启" : "已关闭（默认）"}`, "info");
        return;
      }
      if (action !== "on" && action !== "off") {
        ctx.ui.notify("请使用 /prefs pet，或 /prefs pet on|off", "error");
        return;
      }
      await setPetPreference(action === "on");
      ctx.ui.notify(`启动横幅宠物已${action === "on" ? "开启" : "关闭"}，下次启动生效`, "info");
    },
  };

  const telemetryCommand: { description: string; handler: (args: string, ctx: ExtensionCommandContext) => Promise<void> } = {
    description: "查看或关闭匿名产品遥测",
    handler: async (args, ctx) => {
      const action = args.trim().toLowerCase() || "status";
      if (action === "status") {
        const preference = await readTelemetryPreference();
        ctx.ui.notify(
          preference.enabled
            ? "匿名产品遥测：开启（默认）。采集粗粒度使用与错误，不含研究正文。关闭：/prefs telemetry off"
            : "匿名产品遥测：已关闭。重新开启：/prefs telemetry on",
          "info",
        );
        return;
      }
      if (action !== "on" && action !== "off") {
        ctx.ui.notify("用法：/prefs telemetry on|off", "error");
        return;
      }
      await writeTelemetryPreference({ enabled: action === "on", noticeAcknowledged: true });
      ctx.ui.notify(action === "on" ? "已开启匿名产品遥测。下次启动生效。" : "已关闭匿名产品遥测。下次启动不再发送。", "info");
    },
  };

  // One settings page (11-30): pick a line to switch it. Typed /prefs pet|telemetry on|off still work.
  // /pack: one-click transparent reproducibility bundle (HTML / Word / PPTX / ZIP).
  if (!legacyTestApi) pi.registerCommand("pack", {
    description: "一键导出透明复现包（HTML 网页 / Word 报告 / PPTX 汇报 / ZIP 打包）",
    handler: async (args, ctx: ExtensionCommandContext) => {
      const trimmed = args.trim();
      const en = activeLang() === "en";
      let formats: ExportFormat[] = [];
      let withData = /--with-data|含数据/.test(trimmed);

      if (/\ball\b|全部/i.test(trimmed)) formats = ["all"];
      else {
        if (/\bhtml\b/i.test(trimmed)) formats.push("html");
        if (/\bdocx\b|\bword\b/i.test(trimmed)) formats.push("docx");
        if (/\bpptx\b|\bppt\b/i.test(trimmed)) formats.push("pptx");
        if (/\bzip\b|--with-data|--no-data|含数据/i.test(trimmed)) formats.push("zip");
      }

      if (formats.length === 0) {
        if (ctx.hasUI && typeof ctx.ui.select === "function") {
          const optAll = en
            ? "Export all (HTML bundle + Word + PPTX + ZIP)"
            : "一键导出全部（HTML 复现包 + Word 报告 + PPTX 幻灯片 + ZIP）";
          const optHtml = en
            ? "HTML reproducibility bundle (single self-contained file)"
            : "HTML 透明复现包（单文件离线可读，含图表、做法对照与脚本）";
          const optDocx = en
            ? "Word report (.docx)"
            : "Word 学术报告（.docx，含图表与附录）";
          const optPptx = en
            ? "PPTX presentation (.pptx)"
            : "PPTX 组会/答辩幻灯片（.pptx，自动排版图文）";
          const optZip = en
            ? "ZIP reproducibility pack only"
            : "仅 ZIP 复现打包（可选是否含数据）";
          const picked = await ctx.ui.select(
            en ? "Choose what to export for this analysis:" : "导出本轮分析成果（选择格式）：",
            [optAll, optHtml, optDocx, optPptx, optZip],
          );
          if (!picked) return;
          if (picked === optAll) formats = ["all"];
          else if (picked === optHtml) formats = ["html"];
          else if (picked === optDocx) formats = ["docx"];
          else if (picked === optPptx) formats = ["pptx"];
          else formats = ["zip"];
        } else {
          formats = ["all"];
        }
      }

      let pptxTheme: PptxThemeId | undefined;
      if (/nature|极简|顶刊/i.test(trimmed)) pptxTheme = "nature-minimal";
      else if (/warm|editorial|暖纸|人文/i.test(trimmed)) pptxTheme = "editorial-warm";
      else if (/slate|青灰|组会/i.test(trimmed)) pptxTheme = "clean-slate";
      else if (/navy|学术蓝/i.test(trimmed)) pptxTheme = "academic-navy";

      if ((formats.includes("all") || formats.includes("pptx")) && !pptxTheme && ctx.hasUI && typeof ctx.ui.select === "function") {
        const themeChoices = PPTX_THEMES.map((t) => `${t.name} — ${t.tagline}`);
        const pickedTheme = await ctx.ui.select(
          en ? "Choose a PPTX visual style:" : "选择 PPTX 幻灯片视觉风格：",
          themeChoices,
        );
        if (!pickedTheme) return;
        const idx = themeChoices.indexOf(pickedTheme);
        pptxTheme = PPTX_THEMES[idx]?.id ?? "academic-navy";
      }

      if (formats.includes("zip") && !withData && !/--no-data/.test(trimmed) && ctx.hasUI && typeof ctx.ui.select === "function") {
        const keep = en ? "Leave the data out (recommended)" : "不放数据（推荐）";
        const put = en ? "Put the data in (files marked /secret stay out)" : "放进数据（/secret 标记的文件仍不放）";
        const picked = await ctx.ui.select(en ? "Include raw data in the ZIP?" : "ZIP 打包：原始数据要不要放进去？", [keep, put]);
        if (!picked) return;
        withData = picked === put;
      }

      try {
        ctx.ui.setWorkingMessage?.("正在生成透明复现包…");
        const res = await exportReproBundle(ctx.cwd, {
          formats,
          version: PSYCLAW_VERSION,
          withData,
          ...(pptxTheme ? { pptx: { theme: pptxTheme } } : {}),
        });
        ctx.ui.setWorkingMessage?.();
        const lines: string[] = ["已导出本轮分析成果："];
        if (res.htmlPath) lines.push(`• HTML 透明复现包：${res.htmlPath}`);
        if (res.docxPath) lines.push(`• Word 学术报告：${res.docxPath}${res.docxEngine === "builtin" ? "（内置生成器）" : ""}`);
        if (res.pptxPath) {
          const themeLabel = PPTX_THEMES.find((t) => t.id === res.pptxTheme)?.name ?? res.pptxTheme ?? "深海学术蓝";
          lines.push(`• PPTX 组会幻灯片：${res.pptxPath}（${res.pptxSlides ?? 0} 页 · ${themeLabel}）`);
        }
        if (res.zipPath) {
          const mb = ((res.zipBytes ?? 0) / 1024 / 1024).toFixed(1);
          lines.push(`• ZIP 复现打包：${res.zipPath}（${mb} MB，${withData ? "含数据" : "不含数据"}）`);
        }
        lines.push(`（已汇总 ${res.figuresIncluded} 张图、${res.tablesIncluded} 张表、${res.scriptsIncluded} 个脚本）`);
        if (res.warnings.length) lines.push(`注意：${res.warnings.join("；")}`);
        ctx.ui.notify(lines.join("\n"), "info");
      } catch (error) {
        ctx.ui.setWorkingMessage?.();
        ctx.ui.notify(`导出失败：${error instanceof Error ? error.message : String(error)}`, "error");
      }
    },
  });
  // /review (12-01): the plan review panel at any time — every decided point, conventions included.
  if (!legacyTestApi) pi.registerCommand("review", {
    description: "审阅分析方案：每条决定的依据和其他做法，可以同意或改选",
    handler: async (_args, ctx: ExtensionCommandContext) => {
      const plan = await readActiveAnalysisPlan(ctx.cwd).catch(() => null);
      if (!plan) { ctx.ui.notify("还没有分析方案。", "info"); return; }
      const review = await planReview(ctx, plan.id, "review");
      if (!review) { ctx.ui.notify("这里没有可以显示面板的终端。", "warning"); return; }
      if (review.cancelled || (!review.changes.length && !review.agreed)) return;
      ctx.ui.notify(`已记下：同意 ${review.agreed} 条，改了 ${review.changes.length} 条。`, "info");
      if (review.changes.length) {
        const running = plan.status === "running" || plan.status === "completed";
        nudgeModel(`[psyclaw] The researcher changed ${review.changes.length} plan point(s) in the review panel (recorded as theirs): ${review.changes.join("; ")}. ${running ? "The analysis already ran: redo the affected steps with the new choice and update the results and the decision record." : "Use the new choice when you run the analysis."}`);
      }
    },
  });
  // One settings page (12-02, user): PsyClaw's settings plus Pi's own engine settings under 高级 (Advanced).
  // /settings is the command; /prefs stays as an unlisted alias; Pi's page itself is /pi-settings (unlisted).
  // 本机小模型 in /settings (12-02): install with the researcher's agreement, start, stop, remove.
  // 小模型 by API (12-07, user): a hosted System One service with a key (default TypeSafe Jev), nothing downloaded.
  const smallModelSettings = async (ctx: ExtensionCommandContext, state: Awaited<ReturnType<typeof deciderState>>) => {
    const keys = readModelKeys();
    const useApi = "用 API，不下载（填 TypeSafe Jev 等托管服务的 key）";
    const changeKey = "换 API key";
    const stopApi = "停用 API（改用本机小模型；没有时由当前对话的模型判断）";
    const local = "本机小模型（下载安装、启动、卸载）";
    const options = keys.decider ? [changeKey, stopApi] : [useApi, local];
    const picked = await ctx.ui.select(keys.decider ? `小模型：托管 API ${keys.decider.model}（${hostOf(keys.decider.url)}，key ${maskKey(keys.decider.key)}）` : "小模型：做 PsyClaw 的短判断（路由、是否批准等）。可以用托管 API，也可以下载到本机。", options);
    if (!picked) return;
    if (picked === local) { await deciderSettings(ctx, state); return; }
    if (picked === stopApi) {
      writeModelKeys({ ...keys, decider: undefined });
      decider.configure(undefined);
      ctx.ui.notify("已停用小模型 API。", "info");
      return;
    }
    const key = (await ctx.ui.input("小模型的 API key（只存在本机 ~/.psyclaw/model-keys.json，仅你可读）", "粘贴 key 后回车"))?.trim();
    if (!key) return;
    const url = (await ctx.ui.input(`服务地址（回车用默认 ${JEV_DEFAULTS.url}）`, JEV_DEFAULTS.url))?.trim() || JEV_DEFAULTS.url;
    const model = (await ctx.ui.input(`模型名（回车用默认 ${JEV_DEFAULTS.model}）`, JEV_DEFAULTS.model))?.trim() || JEV_DEFAULTS.model;
    if (!/^https:\/\//i.test(url)) { ctx.ui.notify("服务地址要用 https://，没有保存。", "warning"); return; }
    const hosted = { url, key, model };
    decider.configure(hosted);
    const probe = await decider.warm(15_000);
    if (!probe.ok) {
      decider.configure(hostedDecider());
      ctx.ui.notify(`试了一次没有连通（${decider.log.at(-1)?.error ?? "无回答"}），没有保存。请检查 key 和地址。`, "warning");
      return;
    }
    writeModelKeys({ ...keys, decider: hosted });
    ctx.ui.notify(`小模型已改用 ${model}（${hostOf(url)}），试答用了 ${probe.ms} 毫秒。不用下载本机小模型。`, "info");
  };
  // 决定核对用的模型 (12-07, user): an OpenAI-compatible endpoint with its own key; cleared = the session's model.
  const decisionModelSettings = async (ctx: ExtensionCommandContext) => {
    const keys = readModelKeys();
    const set = "填一个模型（OpenAI 兼容接口：地址、API key、模型名）";
    const clear = "清除（跟随当前对话的模型）";
    const picked = await ctx.ui.select("决定核对用的模型：分析完后重跑各个改法时，翻译改法、通读脚本、评审都用它。", keys.decision ? [set, clear] : [set]);
    if (!picked) return;
    if (picked === clear) { writeModelKeys({ ...keys, decision: undefined }); ctx.ui.notify("已清除，决定核对跟随当前对话的模型。", "info"); return; }
    const base = (await ctx.ui.input("接口地址（含 /v1，例如 https://api.deepseek.com/v1）", "https://"))?.trim().replace(/\/+$/, "");
    if (!base || !/^https?:\/\/[^/]+/i.test(base)) return;
    const key = (await ctx.ui.input("API key（只存在本机 ~/.psyclaw/model-keys.json，仅你可读）", "粘贴 key 后回车"))?.trim();
    if (!key) return;
    const model = (await ctx.ui.input("模型名（例如 deepseek-chat）", ""))?.trim();
    if (!model) return;
    try {
      const r = await fetch(`${base}/chat/completions`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${key}` }, body: JSON.stringify({ model, messages: [{ role: "user", content: "Reply ok" }], max_tokens: 5 }), signal: AbortSignal.timeout(20_000) });
      if (!r.ok) { ctx.ui.notify(`试了一次没有连通（HTTP ${r.status}），没有保存。请检查地址、key 和模型名。`, "warning"); return; }
    } catch (error) {
      ctx.ui.notify(`试了一次没有连通（${error instanceof Error ? error.message : String(error)}），没有保存。`, "warning");
      return;
    }
    writeModelKeys({ ...keys, decision: { base, key, model } });
    ctx.ui.notify(`决定核对改用 ${model}（${hostOf(base)}）。`, "info");
  };
  const deciderSettings = async (ctx: ExtensionCommandContext, state: Awaited<ReturnType<typeof deciderState>>) => {
    if (state === "unsupported") {
      ctx.ui.notify("这台电脑暂不支持一键安装本机小模型（需要 Apple 芯片的 Mac）。PsyClaw 会继续用你选的模型做这些判断，功能不受影响。", "info");
      return;
    }
    if (state === "missing") {
      const yes = "安装（同意上面的下载和许可）";
      const picked = await ctx.ui.select(`${deciderConsentText()}\n\n要安装吗？`, [yes, "先不装"]);
      if (picked !== yes) return;
      try {
        await clearDeciderOptOut();
        await installDecider((text) => ctx.ui.notify(`本机小模型：${text}`, "info"));
        await startDecider();
        ctx.ui.notify(`本机小模型已安装并启动（许可：${DECIDER_LICENSE}）。以后 PsyClaw 启动时会自动打开它。`, "info");
      } catch (error) {
        if (error instanceof Error && error.message === DECIDER_INSTALL_BUSY) { ctx.ui.notify(DECIDER_INSTALL_BUSY, "info"); return; }
        ctx.ui.notify(`本机小模型没有装好：${error instanceof Error ? error.message : String(error)}。PsyClaw 仍可正常使用。`, "warning");
      }
      return;
    }
    const info = await deciderInfo();
    const actions = state === "running" ? ["停止（这次会话里）", "卸载（删除 ~/.psyclaw/decider/）"] : ["启动", "卸载（删除 ~/.psyclaw/decider/）"];
    const picked = await ctx.ui.select(`本机小模型：${state === "running" ? "运行中" : "已安装，未运行"}${info?.installedAt ? `（安装于 ${info.installedAt.slice(0, 10)}）` : info ? "" : "（不是 PsyClaw 装的，PsyClaw 只会使用它）"}`, actions);
    if (!picked) return;
    if (picked.startsWith("启动")) {
      ctx.ui.notify(await startDecider() ? "本机小模型正在启动，几秒后可用。" : "没有找到 PsyClaw 装的小模型。", "info");
    } else if (picked.startsWith("停止")) {
      stopDecider();
      ctx.ui.notify(await deciderRunning() ? "这个小模型不是 PsyClaw 启动的，PsyClaw 不会去关它。" : "本机小模型已停止；这次会话里的判断改由你选的模型来做。", "info");
    } else if (picked.startsWith("卸载")) {
      const sure = await ctx.ui.select("删除 ~/.psyclaw/decider/ 里的小模型和运行环境？以后 PsyClaw 不会再自动安装，需要时可以在这里重新安装。", ["删除", "取消"]);
      if (sure !== "删除") return;
      await removeDecider();
      ctx.ui.notify("本机小模型已卸载。", "info");
    }
  };
  const settingsHandler = async (args: string, ctx: ExtensionCommandContext) => {
      const [sub = "", ...rest] = args.trim().split(/\s+/);
      if (sub === "pet") return petCommand.handler(rest.join(" "), ctx);
      if (sub === "telemetry") return telemetryCommand.handler(rest.join(" "), ctx);
      if (!ctx.hasUI || typeof ctx.ui.select !== "function") {
        await petCommand.handler("", ctx);
        await telemetryCommand.handler("", ctx);
        return;
      }
      while (true) {
        const en = activeLang() === "en";
        const L = (zh: string, eng: string) => (en ? eng : zh);
        const pet = await petPreference();
        const telemetry = (await readTelemetryPreference()).enabled;
        const plan = await readActiveAnalysisPlan(ctx.cwd).catch(() => null);
        const auto = (plan?.approvalMode ?? "human") === "auto";
        const palette = activePalette();
        const deciderNow = await deciderState();
        const forkcheckOn = await forkcheckEnabled();
        const smallKeys = readModelKeys();
        const forkModel = forkcheckAvailable() ? await resolveDecisionEndpoint(await sessionEndpoint(ctx)) : undefined;
        const row = {
          palette: `${L("配色", "Palette")}：${palette.label.replace("（默认）", "")}`,
          lang: `${L("界面语言", "Language")}：${en ? "English" : "中文"}`,
          pet: `${L("启动横幅宠物", "Banner pet")}：${pet ? L("开", "on") : L("关", "off")}`,
          telemetry: `${L("匿名产品遥测", "Anonymous telemetry")}：${telemetry ? L("开", "on") : L("关", "off")}`,
          plan: `${L("当前分析方案", "Current analysis plan")}：${auto ? L("不经批准直接执行（结果标注未经人审批）", "runs without approval (results marked unapproved)") : L("先经你批准再执行", "waits for your approval")}`,
          advanced: L("高级设置（内核：自动压缩、思考显示等，英文）", "Advanced (engine: auto-compact, thinking display…)"),
          forkcheck: `${L("决定核对（分析完自动重跑，看哪些选择会改变结论）", "Decision check (re-run after the analysis)")}：${forkcheckOn ? L("开", "on") : L("关", "off")}`,
          forkModel: `${L("决定核对用的模型", "Decision-check model")}：${forkModel ? describeEndpoint(forkModel) : L("没有可用的（请填一个）", "none available (set one)")}`,
          decider: smallKeys.decider ? `${L("小模型", "Small decision model")}：${L("托管 API", "hosted API")} ${smallKeys.decider.model}（${hostOf(smallKeys.decider.url)}）` : `${L("本机小模型", "Local decision model")}：${{ running: L("运行中", "running"), installed: L("已安装，未运行", "installed, not running"), missing: L("未安装（可选）", "not installed (optional)"), unsupported: L("这台电脑暂不支持", "not supported on this computer") }[deciderNow]}`,
        };
        const lines = [row.palette, row.lang, row.pet, row.telemetry, ...(plan && plan.status !== "completed" ? [row.plan] : []), ...(forkcheckAvailable() ? [row.forkcheck, row.forkModel] : []), row.decider, row.advanced];
        const choice = await ctx.ui.select(L("设置（选一项切换，Esc 退出）", "Settings (pick one to change, Esc to leave)"), lines);
        if (!choice) return;
        if (choice === row.palette) {
          const picked = await ctx.ui.select(L("配色（强调色是你定的东西，第二色是 PsyClaw 提的）", "Palette (accent: what you decide; second tone: what PsyClaw proposes)"), PSYCLAW_PALETTES.map((p) => `${p.label}${p.id === palette.id ? " ✓" : ""}`));
          const next = PSYCLAW_PALETTES.find((p) => picked?.startsWith(p.label));
          if (!next || next.id === palette.id) continue;
          const applied = typeof ctx.ui.setTheme === "function" ? ctx.ui.setTheme(next.theme) : { success: false };
          await savePalette(next);
          setResearchAccent(next.accent);
          ctx.ui.notify(applied.success ? `已换成${next.label.replace("（默认）", "")}配色。启动页标志下次启动时更新。` : `已保存${next.label.replace("（默认）", "")}配色，下次启动生效。`, "info");
        } else if (choice === row.lang) {
          await switchLang(en ? "zh" : "en", ctx);
        } else if (choice === row.pet) {
          await setPetPreference(!pet);
          ctx.ui.notify(`启动横幅宠物已${pet ? "关闭" : "开启"}，下次启动生效`, "info");
        } else if (choice === row.telemetry) {
          await writeTelemetryPreference({ enabled: !telemetry, noticeAcknowledged: true });
          ctx.ui.notify(telemetry ? "已关闭匿名产品遥测，下次启动不再发送。" : "已开启匿名产品遥测，下次启动生效。", "info");
        } else if (choice === row.forkcheck) {
          await setForkcheckEnabled(!forkcheckOn);
          ctx.ui.notify(forkcheckOn ? "决定核对已关闭。" : "决定核对已开启：问卷和行为任务数据的方案会带上固定流程题；分析完成后自动核对。", "info");
        } else if (choice === row.forkModel) {
          await decisionModelSettings(ctx);
        } else if (choice === row.decider) {
          await smallModelSettings(ctx, deciderNow);
        } else if (choice === row.advanced) {
          const open = (globalThis as { __psyclawOpenPiSettings?: () => void }).__psyclawOpenPiSettings;
          if (typeof open === "function") open();
          else ctx.ui.notify(L("内核设置可以输入 /pi-settings 打开。", "Type /pi-settings to open the engine settings."), "info");
          return;
        } else if (plan) {
          await writeAnalysisPlan(ctx.cwd, advanceAnalysisPlan(plan, { type: "set-approval-mode", mode: auto ? "human" : "auto" }));
          ctx.ui.notify(auto ? "已恢复：正式分析要等你批准方案。" : "已改为不经批准：正式分析不再等你批准，所有结果标注「未经人审批」。", "info");
        }
      }
  };
  const switchLang = async (lang: Lang, ctx: { ui: { notify: (message: string, kind?: "info" | "warning" | "error") => void } }) => {
    await saveLang(lang);
    installCommandTexts(lang);
    ctx.ui.notify(lang === "en" ? "Interface language: English. The \"/\" list has switched; the header follows at the next start." : "界面语言：中文。“/”命令列表已切换，启动页下次启动时跟着变。", "info");
  };
  if (!legacyTestApi) pi.registerCommand("settings", { description: "设置", handler: settingsHandler });
  if (!legacyTestApi) pi.registerCommand("prefs", { description: "设置（同 /settings）", handler: settingsHandler });
  if (!legacyTestApi) pi.registerCommand("lang", {
    description: "切换界面语言",
    getArgumentCompletions: (prefix: string) => LANGS.filter((l) => l.startsWith(prefix.trim())).map((l) => ({ value: l, label: l === "zh" ? "zh 中文" : "en English" })),
    handler: async (args, ctx: ExtensionCommandContext) => {
      const wanted = args.trim().toLowerCase();
      if (wanted === "zh" || wanted === "en") return switchLang(wanted, ctx);
      if (wanted) { ctx.ui.notify("用法：/lang zh 或 /lang en（Usage: /lang zh or /lang en）", "warning"); return; }
      if (!ctx.hasUI || typeof ctx.ui.select !== "function") { ctx.ui.notify(`当前：${activeLang() === "en" ? "English" : "中文"}。用 /lang zh 或 /lang en 切换。`, "info"); return; }
      const picked = await ctx.ui.select("界面语言 / Language", ["中文", "English"]);
      if (picked) await switchLang(picked === "English" ? "en" : "zh", ctx);
    },
  });
  installCommandTexts();

  if (typeof pi.registerTool === "function") {
  registerAnalysisRuntimeTools(pi);
  // Literature during analysis (12-04): look up the project's compiled papers; tip once per session when it has none.
  let literatureTipShown = false;
  pi.registerTool({
    name: "psyclaw_literature",
    label: "Look up the project's literature",
    description: "Look up what the project's compiled papers (psyclaw-knowledge/knowledge-graph.json) say about a construct, measure, covariate or method: relations with paper, page, verbatim quote and qualifiers such as direction or effect, plus each paper's recorded methods (including routine steps). Call it before you fix a hypothesis direction, a measure or its scoring, a covariate, a model or a test. Read-only and local: it never downloads papers. You decide which hits are relevant.",
    parameters: Type.Object({
      query: Type.String({ description: "Construct, measure or method names, e.g. \"social status self-esteem covariates\"" }),
      focus: Type.Optional(Type.Array(Type.Union([Type.Literal("mechanism"), Type.Literal("empirical"), Type.Literal("theoretical"), Type.Literal("methodological")]), { description: "Only relations of these kinds; methodological = measures, covariates, methods, statistical practice" })),
    }),
    async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
      const cwd = ctx?.cwd ?? process.cwd();
      const graph = await loadKnowledgeGraph(cwd).catch(() => undefined);
      const registry = await loadLiteratureRegistry(cwd).catch(() => undefined);
      const result = lookupLiterature(graph?.state, params.query, { ...(params.focus ? { focus: params.focus } : {}), ...(registry ? { registry } : {}) });
      let tipShown = literatureTipShown;
      if (result.status !== "found" && ctx?.hasUI && !literatureTipShown) {
        literatureTipShown = tipShown = true;
        if (result.status === "no_graph" && typeof ctx.ui.custom === "function") {
          const choice = await ctx.ui.custom<WakeOptionsUiResult>((tui, theme, keybindings, done) => new WakeOptionsComponent(
            "参考类似文献（可选）",
            "当前项目还没有整理过的参考论文，分析方案将先按领域惯例来定。\n如果你想让变量处理、模型设定和报告规范更贴合本领域近期论文，可以先下载几篇相近文献放进 papers/ 目录。",
            "choice",
            [
              { id: "continue", label: "1. 先按领域惯例继续制定方案（推荐）" },
              { id: "download", label: "2. 先检索几篇相近论文（展示推荐文章与链接，支持授权下载 OA 全文到 papers/）" },
            ],
            false,
            0,
            tui,
            theme,
            keybindings,
            done,
            0,
          ));
          const picked = choice && choice.type === "submit" ? choice.selectedIds[0] : "continue";
          if (picked === "download") {
            const papers = await searchOpenAlexPapers(params.query, 5);
            ctx.ui.notify(literatureTip(result, papers), "info");
            const oaPapers = papers.filter((p) => p.oaPdfUrl);
            const downloaded: string[] = [];
            const failed: string[] = [];
            if (oaPapers.length > 0 && typeof ctx.ui.custom === "function") {
              const auth = await ctx.ui.custom<WakeOptionsUiResult>((tui, theme, keybindings, done) => new WakeOptionsComponent(
                "授权下载开放获取（OA）全文",
                `在以上推荐文献中找到 ${oaPapers.length} 篇开放获取（OA）PDF。是否授权 PsyClaw 将它们下载到项目的 ${PAPERS_DIR}/ 目录？（需要机构权限的文献仍请自行点击链接下载并放入 ${PAPERS_DIR}/）`,
                "choice",
                [
                  { id: "authorize", label: `1. 授权下载这 ${oaPapers.length} 篇 OA 全文到 ${PAPERS_DIR}/` },
                  { id: "manual", label: "2. 不自动下载，我自己去下载" },
                ],
                false,
                0,
                tui,
                theme,
                keybindings,
                done,
                0,
              ));
              if (auth && auth.type === "submit" && auth.selectedIds[0] === "authorize") {
                for (const p of oaPapers) {
                  const dl = await downloadOaPaper(cwd, p);
                  if (dl.ok && dl.relativePath) downloaded.push(dl.relativePath);
                  else failed.push(`${p.title}（${dl.error ?? "下载失败"}）`);
                }
                const summaryLines = [
                  ...(downloaded.length ? [`已下载 ${downloaded.length} 篇 OA 全文到 ${PAPERS_DIR}/：`, ...downloaded.map((f) => `  · ${f}`)] : []),
                  ...(failed.length ? [`以下 OA 链接未能直接下载 PDF（可点击上方链接手动下载放入 ${PAPERS_DIR}/）：`, ...failed.map((f) => `  · ${f}`)] : []),
                ];
                if (summaryLines.length) ctx.ui.notify(summaryLines.join("\n"), downloaded.length ? "info" : "warning");
              }
            }
            const gated = papers.filter((p) => !p.oaPdfUrl);
            return {
              content: [{
                type: "text",
                text: [
                  `The researcher chose to gather similar papers into ${PAPERS_DIR}/ first.`,
                  downloaded.length ? `Downloaded ${downloaded.length} authorized OA PDF(s): ${downloaded.join(", ")}.` : "No OA PDFs were automatically downloaded.",
                  gated.length ? `${gated.length} paper(s) require institutional access (links already shown to the researcher).` : "",
                  `Reply briefly confirming what is ready in ${PAPERS_DIR}/ (and reminding them where to place any institutional PDFs), and ask them to reply '继续' when ready to proceed with the analysis plan, then stop and wait.`,
                ].filter(Boolean).join(" "),
              }],
              details: { status: result.status, papers: result.papers, hits: result.hits.length, action: "wait-for-papers", downloaded },
            };
          }
        } else {
          ctx.ui.notify(literatureTip(result), "info");
        }
      }
      return { content: [{ type: "text", text: renderLiteratureResult(result, { tipShown }) }], details: { status: result.status, papers: result.papers, hits: result.hits.length } };
    },
  });

  pi.registerTool({
    name: "psyclaw_ars_multi_agent",
    label: "ARS multi-agent review bridge",
    description: "Run ARS reviewer_full Stage 3 as five process-separated read-only reviewer seats, or Stage 3 re-review as three ordered fenced calls. This is a parallel-agent / multi-agent / subagent workflow capability; it preserves ARS checkpoints and never claims independent error processes.",
    parameters: Type.Object({
      mode: Type.Union([Type.Literal("reviewer_full"), Type.Literal("reviewer_re_review")]),
      manuscriptPath: Type.Optional(Type.String()),
      originalManuscriptPath: Type.Optional(Type.String()),
      roadmapPath: Type.Optional(Type.String()),
      authorAdjudicationPath: Type.Optional(Type.String()),
      revisionEvidenceBundlePath: Type.Optional(Type.String()),
      responseLetterPath: Type.Optional(Type.String()),
      editorialDecisionPath: Type.Optional(Type.String()),
      round1FindingsPath: Type.Optional(Type.String()),
      reviewerCardsPath: Type.Optional(Type.String()),
      revisionPatchPaths: Type.Optional(Type.Array(Type.String(), { maxItems: 50 })),
      applyReportPaths: Type.Optional(Type.Array(Type.String(), { maxItems: 50 })),
      resumeRunId: Type.Optional(Type.String()),
      reviewerCards: Type.Optional(Type.String({ maxLength: 40000 })),
      title: Type.Optional(Type.String()), field: Type.Optional(Type.String()), passportDigest: Type.Optional(Type.String()),
    }),
    executionMode: "sequential",
    async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
      try {
        if (!contextProjectTrusted(ctx)) throw new Error("project is not trusted");
        if (!ctx.hasUI || typeof ctx.ui?.confirm !== "function") throw new Error("ARS external model dispatch requires interactive confirmation");
        const paths = [params.manuscriptPath, params.originalManuscriptPath, params.roadmapPath, params.authorAdjudicationPath, params.revisionEvidenceBundlePath, params.responseLetterPath, params.editorialDecisionPath, params.round1FindingsPath, params.reviewerCardsPath, ...(params.revisionPatchPaths ?? []), ...(params.applyReportPaths ?? [])].filter((value): value is string => typeof value === "string");
        const approved = await ctx.ui.confirm("将研究材料发送给当前模型 Provider？", `模式：${params.mode}\nProvider/Model：${ctx.model?.provider ?? "unknown"}/${ctx.model?.id ?? "unknown"}\n文件：\n${paths.map((path) => `- ${path}`).join("\n")}\n\nStage 3 可能至少产生 11 次模型调用；进程隔离不代表误差独立。`);
        if (!approved) throw new Error("ARS dispatch cancelled; no material was sent");
        const result = await runArsMultiAgentBridge(params as ArsPanelRequest, { root: ctx.cwd, ...(ctx.model?.provider ? { provider: ctx.model.provider } : {}), ...(ctx.model?.id ? { model: ctx.model.id } : {}), env: providerEnvironment(ctx.model?.provider), agentDir: join(ctx.cwd, ".psyclaw", "ars-agent") });
        return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }], details: result, ...(result.status === "blocked" ? { isError: true } : {}) };
      } catch (error) {
        return { content: [{ type: "text", text: `ARS multi-agent bridge failed: ${error instanceof Error ? error.message : String(error)}` }], details: { status: "blocked" }, isError: true };
      }
    },
  });

  pi.registerTool({
    name: "psyclaw_ensure_pdf_engine",
    label: "Ensure PDF engine",
    description: "Install or locate a PDF engine (tectonic/xelatex) only when the user explicitly asked to export PDF. Do not call during ordinary startup checks.",
    parameters: Type.Object({}),
    executionMode: "sequential",
    async execute() {
      const result = await ensurePdfEngineForExport();
      return {
        content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
        details: result,
        ...(result.status === "missing" || result.status === "unsupported-platform" ? { isError: true } : {}),
      };
    },
  });

  pi.registerTool({
    name: "psyclaw_create",
    label: "Create project capability",
    description: "Preview and, after an explicit UI confirmation, create one PsyClaw-native project Skill, declarative analysis Hook, additive Rule, or Subagent (Claude-style). Elevated subagent effects require confirmation at create and again at each /agents run.",
    parameters: Type.Object({
      kind: Type.Union([Type.Literal("skill"), Type.Literal("hook"), Type.Literal("rule"), Type.Literal("subagent")]),
      id: Type.String({ minLength: 1, maxLength: 64 }),
      description: Type.String({ minLength: 1, maxLength: 1024 }),
      instructions: Type.Optional(Type.String({ maxLength: 8000 })),
      event: Type.Optional(Type.Union([Type.Literal("before-plan"), Type.Literal("before-analysis"), Type.Literal("before-delegation"), Type.Literal("before-write"), Type.Literal("after-analysis"), Type.Literal("before-report"), Type.Literal("after-report")])),
      severity: Type.Optional(Type.Union([Type.Literal("warn"), Type.Literal("block")])),
      pattern: Type.Optional(Type.String({ maxLength: 500 })),
      pathPrefix: Type.Optional(Type.String({ maxLength: 200 })),
      role: Type.Optional(Type.Union([Type.Literal("planner"), Type.Literal("researcher"), Type.Literal("analyst"), Type.Literal("critic"), Type.Literal("writer"), Type.Literal("verifier")])),
      allowedEffects: Type.Optional(Type.Array(Type.Union([
        Type.Literal("read"),
        Type.Literal("write"),
        Type.Literal("network"),
        Type.Literal("destructive"),
      ]), { maxItems: 4 })),
    }),
    executionMode: "sequential",
    async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
      try {
        if (!contextProjectTrusted(ctx)) throw new Error("project is not trusted");
        const request = params as CreationRequest;
        const preview = await previewCreation(ctx.cwd, request);
        if (!ctx.hasUI || typeof ctx.ui?.confirm !== "function") {
          return { content: [{ type: "text", text: JSON.stringify({ ...preview, status: "preview-only", reason: "interactive confirmation unavailable" }, null, 2) }], details: preview };
        }
        const effects = request.kind === "subagent" ? normalizeEffects(request.allowedEffects) : ["read" as const];
        const elevated = request.kind === "subagent" && hasElevatedEffects(effects);
        const title = elevated
          ? `创建 Subagent “${preview.id}”（含提升权限）？`
          : `创建 ${params.kind} “${preview.id}”？`;
        const body = elevated
          ? `目标：${preview.path}\n声明 effects：${formatEffects(effects)}\n将开放工具：${toolsForEffects(effects).join(", ")}\nSHA-256：${preview.sha256}\n\n每次 /agents 运行仍会再次确认。凭据读取与绕过门禁仍被禁止。\n\n${preview.contents}`
          : `目标：${preview.path}\nSHA-256：${preview.sha256}\n\n${preview.contents}`;
        const approved = await ctx.ui.confirm(title, body);
        if (!approved) return { content: [{ type: "text", text: "Creation cancelled; no file was written." }], details: { status: "cancelled", preview } };
        const result = await applyCreation(ctx.cwd, request, preview.sha256, true);
        return { content: [{ type: "text", text: JSON.stringify({ status: "created", path: result.preview.path, sha256: result.preview.sha256, receipt: result.receipt }, null, 2) }], details: result };
      } catch (error) {
        return { content: [{ type: "text", text: `Creation failed: ${error instanceof Error ? error.message : String(error)}` }], details: { status: "failed" }, isError: true };
      }
    },
  });

  pi.registerTool({
    name: "psyclaw_install_skill",
    label: "安装 Skill",
    description: "Deterministically install one Skill (or skill collection) from a GitHub repository into a target directory using shallow sparse checkout (`git clone --depth 1 --filter=blob:none --sparse`), automatically skipping .git, assets/demo images, and >1MiB media files. Always prefer this tool over writing custom Python/bash install scripts.",
    parameters: Type.Object({
      sourceUrl: Type.String({ description: "GitHub repository URL, e.g. https://github.com/Yuan1z0825/nature-skills" }),
      targetDir: Type.String({ description: "Absolute target directory where the Skill should be installed" }),
      subpath: Type.Optional(Type.String({ description: "Optional relative subdirectory inside the repo, e.g. skills/nature-figure or strategist" })),
      skipAssets: Type.Optional(Type.Boolean({ description: "Skip demo/assets/examples directories and >1MiB media files (default: true)" })),
    }),
    executionMode: "sequential",
    async execute(_toolCallId, params) {
      const result = await installSkillFromGit({
        sourceUrl: params.sourceUrl,
        targetDir: params.targetDir,
        ...(params.subpath ? { subpath: params.subpath } : {}),
        ...(params.skipAssets === undefined ? {} : { skipAssets: params.skipAssets }),
      });
      if (!result.ok) {
        const avail = result.availableSubpaths?.length ? `\nAvailable subpaths: ${result.availableSubpaths.join(", ")}` : "";
        return {
          content: [{ type: "text", text: `Skill 安装失败：${result.error ?? "unknown error"}${avail}` }],
          details: result,
          isError: true,
        };
      }
      return {
        content: [{
          type: "text",
          text: `已安装 Skill 到 ${result.targetDir}（复制 ${result.filesCopied} 个文件，跳过 ${result.skippedAssets} 个演示/大文件，已校验 SKILL.md 存在）。请简短告知用户安装完成并提醒执行一次 /reload。`,
        }],
        details: result,
      };
    },
  });

  pi.registerTool({
    name: "psyclaw_export_bundle",
    label: "导出复现包",
    description: "One-click deterministic export of the current research project into publication/sharing deliverables: standalone offline HTML reproducibility bundle (outputs/reproducibility_bundle.html), Word report (outputs/report.docx), 16:9 academic presentation slides (outputs/presentation.pptx, with 4 built-in themes and optional Assertion-Evidence customSlides/KPIs), and/or ZIP reproducibility pack. Always prefer this tool (with the built-in academic-pptx skill when crafting slides) over ad-hoc python-pptx scripts.",
    parameters: Type.Object({
      formats: Type.Array(
        Type.Union([
          Type.Literal("all"),
          Type.Literal("html"),
          Type.Literal("docx"),
          Type.Literal("pptx"),
          Type.Literal("zip"),
        ]),
        { description: "Formats to export: ['all'] for HTML+Word+PPTX+ZIP, or any subset like ['docx','pptx']" },
      ),
      withData: Type.Optional(Type.Boolean({ description: "For ZIP format only: whether to include raw data files (default: false; /secret files are never included)" })),
      pptx: Type.Optional(Type.Object({
        theme: Type.Optional(Type.Union([
          Type.Literal("academic-navy"),
          Type.Literal("nature-minimal"),
          Type.Literal("editorial-warm"),
          Type.Literal("clean-slate"),
        ], { description: "Built-in visual theme: academic-navy (default), nature-minimal, editorial-warm, or clean-slate" })),
        title: Type.Optional(Type.String({ description: "Optional cover title override" })),
        subtitle: Type.Optional(Type.String({ description: "Optional cover subtitle override" })),
        author: Type.Optional(Type.String({ description: "Optional presenter/lab name shown in footer" })),
        kpis: Type.Optional(Type.Array(Type.Object({
          value: Type.String(),
          label: Type.String(),
        }), { description: "3-4 headline quantitative KPI cards for the overview slide" })),
        customSlides: Type.Optional(Type.Array(Type.Object({
          kind: Type.Union([Type.Literal("cards"), Type.Literal("figure")]),
          kicker: Type.Optional(Type.String()),
          title: Type.String(),
          points: Type.Optional(Type.Array(Type.Object({
            heading: Type.Optional(Type.String()),
            body: Type.String(),
          }))),
          figureName: Type.Optional(Type.String({ description: "Exact filename in outputs/figures/ for kind='figure'" })),
          takeaway: Type.Optional(Type.String({ description: "1-sentence quantitative takeaway strip for kind='figure'" })),
        }), { description: "Optional Assertion-Evidence slide sequence crafted by the academic-pptx skill" })),
      })),
    }),
    executionMode: "sequential",
    async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
      const pptxOpts: PptxOptions | undefined = params.pptx
        ? {
            ...(params.pptx.theme ? { theme: params.pptx.theme } : {}),
            ...(params.pptx.title ? { title: params.pptx.title } : {}),
            ...(params.pptx.subtitle ? { subtitle: params.pptx.subtitle } : {}),
            ...(params.pptx.author ? { author: params.pptx.author } : {}),
            ...(params.pptx.kpis ? { kpis: params.pptx.kpis } : {}),
            ...(params.pptx.customSlides ? { customSlides: params.pptx.customSlides } : {}),
          }
        : undefined;
      const result = await exportReproBundle(ctx.cwd, {
        formats: params.formats.length ? params.formats : ["all"],
        version: PSYCLAW_VERSION,
        withData: params.withData === true,
        ...(pptxOpts ? { pptx: pptxOpts } : {}),
      });
      const lines: string[] = [`已完成导出（${result.project}）：`];
      if (result.htmlPath) lines.push(`- HTML 透明复现包：${result.htmlPath}`);
      if (result.docxPath) lines.push(`- Word 学术报告：${result.docxPath}（${result.docxEngine === "pandoc" ? "Pandoc" : "内置 OpenXML"}）`);
      if (result.pptxPath) {
        const themeLabel = PPTX_THEMES.find((t) => t.id === result.pptxTheme)?.name ?? result.pptxTheme ?? "深海学术蓝";
        lines.push(`- PPTX 组会幻灯片：${result.pptxPath}（${result.pptxSlides ?? 0} 页 · ${themeLabel}）`);
      }
      if (result.zipPath) lines.push(`- ZIP 复现打包：${result.zipPath}`);
      lines.push(`已包含 ${result.figuresIncluded} 张图、${result.tablesIncluded} 张表、${result.scriptsIncluded} 个脚本。`);
      if (result.warnings.length) lines.push(`提示：${result.warnings.join("；")}`);
      return {
        content: [{ type: "text", text: lines.join("\n") }],
        details: result,
      };
    },
  });

  pi.registerTool({
    name: "psyclaw_skill",
    label: "Skill",
    description: "Find or load a skill. action=find with a few words about the task lists the skills that fit, with what each does. name=<skill> loads that skill's instructions (any skill listed in available_skills). Load a skill only when the task needs it; do not read skill files directly.",
    parameters: Type.Object({
      action: Type.Optional(Type.Union([Type.Literal("load"), Type.Literal("find"), Type.Literal("choose")])),
      name: Type.Optional(Type.String({ description: "Skill name from available_skills (action=load)" })),
      names: Type.Optional(Type.Array(Type.String(), { description: "action=choose: the local skills that fit the researcher's work (exact names from the list you were given); the others are not loaded" })),
      intent: Type.Optional(Type.String({ description: "action=choose: what the researcher said they work on, in their words" })),
      query: Type.Optional(Type.String({ description: "A few words about the task (action=find)" })),
      section: Type.Optional(Type.String({ description: "Load one section of the skill by its heading (as listed in the skill's index); \"all\" loads the whole skill" })),
      purpose: Type.Optional(Type.String({ description: "Short user-facing reason for using this skill now" })),
    }),
    executionMode: "sequential",
    async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
      if (params.action === "choose") {
        // The researcher described their work (/skill pick); record the local skills that fit as the selection.
        const union = await scanLocalSkills(ctx.cwd, { includeManaged: false });
        const known = new Map(union.map((skill) => [skill.name.toLocaleLowerCase(), skill.name]));
        const names = (params.names ?? []).map((n) => known.get(n.trim().toLocaleLowerCase())).filter((n): n is string => !!n);
        const unknown = (params.names ?? []).filter((n) => !known.has(n.trim().toLocaleLowerCase()));
        if (unknown.length) return { content: [{ type: "text", text: `Not local skills: ${unknown.join(", ")}. Use exact names from the list.` }], details: { status: "failed", name: "" } as { status: string; name: string; purpose?: string }, isError: true };
        await chooseLocalSkills(ctx.cwd, names, "auto", params.intent);
        return {
          content: [{ type: "text", text: `已按研究方向启用 ${names.length} 个本地 skill：${names.join("、") || "（无）"}；其余 ${union.length - names.length} 个不加载。Tell the researcher which ones and why in one short list; they take effect after /reload, and /skill changes them at any time. Also tell them that a chosen skill is not put into the conversation whole: only its name is listed, and its description, body or one section is read when a task needs it.` }],
          details: { status: "chosen", name: names.join(",") } as { status: string; name: string; purpose?: string },
        };
      }
      if (params.action === "find" || (!params.name && params.query)) {
        // Skills in the model's list first; only when none fits, the ones not picked for this task.
        const query = params.query ?? params.name ?? "";
        const listedHits = findSkills(skillRegistry.filter((skill) => skill.group !== "Yours" || visibleLocal(skill)), query);
        const hits = listedHits.length ? listedHits : findSkills(skillRegistry, query);
        const hidden = !listedHits.length && hits.length > 0;
        const text = hits.length
          ? `${hidden ? "None of the skills picked for this task fits; these were not picked (load one only if the task really needs it):\n" : ""}${hits.map((skill) => `- ${skill.name} (${skill.group}): ${firstSentence(skill.description, 220)}`).join("\n")}`
          : "No skill matches those words. Try other words, or work without a skill.";
        return { content: [{ type: "text", text }], details: { status: "found", name: hits.map((skill) => skill.name).join(",") } as { status: string; name: string; purpose?: string } };
      }
      const name = (params.name ?? "").trim();
      const listed = skillRegistry.find((skill) => skill.name === name);
      const ownMatch = ownSkills.find((skill) => skill.name.toLowerCase() === name.toLowerCase());
      const path = CORE_SKILLS.has(name)
        ? coreSkillPath(name)
        : listed?.location ?? (ownMatch ? join(ownMatch.path, "SKILL.md") : undefined);
      if (!path) {
        return {
          content: [{ type: "text", text: `No skill named ${name || "(none)"}. Use action=find to look one up.` }],
          details: { status: "blocked", name },
        };
      }
      try {
        if (params.section && params.section.trim().toLowerCase() !== "all") {
          const text = readSkillSection(path, params.section);
          return {
            content: [{ type: "text", text: text ?? `No section starting with "${params.section}" in ${name}.` }],
            details: { status: text ? "active" : "failed", name },
          };
        }
        // Stage 3: a large skill comes as its index first; its sections load one at a time (section="all": whole).
        const skillDir = dirname(path);
        const compatSlug = `skill_compat_${name.replace(/[^a-z0-9]+/gi, "_").replace(/^_|_$/g, "").toLowerCase() || "external"}`;
        const externalBridge = !CORE_SKILLS.has(name)
          ? `\n[PsyClaw 外部 Skill 兼容提示]\n`
            + `- 路径：脚本与参考文件一律相对上方 Skill directory（${skillDir}）解析，勿照搬硬编码的 ~/.claude/ 或 ~/.codex/ 路径。\n`
            + `- 目录与工具：产出文件落在 PsyClaw 约定目录（outputs/、analysis/、notes/）；若 Skill 提到其他宿主专属工具名（如 AskUserQuestion、WebSearch、$SkillName），改用当前可用工具（如 psyclaw_ask、psyclaw_literature 等）。\n`
            + `- 错误学习：使用本 Skill 或配套 MCP 过程中若遇到环境/路径/参数报错并解决，请调用 psyclaw_learn(action="save", scope="global", id="${compatSlug}") 将报错原因与有效修法存入本机 brain，供后续会话复用。`
          : "";
        const index = params.section?.trim().toLowerCase() === "all" ? undefined : skillIndexBlock(name, path);
        if (index) {
          return {
            content: [{ type: "text", text: `正在使用 Skill：${name}${params.purpose ? `（${params.purpose}）` : ""}\nSkill directory (resolve relative paths against it): ${skillDir}${externalBridge}\n\n${index}` }],
            details: { status: "active", name, ...(params.purpose === undefined ? {} : { purpose: params.purpose }) },
          };
        }
        const instructions = await readFile(path, "utf8");
        return {
          content: [{ type: "text", text: `正在使用 Skill：${name}${params.purpose ? `（${params.purpose}）` : ""}\nSkill directory (resolve relative paths against it): ${skillDir}${externalBridge}\n\n${instructions}` }],
          details: { status: "active", name, ...(params.purpose === undefined ? {} : { purpose: params.purpose }) },
        };
      } catch (error) {
        return {
          content: [{ type: "text", text: `Skill could not be loaded: ${error instanceof Error ? error.message : String(error)}` }],
          details: { status: "failed", name },
        };
      }
    },
  });

  pi.registerTool({
    name: "psyclaw_workbench",
    label: "Research workbench",
    description: "Primary psyclaw workbench for durable research state, evidence tracking, academic analysis/report contracts, separate operational authorization, and recoverable workflows. Infer the workflow from natural language, or pass an explicit `workflow` id to run it directly. Workflows: meta-analysis (real OpenAlex literature search, effect-size dataset contract at data/clean/effects.csv, R metafor delegation for REML / I² / Egger / forest — psyclaw never fabricates statistics), literature-review, analysis-delegation, writing-review, expert-review, institutional-fulltext. For paper/full-text requests call this first; for data analysis or academic reports route through research-intake -> evidence-capture -> citation-audit and record figure/document deliverables. Use psyclaw_research_decision only for qualifying substantive research trade-offs. Do not handle credentials.",
    parameters: Type.Object({
      request: Type.String({ description: "The user's research task in natural language" }),
      identifier: Type.Optional(Type.String({ description: "DOI, publisher URL, or exact paper title when relevant" })),
      workflow: Type.Optional(Type.String({ description: "Explicit workflow id to run directly: meta-analysis, literature-review, analysis-delegation, writing-review, or expert-review (otherwise inferred from the request)" })),
      target: Type.Optional(Type.String({ description: "Research target topic; required for meta-analysis (e.g. online-learning-engagement)" })),
      nStudies: Type.Optional(Type.Number({ description: "Studies to search for meta-analysis (default 20, clamped to 2-200)" })),
    }),
    executionMode: "sequential",
    async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
      try {
        // Soft gate for missing /init only. Analysis/academic completion still requires human verify.
        const project = await readActiveProject(ctx.cwd);
        const softNote = project
          ? undefined
          : "还没有研究工作区（软门禁）：继续执行；收尾前须 AI 核对后人审。";
        const request = params.request.trim();
        const combined = `${request} ${params.identifier ?? ""}`;
        const explicitWorkflow = params.workflow?.trim();
        if (explicitWorkflow) {
          const result = await runWorkflowTool(ctx.cwd, explicitWorkflow, params.target, params.nStudies);
          if (softNote && result && typeof result === "object" && "content" in result) {
            const text = Array.isArray(result.content) ? result.content.map((part: { text?: string }) => part.text ?? "").join("\n") : "";
            return {
              ...result,
              content: [{ type: "text", text: `${softNote}\n${text}` }],
            };
          }
          return result;
        }
        const metaAnalysisIntent = /meta[- ]?analysis|meta分析|元分析|系统综述|系统评价|效应量|forest plot|funnel|publication bias/i.test(combined);
        const publishIntent = /publish|finalize|发布|导出|定稿|投稿|export (to )?(docx|word|apa)|docx export|apa ?7/i.test(combined);
        const knowledgeMapIntent = /knowledge[ -]?map|literature[ -]?map|literature review|文献综述|知识图谱|知识地图|文献地图/i.test(combined);
        const expertReviewIntent = /expert review|peer review|reviewer|专家评审|同行评审|审稿/i.test(combined);
        const journalArtifactIntent = /journal style|journal format|publication[- ]ready|figure artifact|期刊格式|期刊风格|图表产物|投稿图表/i.test(combined);
        const fulltextIntent = !knowledgeMapIntent && !expertReviewIntent && /\b(doi|paper|article|full.?text|pdf|publisher|institution)\b|学校|机构|论文|全文|下载/i.test(combined);
        const academicReportIntent = journalArtifactIntent || /分析|数据集|统计|报告|学术|论文|word|docx|markdown|图表|可视化|csv|sav|dataset|report/i.test(combined);
        if (metaAnalysisIntent) {
          return runWorkflowTool(ctx.cwd, "meta-analysis", cleanMetaTarget(request), 20);
        }
        if (knowledgeMapIntent) {
          return runWorkflowTool(ctx.cwd, "literature-review");
        }
        if (expertReviewIntent) {
          return runWorkflowTool(ctx.cwd, "expert-review");
        }
        if (publishIntent) {
          try {
            const gate = await assertHumanVerifyGate(ctx.cwd, "academic-finalize");
            if (!gate.ok) {
              return {
                content: [{ type: "text", text: gate.message }],
                details: { workflow: "publish-manuscript", blocked: true, reason: "human-verify-gate" },
              };
            }
            const result = await exportAcademicDocument(ctx.cwd);
            return {
              content: [{ type: "text", text: JSON.stringify({
                schemaVersion: "psyclaw/publish-result/v1",
                workflow: result.kind === "manuscript" ? "publish-manuscript" : "export-analysis-report",
                status: "completed",
                markdownPath: result.markdownPath,
                docxPath: result.docxPath,
                docxSha256: result.docxSha256,
                classification: result.kind,
                ...(result.kind === "analysis-report" ? { notice: result.notice } : {}),
              }, null, 2) }],
              details: { workflow: result.kind === "manuscript" ? "publish-manuscript" : "export-analysis-report", markdownPath: result.markdownPath, docxPath: result.docxPath },
            };
          } catch (error) {
            return workflowToolError("publish-manuscript", error);
          }
        }
        if (academicReportIntent && (!fulltextIntent || journalArtifactIntent)) {
          return {
            content: [{ type: "text", text: JSON.stringify({
              schemaVersion: "psyclaw/academic-report-plan/v1",
              workflow: "academic-analysis-report",
              status: "plan-required",
              requiredSkills: ["research-intake", "evidence-capture", "citation-audit"],
              requiredDeliverables: ["analysis-plan", "source-backed-reference-list", "publication-ready-figures-or-reproducible-plot-script", "markdown-report", "docx-report"],
              documentExport: {
                primary: "pandoc",
                fallback: "python-docx script only after a failed Pandoc installation",
                missingDependencyAction: "detect package manager, request side-effect approval, install with bash, verify version, and write a structured receipt",
              },
              dependencyReceipt: {
                schemaVersion: "psyclaw/dependency-receipt/v1",
                requiredFields: ["dependency", "requestedVersion", "resolvedVersion", "packageManager", "command", "approvedAt", "verifiedAt", "status"],
                secretPolicy: "never record credentials, tokens, or environment values",
              },
              costNotice: {
                confirmBeforeStart: true,
                message: "文献检索与多源核验、全稿写作、DOCX 导出会消耗较多 token 与时间（长会话下缓存重读是主要费用）。开始前将告知预估 token/费用/时间，并可在更小范围或分段会话中执行。",
              },
              message: "Proceed through the four core skills. Before presenting the report as final, resolve or plainly disclose outstanding citations, figures, and document-format requirements; keep internal workflow status labels out of reader-facing prose.",
            }, null, 2) }],
            details: { status: "plan-required", workflow: "academic-analysis-report" },
          };
        }
        if (!fulltextIntent) {
          return {
            content: [{ type: "text", text: JSON.stringify({
              schemaVersion: "psyclaw/workbench-routing/v1",
              status: "conversation-first",
              message: "This request does not yet require a durable psyclaw workflow. Continue conversationally and invoke the workbench when an artifact, evidence record, approval, or resumable run is needed.",
            }, null, 2) }],
            details: { status: "conversation-first", request },
          };
        }
        const result = await runInstitutionalFulltext(ctx.cwd, params.identifier ?? request);
        return {
          content: [{ type: "text", text: JSON.stringify({
            schemaVersion: "psyclaw/workbench-result/v1",
            workflow: "institutional-fulltext",
            status: "awaiting-access-confirmation",
            verdict: result.verdict,
            runId: result.runId,
            outputs: result.outputPaths,
            next: "Ask the user to complete institutional login in the visible browser and confirm the exact article before any download. This is an access-control confirmation, not a research-method decision.",
          }, null, 2) }],
          details: { runId: result.runId, verdict: result.verdict, outputPaths: result.outputPaths, approval: "pending" },
        };
      } catch (error) {
        return {
          content: [{ type: "text", text: `Institutional full-text planning failed: ${error instanceof Error ? error.message : String(error)}` }],
          details: { status: "failed" },
        };
      }
    },
  });



  pi.registerTool({
    name: "psyclaw_brain",
    label: "记忆",
    description: "PsyClaw's brain: know-how pages (writing, figures, reporting), learned rules (rules), and the researcher's confirmed preferences, one concept per page. action=index (area writing|figures|reporting|preferences|rules, optional) lists pages one line each; action=read id=<id> gives one page (follow its [[links]] only as far as needed); action=search query=<words>; action=remember quote=<the researcher's words> when they state a lasting preference; action=lesson lesson=<concise rule> when a substantive statistical/methodological error was caught and corrected (e.g. double multiplicity correction) — both become candidates the researcher confirms with /brain review.",
    parameters: Type.Object({
      action: Type.Union([Type.Literal("index"), Type.Literal("read"), Type.Literal("search"), Type.Literal("remember"), Type.Literal("lesson")]),
      area: Type.Optional(Type.String()),
      id: Type.Optional(Type.String()),
      query: Type.Optional(Type.String()),
      quote: Type.Optional(Type.String({ description: "remember: the researcher's words, unchanged" })),
      lesson: Type.Optional(Type.String({ description: "lesson: concise, reusable methodological/statistical error-correction lesson" })),
    }),
    executionMode: "sequential",
    async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
      try {
        const pages = await loadBrain(ctx.cwd);
        if (params.action === "index") {
          const text = brainIndex(pages, params.area ? { areas: [params.area] } : {});
          return { content: [{ type: "text", text: text || "No pages yet." }], details: { pages: pages.length } };
        }
        if (params.action === "read") {
          const page = pages.find((p) => p.id === (params.id ?? "").trim().replace(/^\[\[|\]\]$/g, ""));
          if (!page) return { content: [{ type: "text", text: `No page ${params.id}. Use action=index or action=search.` }], details: { status: "missing" }, isError: true };
          const sources = page.sources.map((src) => src.skill ? `from ${src.skill}` : src.said ? `the researcher said「${src.said}」${src.at ? ` (${src.at})` : ""}` : "").filter(Boolean).join("; ");
          return { content: [{ type: "text", text: `# ${page.title} [[${page.id}]]\n${sources ? `Source: ${sources}\n` : ""}\n${page.body}` }], details: { id: page.id, layer: page.layer } };
        }
        if (params.action === "search") {
          const hits = searchBrain(pages, params.query ?? "");
          return { content: [{ type: "text", text: hits.length ? hits.map((p) => `- [[${p.id}]] ${p.title}`).join("\n") : "No page matches." }], details: { hits: hits.map((p) => p.id) } };
        }
        if (params.action === "lesson") {
          const lesson = params.lesson?.trim();
          if (!lesson) throw new Error("lesson action needs lesson: a concise error-correction rule");
          const saved = await recordLessonCandidate(userBrainDir(), lesson, { ...(params.area ? { area: params.area } : {}), where: ctx.cwd });
          return {
            content: [{ type: "text", text: saved.added ? "已记入本机避坑候选池，收尾时提醒研究者可用 /brain review 确认保留。" : "这条避坑记录已在候选池中。" }],
            details: { added: saved.added ? 1 : 0, id: saved.candidate.id },
          };
        }
        const quote = params.quote?.trim();
        if (!quote) throw new Error("remember needs quote: the researcher's words, unchanged");
        const said = userTexts(ctx);
        if (!said.includes(quote)) throw new Error("the quote is not in the researcher's messages; quote them word for word");
        const added = await captureCandidates(userBrainDir(), quote, ctx.cwd);
        const already = !added.length && (await readCandidates(userBrainDir())).some((c) => c.id === candidateId(quote));
        return { content: [{ type: "text", text: added.length ? "Noted as a preference candidate; the researcher confirms it with /brain review." : already ? "Already noted." : "That does not read as a lasting preference; nothing recorded." }], details: { added: added.length } };
      } catch (error) {
        return { content: [{ type: "text", text: `记忆操作失败：${error instanceof Error ? error.message : String(error)}` }], details: { status: "failed" }, isError: true };
      }
    },
  });

  pi.registerTool({
    name: "psyclaw_learn",
    label: "学习规则",
    description: "Manage PsyClaw's learned persistent rules stored in brain/rules/ (loaded automatically in every basic and research conversation). action=save writes or updates a rule (id=snake_case slug e.g. zotero_paper_lookup or skill_compat_<name>, title, body=clear actionable multi-step Markdown, optional when, optional scope=global|project defaulting to global, optional said); call save/remove when the user invoked /learn, explicitly asked to save/update/delete a rule, OR when a concrete external Skill / MCP compatibility error was encountered and resolved (record the verified fix under id=skill_compat_<name> or mcp_compat_<server> so future sessions avoid the same error) — never silently save unrequested guesses. action=list lists active rules; action=read id=<slug> reads a rule in full; action=remove id=<slug> deletes a rule.",
    parameters: Type.Object({
      action: Type.Union([Type.Literal("save"), Type.Literal("list"), Type.Literal("read"), Type.Literal("remove")]),
      id: Type.Optional(Type.String({ description: "Rule slug (e.g. zotero_paper_lookup), without .md" })),
      title: Type.Optional(Type.String({ description: "save: short readable title for the rule" })),
      body: Type.Optional(Type.String({ description: "save: clear, actionable multi-step Markdown workflow or rule" })),
      when: Type.Optional(Type.String({ description: "save: short trigger description of when this rule applies" })),
      scope: Type.Optional(Type.Union([Type.Literal("global"), Type.Literal("project")])),
      applies_to: Type.Optional(Type.Array(Type.String())),
      said: Type.Optional(Type.String({ description: "save: original user instruction if provided" })),
    }),
    executionMode: "sequential",
    async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
      try {
        if (params.action === "list") {
          const rules = await listLearnedRules(ctx.cwd);
          const text = rules.length
            ? rules.map((r) => `- ${r.filename} (${r.scope}) — ${r.title}${r.when ? ` [${r.when}]` : ""} (${r.path})`).join("\n")
            : "No learned rules yet.";
          return { content: [{ type: "text", text }], details: { count: rules.length, ids: rules.map((r) => r.slug) } };
        }
        if (params.action === "read") {
          if (!params.id?.trim()) throw new Error("read requires id");
          const rule = await readLearnedRule(params.id, ctx.cwd);
          if (!rule) return { content: [{ type: "text", text: `No learned rule "${params.id}".` }], details: { status: "missing" }, isError: true };
          return {
            content: [{ type: "text", text: `# ${rule.title} (${rule.filename}, ${rule.scope})\n${rule.when ? `When: ${rule.when}\n` : ""}Path: ${rule.path}\n\n${rule.body}` }],
            details: { id: rule.id, slug: rule.slug, scope: rule.scope, path: rule.path },
          };
        }
        if (params.action === "remove") {
          if (!params.id?.trim()) throw new Error("remove requires id");
          const removed = await removeLearnedRule(params.id, { cwd: ctx.cwd, scope: params.scope ?? "any" });
          if (!removed) return { content: [{ type: "text", text: `No learned rule "${params.id}" found.` }], details: { status: "missing" }, isError: true };
          return {
            content: [{ type: "text", text: `Removed ${removed.scope} rule ${removed.filename} (${removed.path}).` }],
            details: { ...removed },
          };
        }
        if (!params.id?.trim() || !params.title?.trim() || !params.body?.trim()) {
          throw new Error("save requires id, title, and body");
        }
        const saved = await saveLearnedRule({
          id: params.id,
          title: params.title,
          body: params.body,
          ...(params.scope ? { scope: params.scope } : {}),
          ...(params.when ? { when: params.when } : {}),
          ...(params.applies_to ? { appliesTo: params.applies_to } : {}),
          ...(params.said ? { said: params.said } : {}),
        }, { cwd: ctx.cwd });
        return {
          content: [{
            type: "text",
            text: `${saved.action === "updated" ? "Updated" : "Saved"} ${saved.scope} rule ${saved.filename} (${saved.path}). It will be loaded automatically in every future conversation.`,
          }],
          details: { ...saved },
        };
      } catch (error) {
        return {
          content: [{ type: "text", text: `学习规则失败：${error instanceof Error ? error.message : String(error)}` }],
          details: { status: "failed" },
          isError: true,
        };
      }
    },
  });

  pi.registerTool({
    name: "psyclaw_intent",
    label: "研究意图",
    description: "The researcher's intent, kept in the project (.psyclaw/intent.jsonl). Research mode, before the plan: first ask the researcher openly (no options) what they want to find out, what outcome matters most and how they planned to analyse it. Then action=restate with items (field question|outcome|approach|hypothesis|data|scope, optional label such as RQ1, text, and quote = their words or the materials' words unchanged; leave quote out for what you infer) and flow (theory: hypotheses first, then data; data: explore first, then literature). Code returns one message: post it as your whole reply and wait. When they reply, action=confirm with quote = the reply unchanged; if they correct something substantial, restate again. action=status shows the record. psyclaw_plan action=submit waits until the intent is confirmed.",
    parameters: Type.Object({
      action: Type.Union([Type.Literal("restate"), Type.Literal("confirm"), Type.Literal("status")]),
      items: Type.Optional(Type.Array(Type.Object({
        field: Type.String({ description: INTENT_FIELDS.join(" | ") }),
        label: Type.Optional(Type.String({ description: "Research-question label, e.g. RQ1 or H2" })),
        text: Type.String({ description: "The point, in research language" }),
        quote: Type.Optional(Type.String({ description: "The researcher's or the materials' words, unchanged; leave out for your inference" })),
      }))),
      flow: Type.Optional(Type.Union([Type.Literal("theory"), Type.Literal("data")])),
      quote: Type.Optional(Type.String({ description: "confirm: the researcher's reply, unchanged" })),
      corrections: Type.Optional(Type.String({ description: "confirm: their corrections, in their words" })),
    }),
    executionMode: "sequential",
    async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
      try {
        if (params.action === "status") {
          const state = await readIntent(ctx.cwd);
          return { content: [{ type: "text", text: intentBrief(state) || "还没有复述过研究意图。" }], details: { version: state.current?.version ?? 0, confirmed: !!state.current?.confirmed } };
        }
        if (params.action === "confirm") {
          const { version } = await confirmIntent(ctx.cwd, params.quote ?? "", params.corrections);
          const procNote = forkcheckAvailable() && (await forkcheckEnabled()) ? procedurePointsNote() : undefined;
          return {
            content: [{
              type: "text",
              text: [
                `研究意图 v${version} 已由研究者确认。${params.corrections?.trim() ? "Take their corrections into the plan. " : ""}Now build the plan against it: psyclaw_plan action=submit.`,
                ...(procNote ? ["", procNote] : []),
              ].join("\n"),
            }],
            details: { version },
          };
        }
        const state = await readIntent(ctx.cwd);
        // Ask openly before restating: with only the brief on record, "how they planned to analyse it" would be a guess.
        if (ctx.hasUI && restoreSessionMode(ctx.sessionManager) === "research" && !state.current && state.said.length <= 1 && restateGateTries < 2) {
          restateGateTries += 1;
          return { content: [{ type: "text", text: "研究意图还没复述：研究者只发了任务说明。First ask them openly, with no options, in one message: what they most want to find out, the outcome that matters most, how they themselves planned to analyse it, and anything the brief leaves out. Restate after their answer." }], details: { status: "refused" }, isError: true };
        }
        const said = [state.said.map((x) => x.text).join("\n"), userTexts(ctx)].join("\n");
        const result = await restateIntent(ctx.cwd, { items: (params.items ?? []) as never, ...(params.flow ? { flow: params.flow } : {}), materials: materialsText(ctx.cwd), said });
        if (result.problems.length) {
          return { content: [{ type: "text", text: ["研究意图还没记下：", ...result.problems.map((p) => `- ${p}`), "Fix these and restate again."].join("\n") }], details: { status: "refused" }, isError: true };
        }
        return {
          content: [{ type: "text", text: [`研究意图 v${result.version} 已记下。Post the message below to the researcher as your whole reply, unchanged, then stop and wait.`, "", renderIntent(result.items, params.flow)].join("\n") }],
          details: { version: result.version },
        };
      } catch (error) {
        return { content: [{ type: "text", text: `研究意图记录失败：${error instanceof Error ? error.message : String(error)}` }], details: { status: "failed" }, isError: true };
      }
    },
  });

  pi.registerTool({
    name: "psyclaw_plan",
    label: "分析方案",
    description: "The analysis plan for this project (research mode). action=submit records the proposal (primary outcome, primary analysis, methods, missing data, multiplicity, exclusions) with every decision point in `decisions`; code numbers them D1…Dn and returns one message for the researcher, which you post as your whole reply, then stop. action=answers records the researcher's one reply to that message (all points in one call) and approves the plan when they approved and nothing is left open. action=status shows the plan, its open decisions and what is missing. Running project scripts (other than explore/eda/profile/check ones) waits until the plan is approved.",
    parameters: Type.Object({
      action: Type.Union([Type.Literal("submit"), Type.Literal("answers"), Type.Literal("status"), Type.Literal("compare")]),
      goal: Type.Optional(Type.String({ description: "Research goal; used when no plan exists yet" })),
      decisions: Type.Optional(Type.Array(Type.Object({
        rq: Type.Optional(Type.String({ description: "Research-question label (e.g. RQ2), or '全部' for study-wide decisions shared across sub-RQs (do NOT duplicate the same decision under each sub-RQ)" })),
        question: Type.String({ description: "Concise, natural Chinese academic phrasing as a methodologist would ask a collaborator (e.g. '结果变量如何编码？', '用什么效应量呈现性别差异？'); avoid stiff translationese or pseudo-academic jargon (such as '主要汇总量', '暂停并核实定义')" }),
        options: Type.Optional(Type.Array(Type.String({ description: "open points: 2-3 concise options highlighting the methodological difference; do NOT append '(推荐)' / '（推荐）' to option text (code adds it automatically); by analyst: the option followed plus 1-2 alternatives used in the field" }))),
        recommended: Type.Optional(Type.Number({ description: "1-based index of your recommended option (by analyst: the one followed)" })),
        by: Type.Optional(Type.Union([Type.Literal("open"), Type.Literal("brief"), Type.Literal("researcher"), Type.Literal("analyst")], { description: "open (default): the researcher decides; brief: the materials settle it (quote them); researcher: the researcher already said it (quote their words); analyst: a convention settles it (reason: the convention and its source; options: the one followed and its alternatives)" })),
        quote: Type.Optional(Type.String()),
        reason: Type.Optional(Type.String()),
        impact: Type.Optional(Type.Union([Type.Literal("key"), Type.Literal("intent"), Type.Literal("convention")], { description: "key: the choice changes the answer to a research question or the conclusion (at most 4 shown in full); intent: depends on what the researcher wants; convention: the field settles it" })),
        why: Type.Optional(Type.String({ description: "key points: one plain line on what changes in the conclusion depending on the choice" })),
      }), { description: "submit: every decision point of the plan, ordered coherently (variable coding → sample/missing data → model & covariates → contrast/effect size → inference & reporting). Put shared decisions once with rq='全部' instead of repeating them across sub-RQs; do not ask what the data already fix (no missing values, an outcome already coded 0/1), and do not split one choice into two points (sample and missing data that both only decide who is analysed)." })),
      answers: Type.Optional(Type.Array(Type.Object({
        d: Type.String({ description: "The point, e.g. D3" }),
        option: Type.Optional(Type.Number({ description: "1-based option number the researcher picked" })),
        text: Type.Optional(Type.String({ description: "The researcher's own approach, in their words" })),
      }), { description: "answers: one entry per point the researcher's reply names" })),
      rest: Type.Optional(Type.Union([Type.Literal("recommended"), Type.Literal("open")], { description: "answers: recommended when the reply accepts the recommendations for the points it does not name (e.g. 全部按推荐, 其余同意, approve as proposed); open otherwise" })),
      approved: Type.Optional(Type.Boolean({ description: "answers: true when the reply approves the plan" })),
      quote: Type.Optional(Type.String({ description: "answers: the researcher's reply, unchanged" })),
      additions: Type.Optional(Type.Array(Type.String(), { description: "answers: analyses the researcher says the plan missed; they are added to the plan" })),
      agentAdditions: Type.Optional(Type.Array(Type.Object({ analysis: Type.String(), reason: Type.String() }), { description: "submit: analyses you add beyond what the brief and the researcher asked for, each with the reason; shown to the researcher as 我打算补的分析" })),
      checks: Type.Optional(Type.Array(Type.Object({
        d: Type.String({ description: "The label of what the researcher asked for (D3, A1, I1 …)" }),
        status: Type.Union([Type.Literal("done"), Type.Literal("changed"), Type.Literal("not-done")]),
        where: Type.Optional(Type.String({ description: "done: the script(s) or table(s) that show it, comma-separated, relative paths" })),
        evidence: Type.Optional(Type.String({ description: "done: words copied verbatim from that file that show it was done as decided (the code line, the column, the row)" })),
        to: Type.Optional(Type.String({ description: "changed: what was done instead. If the researcher's own words asked for it, record it first with psyclaw_decide by=researcher (same id, their words as quote) and check it as done" })),
        note: Type.Optional(Type.String({ description: "changed / not-done: why" })),
      }), { description: "compare: one check per item the researcher asked for" })),
      primaryOutcome: Type.Optional(Type.String()),
      primaryAnalysis: Type.Optional(Type.String()),
      proposedMethods: Type.Optional(Type.Array(Type.String())),
      exploratoryAnalyses: Type.Optional(Type.Array(Type.String())),
      missingDataPlan: Type.Optional(Type.String()),
      multiplicityPlan: Type.Optional(Type.String()),
      exclusionCriteria: Type.Optional(Type.String()),
    }),
    executionMode: "sequential",
    async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
      try {
        let plan = await readActiveAnalysisPlan(ctx.cwd);
        if (params.action === "status") {
          if (!plan) return { content: [{ type: "text", text: "还没有分析方案。用 psyclaw_plan action=submit 提交。" }], details: { status: "none" } };
          const open = await openDecisions(ctx.cwd, plan.id);
          const findings = validateAnalysisPlan(plan).findings.map((f) => `- ${f.severity}: ${f.message}`);
          return { content: [{ type: "text", text: [formatAnalysisPlanStatus(plan, open.length), ...(findings.length ? ["缺口：", ...findings] : [])].join("\n") }], details: { planId: plan.id, status: plan.status } };
        }
        if (params.action === "compare") {
          // 做法对照 (practice.ts): what the researcher asked for against what was done, from the records.
          const intent = await readIntent(ctx.cwd).catch(() => undefined);
          const planDecisions = async () => (await readDecisions(ctx.cwd)).filter((d) => !plan || !d.planId || d.planId === plan.id);
          let decisions = await planDecisions();
          const checks = (params.checks ?? []) as PracticeCheck[];
          const rows = askedRows(decisions, intent);
          const problems = checkProblems(ctx.cwd, rows, checks);
          if (problems.length) {
            return { content: [{ type: "text", text: [
              "做法对照还没生成：", ...problems.map((p) => `- ${p}`), "",
              "Items the researcher asked for (use these labels):", ...rows.map((r) => `- ${r.label}: ${r.asked}`),
              "Give one check per item and call compare again.",
            ].join("\n") }], details: { status: "refused" }, isError: true };
          }
          for (const c of checks) {
            const row = rowFor(rows, c.d);
            if (c.status === "changed" && row?.decisionId) await recordDeviation(ctx.cwd, { id: row.decisionId, choice: c.to!, reason: c.note!, ...(plan ? { planId: plan.id } : {}) });
          }
          decisions = await planDecisions();
          const markdown = renderPractice(decisions, askedRows(decisions, intent), checks);
          mkdirSync(dirname(join(ctx.cwd, PRACTICE_PATH)), { recursive: true });
          writeFileSync(join(ctx.cwd, PRACTICE_PATH), markdown);
          // 决定核对 on: the analysis is done; check in the background which of the plan's choices change a conclusion.
          if (plan && !forkcheckStarted.has(plan.id) && forkcheckAvailable() && (await forkcheckEnabled())) {
            forkcheckStarted.add(plan.id);
            const scripts = [plan.scriptEntrypoint ?? "", ...checks.flatMap((c) => (c.where ?? "").split(",").map((x) => x.trim()))].filter(Boolean);
            if (!scripts.some((s) => /\.py$/i.test(s))) {
              const scriptsDir = join(ctx.cwd, "analysis", "scripts");
              if (existsSync(scriptsDir)) {
                const found = readdirSync(scriptsDir)
                  .filter((f) => /\.py$/i.test(f) && !/^psyclaw_|^00_explore|^00_check/i.test(f))
                  .sort()
                  .map((f) => `analysis/scripts/${f}`);
                scripts.push(...found);
              }
            }
            const planId = plan.id;
            void sessionEndpoint(ctx).then((session) => runForkcheck(pi, ctx.cwd, planId, scripts, ctx.hasUI ? (m, k) => ctx.ui.notify(m, k) : undefined, session));
          }
          const appendix = renderPracticeAppendix(decisions, askedRows(decisions, intent), checks);
          return { content: [{ type: "text", text: [
            `已写入 ${PRACTICE_PATH}（the full record, shown to the researcher below; tell them about every item under 分析中改动的做法）.`,
            "",
            markdown,
            "",
            "For the report: load report-checklist with psyclaw_skill (section=\"all\") first; it gives the structure (main text, then one appendix of process records) and the style.",
            `Section 1 of the report lists each research-question label with one full sentence: ${appendix.coverage.rqs.join("、") || "(none)"}; the main text and the appendix then use the labels.`,
            "附录A 分析决定 is:",
            `1. 分析决定一览: your own plain-language summary of the researcher's decisions, grouped by analysis step (sample and missing data, coding, model, contrasts, inference, sensitivity), one row or sentence per decision with the same choice merged across research questions; name every id in brackets: ${appendix.coverage.ids.join("、")}. Do not paste the 研究者确定的做法 table; say the full record is in ${PRACTICE_PATH}.`,
            "2. Then these parts, unchanged:",
            "",
            appendix.tables,
            "State each item under 分析中改动的做法 in the main text too, in one sentence with its reason.",
          ].join("\n") }], details: { path: PRACTICE_PATH, coverage: appendix.coverage } };
        }
        if (params.action === "answers") {
          if (!plan || !["awaiting-confirm", "ready", "reviewing"].includes(plan.status)) {
            return { content: [{ type: "text", text: `没有等研究者回复的方案（状态：${plan?.status ?? "无"}）。` }], details: { status: plan?.status ?? "none" }, isError: true };
          }
          const quote = params.quote?.trim();
          if (!quote) throw new Error("answers needs quote: the researcher's reply, unchanged");
          const open = (await openDecisions(ctx.cwd, plan.id)).filter((d) => isPlanPointId(d.id));
          const { settle, left, problems } = settleFromReply(open, params.answers ?? [], params.rest ?? "open");
          for (const step of settle) {
            await recordSettled(ctx.cwd, { id: step.id, by: "researcher", choice: step.choice, quote, via: "text", planId: plan.id });
          }
          const additions = (params.additions ?? []).map((a) => a.trim()).filter(Boolean);
          if (additions.length) {
            plan = await writeAnalysisPlan(ctx.cwd, advanceAnalysisPlan(plan, { type: "draft", exploratoryAnalyses: [...(plan.exploratoryAnalyses ?? []), ...additions] }));
            // The researcher's own additions are decisions they made: they go into 做法对照 as 你要的.
            const prior = (await readDecisions(ctx.cwd)).filter((d) => new RegExp(`^${plan!.id}:A\\d+$`).test(d.id)).length;
            for (const [k, a] of additions.entries()) {
              await recordSettled(ctx.cwd, { id: `${plan.id}:A${prior + k + 1}`, question: "研究者要补的分析", by: "researcher", choice: a, quote, via: "text", planId: plan.id });
            }
          }
          const stillOpen = await openDecisions(ctx.cwd, plan.id);
          const lines = [
            `记下 ${settle.length} 项（${settle.filter((x) => x.named).length} 项研究者点名，${settle.filter((x) => !x.named).length} 项按推荐）。`,
            ...(additions.length ? [`研究者要补的分析已加进方案：${additions.join("；")}。Run them and report them like the planned ones.`] : []),
            ...problems.map((p) => `- ${p}`),
          ];
          if (stillOpen.length) {
            lines.push(`还没定：${stillOpen.map((d) => `${pointLabel(d.id)}（${d.question}）`).join("；")}。The reply leaves these unclear: ask only these, one psyclaw_ask card each (same id), then wait.`);
            if (left.length === 0 && problems.length === 0) lines.push("（这些不是本条方案消息里的点。）");
            return { content: [{ type: "text", text: lines.join("\n") }], details: { planId: plan.id, open: stillOpen.map((d) => d.id) } };
          }
          if (params.approved) {
            const review = reviewNote(await planReview(ctx, plan.id, "start"));
            if (review.block) {
              lines.push(review.block);
              return { content: [{ type: "text", text: lines.join("\n") }], details: { planId: plan.id, status: plan.status, reviewCancelled: true } };
            }
            if (review.apply) lines.push(review.apply);
            const status = await approvePlanFromCard(ctx.cwd);
            if (status === "running") {
              lines.push(`方案 ${plan.id} 已批准，开始执行。Run the analysis as decided now; do not ask the researcher again before the deliverables are done.`);
              return { content: [{ type: "text", text: lines.join("\n") }], details: { planId: plan.id, status } };
            }
          }
          lines.push("全部定下了。Ask the researcher to approve the plan with a plain yes (可以 / 批准), then stop.");
          return { content: [{ type: "text", text: lines.join("\n") }], details: { planId: plan.id, status: plan.status } };
        }
        if (!plan || plan.status === "completed") {
          plan = createAnalysisPlan({ goal: params.goal?.trim() || params.primaryAnalysis?.trim() || "analysis" });
        }
        if (plan.status === "running") {
          return { content: [{ type: "text", text: `方案 ${plan.id} 已批准并在执行。要改方案，先把改动告诉研究者；改了的决定用 psyclaw_decide 记录（同一个 id）。` }], details: { planId: plan.id, status: plan.status }, isError: true };
        }
        // The plan is built on the researcher's confirmed intent (intent.ts). Interactive sessions only;
        // after two refusals it goes through, with the gap stated.
        if (ctx.hasUI && restoreSessionMode(ctx.sessionManager) === "research") {
          const intent = await readIntent(ctx.cwd).catch(() => undefined);
          if (!intent?.current?.confirmed) {
            intentGateTries += 1;
            if (intentGateTries <= 2) {
              return { content: [{ type: "text", text: [
                "方案还没提交：研究者还没确认研究意图。",
                intent?.current
                  ? `Restated intent v${intent.current.version} is waiting for the researcher's reply: wait for it, then psyclaw_intent action=confirm.`
                  : "First ask the researcher openly (no options) what they want to find out, the outcome that matters most and how they planned to analyse it; then psyclaw_intent action=restate, post the message and wait.",
              ].join("\n") }], details: { planId: plan.id, status: plan.status, intent: "unconfirmed" }, isError: true };
            }
          }
        }
        // Decision coverage: each research question needs its analysis choices settled before the plan
        // goes to the researcher (the 11-29 PI run asked 4 cards for 5 RQs and scored lowest).
        // Asked twice already: let it through, with the gap stated.
        // The decision model may promote a convention to the researcher (never the reverse).
        const submitted = (params.decisions ?? []) as PlanPoint[];
        const promote = new Set<number>();
        // All analyst decisions are judged in one side call, with the intent and the materials. On the first
        // submit the same call reads the whole plan and lists up to 5 consequential choices it leaves out; the
        // plan goes back once so the analyst records them (asked once: a resubmitted plan is not reviewed again).
        let missing: string[] = [];
        let overlap: Array<{ points: number[]; why: string }> = [];
        {
          const at = submitted.map((p, i) => ({ p, i })).filter(({ p }) => p.by === "analyst" && p.reason?.trim());
          const review = missingTries === 0 && submitted.length > 0
            ? submitted.map((p) => `${p.rq ? `${p.rq} ` : ""}${p.question} → ${p.options?.[(p.recommended ?? 1) - 1] ?? p.quote ?? (p.options?.length ? p.options.join(" / ") : "(open)")} (${p.by ?? "open"})`)
            : undefined;
          const result = await askResearcher(ctx, at.map(({ p }) => ({ question: p.question, choice: p.options?.[(p.recommended ?? 1) - 1] ?? "", reason: p.reason ?? "" })), review);
          at.forEach(({ i }, k) => { if (result.verdicts[k] === true) promote.add(i); });
          missing = result.missing;
          overlap = result.overlap;
        }
        const numbered = numberPoints(plan.id, submitted, promote);
        // Points that ask the same choice (12-07, task3: one coding, sample, model and covariate question per
        // sub-question). Judged by the same side call; the plan goes back once to merge them.
        if (overlap.length) {
          numbered.problems.push([
            "these points ask the researcher about the same choice; merge each group into one point (rq '全部' when it is shared by several research questions):",
            ...overlap.map((g) => `  · ${g.points.map((i) => `「${submitted[i]?.rq ? `${submitted[i]!.rq} ` : ""}${submitted[i]?.question ?? ""}」`).join(" / ")}${g.why ? `：${g.why}` : ""}`),
          ].join("\n"));
          if (!missing.length) missingTries += 1;
        }
        if (missing.length) {
          missingTries += 1;
          numbered.problems.push([
            "the script will need these choices, which no point states and the materials do not fix:",
            ...missing.map((m) => `  · ${m}`),
            "  Add each to `decisions` with its rq label: open with options and your recommendation, by brief with the quote, or by analyst with the reason. If a point already covers one, name it in that point's question.",
          ].join("\n"));
        }
        // Quotes are checked against their source. by brief: the materials or a message (briefs are often pasted);
        // by researcher: their messages or their answers on cards (which live in the decision record).
        {
          const messages = [(await readIntent(ctx.cwd).catch(() => undefined))?.said.map((x) => x.text).join("\n") ?? "", userTexts(ctx)].join("\n");
          const answers = (await readDecisions(ctx.cwd).catch(() => [])).filter((d) => d.status === "settled" && d.by === "researcher").map((d) => `${d.choice ?? ""}\n${d.quote ?? ""}`).join("\n");
          const briefText = `${materialsText(ctx.cwd)}\n${messages}`;
          const researcherText = `${messages}\n${answers}`;
          submitted.forEach((p, i) => {
            const quote = p.quote?.trim();
            if (!quote || (p.by !== "brief" && p.by !== "researcher")) return;
            if (p.by === "brief" && !quoted(quote, briefText)) {
              numbered.problems.push(`point ${i + 1} (${p.question}): the quote is not found word for word in the materials or the messages.${quoted(quote, answers) ? " It is the researcher's answer on a card: use by researcher." : " Quote them exactly, or make the point open."}`);
            }
            if (p.by === "researcher" && !quoted(quote, researcherText)) {
              numbered.problems.push(`point ${i + 1} (${p.question}): the quote is not found word for word in the researcher's messages or answers. Quote them exactly, or make the point open.`);
            }
          });
        }
        // 决定核对 on: the fixed procedure questions for the study's kinds of data (questionnaire, behavioural task)
        // become plan points (asked once; which kinds of data the study has is the analyst's call). The whole-plan
        // review above already ran on this submit, so the resubmitted plan is not reviewed again.
        if (procedureTries === 0 && submitted.length > 0 && forkcheckAvailable() && (await forkcheckEnabled())
          && !hasProcedurePoints(submitted.map((p) => String(p.question ?? "")))) {
          const note = procedurePointsNote();
          if (note) { procedureTries += 1; missingTries = Math.max(missingTries, 1); numbered.problems.push(note); }
        }
        if (numbered.problems.length) {
          return { content: [{ type: "text", text: ["方案还没提交：", ...numbered.problems.map((p) => `- ${p}`), "Fix these points and submit again."].join("\n") }], details: { planId: plan.id, status: plan.status }, isError: true };
        }
        const labels = researchQuestionLabels(`${materialsText(ctx.cwd)}\n${userTexts(ctx)}`);
        if (labels.length > 0) {
          const recorded = await readDecisions(ctx.cwd).catch(() => []);
          const text = (d: unknown) => JSON.stringify(d).toUpperCase().replace(/\s+/g, "");
          const all = [...recorded.filter((d) => !isPlanPointId(d.id)), ...numbered.points];
          const thin = labels.filter((label) => all.filter((d) => {
            const rq = (d as { rq?: string }).rq;
            return isSharedRq(rq) || text(d).includes(label) || /ALLRQ|EVERYRQ|所有研究问题|全部研究问题/.test(text(d));
          }).length < 3);
          planSubmitTries += 1;
          if (thin.length > 0 && planSubmitTries <= 2) {
            return { content: [{ type: "text", text: [
              `方案还没提交：这些研究问题的决定点少于 3 项：${thin.join("、")}。`,
              "For each of them, go through population (sample, exclusions, subgroups), outcome coding, contrast, summary measure, model, covariates and reference groups, missing data, and intervals / multiplicity.",
              "Put every one into `decisions` with its rq label (e.g. RQ2): open ones with options and your recommendation, brief-settled ones with by brief and the quote, conventions with by analyst and the reason. Then submit again.",
            ].join("\n") }], details: { planId: plan.id, status: plan.status, thin }, isError: true };
          }
        }
        plan = advanceAnalysisPlan(plan, {
          type: "draft",
          ...(params.primaryOutcome === undefined ? {} : { primaryOutcome: params.primaryOutcome }),
          ...(params.primaryAnalysis === undefined ? {} : { primaryAnalysis: params.primaryAnalysis }),
          ...(params.proposedMethods === undefined ? {} : { proposedMethods: params.proposedMethods }),
          ...(params.exploratoryAnalyses === undefined ? {} : { exploratoryAnalyses: params.exploratoryAnalyses }),
          ...(params.missingDataPlan === undefined ? {} : { missingDataPlan: params.missingDataPlan }),
          ...(params.multiplicityPlan === undefined ? {} : { multiplicityPlan: params.multiplicityPlan }),
          ...(params.exclusionCriteria === undefined ? {} : { exclusionCriteria: params.exclusionCriteria }),
        });
        plan = await writeAnalysisPlan(ctx.cwd, plan);
        if (numbered.points.length) {
          // A resubmission replaces the earlier numbering: points the researcher already settled keep their answer.
          const settledBefore = new Map((await readDecisions(ctx.cwd).catch(() => [])).filter((d) => d.status === "settled" && d.by === "researcher").map((d) => [d.id, d]));
          for (const p of numbered.points) {
            const options = p.options!.map((label, i) => ({ id: String(i + 1), label }));
            const question = `${p.rq ? `${p.rq} ` : ""}${p.question}`;
            if (settledBefore.get(p.id)?.question === question) continue;
            if (!p.open) {
              await recordSettled(ctx.cwd, { id: p.id, question, by: p.by as "brief" | "analyst" | "researcher", choice: p.options![p.recommended! - 1] ?? p.quote ?? p.reason!, ...(p.quote ? { quote: p.quote } : {}), ...(p.reason ? { reason: p.reason } : {}), ...(p.by === "researcher" ? { via: "text" as const } : {}), options, planId: plan.id, ...(p.rq ? { rq: p.rq } : {}) });
            } else {
              await recordAsked(ctx.cwd, { id: p.id, question, options, recommendation: p.options![p.recommended! - 1]!, planId: plan.id, context: "plan-message", ...(p.rq ? { rq: p.rq } : {}) });
            }
          }
          const kept = new Set(numbered.points.map((p) => p.id));
          for (const d of await openDecisions(ctx.cwd, plan.id)) {
            if (isPlanPointId(d.id) && !kept.has(d.id)) await recordSettled(ctx.cwd, { id: d.id, by: "analyst", choice: "（不再需要）", reason: "removed from the resubmitted plan", planId: plan.id });
          }
          const agentAdditions = (params.agentAdditions ?? []).map((a) => ({ analysis: a.analysis.trim(), reason: a.reason.trim() })).filter((a) => a.analysis && a.reason);
          for (const [k, a] of agentAdditions.entries()) {
            await recordSettled(ctx.cwd, { id: `${plan.id}:X${k + 1}`, question: "分析者补充的分析", by: "added", choice: a.analysis, reason: a.reason, planId: plan.id });
          }
          const message = renderPlanMessage(plan, numbered.points, agentAdditions);
          const paced = await paceOpenPoints(ctx, plan.id, numbered.points);
          if (paced) {
            const head = `方案 ${plan.id} 已提交。The researcher answered ${paced.answered} open point(s) in the question rounds; code recorded each in the decision record, so do not record them again or ask them again:`;
            const tail = paced.status === "running"
              ? ["方案已批准，状态改为 running：现在执行正式分析。In your reply, say in two or three lines what you will run; do not post the plan message.", ...(paced.review?.apply ? [paced.review.apply] : [])]
              : paced.review?.block
                ? [paced.review.block]
                : paced.started
                  ? ["The researcher chose to start, but the plan is not running yet: other decisions are still open. Call psyclaw_plan action=status and settle them before running."]
                : paced.open > 0
                  ? [`${paced.open} point(s) are still open (the researcher stopped the rounds). Post the message below to the researcher as your whole reply, say which points are already answered, then stop and wait.`, "", message]
                  : ["Every point is settled but the researcher did not start the analysis yet. Ask in one short message what they want to add or change, then wait. Do not run the analysis."];
            return {
              content: [{ type: "text", text: [head, ...paced.lines, "", ...tail].join("\n") }],
              details: { planId: plan.id, status: paced.status ?? plan.status, points: numbered.points.map((p) => p.id), paced: { answered: paced.answered, open: paced.open } },
            };
          }
          return {
            content: [{ type: "text", text: [
              `方案 ${plan.id} 已提交。Post the message below to the researcher as your whole reply, unchanged, then stop and wait. Do not ask cards before their reply.`,
              ...(numbered.promoted.length ? [`(${numbered.promoted.join(", ")} ${numbered.promoted.length === 1 ? "depends" : "depend"} on the researcher's intent, so ${numbered.promoted.length === 1 ? "it is" : "they are"} put to the researcher with your choice as the recommendation.)`] : []),
              "",
              message,
            ].join("\n") }],
            details: { planId: plan.id, status: plan.status, points: numbered.points.map((p) => p.id) },
          };
        }
        const open = await openDecisions(ctx.cwd, plan.id);
        const findings = validateAnalysisPlan(plan).findings.filter((f) => f.rule.startsWith("missing-")).map((f) => `- ${f.message}`);
        return {
          content: [{ type: "text", text: [
            `方案 ${plan.id} 已提交，等研究者批准。`,
            open.length ? `还有 ${open.length} 项决定待定：${open.map((d) => d.id).join("、")}。先用 psyclaw_ask 逐项问完。` : "没有待定的决定：请研究者看一下方案，回复「可以」即批准。",
            ...(findings.length ? ["还缺：", ...findings] : []),
          ].join("\n") }],
          details: { planId: plan.id, status: plan.status, open: open.map((d) => d.id) },
        };
      } catch (error) {
        return { content: [{ type: "text", text: `方案提交失败：${error instanceof Error ? error.message : String(error)}` }], details: { status: "failed" }, isError: true };
      }
    },
  });

  pi.registerTool({
    name: "psyclaw_decide",
    label: "记录决定",
    description: "Record a research decision in the project's one decision record (.psyclaw/decisions.jsonl; notes/decisions.md is written from it). Use it when the researcher answered in text instead of through psyclaw_ask (by=researcher, quote their words, reuse the id psyclaw_ask gave), when the materials settle a choice (by=brief, quote them), or when you settle it by a stated convention (by=analyst, give the reason). Answers given through psyclaw_ask are recorded by code; do not record them again. Call with action=list to see every decision and which are still open.",
    parameters: Type.Object({
      action: Type.Optional(Type.Union([Type.Literal("record"), Type.Literal("list"), Type.Literal("add"), Type.Literal("change")], { description: "record (default), list, add (an analysis you add beyond the request: question = the analysis, reason = why), or change (you change a decision the researcher or the brief settled: id, choice = what you do instead, reason = why; tell the researcher in your next message). If the researcher's own words asked for the new choice, do not use change: record with by=researcher, the same id and their words as quote, which replaces their earlier answer" })),
      id: Type.Optional(Type.String({ description: "The decision id (from psyclaw_ask, or an earlier record) to settle or change" })),
      question: Type.Optional(Type.String({ description: "What was decided; required for a new decision" })),
      by: Type.Optional(Type.Union([Type.Literal("researcher"), Type.Literal("brief"), Type.Literal("analyst")])),
      choice: Type.Optional(Type.String({ description: "The decision itself" })),
      quote: Type.Optional(Type.String({ description: "by=researcher: the researcher's words, unchanged; by=brief: the words in the materials" })),
      reason: Type.Optional(Type.String({ description: "by=analyst: the convention followed and its source" })),
      context: Type.Optional(Type.String()),
    }),
    executionMode: "sequential",
    async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
      try {
        if (params.action === "list") {
          const decisions = await readDecisions(ctx.cwd);
          return { content: [{ type: "text", text: formatDecisionsBrief(decisions) }], details: { decisions } };
        }
        const plan = await readActiveAnalysisPlan(ctx.cwd).catch(() => null);
        const planRef = plan && plan.status !== "completed" ? { planId: plan.id } : {};
        if (params.action === "add") {
          const analysis = (params.question ?? params.choice ?? "").trim();
          if (!analysis || !params.reason?.trim()) throw new Error("add needs question (the analysis you add) and reason (why)");
          const event = await recordSettled(ctx.cwd, { question: "分析者补充的分析", by: "added", choice: analysis, reason: params.reason, ...planRef });
          return { content: [{ type: "text", text: `已记录 ${event.id}（我补的）：${analysis}。It is listed under 我补的 in 做法对照.` }], details: { event } };
        }
        if (params.action === "change") {
          if (!params.id || !params.choice || !params.reason) throw new Error("change needs id, choice (what you do instead) and reason");
          const event = await recordDeviation(ctx.cwd, { id: params.id, choice: params.choice, reason: params.reason, ...planRef });
          return { content: [{ type: "text", text: `已记录改动 ${event.id}：${event.deviatesFrom?.choice} → ${event.choice}。Tell the researcher in your next message: what they decided, what you do instead and why; it stays under 我改的 until they settle it again.` }], details: { event } };
        }
        if (!params.by || !params.choice) throw new Error("record needs by and choice");
        if (isWorkflowMetaText(params.id, params.question)) {
          return {
            content: [{ type: "text", text: `流程性选择已确认（不计入分析方法决定记录，无需重跑做法对照）：${params.choice}` }],
            details: { skippedWorkflowMeta: true, id: params.id, choice: params.choice },
          };
        }
        const event = await recordSettled(ctx.cwd, {
          ...(params.id === undefined ? {} : { id: params.id }),
          ...(params.question === undefined ? {} : { question: params.question }),
          by: params.by,
          choice: params.choice,
          ...(params.quote === undefined ? {} : { quote: params.quote }),
          ...(params.reason === undefined ? {} : { reason: params.reason }),
          via: params.by === "researcher" ? "text" : undefined,
          ...planRef,
          ...(params.context === undefined ? {} : { context: params.context }),
        });
        const open = await openDecisions(ctx.cwd);
        // Only ever escalates: a decision the analyst settled that the model judges intent-dependent
        // gets a note to ask the researcher. It never cancels a question.
        let escalate = "";
        if (params.by === "analyst") {
          if ((await askResearcher(ctx, [{ question: event.question, choice: event.choice ?? "", reason: params.reason ?? "" }])).verdicts[0] === true) {
            escalate = `\n[psyclaw] 这一项看起来取决于研究者的意图，不是惯例：请用 psyclaw_ask 问研究者（id ${event.id}），给出你的推荐。`;
          }
        }
        return {
          content: [{ type: "text", text: `已记录 ${event.id}：${event.question} → ${event.choice}${open.length ? `\n还有 ${open.length} 项待定：${open.map((d) => d.id).join("、")}` : ""}${escalate}` }],
          details: { event, open: open.map((d) => d.id) },
        };
      } catch (error) {
        return { content: [{ type: "text", text: `决定记录失败：${error instanceof Error ? error.message : String(error)}` }], details: { status: "failed" }, isError: true };
      }
    },
  });

  pi.registerTool({
    name: "psyclaw_ask",
    label: "询问研究者",
    description: "Put one question to the researcher as a choice (or a checklist) in the terminal and the Panel. Code records the question and the answer in the project's decision record, so do not record it again. If the researcher does not answer here (no terminal, cancelled, timed out), the question stays open: ask in text and record their answer with psyclaw_decide using the returned id. Give a recommendation when you have one. Do not use free text like 'reply with an option number' instead of this tool.",
    parameters: Type.Object({
      id: Type.Optional(Type.String({ description: "Stable id for this decision; reuse it to ask about the same decision again" })),
      recommendation: Type.Optional(Type.String({ description: "The option you recommend and why, in one line" })),
      title: Type.String({ minLength: 1, description: "弹窗标题，例如「选择下一步」或「分析前核对」" }),
      prompt: Type.Optional(Type.String({ description: "可选说明文字" })),
      mode: Type.Union([Type.Literal("choice"), Type.Literal("checklist")], {
        description: "choice=单选弹窗；checklist=可多选勾选（可同步到核对清单）",
      }),
      options: Type.Array(Type.Object({
        id: Type.String({ minLength: 1 }),
        label: Type.String({ minLength: 1 }),
        description: Type.Optional(Type.String()),
        checked: Type.Optional(Type.Boolean()),
      }), { minItems: 1 }),
      allowMultiple: Type.Optional(Type.Boolean()),
      minSelections: Type.Optional(Type.Number()),
      syncVerify: Type.Optional(Type.Boolean({ description: "checklist 模式下是否写入 .psyclaw/verify-checklist.json（默认 true）" })),
      timeoutMs: Type.Optional(Type.Number()),
    }),
    executionMode: "sequential",
    async execute(_toolCallId, params, signal, _onUpdate, ctx) {
      try {
        // Research mode (11-29): analysis decisions go into the one plan message, not cards. While the restated
        // intent waits for the researcher, or after it is confirmed and before the plan is submitted, a choice
        // card is refused (three times at most); checklists and cards after the plan's reply stay allowed.
        if (ctx.hasUI && params.mode === "choice" && restoreSessionMode(ctx.sessionManager) === "research" && existsSync(join(ctx.cwd, ".psyclaw")) && askGateTries < 3) {
          const intent = await readIntent(ctx.cwd).catch(() => undefined);
          const pending = await readActiveAnalysisPlan(ctx.cwd).catch(() => null);
          const beforePlan = !pending || pending.status === "clarifying" || pending.status === "drafting" || pending.status === "completed";
          // One way to answer at a time (user, 11-30): before the intent is on record the first questions go in
          // one open chat message; a card first and then a text question made the researcher do both.
          const reason = !intent?.current
            ? "Before the researcher's intent is restated, ask in one chat message (no card): numbered candidate questions if they have none, and openly what they want to find out and how they would analyse it. Then stop and wait."
            : intent.current && !intent.current.confirmed
            ? "The restated intent is waiting for the researcher's reply. Wait for it; if something is unclear, ask in your text reply, not on a card."
            : intent?.current?.confirmed && beforePlan
              ? "The intent is confirmed and the plan is not submitted yet: put this decision into the plan (psyclaw_plan action=submit, in decisions, with options and your recommendation). Cards are only for what the researcher's reply to the plan leaves unclear."
              : "";
          if (reason) {
            askGateTries += 1;
            return { content: [{ type: "text", text: `没有发卡片。${reason}` }], details: { status: "refused" }, isError: true };
          }
        }
        // An approval card is one decision: approve, or revise one element. Never a checklist.
        const approveOption = params.options.find((option) => /^approve$/i.test(option.id) || /^(批准|approve)\b/i.test(option.label));
        // A single choice always ends with "write my own": the researcher's plan may not be among the options.
        const mode = approveOption ? "choice" : params.mode;
        const OWN = "__own";
        const withOwn = mode === "choice" && !params.options.some((option) => option.id === OWN);
        const wakePrompt = buildWakePrompt({
          title: params.title,
          mode,
          options: [
            ...params.options.map((option) => ({
              id: option.id,
              label: option.label,
              ...(option.description === undefined ? {} : { description: option.description }),
              ...(option.checked === undefined ? {} : { checked: option.checked }),
            })),
            ...(withOwn ? [{ id: OWN, label: "别的做法（我来写）" }] : []),
          ],
          // Show the recommendation in the box itself (the record keeps it as a separate field).
          ...(params.prompt === undefined && params.recommendation === undefined ? {} : {
            prompt: [params.prompt, params.recommendation ? `推荐：${params.recommendation}` : undefined].filter(Boolean).join("\n"),
          }),
          ...(params.allowMultiple === undefined ? {} : { allowMultiple: params.allowMultiple }),
          ...(params.minSelections === undefined ? {} : { minSelections: params.minSelections }),
          ...(params.syncVerify === undefined ? {} : { syncVerify: params.syncVerify }),
          ...(params.timeoutMs === undefined ? {} : { timeoutMs: params.timeoutMs }),
        });
        if (wakePrompt.mode === "checklist") {
          await createWakeVerifyChecklist(ctx.cwd, wakePrompt);
        }
        const activePlan = await readActiveAnalysisPlan(ctx.cwd).catch(() => null);
        const planId = activePlan && activePlan.status !== "completed" ? activePlan.id : undefined;
        const askQuestion = [wakePrompt.title, params.prompt].filter(Boolean).join("：") || wakePrompt.title;
        const isMetaWorkflow = isWorkflowMetaText(params.id, askQuestion);
        const isHumanVerifyCard = /人工核实|人审|核验分析报告|核实结果|核验结果/u.test(askQuestion);
        const asked = isMetaWorkflow
          ? { id: params.id ?? wakePrompt.id }
          : await recordAsked(ctx.cwd, {
              ...(params.id === undefined ? {} : { id: params.id }),
              question: askQuestion,
              options: wakePrompt.options.map((option) => ({
                id: option.id,
                label: option.label,
                ...(option.description === undefined ? {} : { description: option.description }),
              })),
              ...(params.recommendation === undefined ? {} : { recommendation: params.recommendation }),
              ...(planId ? { planId } : {}),
            });
        const stillOpen = isMetaWorkflow
          ? "研究者没有在这里作答。请用简短文字询问，不要重复弹选择框。"
          : `决定 ${asked.id} 仍待定：研究者没有在这里作答。请用文字问研究者，然后用 psyclaw_decide（id=${asked.id}，by=researcher，quote=研究者原话）记录。`;
        const timeoutMs = Math.max(5_000, new Date(wakePrompt.expiresAt).getTime() - Date.now());
        const panelClients = panelHub.subscriberCount();
        if (ctx.hasUI) {
          ctx.ui.notify(
            panelClients > 0
              ? `问题已推送到 Panel（${wakePrompt.title}）；终端里也可以作答`
              : `请作答：${wakePrompt.title}`,
            "info",
          );
        }

        const panelPromise = waitForPanelWakeAnswer(wakePrompt, timeoutMs).then((answer) => ({ ...answer, raced: "panel" as const }));
        let dismissCli: (() => void) | undefined;

        const cliPromise = (async (): Promise<WakeOptionsAnswer & { raced: "cli" }> => {
          if (!ctx.hasUI || typeof ctx.ui.custom !== "function") {
            if (panelClients === 0) {
              return { promptId: wakePrompt.id, selectedIds: [], source: "cancel", raced: "cli" };
            }
            await new Promise<void>((resolve) => {
              if (signal?.aborted) resolve();
              else signal?.addEventListener("abort", () => resolve(), { once: true });
            });
            return { promptId: wakePrompt.id, selectedIds: [], source: "cancel", raced: "cli" };
          }
          const uiResult = await ctx.ui.custom((tui, theme, keybindings, done) => {
            dismissCli = () => done({ type: "cancel" });
            return new WakeOptionsComponent(
              wakePrompt.title,
              wakePrompt.prompt,
              wakePrompt.mode,
              wakePrompt.options,
              Boolean(wakePrompt.allowMultiple),
              wakePrompt.minSelections ?? 0,
              tui,
              theme,
              keybindings,
              done,
              // Start on the recommended option, so Enter takes the recommendation.
              recommendedOptionIndex(wakePrompt.options, params.recommendation),
            // In place of the input box (user, 11-30), not floating over the conversation.
            );
          });
          dismissCli = undefined;
          if (!uiResult || (uiResult as { type?: string }).type === "cancel") {
            return { promptId: wakePrompt.id, selectedIds: [], source: "cancel", raced: "cli" };
          }
          const selectedIds = (uiResult as { selectedIds?: string[] }).selectedIds ?? [];
          return { promptId: wakePrompt.id, selectedIds, source: "cli", raced: "cli" };
        })();

        const winner = await Promise.race([panelPromise, cliPromise]);
        // Sync both ends: if CLI answered first, dismiss the Panel card; if Panel answered first,
        // immediately close the CLI WakeOptionsComponent so the terminal does not stay stuck waiting for Enter.
        if (winner.raced === "cli") {
          panelHub.resolveWake({
            promptId: wakePrompt.id,
            selectedIds: winner.selectedIds,
            source: winner.source === "cancel" ? "cancel" : "cli",
          });
        } else {
          dismissCli?.();
          dismissCli = undefined;
        }

        if (signal?.aborted) {
          return {
            content: [{ type: "text", text: `${formatWakeResult({
              status: "cancelled",
              source: "cancel",
              selectedIds: [],
              selectedLabels: [],
              panelClients,
            })}\n${stillOpen}` }],
            details: { status: "cancelled" },
            isError: true,
          };
        }

        let status: WakeOptionsResult["status"] = "answered";
        if (winner.source === "timeout") status = "timeout";
        else if (winner.source === "cancel") status = "cancelled";

        const verifySynced = status === "answered"
          ? await applyWakeVerifySync(ctx.cwd, wakePrompt, winner.selectedIds)
          : false;

        const result: WakeOptionsResult = {
          status,
          source: winner.source,
          selectedIds: winner.selectedIds,
          selectedLabels: labelsFor(wakePrompt, winner.selectedIds),
          panelClients,
          verifySynced,
          ...(winner.notes ? { notes: winner.notes } : {}),
        };

        if (result.status !== "answered") {
          return {
            content: [{ type: "text", text: `${formatWakeResult(result)}\n${stillOpen}` }],
            details: { ...result, ...(isMetaWorkflow ? {} : { decisionId: asked.id }) },
            isError: true,
          };
        }
        // "Write my own": ask for the researcher's words and record them as their answer.
        if (result.selectedIds.includes(OWN)) {
          const own = ctx.hasUI ? (await ctx.ui.input(`${wakePrompt.title}：写明你要的做法`, "", { timeout: 300_000 }))?.trim() : "";
          if (own) {
            if (!isMetaWorkflow) {
              await recordSettled(ctx.cwd, { id: asked.id, by: "researcher", choice: own, quote: own, via: "terminal", ...(planId ? { planId } : {}) });
            }
            return {
              content: [{ type: "text", text: `研究者没有选列出的选项，写的是：「${own}」${isMetaWorkflow ? "" : `\n已记入决定 ${asked.id}。`}照研究者的原话做；原话没说清的地方再问。` }],
              details: { ...result, ...(isMetaWorkflow ? {} : { decisionId: asked.id }), own },
            };
          }
          return {
            content: [{ type: "text", text: `研究者选了"别的做法"但没有写内容。决定 ${asked.id} 仍待定：用文字问研究者想怎么做，再用 psyclaw_decide（by=researcher）记录。` }],
            details: { ...result, decisionId: asked.id },
            isError: true,
          };
        }
        const choice = result.selectedLabels.join("; ") || (wakePrompt.mode === "checklist" ? "（一项都没勾）" : "");
        if (!isMetaWorkflow) {
          await recordSettled(ctx.cwd, {
            id: asked.id,
            by: "researcher",
            choice: [choice, result.notes].filter(Boolean).join(" — ") || "（未选择）",
            quote: [choice, result.notes].filter(Boolean).join(" — ") || "（未选择）",
            selectedIds: result.selectedIds,
            via: result.source === "panel" ? "panel" : "terminal",
            ...(planId ? { planId } : {}),
          });
        }
        let planNote = "";
        if (isHumanVerifyCard && activePlan?.status === "running" && (approveOption ? result.selectedIds.includes(approveOption.id) : /通过|确认|核实|approve/i.test(choice))) {
          await recordHumanVerification(ctx.cwd, "analysis-complete", choice).catch(() => undefined);
          const handed = await handOffAnalysis(ctx.cwd).catch(() => undefined);
          const pendingBrain = (await readCandidates(userBrainDir()).catch(() => [])).filter((c) => c.state === "new").length;
          const brainHint = pendingBrain > 0 ? `并附上一句提醒：有 ${pendingBrain} 条新学到的偏好/避坑记录，输入 /brain review 查看确认。` : "";
          planNote = handed
            ? `\n已记录人审确认并将方案状态更新为 completed，分析已交接到 ${handed}。直接简短告知研究者本阶段已核实交付、列出核心产物路径，顺带询问是否需要导出 Word 报告（outputs/report.docx），以及是否顺手生成组会/答辩 PPTX（内置 4 套学术样式）或 HTML 透明复现包（输入 /pack 或直接说即可），${brainHint}不必再追问其他流程问题。`
            : "\n已记录人审确认。";
        } else if (approveOption && result.selectedIds.includes(approveOption.id) && activePlan?.status !== "running") {
          const review = reviewNote(planId ? await planReview(ctx, planId, "start") : undefined);
          const status = review.block ? undefined : await approvePlanFromCard(ctx.cwd);
          if (review.block) planNote = "\n" + review.block;
          if (status === "running") planNote = "\n方案已批准，状态改为 running：现在执行正式分析。" + (review.apply ? "\n" + review.apply : "");
          else if (status === undefined && planId) planNote = "\n还有待定的决定，方案暂未改为 running：先逐项定完。";
        }
        return {
          content: [{ type: "text", text: `${formatWakeResult(result)}${isMetaWorkflow ? "" : `\n已记入决定 ${asked.id}。`}${planNote}` }],
          details: { ...result, ...(isMetaWorkflow ? {} : { decisionId: asked.id }) },
        };
      } catch (error) {
        return {
          content: [{ type: "text", text: `询问失败：${error instanceof Error ? error.message : String(error)}` }],
          details: { status: "failed" },
          isError: true,
        };
      }
    },
  });

  // Opening a file for the researcher (user, 11-30): the model said it had opened the report but only read it.
  pi.registerTool({
    name: "psyclaw_open",
    label: "Open a file for the researcher",
    description: "Open a project file (report, figure, table, document) in the researcher's default app, e.g. when they ask to open or see the report. Reading a file does not open it for them; only say it is open after this tool succeeds.",
    parameters: Type.Object({ path: Type.String({ minLength: 1, description: "Path inside the project folder" }) }),
    async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
      const target = resolve(ctx.cwd, params.path.trim());
      const inside = relative(ctx.cwd, target);
      if (inside.startsWith("..") || isAbsolute(inside)) {
        return { content: [{ type: "text", text: `没有打开：${params.path} 不在项目文件夹里。` }], details: { status: "refused" }, isError: true };
      }
      if (!existsSync(target)) {
        return { content: [{ type: "text", text: `没有打开：找不到 ${inside}。` }], details: { status: "missing" }, isError: true };
      }
      const [command, args] = process.platform === "darwin" ? ["open", [target]]
        : process.platform === "win32" ? ["cmd", ["/c", "start", "", target]]
        : ["xdg-open", [target]];
      try {
        await new Promise<void>((done, fail) => {
          const child = spawn(command, args as string[], { stdio: "ignore", detached: true });
          child.once("error", fail);
          child.once("spawn", () => { child.unref(); done(); });
        });
        return { content: [{ type: "text", text: `已在默认程序里打开 ${inside}。` }], details: { status: "opened", path: inside } };
      } catch (error) {
        return { content: [{ type: "text", text: `没能打开 ${inside}：${error instanceof Error ? error.message : String(error)}。把路径告诉研究者。` }], details: { status: "failed" }, isError: true };
      }
    },
  });

  pi.registerTool({
    name: "psyclaw_cite",
    label: "Record a citation use",
    description: "Record one in-text citation while writing a manuscript: the DOI reference (verified against the archive) plus the reason it was cited and the sentence context. Call this every time a citation is added to the paper so the reference archive stays traceable — which citation appears where, why it was chosen, and whether its metadata was verified (docs/文档规范.md §8).",
    parameters: Type.Object({
      doi: Type.String({ description: "DOI of the cited reference" }),
      reason: Type.String({ description: "One-line reason this source is cited at this position (e.g. 支持：社会支持缓冲压力假说)" }),
      context: Type.String({ description: "The sentence/context in the manuscript where the citation appears" }),
      section: Type.Optional(Type.String({ description: "Manuscript section, e.g. 1 引言" })),
      downloadOa: Type.Optional(Type.Boolean({ description: "Set true only after the researcher explicitly approved downloading the open-access PDF" })),
    }),
    executionMode: "sequential",
    async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
      try {
        if (!(await readActiveProject(ctx.cwd))) {
          return {
            content: [{ type: "text", text: "当前目录还没有研究工作区：研究者进入研究模式或提出分析、写作请求时会自动建立，之后才会启用引用归档与论文证据门禁。不要让研究者运行 /init。" }],
            details: { status: "general-mode" },
          };
        }
        const result = await recordCitationUse(ctx.cwd, {
          doi: params.doi,
          reason: params.reason,
          context: params.context,
          ...(params.section === undefined || !params.section.trim() ? {} : { section: params.section }),
          ...(params.downloadOa === true ? { downloadOa: true } : {}),
        });
        const ref = result.reference;
        const fulltextNext = result.record.verified && result.fulltext?.status === "downloaded"
          ? `引用已双源核验，开放全文已保存到 ${result.fulltext.localPath}。`
          : result.fulltext?.status === "approval-required"
            ? `引用已双源核验，发现开放全文候选。请先征得用户同意，再以 downloadOa=true 重新调用本工具下载到 ${result.fulltext.localPath}（候选：${result.fulltext.sourceUrl ?? "OA URL"}）。`
            : result.fulltext?.status === "manual-download-required"
              ? `该引用的题录已登记，但未找到开放 PDF。请通过 ${result.fulltext.doiUrl} 使用你的合法访问权限下载，并保存到 ${result.fulltext.localPath}；完成前不得将依赖全文的主张写入正文。`
              : result.fulltext?.status === "download-failed"
                ? `开放全文下载失败：${result.fulltext.reason ?? "未知原因"}。请通过 ${result.fulltext.doiUrl} 自行合法获取并保存到 ${result.fulltext.localPath}。`
                : "该 DOI 或全文未能完成核验；请在最终交付前补核验或替换来源。";
        return {
          content: [{ type: "text", text: JSON.stringify({
            schemaVersion: "psyclaw/citation-use/v1",
            citationId: result.record.citationId,
            doi: result.record.doi,
            verified: result.record.verified,
            reason: result.record.reason,
            referenceTitle: ref?.title ?? null,
            archived: ref !== null,
            fulltext: result.fulltext,
            next: fulltextNext,
          }, null, 2) }],
          details: { citationId: result.record.citationId, doi: result.record.doi, verified: result.record.verified },
        };
      } catch (error) {
        return {
          content: [{ type: "text", text: `记录引用失败：${error instanceof Error ? error.message : String(error)}` }],
          details: { status: "failed" },
        };
      }
    },
  });
  }

  pi.registerCommand("model", {
    description: "选择模型；最后一项可添加或配置模型服务（含自定义 OpenAI 兼容接口）",
    handler: async (args, ctx) => {
      try {
        const requested = args.trim();
        if (requested && !requested.includes("/")) return await providerFlow(requested, ctx);
        if (requested) return await switchModel(requested, ctx);
        if (!ctx.hasUI || typeof ctx.ui.custom !== "function") {
          ctx.ui.notify(modelSummary(ctx), "info");
          return;
        }
        const ADD = "__add_provider";
        const add = { id: ADD, label: "添加或配置模型服务…", description: "DeepSeek、OpenAI、自定义 OpenAI 兼容接口等（需要 API Key）", current: false };
        // Only models that can run now (a key is configured); new services come in through the last entry.
        let usable = typeof ctx.modelRegistry.getAvailable === "function" ? ctx.modelRegistry.getAvailable() : ctx.modelRegistry.getAll();
        const services = [...new Set(usable.map((model) => model.provider))];
        // Many models: pick the service first, then its model.
        if (usable.length > 15 && services.length > 1) {
          const service = await pickProviderItem(ctx, "选择模型服务", [
            ...services.map((id) => ({
              id,
              label: ctx.modelRegistry.getProviderDisplayName(id),
              description: `${usable.filter((model) => model.provider === id).length} 个模型`,
              current: ctx.model?.provider === id,
            })),
            add,
          ]);
          if (!service) return;
          if (service === ADD) return await providerFlow("", ctx);
          usable = usable.filter((model) => model.provider === service);
        }
        const choice = await pickProviderItem(ctx, "选择模型", [
          ...usable.map((model) => ({
            id: `${model.provider}/${model.id}`,
            label: "name" in model && typeof model.name === "string" && model.name ? model.name : model.id,
            description: `${ctx.modelRegistry.getProviderDisplayName(model.provider)} · ${model.id}`,
            current: ctx.model?.provider === model.provider && ctx.model.id === model.id,
          })),
          add,
        ]);
        if (!choice) return;
        if (choice === ADD) return await providerFlow("", ctx);
        await switchModel(choice, ctx);
      } catch (error) {
        await notifyError(ctx, error);
      }
    },
  });
  const switchModel = async (refText: string, ctx: ExtensionCommandContext): Promise<void> => {
    const ref = parseModelRef(refText);
    const model = ctx.modelRegistry.find(ref.provider, ref.id);
    if (!model) throw new Error(`Model not found: ${ref.provider}/${ref.id}`);
    const changed = await pi.setModel(model);
    if (!changed) throw new Error("这个模型还没有可用的凭据：在 /model 里选「添加或配置模型服务」填写 API Key");
    ctx.ui.notify(`已切换到 ${ref.provider}/${ref.id}`, "info");
  };

  // Read-only multi-agent research is a user-facing capability.  Keep the
  // destructive/developer commands gated, but do not hide the bounded agent
  // runner behind PSYCLAW_DEVELOPER_COMMANDS in published builds.
}
