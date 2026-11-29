/**
 * Default time limit for shell commands. Pi's bash tool has no default timeout, so one
 * slow model fit (or a full script re-run) could hold the agent idle for the whole session.
 */
export const DEFAULT_SHELL_TIMEOUT_SECONDS = 600;
export const MAX_SHELL_TIMEOUT_SECONDS = 1_800;

const SHELL_TOOLS = new Set(["bash", "powershell"]);
const TIMEOUT_MARK = "Command timed out after";

/** Fills in or caps `timeout` (seconds) on a shell tool call. Mutates the input in place, as Pi expects. */
export function applyShellTimeout(toolName: string, input: unknown): void {
  if (!SHELL_TOOLS.has(toolName) || !input || typeof input !== "object") return;
  const params = input as { timeout?: unknown };
  const current = typeof params.timeout === "number" && Number.isFinite(params.timeout) && params.timeout > 0 ? params.timeout : undefined;
  params.timeout = current === undefined ? DEFAULT_SHELL_TIMEOUT_SECONDS : Math.min(current, MAX_SHELL_TIMEOUT_SECONDS);
}

export function isShellTimeout(toolName: string, text: string): boolean {
  return SHELL_TOOLS.has(toolName) && text.includes(TIMEOUT_MARK);
}

export const SHELL_TIMEOUT_HINT = [
  "[psyclaw] The command hit the shell time limit and was stopped.",
  "Do not re-run it unchanged. Time the slow step on a subsample first, then use a faster equivalent",
  "(e.g. Satterthwaite instead of Kenward-Roger, fewer bootstrap draws, run only the changed part of the script),",
  `or pass a larger timeout (max ${MAX_SHELL_TIMEOUT_SECONDS}s) only when the estimated run time justifies it.`,
].join(" ");

