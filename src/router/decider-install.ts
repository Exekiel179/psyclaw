/**
 * Installing and running the local decision model (12-02, user): from /settings, not by hand.
 *
 * The small model (StartLux-Decision 0.8B Instant, MLX 4-bit) answers PsyClaw's short judgments on this
 * machine; without it the session's model answers them in a side call, so PsyClaw works the same either way.
 * Install puts everything under ~/.psyclaw/decider/: a Python environment with the startlux-decide package
 * (from GitHub, tag v1.1.0; it is not on PyPI) and the model folder (from Hugging Face). The researcher
 * is told before the download starts (12-02: new versions install it by default, in the background, once per
 * version; removing it in /settings stops automatic installs); the weights are CC BY-NC 4.0 (non-commercial use only). One-step install is for Apple Silicon
 * Macs (MLX); other machines need a separately built llama.cpp server, so they are told so and keep using the
 * side call. PsyClaw starts the server when a session starts and stops it when the session ends.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile, rm, writeFile, appendFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

export const DECIDER_PORT = 8090;
export const DECIDER_MODEL = {
  repo: "startlux-models/StartLux-Decision-v1.1-0.8B-Instant-MLX-4bit",
  folder: "StartLux-Decision-v1.1-0.8B-Instant-MLX-4bit",
  sizeMB: 610,
};
export const DECIDER_PACKAGE = "startlux-decide[mlx] @ git+https://github.com/StartLuxLabs/StartLux-Decision.git@v1.1.0";
export const DECIDER_ENV_MB = 800;
export const DECIDER_LICENSE = "CC BY-NC 4.0（只能非商业使用）";

export const deciderDir = (home = homedir()) => join(home, ".psyclaw", "decider");
const markerPath = (dir: string) => join(dir, "decider.json");
const pythonIn = (dir: string) => join(dir, "venv", "bin", "python");
const serverIn = (dir: string) => join(dir, "venv", "bin", "startlux-decide");
const modelIn = (dir: string) => join(dir, "models", DECIDER_MODEL.folder);

export type DeciderState = "running" | "installed" | "missing" | "unsupported";

/** One-step install is for Apple Silicon Macs (MLX). */
export function deciderSupported(platform = process.platform, arch = process.arch): boolean {
  return platform === "darwin" && arch === "arm64";
}

export async function deciderRunning(port = DECIDER_PORT, timeoutMs = 1_500): Promise<boolean> {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(timeoutMs) });
    return response.ok;
  } catch {
    return false;
  }
}

export function deciderInstalled(dir = deciderDir()): boolean {
  return existsSync(markerPath(dir)) && existsSync(serverIn(dir)) && existsSync(modelIn(dir));
}

export async function deciderState(dir = deciderDir()): Promise<DeciderState> {
  if (await deciderRunning()) return "running";
  if (deciderInstalled(dir)) return "installed";
  return deciderSupported() ? "missing" : "unsupported";
}

/** What the researcher reads before agreeing to install. */
export function deciderConsentText(): string {
  return [
    "本机小模型（StartLux-Decision 0.8B）在你电脑上回答 PsyClaw 的简短判断，比如“这条回复是不是批准方案”。",
    "装了它：断网或模型服务额度用完时也能判断，不花模型费用，也更快。不装也完全能用，这些判断会交给你选的模型。",
    `需要下载：模型约 ${DECIDER_MODEL.sizeMB} MB（Hugging Face），运行环境约 ${DECIDER_ENV_MB} MB（GitHub 和 Python 包），都放在 ~/.psyclaw/decider/。`,
    `模型许可：${DECIDER_LICENSE}。`,
  ].join("\n");
}

function run(command: string, args: string[], log: string, env: NodeJS.ProcessEnv = process.env): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { env, stdio: ["ignore", "pipe", "pipe"] });
    const write = (chunk: Buffer) => { void appendFile(log, chunk).catch(() => undefined); };
    child.stdout?.on("data", write);
    child.stderr?.on("data", write);
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`${command} ${args[0] ?? ""} 退出码 ${code}，详见 ${log}`))));
  });
}

function hasUv(): Promise<boolean> {
  return new Promise((resolve) => {
    const child = spawn("uv", ["--version"], { stdio: "ignore" });
    child.on("error", () => resolve(false));
    child.on("close", (code) => resolve(code === 0));
  });
}

/**
 * Installs the environment, the package and the model under ~/.psyclaw/decider/. `step` is told what is
 * happening (for the researcher). Throws with the log path on failure; a partial install is left for a retry.
 */
/** Thrown when another PsyClaw process is installing right now. */
export const DECIDER_INSTALL_BUSY = "本机小模型正在安装中（后台或另一个 PsyClaw 窗口），装好后会自动启用，不用再点。";

function alive(pid: number): boolean {
  try { process.kill(pid, 0); return true; } catch (error) { return (error as NodeJS.ErrnoException).code === "EPERM"; }
}

