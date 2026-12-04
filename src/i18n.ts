/**
 * Interface language (12-02, user): one command list for Pi's built-in commands and PsyClaw's own, in one
 * language, grouped by what they are for, switched with /lang. Pi stays the engine; what the researcher sees
 * in the "/" list comes from this table (scripts/rebrand-pi.mjs makes Pi's list read it through globals).
 *
 * The language is kept in <agentDir>/psyclaw-lang.json (not settings.json, which Pi rewrites). Messages
 * PsyClaw writes into the conversation (plan message, review panel, notices) are Chinese for now.
 */
import { readFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { getAgentDir } from "@earendil-works/pi-coding-agent";

export type Lang = "zh" | "en";
export const LANGS: readonly Lang[] = ["zh", "en"];

const langPath = () => join(getAgentDir(), "psyclaw-lang.json");

export function activeLang(path = langPath()): Lang {
  try {
    const lang = (JSON.parse(readFileSync(path, "utf8")) as { lang?: unknown }).lang;
    return lang === "en" ? "en" : "zh";
  } catch {
    return "zh";
  }
}

export async function saveLang(lang: Lang, path = langPath()): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, `${JSON.stringify({ lang }, null, 2)}\n`, "utf8");
}

type Group = "research" | "extend" | "session" | "system";
const GROUP_TEXT: Record<Group, Record<Lang, string>> = {
  research: { zh: "研究", en: "Research" },
  extend: { zh: "扩展", en: "Extend" },
  session: { zh: "会话", en: "Session" },
  system: { zh: "系统", en: "System" },
};

/** Every listed command, in the order the "/" list shows them. */
export const COMMANDS: ReadonlyArray<{ name: string; group: Group; zh: string; en: string }> = [
  { name: "review", group: "research", zh: "审阅分析方案：每条决定的依据和其他做法，可同意或改选", en: "Review the analysis plan: each decision's basis and alternatives; agree or switch" },
  { name: "secret", group: "research", zh: "数据文件只许脚本读（/secret <文件>，/secret off <文件>，/secret list）", en: "Let only scripts read a data file (/secret <file>, /secret off <file>, /secret list)" },
  { name: "pack", group: "research", zh: "把这一轮分析打成一个压缩包（脚本、结果、报告、决定记录；数据可选）", en: "Pack this round of analysis into one zip (scripts, results, report, decision record; data optional)" },
  { name: "brain", group: "research", zh: "PsyClaw 记住了什么：知识、学到的偏好与规则（/brain review 确认偏好）", en: "What PsyClaw remembers: knowledge, preferences and rules (/brain review to confirm)" },
  { name: "learn", group: "research", zh: "记住一条持久规则或复盘当前对话（/learn <要求>，/learn list，/learn remove）", en: "Learn a persistent rule or distill this chat (/learn <rule>, /learn list, /learn remove)" },
  { name: "panel", group: "research", zh: "在浏览器里打开科研面板", en: "Open the research panel in the browser" },
  { name: "model", group: "extend", zh: "选择模型；添加或配置模型服务", en: "Choose a model; add or configure a model provider" },
  { name: "skill", group: "extend", zh: "Skill：本机已有的和推荐的，勾选要用的", en: "Skills: installed and recommended; choose which to use" },
  { name: "mcp", group: "extend", zh: "MCP 服务器：连接、登录、启用", en: "MCP servers: connect, sign in, enable" },
  { name: "plugin", group: "extend", zh: "插件：推荐与管理", en: "Plugins: recommended and installed" },
  { name: "new", group: "session", zh: "开始新会话", en: "Start a new session" },
  { name: "resume", group: "session", zh: "续接之前的会话", en: "Resume an earlier session" },
  { name: "fork", group: "session", zh: "从之前某条消息分出新会话（可连文件一起恢复）", en: "Fork from an earlier message (files can be restored too)" },
  { name: "tree", group: "session", zh: "回到对话里之前的某一步（可连文件一起恢复）", en: "Go back to an earlier step of the conversation (files can be restored too)" },
  { name: "compact", group: "session", zh: "压缩对话上下文", en: "Compact the conversation context" },
  { name: "export", group: "session", zh: "导出会话（默认 HTML，也可写 .html/.jsonl 路径）", en: "Export the session (HTML by default, or a .html/.jsonl path)" },
  { name: "copy", group: "session", zh: "复制最后一条回复", en: "Copy the last reply" },
  { name: "name", group: "session", zh: "给会话起名", en: "Name this session" },
  { name: "session", group: "session", zh: "会话信息和用量", en: "Session info and usage" },
  { name: "settings", group: "system", zh: "设置：配色、语言、方案是否要批准、遥测；高级里是内核设置", en: "Settings: palette, language, plan approval, telemetry; engine settings under Advanced" },
  { name: "lang", group: "system", zh: "切换界面语言（中文 / English）", en: "Switch the interface language (中文 / English)" },
  { name: "thinking", group: "system", zh: "设置思考强度", en: "Set the thinking level" },
  { name: "hotkeys", group: "system", zh: "全部快捷键", en: "All keyboard shortcuts" },
  { name: "trust", group: "system", zh: "保存对这个项目文件夹的信任", en: "Save the trust decision for this project folder" },
  { name: "reload", group: "system", zh: "重新加载快捷键、扩展、skill 和主题", en: "Reload keybindings, extensions, skills and themes" },
  { name: "help", group: "system", zh: "使用速览", en: "Quick guide" },
  { name: "quit", group: "system", zh: "退出 PsyClaw（也可以输入 /exit）", en: "Quit PsyClaw (/exit works too)" },
];

/** Commands that still work when typed but are not listed: aliases and Pi's own settings page. */
export const UNLISTED_COMMANDS: ReadonlySet<string> = new Set(["exit", "prefs", "pi-settings"]);

export function commandText(name: string, fallback: string | undefined, lang: Lang = activeLang()): string | undefined {
  const entry = COMMANDS.find((c) => c.name === name);
  if (!entry) return fallback;
  return `${GROUP_TEXT[entry.group][lang]} · ${entry[lang]}`;
}

export function commandRank(name: string): number {
  const i = COMMANDS.findIndex((c) => c.name === name);
  return i < 0 ? COMMANDS.length + 1 : i;
}

const TEXTS = {
  lab: { zh: "中国科学院心理研究所计算网络心理实验室（CCPL）", en: "CCPL, Institute of Psychology, Chinese Academy of Sciences" },
} as const;

export function text(key: keyof typeof TEXTS, lang: Lang = activeLang()): string {
  return TEXTS[key][lang];
}

/**
 * Hands the table to Pi's patched command list (scripts/rebrand-pi.mjs reads these globals) and asks Pi to
 * rebuild the list, so a language switch shows at once.
 */
export function installCommandTexts(lang: Lang = activeLang()): void {
  const g = globalThis as Record<string, unknown>;
  g.__psyclawCommandText = (name: string, fallback?: string) => commandText(name, fallback, lang);
  g.__psyclawCommandRank = commandRank;
  g.__psyclawHiddenCommands = UNLISTED_COMMANDS;
  g.__psyclawT = (key: keyof typeof TEXTS) => text(key, lang);
  const refresh = g.__psyclawRefreshAutocomplete;
  if (typeof refresh === "function") {
    try { (refresh as () => void)(); } catch { /* the list refreshes on the next start */ }
  }
}
