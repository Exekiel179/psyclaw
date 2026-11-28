/**
 * Package installs pick their download route in code, not by the model remembering a skill.
 *
 * Before a `pip install` / `uv pip install` runs, the bundled probe (skills/core/package-install/
 * pkgnet.py) measures PyPI and a few well-known mirrors, through the proxy and directly. The
 * command is then run with the fastest index for that one command only (no global config is
 * written). When the install would still be slow, the researcher is asked first.
 */
import { execFile, spawn } from "node:child_process";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { bundledCoreSkillsDir } from "./method-rules.js";

export const PYPI_INDEX = "https://pypi.org/simple";
const PROXY_VARS = "HTTPS_PROXY HTTP_PROXY https_proxy http_proxy ALL_PROXY all_proxy";
const CACHE_MS = 30 * 60_000;
const PROBE_TIMEOUT_MS = 60_000;

export interface PipInstall {
  manager: "uv" | "pip";
  /** Interpreter that receives the packages, when the command names it. */
  python?: string;
  packages: string[];
}

export interface NetRoute {
  route: string;
  index: string;
  direct: boolean;
  kb_s: number | null;
  minutes: number | null;
}

export interface NetReport {
  total_mb: number;
  routes: NetRoute[];
  best: NetRoute | null;
  ask_researcher_first: boolean;
  files: Array<{ package: string; mb?: number; error?: string }>;
}

/** Index already chosen by the command or its environment: leave the command alone. */
const INDEX_GIVEN = /(?:^|\s)(?:-i|--index-url|--extra-index-url|--default-index|--index|-f|--find-links)(?:\s|=)|\b(?:PIP_INDEX_URL|UV_INDEX_URL|UV_DEFAULT_INDEX|UV_INDEX|PIP_EXTRA_INDEX_URL)=|--offline\b|--no-index\b/;
const VALUE_FLAGS = new Set([
  "--python", "-p", "-r", "--requirement", "-c", "--constraint", "--constraints", "-t", "--target", "--prefix", "--root",
  "-e", "--editable", "--overrides", "--override", "--src", "--cache-dir", "--python-version", "--python-platform",
  "--upgrade-package", "-P", "--reinstall-package", "--no-binary", "--only-binary", "--platform", "--extra",
]);

