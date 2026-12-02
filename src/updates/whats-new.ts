/**
 * What's new: a short notice the first time an interactive session starts on a
 * new version. The last version shown is kept in the agent directory, so each
 * version is announced once per machine. Headless runs never show it.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

/**
 * User-facing notes per version, newest first. Versions without an entry stay quiet. A preview
 * (0.34.0-preview.6) shows its own entry if it has one, else the entry of the release it previews (0.34.0).
 */
export const WHATS_NEW: Record<string, readonly string[]> = {
  "0.34.0": [
    "界面更安静：工具过程折叠成一行（ctrl+o 展开），工作行显示正在做什么和已用时间",
    "先问清你想做什么，一次只要一种回答；开工前打开审阅面板，每条决定都能看依据、同意或改选，不强制；● 你定的 ○ PsyClaw 提的 ◐ 惯例，随时 /review",
    "不再需要 /init：文件夹用到才建，日志和记录收进 .psyclaw/，散落的数据可一键移进 data/raw/",
    "“/”命令按研究、扩展、会话、系统分组，说明统一成中文，/lang 可切换英文；设置都在 /settings（内核设置在“高级”里）；skill 直接输入 /名字 调用",
    "新配色靛紫，/settings 里可换暖金或冰蓝；MCP 服务器自带的 skill（如 MNE-MCP 0.5.0）直接从服务器读",
    "回退对话时文件也能回退：/fork 或 /tree 回到之前某一步，会问要不要把文件一起恢复（快照存在 .psyclaw/，不碰你自己的 git）",
  ],
  "0.33.1": [
    "提供新的交互模式 prior。按 Shift+Tab 可切到先回忆；批准后的分析以已定稿方案为准",
  ],
  "0.33.0": [
    "提供新的交互模式 prior。按 Shift+Tab 可切到先回忆；批准后的分析以已定稿方案为准",
  ],
  "0.32.0": [
    "新增 prior 模式：先按假设回忆，再解锁数据；分析方案由脚本开头的带标签常量生成",
    "按 Shift+Tab 可切到 prior。核心问题逐张问，技术设置一次确认；α、单双尾、多重比较和支持规则直接声明，不拿来问",
    "prior 里不调用 skill。批准后按你的选择改脚本并直接运行，然后回到普通对话，这时可以使用 skill",
    "批准后的对话只记已定稿方案。后续分析按这份方案走，不再重开回忆和选项卡",
  ],
  "0.31.5": [
    "/init 参数用法错误时只提示用法，不再当成失败上报",
  ],
  "0.31.4": [
    "修复了一些已知错误（文件写入、面板请求失败与部分遥测噪声）",
  ],
  "0.31.3": [
    "修复任务超时问题：耗时计算先小规模计时，慢脚本只重跑改动部分，并提示重复的完整重跑",
    "优化学术决策细节：方案中逐项记录分析决策点及其依据，结果判定规则在跑结局模型前锁定；需要研究者意图的选择会先问你，无人审批时把替代方案作为敏感性分析一并报告",
  ],
};

export function notesFor(version: string, notes: Record<string, readonly string[]> = WHATS_NEW): readonly string[] | undefined {
  const exact = notes[version];
  if (exact?.length) return exact;
  const base = /^(\d+\.\d+\.\d+)-[0-9A-Za-z.-]+$/.exec(version)?.[1];
  const previewed = base ? notes[base] : undefined;
  return previewed?.length ? previewed : undefined;
}

export function formatWhatsNew(version: string, notes: readonly string[]): string {
  return [`PsyClaw 已更新到 v${version}：`, ...notes.map((note) => `· ${note}`)].join("\n");
}

/**
 * Notice text when `version` has notes and has not been shown yet; records the
 * version as seen either way so the notice appears at most once.
 */
export async function takeWhatsNew(
  version: string,
  statePath: string,
  notes: Record<string, readonly string[]> = WHATS_NEW,
): Promise<string | undefined> {
  const entry = await takeWhatsNewNotes(version, statePath, notes);
  return entry ? formatWhatsNew(version, entry) : undefined;
}

/** The notes to show once for `version` (see takeWhatsNew), as a list for the startup banner. */
export async function takeWhatsNewNotes(
  version: string,
  statePath: string,
  notes: Record<string, readonly string[]> = WHATS_NEW,
): Promise<readonly string[] | undefined> {
  let lastSeen: unknown;
  try {
    lastSeen = (JSON.parse(await readFile(statePath, "utf8")) as { lastSeenVersion?: unknown }).lastSeenVersion;
  } catch { /* first run or unreadable state */ }
  if (lastSeen === version) return undefined;
  try {
    await mkdir(dirname(statePath), { recursive: true });
    await writeFile(statePath, `${JSON.stringify({ lastSeenVersion: version }, null, 2)}\n`, "utf8");
  } catch {
    return undefined; // without a record the notice would repeat every session
  }
  return notesFor(version, notes);
}