const INSTALL = /\b(?:pip3?\s+install|uv\s+(?:pip\s+install|add|tool\s+install|sync)|(?:conda|mamba|micromamba)\s+(?:install|create|env\s+create)|install\.packages\s*\(|BiocManager::install|remotes::install_\w+|pak::pkg_install)/;

/** Whether a shell command installs packages (pip, uv, conda, R). */
export function isInstallCommand(command: string): boolean {
  return INSTALL.test(command);
}

export const INSTALL_TIMEOUT_HINT = [
  "[psyclaw] The package install hit the shell time limit and was stopped; partial downloads are not resumed.",
  "PsyClaw already ran it through the fastest download route it measured. Do not re-run it unchanged or poll it with sleep:",
  "tell the researcher what was being installed and how far it got, and continue with the fallback if there is one.",
].join(" ");

const SLOW_SCRIPT_MS = 3 * 60_000;
const INLINE_PROBE = /\b(?:python3?|Rscript)\s+(?:-\S+\s+)*(?:-c\b|-e\b|-\s*<<)/;
const PROBE_NOTE_EVERY = 8;
const RERUN_NOTE_AT = 4;
const SCRIPT_RUN = /\b(?:Rscript|python3?)\s+(?:-\S+\s+)*([\w./-]+\.(?:R|r|py))\b/;

/** The script a shell command runs as a whole (`Rscript results/analysis.R`), if any. */
export function scriptInCommand(command: string): string | undefined {
  return SCRIPT_RUN.exec(command)?.[1];
}

function minutes(ms: number): string {
  return (ms / 60_000).toFixed(1);
}

/**
 * Counts slow full runs of the same script and speaks up only from the second one, so a normal
 * run adds nothing to the context. The prompt rules alone did not stop runs from re-running a
 * 10–25 minute script after every small edit, without ever hitting the shell time limit.
 */
export class ShellClock {
  private readonly started = new Map<string, { at: number; script: string | undefined; install: boolean; probe: boolean }>();
  private probes = 0;
  private readonly allRuns = new Map<string, number>();
  private readonly scriptRuns = new Map<string, { count: number; ms: number }>();
  private readonly origin: number;

  constructor(
    private readonly now: () => number = Date.now,
    private readonly budgetMinutes: number | undefined = parseBudget(process.env.PSYCLAW_TIME_BUDGET_MINUTES),
  ) {
    this.origin = now();
  }

  start(toolName: string, toolCallId: string, command: string | undefined): void {
    if (!SHELL_TOOLS.has(toolName)) return;
    this.started.set(toolCallId, {
      at: this.now(),
      script: command ? scriptInCommand(command) : undefined,
      install: command ? isInstallCommand(command) : false,
      probe: command ? INLINE_PROBE.test(command) && !isInstallCommand(command) : false,
    });
  }

  /** The hint for a timed-out shell call: install commands get the mirror advice. */
  timeoutHint(toolCallId: string): string {
    return this.started.get(toolCallId)?.install ? INSTALL_TIMEOUT_HINT : SHELL_TIMEOUT_HINT;
  }

  private lastBudgetNote = Number.NEGATIVE_INFINITY;

  /** Share of the time budget still left (0-1), or undefined without a budget. */
  budgetLeftShare(): number | undefined {
    if (this.budgetMinutes === undefined) return undefined;
    return Math.max(0, 1 - (this.now() - this.origin) / 60_000 / this.budgetMinutes);
  }

  /**
   * With a time budget, a one-line reminder of the minutes left, at most every 3 minutes (every
   * minute in the last quarter). Undefined without a budget or when not due.
   */
  budgetNote(): string | undefined {
    if (this.budgetMinutes === undefined) return undefined;
    const now = this.now();
    const left = this.budgetMinutes - (now - this.origin) / 60_000;
    const every = left <= this.budgetMinutes / 4 ? 60_000 : 3 * 60_000;
    if (now - this.lastBudgetNote < every) return undefined;
    this.lastBudgetNote = now;
    return left > 0
      ? `[psyclaw] About ${Math.max(0, Math.round(left))} of ${this.budgetMinutes} budget minutes remain.${left <= this.budgetMinutes / 4 ? " Finish the deliverables now; leave extras out." : ""}`
      : `[psyclaw] The ${this.budgetMinutes}-minute budget is used up. Save what you have and summarise.`;
  }

  /** A note for the tool result, or undefined when the command was quick. */
  finish(toolCallId: string): string | undefined {
    const entry = this.started.get(toolCallId);
    if (!entry) return undefined;
    this.started.delete(toolCallId);
    const elapsed = this.now() - entry.at;
    const lines: string[] = [];
    if (entry.probe) {
      this.probes += 1;
      if (this.probes % PROBE_NOTE_EVERY === 0) {
        lines.push(`[psyclaw] That is inline probe number ${this.probes}. Write one exploration script that saves a compact profile (types, ranges, value counts, cross-tabs, missingness) to a file, and read that file instead of probing again.`);
      }
    }
    if (entry.script) {
      const n = (this.allRuns.get(entry.script) ?? 0) + 1;
      this.allRuns.set(entry.script, n);
      if (n === RERUN_NOTE_AT || (n > RERUN_NOTE_AT && (n - RERUN_NOTE_AT) % 4 === 0)) {
        lines.push(`[psyclaw] ${entry.script} has now run in full ${n} times. Save each step's results to disk and rerun only the part you changed (a step flag or a separate module), not the whole script.`);
      }
    }
    if (entry.script && elapsed >= SLOW_SCRIPT_MS) {
      const runs = this.scriptRuns.get(entry.script) ?? { count: 0, ms: 0 };
      runs.count += 1;
      runs.ms += elapsed;
      this.scriptRuns.set(entry.script, runs);
      if (runs.count >= 2) {
        lines.push(`[psyclaw] ${entry.script} has now run in full ${runs.count} times (${minutes(runs.ms)} min in total). Save fitted models and costly results to disk and rerun only the section you changed.`);
      }
    }
    if (lines.length > 0 && this.budgetMinutes !== undefined) {
      const left = this.budgetMinutes - (this.now() - this.origin) / 60_000;
      lines.push(`[psyclaw] About ${Math.max(0, Math.round(left))} of ${this.budgetMinutes} budget minutes remain.`);
    }
    return lines.length > 0 ? lines.join("\n") : undefined;
  }
}

function parseBudget(raw: string | undefined): number | undefined {
  const value = raw === undefined ? NaN : Number(raw);
  return Number.isFinite(value) && value > 0 ? value : undefined;
}

const TIMEOUT_PREFIX = /(^|&&|\|\||;|\n)(\s*)g?timeout\s+(?:--?[a-z-]+(?:[=\s]\S+)?\s+)*(\d+(?:\.\d+)?)([smhd]?)\s+(?=\S)/g;
const UNIT_SECONDS: Record<string, number> = { "": 1, s: 1, m: 60, h: 3600, d: 86_400 };

/**
 * macOS has no `timeout` command, so `timeout 600 Rscript x.R` fails at once. Strips the prefix
 * and moves its limit (the longest one in the command) to the shell tool's own timeout instead.
 * Mutates the input; returns true when it changed the command.
 */
export function moveTimeoutPrefix(toolName: string, input: unknown): boolean {
  if (toolName !== "bash" || !input || typeof input !== "object") return false;
  const params = input as { command?: unknown; timeout?: unknown };
  if (typeof params.command !== "string") return false;
  let longest = 0;
  const command = params.command.replace(TIMEOUT_PREFIX, (_all, sep: string, space: string, value: string, unit: string) => {
    longest = Math.max(longest, Number(value) * (UNIT_SECONDS[unit] ?? 1));
    return `${sep}${space}`;
  });
  if (command === params.command) return false;
  params.command = command;
  const current = typeof params.timeout === "number" && params.timeout > 0 ? params.timeout : 0;
  params.timeout = Math.min(MAX_SHELL_TIMEOUT_SECONDS, Math.max(current, Math.ceil(longest)));
  return true;
}
