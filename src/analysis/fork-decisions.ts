// 决定核对 (preview, 12-06): the integrated decision ledger from socsci-pilot (decisions/ + ama2/, Python),
// shipped in vendor/decisions-py. No command: it rides on research mode's analysis plan.
//   before the analysis: for each kind of data with a template (questionnaire; behavioural task, 12-07) the plan
//   carries that kind's fixed procedure questions as plan points (tag 〔固定流程:<template>.<key>〕), so they go
//   through the usual question rounds;
//   after the analysis (做法对照 written): the plan's own decision points become the ledger; the choices the analyst
//   settled are re-run with the alternatives the plan listed, the script and report are read once more for choices
//   the plan missed, and the decision table shows which change a conclusion. It runs in the background.
// Needs an analysis plan. On/off in /settings (决定核对). Code here only moves files; every judgement is a model
// call inside the Python tools.
import { spawn } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { packageRoot } from "../chat.js";
import { hostOf, readModelKeys, type DecisionEndpoint } from "../router/model-keys.js";
import { resolvePython } from "../platform/python.js";

export const FORKCHECK_DIR = ".psyclaw/forkcheck";
const SKIP = new Set([".psyclaw", ".git", ".venv", "venv", "node_modules", "__pycache__", ".pi"]);
const SETTINGS = join(homedir(), ".psyclaw", "forkcheck.json");
export const PROCEDURE_TAG = "〔固定流程";

/** <package>/vendor/decisions-py, from dist/src/analysis (build) or src/analysis (tests). */
function toolsDir(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  for (const root of [packageRoot(), resolve(here, "..", ".."), resolve(here, "..", "..", "..")]) {
    const dir = join(root, "vendor", "decisions-py");
    if (existsSync(join(dir, "decisions"))) return dir;
  }
  return join(packageRoot(), "vendor", "decisions-py");
}

export function forkcheckAvailable(): boolean {
  return existsSync(join(toolsDir(), "decisions", "from_psyclaw.py"));
}

/** On unless the researcher turned it off in /settings. PSYCLAW_FORKCHECK=on|off overrides the setting (tests). */
export async function forkcheckEnabled(): Promise<boolean> {
  const env = process.env.PSYCLAW_FORKCHECK?.trim().toLowerCase();
  if (env && ["off", "0", "false"].includes(env)) return false;
  if (env && ["on", "1", "true"].includes(env)) return true;
  try {
    return (JSON.parse(await readFile(SETTINGS, "utf8")) as { enabled?: unknown }).enabled !== false;
  } catch { return true; }
}

export async function setForkcheckEnabled(enabled: boolean): Promise<void> {
  await mkdir(join(homedir(), ".psyclaw"), { recursive: true });
  await writeFile(SETTINGS, `${JSON.stringify({ enabled }, null, 2)}\n`, "utf8");
}

interface TemplateItem { key: string; field: string; question: string; zh?: string; no_design: string; no_design_zh?: string }
interface Template { id: string; zh?: string; items: TemplateItem[] }

/** The fixed procedure templates shipped with the tools (questionnaire, behavioural_task). */
function procedureTemplates(): Template[] {
  const dir = join(toolsDir(), "decisions", "templates");
  try {
    return readdirSync(dir).filter((f) => f.endsWith(".json")).sort()
      .map((f) => JSON.parse(readFileSync(join(dir, f), "utf8")) as Template)
      .filter((t) => t.id && Array.isArray(t.items) && t.items.length > 0);
  } catch { return []; }
}

/**
 * Plan-submit note: the fixed procedure questions of every template, as plan points. Which kinds of data the
 * study has, and which questions cannot apply to them, is the analyst's call. Empty when unavailable.
 */
export function procedurePointsNote(): string {
  const templates = procedureTemplates();
  if (!templates.length) return "";
  return [
    "fixed procedure questions (决定核对): for each kind of data below that the study has, the plan must carry that kind's questions as points, each question starting with its tag, e.g. 〔固定流程:questionnaire.attention〕. For each: if the materials settle it, by brief with the quote; otherwise open with two options, \"没有设计：<default below>\" (recommended) and \"按研究设计（请写明）\". Leave out a question that cannot apply to these data (for example the response-time questions when no response time is analysed).",
    ...templates.flatMap((t) => [
      `${t.zh ?? t.id}:`,
      ...t.items.map((it) => `  · 〔固定流程:${t.id}.${it.key}〕 ${it.zh ?? it.question} — 没有设计：${it.no_design_zh ?? it.no_design}`),
    ]),
    "If the study has none of these kinds of data, submit again unchanged.",
  ].join("\n");
}