/** One install at a time across PsyClaw processes: install.lock holds the installing process id. */
async function takeInstallLock(dir: string): Promise<() => Promise<void>> {
  const lock = join(dir, "install.lock");
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      await writeFile(lock, String(process.pid), { flag: "wx" });
      return () => rm(lock, { force: true });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      const pid = Number((await readFile(lock, "utf8").catch(() => "")).trim());
      if (Number.isInteger(pid) && pid > 0 && alive(pid)) throw new Error(DECIDER_INSTALL_BUSY);
      await rm(lock, { force: true }); // left by an install that died
    }
  }
  throw new Error(DECIDER_INSTALL_BUSY);
}

export async function installDecider(step: (text: string) => void, dir = deciderDir()): Promise<void> {
  if (!deciderSupported()) throw new Error("这台电脑暂不支持一键安装（需要 Apple 芯片的 Mac）。PsyClaw 会继续用你选的模型做这些判断。");
  await mkdir(join(dir, "models"), { recursive: true });
  const release = await takeInstallLock(dir);
  try {
    const log = join(dir, "install.log");
    await writeFile(log, `install ${new Date().toISOString()}\n`);
    const uv = await hasUv();
    step("1/3 建立 Python 环境…");
    // No other install runs now, so a venv here was left by one that did not finish; `uv venv` refuses an existing
    // folder ("already exists"), so start it afresh.
    // The model files (models/) are kept, so a retry does not download them again.
    await rm(join(dir, "venv"), { recursive: true, force: true });
    if (uv) await run("uv", ["venv", "--python", "3.12", join(dir, "venv")], log);
    else await run("python3", ["-m", "venv", join(dir, "venv")], log);
    step("2/3 安装 startlux-decide（从 GitHub，几分钟）…");
    if (uv) await run("uv", ["pip", "install", "--python", pythonIn(dir), DECIDER_PACKAGE, "huggingface_hub"], log);
    else await run(pythonIn(dir), ["-m", "pip", "install", DECIDER_PACKAGE, "huggingface_hub"], log);
    step(`3/3 下载模型（约 ${DECIDER_MODEL.sizeMB} MB，从 Hugging Face）…`);
    await run(pythonIn(dir), ["-c", `from huggingface_hub import snapshot_download; snapshot_download(${JSON.stringify(DECIDER_MODEL.repo)}, local_dir=${JSON.stringify(modelIn(dir))})`], log);
    await writeFile(markerPath(dir), `${JSON.stringify({ installedAt: new Date().toISOString(), model: DECIDER_MODEL.repo, package: DECIDER_PACKAGE }, null, 2)}\n`);
  } finally {
    await release();
  }
}

let started: ChildProcess | undefined;

/** Starts the installed server unless one already answers on the port. Returns false when there is nothing to start. */
export async function startDecider(dir = deciderDir()): Promise<boolean> {
  if (await deciderRunning()) return true;
  if (!deciderInstalled(dir) || started) return false;
  started = spawn(serverIn(dir), ["serve", "--model", modelIn(dir), "--backend", "mlx", "--port", String(DECIDER_PORT)], { stdio: "ignore" });
  started.on("exit", () => { started = undefined; });
  started.on("error", () => { started = undefined; });
  return true;
}

/** Stops the server PsyClaw started (a server started some other way is left alone). */
export function stopDecider(): void {
  started?.kill();
  started = undefined;
}

/** After the researcher removes it, PsyClaw does not install it again by itself (kept outside the decider folder). */
export const deciderOptOutPath = (home = homedir()) => join(home, ".psyclaw", "decider-optout");
/** One automatic attempt per PsyClaw version, so a failed download is not retried on every start. */
const autoAttemptPath = (home = homedir()) => join(home, ".psyclaw", "decider-auto.json");

export async function removeDecider(dir = deciderDir(), home = homedir()): Promise<void> {
  stopDecider();
  await rm(dir, { recursive: true, force: true });
  await mkdir(join(home, ".psyclaw"), { recursive: true });
  await writeFile(deciderOptOutPath(home), `removed ${new Date().toISOString()}\n`);
}

/** The researcher chose to install from /settings: automatic installs may happen again later. */
export async function clearDeciderOptOut(home = homedir()): Promise<void> {
  await rm(deciderOptOutPath(home), { force: true });
}

/**
 * Whether PsyClaw should install the model by itself now (12-02, user: new versions install it by default):
 * a supported Mac, not installed, nothing answering on the port, the researcher has not removed it before,
 * and no automatic attempt yet for this version.
 */
export async function shouldAutoInstallDecider(version: string, home = homedir()): Promise<boolean> {
  if (!deciderSupported() || existsSync(deciderOptOutPath(home))) return false;
  if (deciderInstalled(deciderDir(home)) || await deciderRunning()) return false;
  try {
    const last = JSON.parse(await readFile(autoAttemptPath(home), "utf8")) as { version?: string };
    if (last.version === version) return false;
  } catch { /* no attempt yet */ }
  return true;
}

export async function recordAutoInstallAttempt(version: string, ok: boolean, home = homedir()): Promise<void> {
  await mkdir(join(home, ".psyclaw"), { recursive: true });
  await writeFile(autoAttemptPath(home), `${JSON.stringify({ version, ok, at: new Date().toISOString() })}\n`);
}

export async function deciderInfo(dir = deciderDir()): Promise<{ installedAt?: string } | undefined> {
  try { return JSON.parse(await readFile(markerPath(dir), "utf8")) as { installedAt?: string }; } catch { return undefined; }
}
