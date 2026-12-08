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
  "0.35.1": [
    "新增目录改动追踪与防篡改审计（自动标注原始数据篡改、手改结果表等可疑改动），透明复现包支持在 /panel 工作台直接查看，/pack 一键打包原始数据、脚本与结果可直接发送复现，并精简新用户默认路径。",
  ],
  "0.35.0": [
    "分析流程更少打断、缓存更快、决策更清楚，提升大模型数据分析的统计效度。",
  ],
  "0.35.0-preview.10": [
    "分析报告改为正文加一个附录：正文用书面学术中文写，做法对照、决定核对、结果核查和可复现文件集中放在附录A–D",
    "报告第 1 节逐条列出研究问题标签（RQ1、RQ1a …），正文和附录都用这些标签",
    "方案里同一个选择只问一次：几个研究问题共用的选择合并成一项，数据已经定下的只说明、不再提问",
  ],
  "0.35.0-preview.7": [
    "决定核对（研究模式，默认开，/settings 可关）：分析完成后在后台把方案里你没定、按推荐做的选择换成其他做法重跑，贴出决定表，标明哪些选择会改变结论；目前支持 Python 分析脚本",
    "问卷和行为任务（逐试次反应时、正确率）数据的方案会先带上固定流程题（排除、剔除、计分等），没有事先设计时按写明来源的默认做法，并报告另一种做法的结果",
    "/settings 可以给小模型填 API key（默认 TypeSafe Jev），不用下载本机小模型；决定核对可以单独填一个 OpenAI 兼容的模型，不填就用当前对话的模型",
    "α、单双侧、多重比较由系统内置（双侧 .05，同一研究问题内用 Holm 校正），不再问你；参照组会问你",
  ],
  "0.35.0-preview.6": [
    "Panel 里的 CSV / TSV 文件显示成表格；点表头选中一列，会作为标签放到对话框上方，发送时写明是哪个文件的哪一列",
    "Panel 换成黑白简洁样式：浅灰侧栏、白底、黑色主按钮，颜色只留给状态提示",
  ],
  "0.35.0-preview.5": [
    "@c 文件夹里待整理的论文超过 20 篇时，先让你挑：按关键词（作者、年份或标题里的词）、最近添加的 20 篇、全部，或先不整理",
    "Panel 换了新样式：深色侧栏、纸色页面、衬线标题，强调色跟随你的配色；表格空着时的提示不再挤在第一列",
  ],
  "0.35.0-preview.4": [
    "输入 @c 弹出有论文的文件夹列表（含 Zotero 文献库），选中即整理；输入 @s 弹出数据文件列表，选中后这个文件只让分析脚本读",
    "把下载的论文放进项目的 papers/ 文件夹，PsyClaw 会问你要不要整理；选“先不”这次对话里不再为这几篇问",
    "本机小模型：同一时间只装一个，不会再因为重复点安装而失败；上次没装完的会重新开始，已下载的模型保留",
    "Panel 工作台：可以查看核对详情、知识库、学到的规则和记忆，也能删掉学到的规则",
  ],
  "0.35.0-preview.3": [
    "整理文献：写 @c 文件夹（或 @文件夹:c），把你自己下载的论文整理成文献图谱，同时记下每篇论文的研究方法，连原文当作常规、不说理由的做法也记下",
    "研究模式分析时，模型会先查整理好的文献和方法记录，再定假设方向、测量、协变量和检验；项目里没有相关文献时给出 Google Scholar 等检索链接，由你用自己的权限下载，PsyClaw 不替你下载",
    "输入 @ 选中文件后再输入 :，可以直接选 :s（只让脚本读）或 :c（整理这个文件夹的论文）",
    "谓词表可以扩展：在 psyclaw-knowledge/predicates.json 里加项目自己的关系类型",
  ],
  "0.35.0-preview.2": [
    "研究模式提交方案后，待你定的决定改成一题一题问：同一个研究问题的连着问，标明第几题、共几题；回车按推荐，可选“这题和剩下的都按推荐”“回到上一题”“别的做法（我来写）”",
    "答完后选“开始分析”会打开方案审阅面板再看一遍；中途按 Esc 停下，已答的保留，剩下的照旧在方案消息里回复",
  ],
  "0.34.3": [
    "本机小模型：Apple 芯片的 Mac 上会在后台安装一次（约 1.4 GB，许可 CC BY-NC 4.0），断网或额度用完时也能做判断；不想要可在 /settings → 本机小模型 卸载，以后不再自动安装",
    "精简命令行：旧的 init、evidence add、check-updates 等子命令已移除，检查更新用 psyclaw update --check",
  ],
  "0.34.2": [
    "/model 可以直接配置 Mistral、Groq、xAI、OpenRouter 等服务：选好模型后会请你填 API Key",
    "自定义 OpenAI 兼容接口可以存多个，各自有名称、密钥和模型，新加的不会覆盖旧的",
    "读报告、笔记和交接记录时保留全文；转述文件内容会说明出处，汇报结果时每个数都带上它的模型和条件",
    "Shift+Tab 只在基础和研究两种模式之间切换（分析模式已移除）",
  ],
  "0.34.1": [
    "新命令 /pack：把这一轮分析打成一个压缩包（脚本、结果、报告、决定记录、运行环境和重现说明）；数据默认不放，/secret 标记的文件始终不放",
    "/skill 页更清楚：分成“本机已有”和“推荐安装”两部分，每个 skill 标出来自哪个程序或用来做什么；内置和 MCP 服务器自带的 skill 不再列出",
  ],
  "0.34.0": [
    "研究模式先问清你想研究什么，再把分析方案逐条编号；● 你定的 ○ PsyClaw 提的 ◐ 惯例，每条都写明依据",
    "批准方案时打开审阅面板：逐条看依据和其他做法，可以同意或改选，不强制；也可以随时输入 /review 打开",
    "回退对话时文件也能一起回退：/fork 或 /tree 回到之前某一步（快照存在 .psyclaw/，不碰你自己的 git）",
    "界面更安静：工具过程每条一行，连续读文件合成一行；工作行显示正在做什么和已用时间",
    "“/”命令按研究、扩展、会话、系统分组，/lang 切换中文和英文；设置都在 /settings",
    "不再需要 /init：文件夹用到才建，记录收进 .psyclaw/；MCP 服务器自带的 skill（如 MNE-MCP）直接从服务器读",
    "内置知识库随安装包提供：写作、图表、APA 报告规范，以及哪些分析决定该问研究者",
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
