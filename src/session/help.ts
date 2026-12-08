/**
 * In-session /help: open the Panel「使用速览」page. Terminal gets a short tip only.
 * Slash surface is Codex-style: bare command, or command + trailing free text.
 */

export type SessionHelpDocument = {
  title: string;
  subtitle: string;
  modes: Array<{ id: string; label: string; blurb: string; hint: string }>;
  thinking: string;
  steps: string[];
  commands: Array<{ cmd: string; blurb: string; group?: string }>;
  notes: string[];
};

export function sessionHelpDocument(): SessionHelpDocument {
  return {
    title: "使用速览",
    subtitle: "三步跑完研究分析 · 全程可追溯 · 一键导出复现包",
    modes: [
      {
        id: "research",
        label: "研究（默认）",
        hint: "research",
        blurb: "科研主流程：先对齐问题与方法决定，批准后再运行正式分析，收尾经 AI 核查与人审，自动留存做法对照与决策轨迹。",
      },
      {
        id: "basic",
        label: "基础",
        hint: "basic",
        blurb: "普通智能体：直接按你说的做，无确认卡和审批门禁；适合快速画图、改脚本或调用外部重型 Skill（Shift+Tab 随时切换）。",
      },
    ],
    thinking: "思考深度：Ctrl+Shift+T（多数终端比 Ctrl+Shift+Tab 更可靠）",
    steps: [
      "放数据、提问题：把数据放进项目，直接用自然语言说想分析什么（无需记命令；有工作区的目录默认进入研究模式）。",
      "对齐意图与方案：关键方法选择会逐项向你确认，全部定好后回复「可以」再运行正式分析；随时可用 /review 复核或改选。",
      "核查并一键打包：收尾经 AI 核查与人审确认后自动生成交接；输入 /pack 打包可直接发送复现的 ZIP（含原始数据、脚本、结果、防篡改审计与 HTML 透明复现包），也可在 /panel「复现包」直接查看。",
    ],
    commands: [
      { group: "核心常用", cmd: "/pack", blurb: "打包可复现分析包（原始数据 + 脚本 + 结果 + 防篡改审计 + HTML 复现网页 / Word）" },
      { group: "核心常用", cmd: "/review", blurb: "随时审阅或改选本轮分析方案的每条决定与依据" },
      { group: "核心常用", cmd: "/panel", blurb: "打开图形化科研工作台（直接查看透明复现包、防篡改审计、报告与设置）" },
      { group: "核心常用", cmd: "/model", blurb: "切换或配置模型服务" },
      { group: "核心常用", cmd: "/help", blurb: "打开本速览页" },
      { group: "进阶扩展（按需使用）", cmd: "/secret", blurb: "标记数据文件只许脚本读（模型不可见原文）；消息中写 @文件:s 同样生效" },
      { group: "进阶扩展（按需使用）", cmd: "/skill", blurb: "按需安装与管理外部 Skill（内置流程已覆盖绝大多数科研分析，非必装）" },
      { group: "进阶扩展（按需使用）", cmd: "/brain", blurb: "查看与审阅 PsyClaw 记住的研究偏好与避坑经验" },
      { group: "进阶扩展（按需使用）", cmd: "/learn", blurb: "教 PsyClaw 记住持久规则（/learn <要求>，/learn list，/learn remove）" },
      { group: "进阶扩展（按需使用）", cmd: "/mcp", blurb: "连接外部 MCP 工具或生理信号能力包" },
      { group: "进阶扩展（按需使用）", cmd: "/plugin", blurb: "插件推荐与管理" },
      { group: "进阶扩展（按需使用）", cmd: "/settings", blurb: "设置页：宠物、匿名遥测、方案审批开关等（/prefs 同样有效）" },
    ],
    notes: [
      "新用户只需记住「直接提问题 → 确认方案 → /pack 一键导出」，其余进阶命令按需再用。",
      "分析、核查、查文献、改图、导出 Word/PPT 等都可以直接用自然语言说，不必背命令。",
      "完整说明见仓库 docs/使用白皮书.md。",
    ],
  };
}

/** Short terminal tip when Panel help is opened (or as fallback). */
export function formatSessionHelpBrief(url?: string): string {
  if (url) return `使用速览已在 Panel 打开：\n${url}`;
  return "使用速览请打开 Panel（/help 会自动跳转，或执行 /panel help）。";
}

/** Plain markdown fallback when Panel cannot start. */
export function formatSessionHelp(): string {
  const doc = sessionHelpDocument();
  const groups = new Map<string, Array<{ cmd: string; blurb: string }>>();
  for (const row of doc.commands) {
    const key = row.group || "其他";
    const list = groups.get(key) ?? [];
    list.push(row);
    groups.set(key, list);
  }
  const commandBlocks = [...groups.entries()].flatMap(([group, rows]) => [
    `### ${group}`,
    ...rows.map((row) => `- \`${row.cmd}\` — ${row.blurb}`),
    "",
  ]);
  return [
    `# ${doc.title}`,
    doc.subtitle,
    "",
    "## 两种模式（Shift+Tab）",
    ...doc.modes.map((mode) => `- **${mode.label}** (\`${mode.hint}\`)：${mode.blurb}`),
    "",
    doc.thinking,
    "",
    "## 建议流程",
    ...doc.steps.map((step, index) => `${index + 1}. ${step}`),
    "",
    "## 常用命令",
    ...commandBlocks,
    "## 说明",
    ...doc.notes.map((note) => `- ${note}`),
  ].join("\n");
}
