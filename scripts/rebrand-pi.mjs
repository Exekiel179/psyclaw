#!/usr/bin/env node
/**
 * Rebrand the bundled Pi runtime for PsyClaw.
 *
 * Curated Master Rotation Pool (Slanted Block Matrix removed):
 * 1. 紧凑型对称衬线 I 方块字 (Compact Linear with Serif-I: ▀█▀ / ▄█▄)
 * 2. 经典流线斜体 (Classic Slant Italic)
 * 3. 3D 侧影电路方块字 (3D Isometric Shadow Block: ██████╗)
 * 4. 学术罗马衬线体 (Academic Roman Serif: ╔══╗)
 *
 * Pets are opt-in via /pet and render below the primary wordmark.
 */
import { execFile } from "node:child_process";
import { readFile, rename, rm, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const NAME = "PsyClaw";
const LOCKED_PI_VERSION = "1.7.0";
// PsyClaw's own user config directory. Retained as the sole Pi config dir so
// models, themes, packages, and skills live under `~/.psyclaw` consistently
// with the project data directory name.
const CONFIG_DIR = `.psyclaw`;

function hexToRgb(hex) {
  const num = parseInt(hex.replace("#", ""), 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function interpolateRgb(c1, c2, t) {
  return [
    Math.round(c1[0] + (c2[0] - c1[0]) * t),
    Math.round(c1[1] + (c2[1] - c1[1]) * t),
    Math.round(c1[2] + (c2[2] - c1[2]) * t),
  ];
}

function gradientText(text, hexStops, totalCols) {
  const chars = Array.from(text);
  const total = totalCols || chars.length;
  if (total === 0) return "";
  const stops = hexStops.map(hexToRgb);

  return chars.map((char, col) => {
    if (char === " " || char === "\t") return char;
    const globalT = Math.min(1, Math.max(0, col / Math.max(1, total - 1)));
    const stopIndex = Math.min(Math.floor(globalT * (stops.length - 1)), stops.length - 2);
    const localT = (globalT * (stops.length - 1)) - stopIndex;
    const [r, g, b] = interpolateRgb(stops[stopIndex], stops[stopIndex + 1], localT);
    const escaped = char === "\\" ? "\\\\" : char;
    return `\\x1b[38;2;${r};${g};${b}m${escaped}\\x1b[0m`;
  }).join("");
}

const AURORA_STOPS = ["#38bdf8", "#60a5fa", "#818cf8", "#a855f7", "#ec4899", "#2dd4bf"];

// Colors
const WHITE = "\\x1b[1m\\x1b[38;2;255;255;255m";
const GLASSES = "\\x1b[1m\\x1b[38;2;56;189;248m";
const GOLD = "\\x1b[38;2;251;191;36m";
const RESET = "\\x1b[0m";

// Kaomoji Pups
const PUP_SCHOLAR_TOP = `${WHITE}( ᐡ ${RESET}${GLASSES}⌐■-■${RESET}${WHITE} ᐡ )${RESET} ${GOLD}✨${RESET}`;
const PUP_SCHOLAR_BOT = `${WHITE}c( づ 📜 づ )${RESET}`;

// 1. 紧凑型对称衬线 I 方块字 (2-Row Compact). 12-01: both rows are the same width letter by letter (P S Y C L A W,
// 3 columns each, W 5), so A and W no longer shift by one column between the rows.
const FONT_2ROW_ROW0 = "█▀█ █▀▀ █▄█ █▀▀ █   ▄▀▄ █ ▄ █";
const FONT_2ROW_ROW1 = "█▀▀ ▄▄█  █  █▄▄ █▄▄ █▀█ ▀▄▀▄▀";
const GRAD_2ROW_0 = gradientText(FONT_2ROW_ROW0, AURORA_STOPS, FONT_2ROW_ROW0.length);
const GRAD_2ROW_1 = gradientText(FONT_2ROW_ROW1, AURORA_STOPS, FONT_2ROW_ROW1.length);

// 2. 经典流线斜体 (Classic Slant Italic - 5-Row PsyClaw)
const FONT_SLANT_CLASSIC = [
  "  ____  ____  _   _  ____ _       ___ __      __",
  " |  _ \\/ ___|| | | |/ ___| |     / _ \\ \\    / / ",
  " | |_) \\___ \\| |_| | |   | |    | |_| \\ \\  / /  ",
  " |  __/ ___) |  _  | |___| |___ |  _  |\\ \\// /   ",
  " |_|   |____/|_| |_|\\____|_____|_| |_| \\__/    ",
];

// 3. 3D 侧影电路方块 (3D Isometric Shadow Block - 5-Row)
const FONT_3D_BLOCK = [
  " ██████╗ ███████╗██╗   ██╗ ██████╗██╗      █████╗ ██╗    ██╗",
  " ██╔══██╗██╔════╝╚██╗ ██╔╝██╔════╝██║     ██╔══██╗██║    ██║",
  " ██████╔╝███████╗ ╚████╔╝ ██║     ██║     ███████║██║ █╗ ██║",
  " ██╔═══╝ ╚════██║  ╚██╔╝  ██║     ██║     ██╔══██║██║███╗██║",
  " ██║     ███████║   ██║   ╚██████╗███████╗██║  ██║╚███╔███╔╝",
];

// 4. 学术罗马衬线体 (Academic Roman Serif - 3-Row)
const FONT_SERIF = [
  " ╔═══╗ ╔══╗  ╦ ╦  ╔══╗ ╦     ╔══╗ ╦ ╦",
  " ╠═══╝ ╚══╗  ╚╦╝  ║    ║     ╠══╣ ║║║",
  " ╩     ╚══╝   ╩   ╚══╝ ╚═══╝ ╩  ╩ ╚╩╝",
];

function buildCustomVariant(fontLines, dogLines = []) {
  const fontWidth = Math.max(...fontLines.map((line) => Array.from(line).length));
  const rows = fontLines.map((line, i) => {
    const paddedFont = line.padEnd(fontWidth, " ");
    const gradFont = `\\x1b[1m${gradientText(paddedFont, AURORA_STOPS, fontWidth)}\\x1b[0m`;
    const dog = dogLines[i] || "";
    return `    \`  ${gradFont}   ${dog}\``;
  });
  return `[\n${rows.join(",\n")}\n  ]`;
}

// Every default variant is pet-free. The pet is appended below the wordmark
// when enabled so it never forces PsyClaw's primary branding into a smaller
// layout.
const VAR_COMPACT = `[
    \`  \\x1b[1m${GRAD_2ROW_0}\\x1b[0m   \\x1b[38;2;148;163;184mv\${process.env.PSYCLAW_VERSION ?? this.version}\\x1b[0m\`,
    \`  \\x1b[1m${GRAD_2ROW_1}\\x1b[0m\`
  ]`;
const VAR_STACKED_PET = `[
    \`  ${PUP_SCHOLAR_TOP}\`,
    \`  ${PUP_SCHOLAR_BOT}\`
  ]`;
const VAR_SLANT_CLASSIC = buildCustomVariant(FONT_SLANT_CLASSIC);
const VAR_3D_BLOCK = buildCustomVariant(FONT_3D_BLOCK);
const VAR_SERIF = buildCustomVariant(FONT_SERIF);
const GRAD_PIPELINE = "\\x1b[38;2;45;212;191m• Pipeline  :\\x1b[0m \\x1b[1m\\x1b[38;2;56;189;248mintake\\x1b[0m \\x1b[38;2;99;102;241m➔\\x1b[0m \\x1b[1m\\x1b[38;2;129;140;248mevidence\\x1b[0m \\x1b[38;2;168;85;247m➔\\x1b[0m \\x1b[1m\\x1b[38;2;168;85;247mstats-plan\\x1b[0m \\x1b[38;2;236;72;153m➔\\x1b[0m \\x1b[1m\\x1b[38;2;244;63;94mmanuscript\\x1b[0m \\x1b[38;2;99;102;241m➔\\x1b[0m \\x1b[1m\\x1b[38;2;45;212;191mpeer-review\\x1b[0m";
const GRAD_PROTOCOL = "\\x1b[38;2;45;212;191m• Protocol  :\\x1b[0m \\x1b[1m\\x1b[38;2;52;211;153m✔ 2+ Cross-Check\\x1b[0m \\x1b[38;2;100;116;139m·\\x1b[0m \\x1b[1m\\x1b[38;2;45;212;191m✔ SHA-256 Ledger\\x1b[0m \\x1b[38;2;100;116;139m·\\x1b[0m \\x1b[1m\\x1b[38;2;168;85;247m✔ Non-Compromise Gates\\x1b[0m";
const GRAD_MODES = "\\x1b[38;2;45;212;191m• Modes     :\\x1b[0m \\x1b[1m\\x1b[38;2;56;189;248mShift+Tab\\x1b[0m \\x1b[38;2;148;163;184m⇄\\x1b[0m \\x1b[1mchat\\x1b[0m \\x1b[38;2;100;116;139m·\\x1b[0m \\x1b[1manalysis\\x1b[0m \\x1b[38;2;100;116;139m·\\x1b[0m \\x1b[1macademic (ARS)\\x1b[0m";
const GRAD_WORKBENCH = "\\x1b[38;2;45;212;191m• Workbench :\\x1b[0m \\x1b[1m\\x1b[38;2;56;189;248mhttp://127.0.0.1:3721\\x1b[0m \\x1b[38;2;168;85;247m(Interactive Panel Active)\\x1b[0m";

const PSYCLAW_DYNAMIC_BANNER = `const bannerCandidates = [
  ${VAR_COMPACT}, ${VAR_SLANT_CLASSIC}, ${VAR_3D_BLOCK}, ${VAR_SERIF},
];
const compactBanner = ${VAR_COMPACT};
const terminalColumns = process.stdout.columns ?? 80;
const ansiPattern = /\\x1b\\[[0-9;]*m/g;
const cellWidth = (text) => Array.from(text.replace(ansiPattern, "")).reduce((width, char) => {
  const code = char.codePointAt(0) ?? 0;
  const wide = code >= 0x1100 && (code <= 0x115f || code === 0x2329 || code === 0x232a ||
    (code >= 0x2e80 && code <= 0xa4cf) || (code >= 0xac00 && code <= 0xd7a3) ||
    (code >= 0xf900 && code <= 0xfaff) || (code >= 0xfe10 && code <= 0xfe6f) ||
    (code >= 0xff00 && code <= 0xff60) || (code >= 0x1f300 && code <= 0x1faff));
  return width + (wide ? 2 : 1);
}, 0);
const bannerWidth = (rows) => Math.max(...rows.map(cellWidth));
const fittingBanners = bannerCandidates.filter((rows) => bannerWidth(rows) <= terminalColumns - 4);
const tinyBanner = [terminalColumns >= 22
  ? \`  ψ PsyClaw v\${process.env.PSYCLAW_VERSION ?? this.version}\`
  : "  PsyClaw"];
const chosenBanner = fittingBanners.reduce((largest, candidate) => {
  if (!largest) return candidate;
  if (candidate.length !== largest.length) return candidate.length > largest.length ? candidate : largest;
  return bannerWidth(candidate) > bannerWidth(largest) ? candidate : largest;
}, undefined) ?? tinyBanner;
const petEnabled = process.env.PSYCLAW_PET === "1";
const stackedPet = petEnabled ? ${VAR_STACKED_PET} : [];
const detailLines = terminalColumns >= 86 ? [
  \`  ${GRAD_PIPELINE}\`,
  \`  ${GRAD_PROTOCOL}\`,
  \`  ${GRAD_MODES}\`,
] : [];
if (terminalColumns >= 76) detailLines.push(\`  ${GRAD_WORKBENCH}\`);
const logo = [
  "",
  ...chosenBanner,
  ...stackedPet,
  "",
  ...detailLines,
  "",
].join("\\n");`;

const GRAD_CORE_SKILLS = "\\x1b[1m\\x1b[38;2;56;189;248m✦ 核心证据链:\\x1b[0m \\x1b[1m\\x1b[38;2;56;189;248mresearch-intake\\x1b[0m \\x1b[38;2;99;102;241m➔\\x1b[0m \\x1b[1m\\x1b[38;2;129;140;248mevidence-capture\\x1b[0m \\x1b[38;2;168;85;247m➔\\x1b[0m \\x1b[1m\\x1b[38;2;168;85;247mcitation-audit\\x1b[0m";

const PSYCLAW_SKILLS_FORMATTER = `const skills = skillsResult.skills;
            if (skills.length > 0) {
                const groups = this.buildScopeGroups(skills.map((skill) => ({ path: skill.filePath, sourceInfo: skill.sourceInfo })));
                const skillList = this.formatScopeGroups(groups, {
                    formatPath: (item) => this.formatDisplayPath(item.path),
                    formatPackagePath: (item) => this.getShortPath(item.path, item.sourceInfo),
                });
                const CORE_PIPELINE = ["research-intake", "evidence-capture", "citation-audit"];
                const availableCore = CORE_PIPELINE.filter((name) => skills.some((s) => s.name === name));
                const otherSkills = skills.filter((s) => !CORE_PIPELINE.includes(s.name)).map((s) => s.name);
                const skillCompactList = \`  ${GRAD_CORE_SKILLS}\\n\${theme.fg("dim", \`  ⟡ 生态扩展 (\${otherSkills.length}): \${otherSkills.slice(0, 10).join(", ")}\${otherSkills.length > 10 ? " ... (按 Ctrl+O 展开全部)" : ""}\`)}\`;
                addLoadedSection("Skills", skillCompactList, skillList);
            }`;

const PSYCLAW_SKILL_DIAGNOSTICS = `const skillDiagnostics = skillsResult.diagnostics.filter((diagnostic) =>
                diagnostic.type === "error" &&
                !/skill path does not exist/i.test(diagnostic.message));
            if (skillDiagnostics.length > 0) {
                const warningLines = this.formatDiagnostics(skillDiagnostics, sourceInfos);
                const expanded = \`${'${theme.fg("warning", "[Skill issues]")}'}\\n${'${warningLines}'}\`;
                if (warningLines.split("\\n").length > 6) {
                    const collapsed = \`${'${theme.fg("warning", "[Skill issues]")}'}\\n${'${theme.fg("dim", `  ${skillDiagnostics.length} issue(s) · Ctrl+O to expand`)}'}\`;
                    this.loadedResourcesContainer.addChild(new ExpandableText(() => collapsed, () => expanded, false, 0, 0));
                }
                else {
                    this.loadedResourcesContainer.addChild(new Text(expanded, 0, 0));
                }
                this.loadedResourcesContainer.addChild(new Spacer(1));
            }`;

const MODE_PATCHES = [
  {
    old: 'Pi can explain its own features and look up its docs. Ask it how to use or extend Pi.',
    next: 'PsyClaw 可自解释研究范式、文献核验规则与证据账本。直接输入研究目标或向其提问即可。',
  },
  {
    old: 'PsyClaw can explain its own features and look up its docs. Ask it how to use or extend PsyClaw.',
    next: 'PsyClaw 可自解释研究范式、文献核验规则与证据账本。直接输入研究目标或向其提问即可。',
  },
  {
    // PsyClaw's /model (models + adding a model service) runs instead of Pi's built-in selector.
    old: 'if (text === "/model" || text.startsWith("/model ")) {',
    next: 'if ((text === "/model" || text.startsWith("/model ")) && !this.isExtensionCommand(text)) {',
  },
  {
    // Startup header: version and key hints only. The "press ctrl+o for full startup help" line and the
    // onboarding sentence are noise for researchers (user, 11-30).
    old: 'new BuiltInHeader(() => `${withLogo(compactInstructions())}\\n${compactOnboarding()}\\n\\n${onboarding()}`, () => `${withLogo(expandedInstructions())}\\n\\n${onboarding()}`',
    next: 'new BuiltInHeader(() => `${withLogo(compactInstructions())}`, () => `${withLogo(expandedInstructions())}`',
  },
  {
    old: 'theme.bold(theme.fg("accent", APP_NAME))',
    next: 'theme.bold(theme.fg("accent", `ψ ${APP_NAME}`))',
  },
  {
    old: `        // Add header with keybindings from config (unless silenced)
        if (this.options.verbose || !this.settingsManager.getQuietStartup()) {`,
    next: `        // Keep the PsyClaw banner even when quietStartup hides inventories.
        if (true) {`,
  },
  {
    old: `const skills = skillsResult.skills;
            if (skills.length > 0) {
                const groups = this.buildScopeGroups(skills.map((skill) => ({ path: skill.filePath, sourceInfo: skill.sourceInfo })));
                const skillList = this.formatScopeGroups(groups, {
                    formatPath: (item) => this.formatDisplayPath(item.path),
                    formatPackagePath: (item) => this.getShortPath(item.path, item.sourceInfo),
                });
                const skillCompactList = formatCompactList(skills.map((skill) => skill.name));
                addLoadedSection("Skills", skillCompactList, skillList);
            }`,
    next: PSYCLAW_SKILLS_FORMATTER,
  },
  {
    old: `const skillDiagnostics = skillsResult.diagnostics;
            if (skillDiagnostics.length > 0) {
                const warningLines = this.formatDiagnostics(skillDiagnostics, sourceInfos);
                this.loadedResourcesContainer.addChild(new Text(\`${'${theme.fg("warning", "[Skill conflicts]")}'}\\n${'${warningLines}'}\`, 0, 0));
                this.loadedResourcesContainer.addChild(new Spacer(1));
            }`,
    next: PSYCLAW_SKILL_DIAGNOSTICS,
  },
  {
    old: 'this.getStartupExpansionState(), 1, 0);',
    next: 'this.getStartupExpansionState(), 0, 0);',
  },
  {
    old: `// PsyClaw provides cross-platform Node search tools through its extension.
        this.setupKeyHandlers();
        this.setupEditorSubmitHandler();
        // File completion remains optional; startup never downloads from GitHub.`,
    next: `const [fdPath] = await Promise.all([
            ensureTool("fd", (status) => this.showManagedToolStatus(status)),
            ensureTool("rg", (status) => this.showManagedToolStatus(status)),
        ]);
        this.fdPath = fdPath;
        // Enable the remaining input handlers only after managed-tool setup completes.
        this.setupKeyHandlers();
        this.setupEditorSubmitHandler();`,
  },
  {
    old: 'this.ui.terminal.setTitle(`${APP_TITLE} - ${sessionName} - ${cwdBasename}`);',
    next: 'this.ui.terminal.setTitle(`ψ ${APP_TITLE} - ${sessionName} - ${cwdBasename}`);',
  },
  {
    old: 'this.ui.terminal.setTitle(`${APP_TITLE} - ${cwdBasename}`);',
    next: 'this.ui.terminal.setTitle(`ψ ${APP_TITLE} - ${cwdBasename}`);',
  },
  {
    old: 'then restart pi.',
    next: 'then restart PsyClaw.',
  },
  {
    // Exit hint must use the real CLI bin name. APP_NAME is "PsyClaw" and is not
    // an executable; without this patch users paste a command that PsyClaw rejects.
    old: `    const args = [APP_NAME];
    if (!sessionManager.usesDefaultSessionDir()) {
        args.push("--session-dir", quoteIfNeeded(sessionManager.getSessionDir()));
    }
    args.push("--session", sessionManager.getSessionId());
    return args.join(" ");`,
    next: `    const args = ["psyclaw"];
    if (!sessionManager.usesDefaultSessionDir()) {
        args.push("--session-dir", quoteIfNeeded(sessionManager.getSessionDir()));
    }
    args.push("--session", sessionManager.getSessionId());
    return args.join(" ");`,
  },
  {
    old: 'process.stdout.write(`${chalk.dim("To resume this session:")} ${resumeCommand}\\n`);',
    next: 'process.stdout.write(`${chalk.dim("续接本会话：")} ${resumeCommand}\\n`);',
  },
  {
    old: `if (text === "/login" || text.startsWith("/login ")) {
                const providerRef = text.startsWith("/login ") ? text.slice(7).trim() : undefined;
                this.editor.setText("");
                await this.handleLoginCommand(providerRef);
                return;
            }`,
    next: `if (text === "/login" || text.startsWith("/login ")) {
                this.editor.setText("");
                this.showWarning("PsyClaw 已统一隐藏底层登录命令。请使用 /model 配置或切换模型。");
                return;
            }`,
  },
  {
    old: `if (text === "/logout") {
                this.showOAuthSelector("logout");
                this.editor.setText("");
                return;
            }`,
    next: `if (text === "/logout") {
                this.editor.setText("");
                this.showWarning("PsyClaw 已统一隐藏底层退出命令。请使用 /model 管理模型配置。");
                return;
            }`,
  },
];

async function patchPackageJson(pkgPath) {
  const pkg = JSON.parse(await readFile(pkgPath, "utf8"));
  if (pkg.version !== LOCKED_PI_VERSION) {
    throw new Error(`Unsupported Pi runtime ${String(pkg.version)}; expected ${LOCKED_PI_VERSION}`);
  }
  const existing = pkg.piConfig && typeof pkg.piConfig === "object" && !Array.isArray(pkg.piConfig)
    ? pkg.piConfig
    : {};
  if (existing.name === NAME && existing.configDir === CONFIG_DIR) {
    return { applied: false };
  }
  pkg.piConfig = { ...existing, name: NAME, configDir: CONFIG_DIR };
  await atomicReplace(pkgPath, `${JSON.stringify(pkg, null, "\t")}\n`);
  return { applied: true };
}

async function atomicReplace(path, content, checkJavaScript = false) {
  const suffix = `${process.pid}.${randomUUID()}`;
  const temporary = join(dirname(path), `.${basename(path)}.${suffix}.tmp${checkJavaScript ? ".mjs" : ""}`);
  const backup = join(dirname(path), `.${basename(path)}.${suffix}.bak`);
  let backedUp = false;
  await writeFile(temporary, content, { encoding: "utf8", flag: "wx" });
  try {
    if (checkJavaScript) {
      await new Promise((resolve, reject) => {
        execFile(process.execPath, ["--check", temporary], { windowsHide: true }, (error) => error ? reject(error) : resolve());
      });
    }
    try { await rename(temporary, path); }
    catch (error) {
      if (!new Set(["EEXIST", "EPERM", "EACCES"]).has(error?.code)) throw error;
      await rename(path, backup);
      backedUp = true;
      try { await rename(temporary, path); }
      catch (replaceError) {
        await rename(backup, path).catch(() => undefined);
        throw replaceError;
      }
    }
  } finally {
    await rm(temporary, { force: true }).catch(() => undefined);
    if (backedUp) await rm(backup, { force: true }).catch(() => undefined);
  }
}

/**
 * /export in a PsyClaw research workspace writes to .psyclaw/sessions/ instead of the project root
 * (user, 11-30: the session HTML sat next to the researcher's files). Outside a workspace Pi's default stays.
 */
/**
 * Skills served by MCP servers (11-30): PsyClaw reads skill:// resources through Pi's own MCP connections
 * (no second server process). Pi's built-in MCP extension keeps them private, so publish the function that
 * lists the connected servers with resources on globalThis for PsyClaw's extension.
 */
async function applyMcpResourceServersPatch(mcpIndexPath) {
  let content;
  try { content = await readFile(mcpIndexPath, "utf8"); } catch { return []; }
  const old = "const resourceServers = () => serversWithResources().flatMap((server) => (server.connection ? [server.connection] : []));";
  if (!content.includes(old) || content.includes("__psyclawMcpResourceServers")) return [];
  content = content.replace(old, `${old}\n        globalThis.__psyclawMcpResourceServers = resourceServers;`);
  await atomicReplace(mcpIndexPath, content, true);
  return ["MCP resource servers for PsyClaw"];
}

/**
 * Recommendations inside /mcp (12-01): the researcher manages MCP in one place, so Pi's server list gets two
 * PsyClaw entries at the end — 推荐 MCP and 生理信号能力包. Picking one closes Pi's page and opens PsyClaw's
 * (published on globalThis by PsyClaw's extension).
 */
const MCP_MENU_PATCHES = [
  {
    old: `                description: \`\${describeState(server)} · \${exposureOf(server.entry)} · \${server.entry.override ? "global, project override" : (server.entry.scope ?? server.entry.source)}\`,
            })),`,
    next: `                description: \`\${describeState(server)} · \${exposureOf(server.entry)} · \${server.entry.override ? "global, project override" : (server.entry.scope ?? server.entry.source)}\`,
            })).concat(typeof globalThis.__psyclawMcpPages === "function" ? globalThis.__psyclawMcpPages() : []),`,
  },
  {
    old: `                const name = await ui.menu(serversMenu, subscribe);
                if (!name)
                    return;`,
    next: `                const name = await ui.menu(serversMenu, subscribe);
                if (!name)
                    return;
                if (typeof name === "string" && name.startsWith("__psyclaw:")) {
                    globalThis.__psyclawMcpPageRequested = name;
                    return;
                }`,
  },
  {
    old: `                    if (ctx.mode === "tui")
                        await showMcpManager(ctx, (ui) => manage(ui, ctx));`,
    next: `                    if (ctx.mode === "tui") {
                        await showMcpManager(ctx, (ui) => manage(ui, ctx));
                        const page = globalThis.__psyclawMcpPageRequested;
                        globalThis.__psyclawMcpPageRequested = undefined;
                        if (page && typeof globalThis.__psyclawOpenMcpPage === "function")
                            await globalThis.__psyclawOpenMcpPage(page, ctx);
                    }`,
  },
];

async function applyMcpMenuPatches(mcpIndexPath) {
  let content;
  try { content = await readFile(mcpIndexPath, "utf8"); } catch { return []; }
  if (content.includes("__psyclawMcpPages")) return [];
  const applied = [];
  for (const { old, next } of MCP_MENU_PATCHES) {
    if (content.includes(old)) { content = content.replace(old, next); applied.push(`mcp menu: ${old.trim().slice(0, 30)}`); }
  }
  if (applied.length === MCP_MENU_PATCHES.length) await atomicReplace(mcpIndexPath, content, true);
  else return [];
  return applied;
}

async function applyExportPathPatch(exportPath) {
  let content;
  try { content = await readFile(exportPath, "utf8"); } catch { return []; }
  const applied = [];
  const importOld = 'import { existsSync, readFileSync, writeFileSync } from "fs";';
  if (content.includes(importOld)) {
    content = content.replace(importOld, 'import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";');
    applied.push("export-html import");
  }
  const dir = '(existsSync(".psyclaw/project.json") ? (mkdirSync(".psyclaw/sessions", { recursive: true }), ".psyclaw/sessions/") : "")';
  for (const name of ["sessionBasename", "inputBasename"]) {
    const old = `outputPath = \`\${APP_NAME}-session-\${${name}}.html\`;`;
    if (content.includes(old)) {
      content = content.replace(old, `outputPath = \`\${${dir}}\${APP_NAME}-session-\${${name}}.html\`;`);
      applied.push(`export path (${name})`);
    }
  }
  if (applied.length) await atomicReplace(exportPath, content, true);
  return applied;
}

async function applyModePatches(modePath) {
  let content = await readFile(modePath, "utf8");
  const applied = [];

  // Replace the entire generated block. The greedy range also repairs a module
  // that a previous build appended to, instead of declaring the banner twice.
  const dynamicBannerRegex = /(?:const (?:bannerCandidates|wideBannerVariants|BANNER_VARIANTS)[\s\S]*?const logo = \[[\s\S]*?\]\.join\("\\n"\);|const logo = (?:`[\s\S]*?`|\[[\s\S]*?\]\.join\("\\n"\)|theme\.bold[^;]*);)/g;
  const matches = [...content.matchAll(dynamicBannerRegex)];
  // Pi 1.x draws a two-line logo from components/pi-logo.js instead (patched in applyLogoPatches).
  const logoHeader = content.includes("piLogoLines()");
  if (matches.length !== 1 && !logoHeader) throw new Error(`Expected exactly one Pi startup banner, found ${matches.length}`);
  const currentMatch = matches.length === 1 ? matches[0] : undefined;
  if (currentMatch && currentMatch[0] !== PSYCLAW_DYNAMIC_BANNER) {
    content = `${content.slice(0, currentMatch.index)}${PSYCLAW_DYNAMIC_BANNER}${content.slice(currentMatch.index + currentMatch[0].length)}`;
    applied.push("const logo = ... [Updated Curated 4-Style psyclaw Banner Rotation Pool]");
  }

  // 静态字符串替换
  for (const { old, next } of MODE_PATCHES) {
    if (content.includes(old)) {
      content = content.replace(old, next);
      applied.push(old.slice(0, 48));
    }
  }
  if (applied.length > 0) {
    await atomicReplace(modePath, content, true);
  }
  return applied;
}

/**
 * Collapse the model's thinking/reasoning blocks by default.  Pi renders them
 * expanded unless `hideThinkingBlock` is set; PsyClaw flips the default so a
 * long thinking trace does not dominate the terminal.  Users can still expand
 * a block with the `app.thinking.toggle` key binding, and an explicit
 * `hideThinkingBlock` value in settings.json always wins.
 */
const SETTINGS_PATCHES = [
  {
    old: "return this.settings.hideThinkingBlock ?? false;",
    next: "return this.settings.hideThinkingBlock ?? true;",
  },
];

// Pi 1.x keeps setting defaults in core/settings-defaults.js.
const SETTINGS_DEFAULTS_PATCHES = [
  { old: "    hideThinkingBlock: false,", next: "    hideThinkingBlock: true," },
  // 11-30: skills are not listed as /skill:<name> commands; PsyClaw lists the researcher's own skills as
  // /<name> and maps a typed /<name> to the skill. A typed /skill:<name> still works.
  { old: "    enableSkillCommands: true,", next: "    enableSkillCommands: false," },
];

// Pi 1.x: the header shows a two-line logo (the version beside the top line, key hints beside the bottom
// line) and hides itself under quietStartup. PsyClaw shows its own name there and keeps the header.
// The PsyClaw mark and wordmark (11-30). Mark: a pixel ψ drawn as forking paths — the stem in the accent
// (what you decide), the side branches in the second tone (what PsyClaw proposes). Wordmark: the 0.33
// two-row block letters, accent → second tone. Colors come from the active theme, so /prefs palettes apply.
// Line 1 is followed by the version, the last line by the key hints (Pi's header layout, patched for three lines).
const PSYCLAW_LOGO_LINES = `export function piLogoLines() {
    const mode = theme.getColorMode();
    const rgbOf = (key, fallback) => {
        const m = /38;2;(\\d+);(\\d+);(\\d+)m/.exec(theme.getFgAnsi(key));
        return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : fallback;
    };
    const you = rgbOf("accent", [139, 147, 255]);
    const psy = rgbOf("customMessageLabel", [185, 167, 247]);
    const fg = (c) => foregroundAnsi(rgbColor(c[0], c[1], c[2]), mode);
    const paint = (row) => {
        const cells = Array.from(row);
        const last = Math.max(1, cells.length - 1);
        return cells.map((cell, i) => cell === " " ? cell
            : \`\${fg(you.map((v, j) => Math.round(v + (psy[j] - v) * (i / last))))}\${cell}\`).join("");
    };
    // 12-01: three rows (6 pixels) instead of two, letters 5 columns wide, so the name reads at a glance.
    // The ψ stem (middle column) is the accent, the branches the second tone.
    const markRows = ["█ █ █", "▀▄█▄▀", "  █  "];
    const mark = markRows.map((row) => Array.from(row).map((cell, i) => cell === " " ? cell : \`\${fg(i === 2 ? you : psy)}\${cell}\`).join(""));
    const letters = [
        "█▀▀▀▄ ▄▀▀▀▀ ▀▄ ▄▀ ▄▀▀▀▀ █     ▄▀▀▀▄ █   █",
        "█▀▀▀   ▀▀▀▄   █   █     █     █▀▀▀█ █ ▄ █",
        "█     ▄▄▄▄▀   █   ▀▄▄▄▄ █▄▄▄▄ █   █ █▀ ▀█",
    ];
    return letters.map((row, i) => \`\\x1b[1m\${mark[i]}   \${paint(row)}\${RESET}\`);
}`;
const PSYCLAW_WORDMARK = `export function piWordmark() {
    return \`\${theme.getFgAnsi("accent")}ψ PsyClaw\${RESET}\`;
}`;
const HEADER_PATCHES = [
  // 12-02: one "/" list (src/i18n.ts): descriptions in the chosen language and grouped, aliases unlisted,
  // listed in the table's order; the list is rebuilt when the language changes.
  {
    old: "        return new CombinedAutocompleteProvider([...slashCommands, ...templateCommands, ...extensionCommands, ...skillCommandList], this.sessionManager.getCwd(), this.fdPath);",
    next: `        const psyclawHidden = globalThis.__psyclawHiddenCommands;
        const psyclawRank = (name) => globalThis.__psyclawCommandRank?.(name) ?? 9999;
        const psyclawCommands = [...slashCommands, ...templateCommands, ...extensionCommands, ...skillCommandList]
            .filter((command) => !psyclawHidden?.has?.(command.name))
            .map((command) => {
            const original = command.description;
            return Object.defineProperty({ ...command }, "description", { enumerable: true, get: () => globalThis.__psyclawCommandText?.(command.name, original) ?? original });
        })
            .sort((a, b) => psyclawRank(a.name) - psyclawRank(b.name));
        return new CombinedAutocompleteProvider(psyclawCommands, this.sessionManager.getCwd(), this.fdPath);`,
  },
  {
    old: "    setupAutocompleteProvider() {\n        let provider",
    next: "    setupAutocompleteProvider() {\n        globalThis.__psyclawRefreshAutocomplete = () => this.setupAutocompleteProvider();\n        globalThis.__psyclawOpenPiSettings = () => this.showSettingsSelector();\n        let provider",
  },
  {
    old: '            if (text === "/settings") {\n                this.showSettingsSelector();',
    next: '            if (text === "/pi-settings") {\n                this.showSettingsSelector();',
  },
  {
    // 12-02: the logo has three lines; under it, flush left: version and lab, links, then the key hints.
    old: "const [top, bottom] = piLogoLines();",
    next: 'const logoLines = piLogoLines(), top = logoLines[0], bottom = logoLines.slice(1).join("\\n");',
  },
  {
    // The header shows PsyClaw's version (psyclaw.mjs sets PSYCLAW_VERSION), not the bundled Pi's.
    old: 'theme.fg("dim", `v${this.version}`)',
    next: 'theme.fg("dim", `v${process.env.PSYCLAW_VERSION ?? this.version}`)',
    all: true,
  },
  {
    // 12-01 (after the version patch above): under the wordmark, aligned with the letters: the version and the lab
    // (CCPL, Institute of Psychology, CAS), then the project and lab links (OSC 8, clickable where the terminal supports it).
    old: 'return `${top} ${theme.fg("dim", `v${process.env.PSYCLAW_VERSION ?? this.version}`)}\\n${bottom} ${hints}`;',
    next: 'return `${logoLines.join("\\n")}\\n${theme.fg("dim", `v${process.env.PSYCLAW_VERSION ?? this.version} · ${globalThis.__psyclawT?.("lab") ?? "中国科学院心理研究所计算网络心理实验室（CCPL）"}`)}\\n${theme.fg("accent", "\\x1b]8;;https://github.com/Exekiel179/psyclaw\\x1b\\\\github.com/Exekiel179/psyclaw\\x1b]8;;\\x1b\\\\")}${theme.fg("dim", " · ")}${theme.fg("accent", "\\x1b]8;;https://ccpl.psych.ac.cn/\\x1b\\\\ccpl.psych.ac.cn\\x1b]8;;\\x1b\\\\")}\\n${hints}`;',
  },
  {
    old: "return this.options.verbose === true || this.settingsManager.getQuietStartup() !== true;",
    next: "return true; // PsyClaw keeps its header even when quietStartup hides inventories",
  },
];

// 12-02: PsyClaw's folded tool rows draw themselves (renderShell "self", src/tui/quiet-work.ts) as one line each;
// Pi puts a blank line before every self-drawn row, which doubled the height of a run of tool calls.
const TOOL_ROW_PATCHES = [
  {
    old: `            if (contentLines.length > 0) {
                lines.push("");
                // Append in a loop`,
    next: `            if (contentLines.length > 0) {
                // PsyClaw: no blank line before a self-drawn tool row
                // Append in a loop`,
  },
];

async function applyLogoPatches(pkgDir) {
  const applied = [];
  const toolPath = join(pkgDir, "dist", "modes", "interactive", "components", "tool-execution.js");
  try {
    let tool = await readFile(toolPath, "utf8");
    let changed = false;
    for (const { old, next: n } of TOOL_ROW_PATCHES) if (tool.includes(old)) { tool = tool.replace(old, n); changed = true; }
    if (changed) { await atomicReplace(toolPath, tool, true); applied.push("tool rows: no blank line before self-drawn rows"); }
  } catch { /* Pi 0.84: no such file */ }
  const logoPath = join(pkgDir, "dist", "modes", "interactive", "components", "pi-logo.js");
  let logo;
  try { logo = await readFile(logoPath, "utf8"); } catch { return applied; } // Pi 0.84: no such file
  const next = logo
    .replace(/export function piLogoLines\(\) \{[\s\S]*?\n\}/, PSYCLAW_LOGO_LINES)
    .replace(/export function piWordmark\(\) \{[\s\S]*?\n\}/, PSYCLAW_WORDMARK);
  if (next !== logo) { await atomicReplace(logoPath, next, true); applied.push("ψ PsyClaw logo"); }
  const modePath = join(pkgDir, "dist", "modes", "interactive", "interactive-mode.js");
  let mode = await readFile(modePath, "utf8");
  let headerChanged = false;
  for (const { old, next: n, all } of HEADER_PATCHES) if (mode.includes(old)) { mode = all ? mode.replaceAll(old, n) : mode.replace(old, n); headerChanged = true; applied.push(`header: ${old.slice(0, 40)}`); }
  if (headerChanged) await atomicReplace(modePath, mode, true);
  const defaultsPath = join(pkgDir, "dist", "core", "settings-defaults.js");
  try {
    let defaults = await readFile(defaultsPath, "utf8");
    let changed = false;
    for (const { old, next: n } of SETTINGS_DEFAULTS_PATCHES) if (defaults.includes(old)) { defaults = defaults.replace(old, n); changed = true; }
    if (changed) { await atomicReplace(defaultsPath, defaults, true); applied.push("settings defaults (thinking collapsed, no /skill: list)"); }
  } catch { /* Pi 0.84: defaults live in settings-manager.js */ }
  return applied;
}

// PsyClaw owns model and provider setup through its own /model (11-30: /provider merged in). Keep Pi's authentication
// implementation available underneath, but do not expose its lower-level
// /login and /logout commands in autocomplete or command help.
// 11-30: also out of the "/" list — /bug reports to Pi's developers and /changelog shows Pi's notes (not
// PsyClaw's), /share uploads the session to a third party, and the rest are developer tools.
// 12-01: /tree is back — with file rewind, going back in the conversation can bring the files back too.
const HIDDEN_PI_COMMANDS = ["login", "logout", "model", "bug", "changelog", "share", "import", "clone", "scoped-models"];

async function applySlashCommandPatches(slashCommandsPath) {
  let content = await readFile(slashCommandsPath, "utf8");
  const applied = [];
  for (const name of HIDDEN_PI_COMMANDS) {
    const commandPattern = new RegExp(
      `^\\s*\\{ name: "${name}", description: [^\\n]+\\},\\r?\\n`,
      "m",
    );
    if (commandPattern.test(content)) {
      content = content.replace(commandPattern, "");
      applied.push(`hide /${name}`);
    }
  }
  // 12-02: Pi's settings page moves to the unlisted /pi-settings; /settings is PsyClaw's page (src/i18n.ts).
  const piSettings = '{ name: "settings", description: "Open settings menu" }';
  if (content.includes(piSettings)) {
    content = content.replace(piSettings, '{ name: "pi-settings", description: "Open settings menu" }');
    applied.push("/settings -> /pi-settings");
  }
  if (applied.length > 0) {
    await atomicReplace(slashCommandsPath, content, true);
  }
  return applied;
}

async function applySettingsPatches(settingsManagerPath) {
  let content = await readFile(settingsManagerPath, "utf8");
  const applied = [];
  for (const { old, next } of SETTINGS_PATCHES) {
    if (content.includes(old)) {
      content = content.replace(old, next);
      applied.push(old.slice(0, 48));
    }
  }
  if (applied.length > 0) {
    await atomicReplace(settingsManagerPath, content, true);
  }
  return applied;
}

export const FOOTER_PATCHES = [
  {
    old: `        else {
            contextPercentStr = contextPercentDisplay;
        }
        statsParts.push(contextPercentStr);
        if (areExperimentalFeaturesEnabled()) {`,
    next: `        else {
            contextPercentStr = contextPercentDisplay;
        }
        statsParts.push(contextPercentStr);
        const modeStatus = this.footerData.getExtensionStatuses().get("mode");
        if (modeStatus) {
            statsParts.push(sanitizeStatusText(modeStatus));
        }
        if (areExperimentalFeaturesEnabled()) {`,
  },
  {
    old: `        // Add extension statuses on a single line, sorted by key alphabetically
        const extensionStatuses = this.footerData.getExtensionStatuses();
        if (extensionStatuses.size > 0) {
            const sortedStatuses = Array.from(extensionStatuses.entries())
                .sort(([a], [b]) => a.localeCompare(b))
                .map(([, text]) => sanitizeStatusText(text));
            const statusLine = sortedStatuses.join(" ");
            // Truncate to terminal width with dim ellipsis for consistency with footer style
            lines.push(truncateToWidth(statusLine, width, theme.fg("dim", "...")));
        }`,
    next: `        // Add extension statuses on a single line, sorted by key alphabetically
        const extensionStatuses = this.footerData.getExtensionStatuses();
        if (extensionStatuses.size > 0) {
            const sortedStatuses = Array.from(extensionStatuses.entries())
                .filter(([key]) => key !== "mode")
                .sort(([a], [b]) => a.localeCompare(b))
                .map(([, text]) => sanitizeStatusText(text));
            if (sortedStatuses.length > 0) {
                const statusLine = sortedStatuses.join(" ");
                // Truncate to terminal width with dim ellipsis for consistency with footer style
                lines.push(truncateToWidth(statusLine, width, theme.fg("dim", "...")));
            }
        }`,
  },
];

export function applyFooterPatchesToContent(content) {
  let patched = content;
  let appliedCount = 0;
  const isCrlf = content.includes("\r\n");
  for (const { old, next } of FOOTER_PATCHES) {
    const targetOld = isCrlf ? old.replace(/\r?\n/g, "\r\n") : old;
    const targetNext = isCrlf ? next.replace(/\r?\n/g, "\r\n") : next;
    if (patched.includes(targetOld)) {
      patched = patched.replace(targetOld, targetNext);
      appliedCount++;
    }
  }
  return { content: patched, applied: appliedCount > 0, appliedCount };
}

async function applyFooterPatches(footerPath) {
  const content = await readFile(footerPath, "utf8");
  const result = applyFooterPatchesToContent(content);
  if (result.applied) {
    await atomicReplace(footerPath, result.content, true);
  }
  return result.appliedCount;
}

const MANAGED_TOOL_DOWNLOAD_GUARD = `    // PsyClaw supplies Node-based find/grep fallbacks. Keep PATH tools when
    // present, but never fetch optional binaries from GitHub during startup.
    return undefined;`;

/** Repair a runtime previously modified by PsyClaw 0.27.20. Fresh Pi installs are unchanged. */
export function restoreManagedToolDownloads(content) {
  if (!content.includes(MANAGED_TOOL_DOWNLOAD_GUARD)) return { content, applied: false };
  return { content: content.replace(`\n${MANAGED_TOOL_DOWNLOAD_GUARD}`, ""), applied: true };
}

async function restoreManagedToolManager(toolsManagerPath) {
  const current = await readFile(toolsManagerPath, "utf8");
  const result = restoreManagedToolDownloads(current);
  if (result.applied) await atomicReplace(toolsManagerPath, result.content, true);
  return result.applied;
}

async function applyMarkdownLinkPatch() {
  let tuiEntry;
  try { tuiEntry = import.meta.resolve("@earendil-works/pi-tui"); } catch { return []; }
  const tuiPkgDir = dirname(dirname(fileURLToPath(tuiEntry)));
  const mdPath = join(tuiPkgDir, "dist", "components", "markdown.js");
  let content;
  try { content = await readFile(mdPath, "utf8"); } catch { return []; }
  let changed = false;
  const importOld = 'import { getCapabilities, hyperlink, isImageLine } from "../terminal-image.js";';
  const importNext = 'import { resolve as _psyclawResolve } from "node:path";\nimport { pathToFileURL as _psyclawFileURL } from "node:url";\nimport { getCapabilities, hyperlink, isImageLine } from "../terminal-image.js";';
  if (content.includes(importOld) && !content.includes("_psyclawFileURL")) {
    content = content.replace(importOld, importNext);
    changed = true;
  }
  const linkOld = "result += hyperlink(styledLink, token.href) + stylePrefix;";
  const linkNext = 'const _psyclawHref = typeof token.href === "string" && !/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(token.href) && !token.href.startsWith("#") ? _psyclawFileURL(_psyclawResolve(process.cwd(), token.href)).href : (typeof token.href === "string" && token.href.startsWith("file://") && /[\\s\\u0080-\\uffff]/.test(token.href) ? encodeURI(token.href) : token.href);\n                        result += hyperlink(styledLink, _psyclawHref) + stylePrefix;';
  if (content.includes(linkOld)) {
    content = content.replace(linkOld, linkNext);
    changed = true;
  }
  if (!changed) return [];
  await atomicReplace(mdPath, content, true);
  return ["markdown: resolve local file links to file:// URLs for OSC 8"];
}

export async function rebrandPiRuntime(options = {}) {
  const entry = import.meta.resolve("@earendil-works/pi-coding-agent");
  const pkgDir = dirname(dirname(fileURLToPath(entry)));
  const pkgPath = join(pkgDir, "package.json");
  const modePath = join(pkgDir, "dist", "modes", "interactive", "interactive-mode.js");
  const settingsManagerPath = join(pkgDir, "dist", "core", "settings-manager.js");
  const slashCommandsPath = join(pkgDir, "dist", "core", "slash-commands.js");
  const toolsManagerPath = join(pkgDir, "dist", "utils", "tools-manager.js");
  const footerPath = join(pkgDir, "dist", "modes", "interactive", "components", "footer.js");

  const pkgResult = await patchPackageJson(pkgPath);
  const applied = await applyModePatches(modePath);
  const settingsApplied = await applySettingsPatches(settingsManagerPath);
  const footerApplied = await applyFooterPatches(footerPath);
  const commandApplied = await applySlashCommandPatches(slashCommandsPath);
  const managedToolsRestored = await restoreManagedToolManager(toolsManagerPath);
  applied.push(...await applyLogoPatches(pkgDir));
  applied.push(...await applyExportPathPatch(join(pkgDir, "dist", "core", "export-html", "index.js")));
  applied.push(...await applyMcpResourceServersPatch(join(pkgDir, "dist", "extensions", "mcp", "index.js")));
  applied.push(...await applyMcpMenuPatches(join(pkgDir, "dist", "extensions", "mcp", "index.js")));
  applied.push(...await applyMarkdownLinkPatch());

  if (!options.quiet) {
    process.stdout.write(
      `psyclaw rebrand: piConfig ${pkgResult.applied ? "applied" : "already set"} · ${applied.length > 0 ? `patched ${applied.length} display string(s)` : "display strings already patched"} · ${settingsApplied.length > 0 ? `patched ${settingsApplied.length} setting default(s)` : "settings already patched"} · ${footerApplied > 0 ? `patched ${footerApplied} footer component(s)` : "footer already patched"} · ${commandApplied.length > 0 ? `hidden ${commandApplied.length} Pi command(s)` : "Pi commands already filtered"} · ${managedToolsRestored ? "restored managed-tool downloads" : "managed-tool downloads unchanged"} (${pkgDir})\n`,
    );
    if (applied.length > 0) {
      for (const label of applied) {
        process.stdout.write(`  - ${label}…\n`);
      }
    }
    if (settingsApplied.length > 0) {
      for (const label of settingsApplied) {
        process.stdout.write(`  - ${label}…\n`);
      }
    }
    if (footerApplied > 0) {
      process.stdout.write(`  - mode status inline with context auto indicator…\n`);
    }
    if (commandApplied.length > 0) {
      for (const label of commandApplied) {
        process.stdout.write(`  - ${label}…\n`);
      }
    }
  }
}

const invokedPath = process.argv[1] ? resolve(process.argv[1]) : "";
if (invokedPath === fileURLToPath(import.meta.url)) {
  rebrandPiRuntime().catch((error) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}
