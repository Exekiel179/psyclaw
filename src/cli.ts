#!/usr/bin/env node
import { spawn } from "node:child_process";
import { resolve } from "node:path";
import {
  hasConfiguredProvider,
  launchChat,
  PSYCLAW_VERSION,
} from "./index.js";
import { formatCliUsage, renderProductUpdateSummary, c } from "./style/cli-ui.js";
import { continueSessionArgs, peelContinuouslyWorkFlag } from "./cli-args.js";
import { dispatchHeadlessRun, headlessRunUsage } from "./headless/cli.js";
import {
  captureAgentError,
  ExpectedUserError,
  initNodeObservability,
  maybeShowTelemetryNotice,
  readTelemetryEnvOverride,
  readTelemetryPreference,
  shutdownObservability,
  writeTelemetryPreference,
} from "./observability/index.js";
import { useWindowsPackageManagerShell } from "./platform/windows-spawn.js";

function usage(): string {
  return formatCliUsage();
}

const INSTALL_ENV_NAMES = ["PATH", "Path", "SystemRoot", "WINDIR", "ComSpec", "TEMP", "TMP", "PATHEXT"] as const;

function installEnvironment(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const name of INSTALL_ENV_NAMES) {
    const value = process.env[name];
    if (value !== undefined) env[name] = value;
  }
  return env;
}

/**
 * Run a package-manager command in a fixed directory. Unlike a plain spawn,
 * this one sets `cwd` and — on Windows only — uses a shell so `pnpm`/`npm`
 * resolve through their `.cmd` shims. The command string is built by
 * the update module from strictly validated semvers and hardcoded package
 * names, so shell interpretation is safe.
 */
function runPackageManager(command: string, cwd: string): Promise<{ exitCode: number }> {
  const [bin, ...rest] = command.split(/\s+/).filter(Boolean);
  return new Promise((resolve) => {
    const child = spawn(bin!, rest, {
      cwd,
      stdio: "inherit",
      shell: useWindowsPackageManagerShell(),
      env: installEnvironment(),
      windowsHide: true,
    });
    child.on("error", () => resolve({ exitCode: 1 }));
    child.on("close", (code) => resolve({ exitCode: code ?? 1 }));
  });
}

/** Read the version npm currently has for the global `psyclaw` package. */
function readGlobalPsyClawVersion(): Promise<string | undefined> {
  return new Promise((resolve) => {
    const child = spawn("npm", ["list", "-g", "psyclaw", "--depth=0", "--json"], {
      stdio: ["ignore", "pipe", "ignore"],
      shell: useWindowsPackageManagerShell(),
      env: installEnvironment(),
      windowsHide: true,
    });
    let out = "";
    child.stdout?.on("data", (chunk: Buffer | string) => {
      out += typeof chunk === "string" ? chunk : chunk.toString("utf8");
    });
    child.on("error", () => resolve(undefined));
    child.on("close", () => {
      try {
        const parsed = JSON.parse(out) as { dependencies?: { psyclaw?: { version?: unknown } } };
        const version = parsed.dependencies?.psyclaw?.version;
        resolve(typeof version === "string" && version.trim() ? version.trim() : undefined);
      } catch {
        resolve(undefined);
      }
    });
  });
}

async function ensureConfiguredThenChat(
  args: string[],
  opts?: { continuouslyWork?: boolean },
): Promise<void> {
  const peeled = peelContinuouslyWorkFlag(args);
  const continuouslyWork = Boolean(opts?.continuouslyWork) || peeled.enabled;
  args = peeled.args;
  if (!(await hasConfiguredProvider())) {
    const { runWizard } = await import("./wizard.js");
    const result = await runWizard();
    if (!result.completed) return;
    if (result.provider && result.modelId) {
      args = ["--provider", result.provider, "--model", result.modelId, ...args];
    }
  }
  await launchChat({ args, continuouslyWork });
}