export function hasProcedurePoints(questions: string[]): boolean {
  return questions.some((q) => q.trim().startsWith(PROCEDURE_TAG));
}

async function listFiles(root: string, exts: string[], depth = 3, dir = root, acc: string[] = []): Promise<string[]> {
  if (depth < 0 || acc.length > 200) return acc;
  let entries: import("node:fs").Dirent[] = [];
  try { entries = await readdir(dir, { withFileTypes: true }); } catch { return acc; }
  for (const e of entries) {
    if (e.name.startsWith(".") || SKIP.has(e.name)) continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) await listFiles(root, exts, depth - 1, p, acc);
    else if (exts.some((x) => e.name.toLowerCase().endsWith(x))) acc.push(relative(root, p));
  }
  return acc;
}

/** Python for the tools and for re-running the project's scripts: the project's venv when there is one. */
async function projectPython(cwd: string): Promise<string | undefined> {
  for (const c of [join(cwd, ".venv", "bin", "python"), join(cwd, "venv", "bin", "python"), join(cwd, ".venv", "Scripts", "python.exe")]) {
    if (existsSync(c)) return c;
  }
  const py = await resolvePython();
  return py ? py.command : undefined;
}

const LOCAL_GATEWAY: DecisionEndpoint = { base: "http://127.0.0.1:3425/v1", key: "magpie-socsci", model: "group/flash-quota-order" };

export interface ResolvedEndpoint { endpoint: DecisionEndpoint; source: "env" | "settings" | "session" | "gateway" }

/**
 * The model 决定核对's calls go to (12-07, user: others have no local gateway). In order: env PSYCLAW_DECIDE_*,
 * the 决定核对 model in /settings, the session's own model when its API is OpenAI-compatible, the developer's
 * local gateway when it answers. Undefined: none, and the check does not run.
 */
export async function resolveDecisionEndpoint(session?: DecisionEndpoint, env = process.env): Promise<ResolvedEndpoint | undefined> {
  if (env.PSYCLAW_DECIDE_BASE && env.PSYCLAW_DECIDE_MODEL) {
    return { endpoint: { base: env.PSYCLAW_DECIDE_BASE, key: env.PSYCLAW_DECIDE_KEY ?? "", model: env.PSYCLAW_DECIDE_MODEL }, source: "env" };
  }
  const saved = readModelKeys().decision;
  if (saved) return { endpoint: saved, source: "settings" };
  if (session) return { endpoint: session, source: "session" };
  if (env.DECISIONS_REPLAY_DIR) return { endpoint: LOCAL_GATEWAY, source: "gateway" }; // offline replay: never called
  try {
    const r = await fetch(`${LOCAL_GATEWAY.base}/models`, { headers: { authorization: `Bearer ${LOCAL_GATEWAY.key}` }, signal: AbortSignal.timeout(1_500) });
    if (r.ok) return { endpoint: LOCAL_GATEWAY, source: "gateway" };
  } catch { /* no gateway on this machine */ }
  return undefined;
}

export function describeEndpoint(r: ResolvedEndpoint): string {
  const where = { env: "环境变量", settings: "设置里填的", session: "当前对话的模型", gateway: "本机网关" }[r.source];
  return `${r.endpoint.model}（${where}，${hostOf(r.endpoint.base)}）`;
}

function runTool(python: string, args: string[], cwd: string, endpoint: DecisionEndpoint): Promise<{ code: number; log: string }> {
  return new Promise((resolve) => {
    const env: NodeJS.ProcessEnv = { ...process.env, PYTHONPATH: toolsDir(), PYTHONDONTWRITEBYTECODE: "1", DECISIONS_PROMPT_DIR: join(cwd, FORKCHECK_DIR, "prompts") };
    env.FORK_JUDGE_BASE = endpoint.base;
    env.FORK_JUDGE_KEY = endpoint.key;
    env.FORK_JUDGE_MODEL = endpoint.model;
    const child = spawn(python, args, { cwd, env, windowsHide: true });
    let log = "";
    child.stdout.on("data", (b: Buffer) => { log += b.toString("utf8"); });
    child.stderr.on("data", (b: Buffer) => { log += b.toString("utf8"); });
    child.on("error", (e) => resolve({ code: 1, log: log + String(e) }));
    child.on("close", (code) => resolve({ code: code ?? 1, log }));
  });
}