function tokens(segment: string): string[] {
  return (segment.match(/"[^"]*"|'[^']*'|\S+/g) ?? []).map((t) => t.replace(/^(["'])(.*)\1$/, "$2"));
}

function resolveVar(value: string, command: string): string | undefined {
  const name = /^\$\{?(\w+)\}?$/.exec(value)?.[1];
  if (!name) return value;
  const assigned = new RegExp(`(?:^|[\\s;&|])(?:export\\s+)?${name}=("[^"]*"|'[^']*'|[^\\s;&|]+)`).exec(command)?.[1];
  return assigned?.replace(/^(["'])(.*)\1$/, "$2");
}

/** The pip/uv install in a shell command, or undefined (also when an index is already given). */
export function parsePipInstall(command: string): PipInstall | undefined {
  if (INDEX_GIVEN.test(command)) return undefined;
  for (const segment of command.split(/&&|\|\||[;|\n]/)) {
    const t = tokens(segment.trim());
    let start = -1;
    let manager: PipInstall["manager"] = "pip";
    let python: string | undefined;
    for (let i = 0; i < t.length; i += 1) {
      if (t[i] === "uv" && t[i + 1] === "pip" && t[i + 2] === "install") { start = i + 3; manager = "uv"; break; }
      if (/^pip3?(?:\.\d+)?$/.test(t[i] ?? "") && t[i + 1] === "install") { start = i + 2; break; }
      if (t[i] === "-m" && t[i + 1] === "pip" && t[i + 2] === "install") { start = i + 3; python = t[i - 1]; break; }
    }
    if (start < 0) continue;
    const packages: string[] = [];
    for (let i = start; i < t.length; i += 1) {
      const tok = t[i]!;
      if (/^[<>&]|^\d?>/.test(tok)) break; // redirection
      if (tok === "--python" || tok === "-p") { python = t[i + 1]; i += 1; continue; }
      if (tok.startsWith("--python=")) { python = tok.slice("--python=".length); continue; }
      if (VALUE_FLAGS.has(tok)) { i += 1; continue; }
      if (tok.startsWith("-")) continue;
      if (/[/\\]|^\.|\.(?:whl|zip|tar\.gz)$|^git\+|:\/\//.test(tok)) continue;
      const name = /^[A-Za-z0-9][A-Za-z0-9._-]*/.exec(tok)?.[0];
      if (name) packages.push(name);
    }
    const resolved = python === undefined ? undefined : resolveVar(python, command);
    return resolved && !resolved.startsWith("$") ? { manager, python: resolved, packages } : { manager, packages };
  }
  return undefined;
}

/** The command run through `route`: the index for this one command, and no proxy when direct is faster. */
export function routeCommand(command: string, route: NetRoute): string {
  const prefix: string[] = [];
  if (route.direct) prefix.push(`unset ${PROXY_VARS}`);
  if (route.index !== PYPI_INDEX) prefix.push(`export PIP_INDEX_URL=${route.index} UV_INDEX_URL=${route.index}`);
  return prefix.length ? `${prefix.join("; ")}; ${command}` : command;
}

/** Shell timeout (seconds) for an install estimated at `minutes`: twice the estimate, 120–1800 s. */
export function installTimeoutSeconds(minutes: number | null | undefined): number | undefined {
  if (minutes === null || minutes === undefined) return undefined;
  return Math.min(1_800, Math.max(120, Math.ceil(minutes * 2 * 60)));
}

export function describeRoute(report: NetReport): string {
  const best = report.best;
  if (!best) return "所有下载线路都不通";
  const size = report.total_mb > 0 ? `，命名的包共 ${report.total_mb} MB，预计约 ${best.minutes ?? "?"} 分钟` : "";
  return `${best.route}，实测 ${best.kb_s} KB/s${size}`;
}

export type Probe = (install: PipInstall) => Promise<NetReport | undefined>;

function runProbe(python: string, script: string, install: PipInstall): Promise<NetReport | undefined> {
  const args = [script, "--json", ...(install.python ? ["--python", install.python] : []), ...install.packages];
  return new Promise((resolve) => {
    execFile(python, args, { timeout: PROBE_TIMEOUT_MS, maxBuffer: 1 << 20 }, (error, stdout) => {
      if (error) return resolve(undefined);
      try {
        resolve(JSON.parse(stdout) as NetReport);
      } catch {
        resolve(undefined);
      }
    });
  });
}

/** Runs the bundled probe with the target interpreter (else python3, else python). */
export const bundledProbe: Probe = async (install) => {
  let script: string;
  try {
    script = join(bundledCoreSkillsDir(), "package-install", "pkgnet.py");
  } catch {
    return undefined;
  }
  if (!existsSync(script)) return undefined;
  for (const python of [install.python, "python3", "python"].filter((p): p is string => Boolean(p))) {
    const report = await runProbe(python, script, install);
    if (report) return report;
  }
  return undefined;
};

/** One probe per interpreter + package set for 30 minutes, so repeated installs do not re-measure. */
export class PackageNet {
  private readonly cache = new Map<string, { at: number; report: NetReport | undefined }>();

  constructor(private readonly probe: Probe = bundledProbe, private readonly now: () => number = Date.now) {}

  async check(install: PipInstall): Promise<NetReport | undefined> {
    const key = `${install.python ?? ""}|${[...install.packages].sort().join(",")}`;
    const hit = this.cache.get(key);
    if (hit && this.now() - hit.at < CACHE_MS) return hit.report;
    const report = await this.probe(install);
    this.cache.set(key, { at: this.now(), report });
    return report;
  }
}

/** Installs expected to take at least this long run in the background while the agent keeps working. */
export function backgroundInstallMinutes(env: NodeJS.ProcessEnv = process.env): number {
  const value = Number(env.PSYCLAW_BG_INSTALL_MINUTES);
  return Number.isFinite(value) && value >= 0 && env.PSYCLAW_BG_INSTALL_MINUTES !== "" && env.PSYCLAW_BG_INSTALL_MINUTES !== undefined ? value : 1;
}

export interface BackgroundInstallResult {
  code: number | null;
  tail: string;
  seconds: number;
}

/**
 * Runs `command` in a detached-from-the-turn shell, writing output to `logPath`, and calls
 * `onExit` with the exit code and the last lines of the log. The agent's shell call returns at once.
 */
export function startBackgroundInstall(
  command: string,
  cwd: string,
  logPath: string,
  onExit: (result: BackgroundInstallResult) => void,
): void {
  const started = Date.now();
  mkdirSync(dirname(logPath), { recursive: true });
  const out = openSync(logPath, "a");
  const child = spawn("/bin/bash", ["-c", command], { cwd, stdio: ["ignore", out, out] });
  let done = false;
  const finish = (code: number | null) => {
    if (done) return;
    done = true;
    closeSync(out);
    let tail = "";
    try {
      tail = readFileSync(logPath, "utf8").trim().split("\n").slice(-6).join("\n");
    } catch { /* log unreadable: report without it */ }
    onExit({ code, tail, seconds: Math.round((Date.now() - started) / 1000) });
  };
  child.on("error", () => finish(null));
  child.on("exit", (code) => finish(code));
}

export function shellQuote(text: string): string {
  return `'${text.replace(/'/g, `'\\''`)}'`;
}

// --- R and conda ---------------------------------------------------------------------------

export const CRAN_MIRRORS = [
  { route: "cran", base: "https://cloud.r-project.org" },
  { route: "tuna", base: "https://mirrors.tuna.tsinghua.edu.cn/CRAN" },
  { route: "ustc", base: "https://mirrors.ustc.edu.cn/CRAN" },
  { route: "aliyun", base: "https://mirrors.aliyun.com/CRAN" },
] as const;
const CRAN_PROBE_PATH = "/src/base/R-4/R-4.4.0.tar.gz";

export const CONDA_MIRRORS: Record<string, { official: string; mirror: string }> = {
  "conda-forge": { official: "https://conda.anaconda.org/conda-forge", mirror: "https://mirrors.tuna.tsinghua.edu.cn/anaconda/cloud/conda-forge" },
  bioconda: { official: "https://conda.anaconda.org/bioconda", mirror: "https://mirrors.tuna.tsinghua.edu.cn/anaconda/cloud/bioconda" },
};
const CONDA_PROBE_PATH = "/noarch/repodata.json";

export interface UrlSpeed {
  route: string;
  base: string;
  direct: boolean;
  kb_s: number | null;
}

/** KB/s for the first ~1 MB of each URL, through the proxy and (when one is set) directly. */
export async function probeSpeeds(targets: readonly { route: string; base: string; url: string }[], env: NodeJS.ProcessEnv = process.env): Promise<UrlSpeed[]> {
  const proxy = ["HTTPS_PROXY", "https_proxy", "ALL_PROXY", "all_proxy"].some((k) => env[k]);
  const jobs = targets.flatMap((t) => (proxy ? [false, true] : [false]).map((direct) => ({ ...t, direct })));
  return Promise.all(jobs.map((job) => new Promise<UrlSpeed>((resolve) => {
    const args = ["-s", "-L", "-r", "0-999999", "-o", "/dev/null", "-w", "%{speed_download} %{size_download}", "--max-time", "10", ...(job.direct ? ["--noproxy", "*"] : []), job.url];
    execFile("curl", args, { timeout: 15_000 }, (_error, stdout) => {
      const [speed, size] = String(stdout ?? "").trim().split(/\s+/).map(Number);
      const ok = Number.isFinite(speed) && Number.isFinite(size) && (size ?? 0) >= 64 * 1024;
      resolve({ route: `${job.route}${job.direct ? " (direct)" : proxy ? " (proxy)" : ""}`, base: job.base, direct: job.direct, kb_s: ok ? Math.round((speed ?? 0) / 1024) : null });
    });
  })));
}

export function fastest(speeds: readonly UrlSpeed[]): UrlSpeed | undefined {
  return [...speeds].filter((s) => s.kb_s).sort((a, b) => (b.kb_s ?? 0) - (a.kb_s ?? 0))[0];
}

const R_INSTALL = /\b(?:Rscript|R)\b[^\n]*?(?:install\.packages|BiocManager::install|remotes::install_\w+|pak::pkg_install)\s*\(/;

/** An R install command that does not pick its own repository. */
export function isRInstall(command: string): boolean {
  return R_INSTALL.test(command) && !/\brepos\s*=/.test(command) && !/R_PROFILE_USER=/.test(command);
}

/** R profile that keeps the user's own ~/.Rprofile and then points CRAN at `base`. */
export function cranProfile(base: string): string {
  return [
    'if (file.exists("~/.Rprofile")) source("~/.Rprofile")',
    `local({ r <- getOption("repos"); r["CRAN"] <- "${base}"; options(repos = r) })`,
    "",
  ].join("\n");
}

/** The R command run with CRAN at `route` (this command only). */
export function routeRCommand(command: string, route: UrlSpeed, profilePath: string): string {
  const prefix = [route.direct ? `unset ${PROXY_VARS}` : "", `export R_PROFILE_USER=${profilePath}`].filter(Boolean);
  return `${prefix.join("; ")}; ${command}`;
}

const CONDA_INSTALL = /\b(?:conda|mamba|micromamba)\s+(?:install|create|env\s+create)\b/;

/** The channels a conda install names that have a mirror (conda-forge, bioconda). */
export function condaChannels(command: string): string[] {
  if (!CONDA_INSTALL.test(command) || /--override-channels/.test(command)) return [];
  const found = new Set<string>();
  for (const m of command.matchAll(/(?:-c|--channel)[=\s]+(\S+)/g)) if (m[1] && m[1] in CONDA_MIRRORS) found.add(m[1]);
  return [...found];
}

/** The conda command with each named mirrored channel pointed at its mirror (this command only). */
export function routeCondaCommand(command: string, route: UrlSpeed): string {
  let out = command;
  for (const [name, urls] of Object.entries(CONDA_MIRRORS)) {
    out = out.replace(new RegExp(`((?:-c|--channel)[=\\s]+)${name}(?=\\s|$)`, "g"), `$1${urls.mirror}`);
  }
  return route.direct ? `unset ${PROXY_VARS}; ${out}` : out;
}

export function cranTargets(): { route: string; base: string; url: string }[] {
  return CRAN_MIRRORS.map((m) => ({ route: m.route, base: m.base, url: `${m.base}${CRAN_PROBE_PATH}` }));
}

export function condaTargets(channel: string): { route: string; base: string; url: string }[] {
  const urls = CONDA_MIRRORS[channel];
  if (!urls) return [];
  return [
    { route: "anaconda.org", base: urls.official, url: `${urls.official}${CONDA_PROBE_PATH}` },
    { route: "tuna", base: urls.mirror, url: `${urls.mirror}${CONDA_PROBE_PATH}` },
  ];
}