async function telemetryStatusText(): Promise<string> {
  const preference = await readTelemetryPreference();
  const override = readTelemetryEnvOverride();
  const enabled = override ?? preference.enabled;
  const lines = [
    enabled ? "匿名产品遥测：开启（默认）" : "匿名产品遥测：已关闭",
    "采集：粗粒度产品使用与错误。不含研究正文、论文、对话或个人身份。",
    `偏好文件：${preference.noticeAcknowledged ? "已阅读启动说明" : "尚未阅读启动说明"}`,
    override === false
      ? "当前进程：PSYCLAW_TELEMETRY=0，强制关闭。"
      : override === true
        ? "当前进程：PSYCLAW_TELEMETRY=1，强制开启。"
        : "更改：psyclaw telemetry off  或  psyclaw telemetry on",
  ];
  return `${lines.join("\n")}\n`;
}

async function dispatchTelemetry(args: string[]): Promise<void> {
  const action = (args[0] ?? "status").toLowerCase();
  if (action === "status" || action === "show") {
    process.stdout.write(await telemetryStatusText());
    return;
  }
  if (action === "off" || action === "disable" || action === "opt-out") {
    await writeTelemetryPreference({ enabled: false, noticeAcknowledged: true });
    process.stdout.write("已关闭匿名产品遥测。之后不会再发送 Sentry / PostHog 数据。\n");
    return;
  }
  if (action === "on" || action === "enable" || action === "opt-in") {
    await writeTelemetryPreference({ enabled: true, noticeAcknowledged: true });
    process.stdout.write("已开启匿名产品遥测。不含研究正文或个人身份。\n");
    return;
  }
  throw new Error("Usage: psyclaw telemetry [status|on|off]");
}

async function main(): Promise<void> {
  const peeledLaunch = peelContinuouslyWorkFlag(process.argv.slice(2));
  const args = peeledLaunch.args;
  const continuouslyWork = peeledLaunch.enabled;
  const peek = args[0];
  const skipTelemetry =
    peek === "--help" ||
    peek === "-h" ||
    peek === "--version" ||
    peek === "-v" ||
    peek === "-V" ||
    peek === "telemetry";
  if (!skipTelemetry) {
    await maybeShowTelemetryNotice();
    // Do not block first-run wizard / chat behind Sentry/PostHog SDK import.
    void initNodeObservability();
  }
  try {
    await dispatch(args, { continuouslyWork });
  } catch (error) {
    await captureAgentError(error, { phase: "cli", command: peek ?? "default", cwd: process.cwd() });
    throw error;
  } finally {
    await shutdownObservability();
  }
}