type Notify = (message: string, kind?: "info" | "warning" | "error") => void;
let running = false;

/**
 * After the analysis: build the ledger from the plan and run the check. `scripts` are the analysis scripts
 * (relative to cwd), in the order they run. Never throws.
 */
export async function runForkcheck(pi: ExtensionAPI, cwd: string, planId: string, scripts: string[], notify?: Notify, session?: DecisionEndpoint): Promise<void> {
  if (running) return;
  const resolved = await resolveDecisionEndpoint(session);
  if (!resolved) {
    notify?.("决定核对没有可用的模型，这次没有核对：当前对话的模型不是 OpenAI 兼容接口。可以在 /settings → 决定核对用的模型 填一个（地址、API key、模型名）。", "warning");
    return;
  }
  const py = [...new Set(scripts)].filter((s) => s.endsWith(".py") && existsSync(join(cwd, s)));
  if (!py.length) { notify?.("决定核对：没有找到分析用的 Python 脚本，这次不核对（目前只支持 Python）。", "info"); return; }
  const python = await projectPython(cwd);
  if (!python) { notify?.("决定核对需要 Python 3（带 pandas、statsmodels），这次没有核对。", "warning"); return; }
  running = true;
  try {
    const out = join(cwd, FORKCHECK_DIR);
    await mkdir(out, { recursive: true });
    // not decisions.jsonl: that name is PsyClaw's own decision record in .psyclaw/
    const ledger = join(out, "ledger.jsonl");
    const l = await runTool(python, ["-m", "decisions.from_psyclaw", cwd, planId, ledger], cwd, resolved.endpoint);
    if (l.code !== 0) { notify?.(`决定核对没有跑通（方案转账本）：${l.log.slice(-400)}`, "warning"); return; }
    const records: string[] = [];
    for (const f of (await listFiles(cwd, [".md"], 3)).slice(0, 20)) {
      const abs = join(cwd, f);
      if ((await stat(abs)).size < 400_000) records.push(abs);
    }
    notify?.(`决定核对已在后台开始：重跑 ${py.join("、")} 的各个改法，看哪些选择会改变结论；模型 ${describeEndpoint(resolved)}。跑完会把决定表贴在对话里。`, "info");
    const args = ["-m", "ama2", "check", "--workspace", cwd, ...py.flatMap((s) => ["--script", s]), "--python", python,
      ...records.flatMap((r) => ["--record", r]), "--ledger", ledger, "--propose", "--judge-batch", "--jobs", "3", "--out", join(out, "fork_check")];
    const r = await runTool(python, args, cwd, resolved.endpoint);
    await writeFile(join(out, "check.log"), r.log, "utf8");
    if (r.code !== 0) { notify?.(`决定核对没有跑通（日志：${FORKCHECK_DIR}/check.log）：${r.log.slice(-400)}`, "warning"); return; }
    const table = join(out, "fork_check", "decisions_table.md");
    if (!existsSync(table)) { notify?.(`决定核对跑完了，但没有生成决定表（日志：${FORKCHECK_DIR}/check.log）。`, "warning"); return; }
    // triggerTurn false: shown when the agent is idle, or at the end of its current turn; it never steers a running
    // turn and never starts one (without it Pi delivers the message as a steer while the agent is streaming).
    pi.sendMessage({ customType: "psyclaw-decisions-table", content: `**决定核对**（${FORKCHECK_DIR}/fork_check/decisions_table.md）\n\n${await readFile(table, "utf8")}`, display: true }, { triggerTurn: false });
    notify?.(`决定核对完成：决定表在 ${FORKCHECK_DIR}/fork_check/decisions_table.md，完整报告在 ${FORKCHECK_DIR}/fork_check/fork_check.md。`, "info");
  } catch (error) {
    notify?.(`决定核对出错：${error instanceof Error ? error.message : String(error)}`, "warning");
  } finally {
    running = false;
  }
}