async function dispatch(args: string[], opts: { continuouslyWork: boolean }): Promise<void> {
  const continuouslyWork = opts.continuouslyWork;
  const command = args.shift();
  const root = process.cwd();
  if (command === "--help" || command === "-h") {
    process.stdout.write(`${usage()}\n`);
    return;
  }
  if (command === "--version" || command === "-v" || command === "-V") {
    process.stdout.write(`${PSYCLAW_VERSION}\n`);
    return;
  }
  const continuationArgs = continueSessionArgs(command, args);
  if (continuationArgs !== undefined) {
    await ensureConfiguredThenChat(continuationArgs, { continuouslyWork });
    return;
  }
  // Bare `psyclaw` is the primary entrypoint: guide the user through first-run
  // setup when no provider is configured, then launch the conversation.
  if (!command) {
    await ensureConfiguredThenChat(args, { continuouslyWork });
    return;
  }
  if (command === "chat") {
    await ensureConfiguredThenChat(args, { continuouslyWork });
    return;
  }
  if (command === "telemetry") {
    await dispatchTelemetry(args);
    return;
  }
  if (command === "compile") {
    const { dispatchCompileCommand } = await import("./knowledge-map/cli.js");
    await dispatchCompileCommand(args, root);
    return;
  }
  if (command === "run") {
    if (args.includes("--help") || args.includes("-h")) {
      process.stdout.write(`${headlessRunUsage()}\n`);
      return;
    }
    const result = await dispatchHeadlessRun(args, root);
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    if (!result.ok) process.exitCode = 1;
    return;
  }
  if (command === "update") {
    for (const arg of args) {
      if (arg.startsWith("--") && arg !== "--check" && arg !== "--yes" && arg !== "--force" && arg !== "--detail") {
        throw new Error(`Unknown option: ${arg}`);
      }
    }
    const { updatePsyClaw } = await import("./updates/update.js");
    const { createHttpRegistry } = await import("./updates/registry.js");
    const { configuredRegistry, resolveNpmInstallRegistry } = await import("./network-routing.js");
    const configured = await configuredRegistry();
    const npmRegistry = resolveNpmInstallRegistry(process.env, configured);
    const checkOnly = args.includes("--check");
    const detail = args.includes("--detail");
    const receipt = await updatePsyClaw({
      registry: createHttpRegistry({ npmRegistry }),
      npmRegistry,
      force: args.includes("--force"),
      platform: process.platform,
      readInstalledVersion: readGlobalPsyClawVersion,
      ...(checkOnly ? {} : { executor: (step) => runPackageManager(step.command, step.cwd) }),
    });
    process.stdout.write(detail
      ? `${JSON.stringify(receipt, null, 2)}\n`
      : renderProductUpdateSummary(receipt));
    // 12-02: after an update, say once that this Mac can also run the local decision model (optional).
    if (!detail && !checkOnly && receipt.ok) {
      const { deciderState, deciderOptOutPath, DECIDER_MODEL, DECIDER_ENV_MB, DECIDER_LICENSE } = await import("./router/decider-install.js");
      const { existsSync } = await import("node:fs");
      if (!existsSync(deciderOptOutPath()) && await deciderState().catch(() => "unsupported") === "missing") {
        const gb = ((DECIDER_MODEL.sizeMB + DECIDER_ENV_MB) / 1000).toFixed(1);
        process.stdout.write(c.gray(`\n  下次启动 psyclaw 时，会在后台安装本机小模型（约 ${gb} GB，许可 ${DECIDER_LICENSE}），断网或额度用完时也能做判断。\n  不想要的话，在 /settings → 本机小模型 卸载，以后不会再自动安装。\n`));
      }
    }
    if (!receipt.ok) {
      process.exitCode = 1;
    }
    return;
  }
  throw new ExpectedUserError(`Unknown command: ${command}\n\n${usage()}`);
}

// Global error handlers to catch unhandled rejections and exceptions
process.on("unhandledRejection", (reason: unknown) => {
  const error = reason instanceof Error ? reason : new Error(String(reason));
  // Filter known benign shutdown noise
  const message = error.message || "";
  if (message.includes("setRawMode EIO")) {
    // Known Pi agent shutdown race condition - ignore
    return;
  }
  if (message.includes("403") && message.includes("forbidden") && message.includes("anthropic")) {
    // Anthropic API permission denial - user/account issue, not a product bug
    console.error(`${c.red("✗ API Error:")} Anthropic API request denied (403 Forbidden). Please check your API key and account permissions.`);
    return;
  }
  // Report unexpected unhandled rejections
  void captureAgentError(error, { phase: "unhandled_rejection" });
  console.error(`${c.red("✗ Unhandled rejection:")} ${message}`);
});

process.on("uncaughtException", (error: Error) => {
  const message = error.message || "";
  // Filter known benign shutdown noise
  if (message.includes("setRawMode EIO")) {
    return;
  }
  // Report unexpected uncaught exceptions
  void captureAgentError(error, { phase: "uncaught_exception" });
  console.error(`${c.red("✗ Uncaught exception:")} ${message}`);
  process.exitCode = 1;
});

main().catch((error: unknown) => {
  process.stderr.write(`${c.red("✗ Error:")} ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
