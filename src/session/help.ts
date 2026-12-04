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
    subtitle: "两种模式 · AI 核查 · 强制人审",
    modes: [
      {
        id: "basic",
        label: "基础",
        hint: "basic",
        blurb: "普通智能体：直接按你说的做；skill、MCP、工具都能用，数据保护照常生效，没有确认卡和审批关卡。",
      },
      {
        id: "research",
        label: "研究",
        hint: "research",
        blurb: "PsyClaw 研究流程：分析和写作在同一个对话里；该你定的逐项确认，方案批准后才跑正式分析，定稿前 AI 核查加人审。",
      },
    ],
    thinking: "思考深度：Ctrl+Shift+T（多数终端比 Ctrl+Shift+Tab 更可靠）",
    steps: [
      "进入研究模式或第一次做分析时，PsyClaw 会问是否在这里建立研究工作区。",
      "Shift+Tab 在基础模式和研究模式之间切换。有工作区的文件夹默认进研究模式。",
      "研究模式下直接说要分析什么：逐项确认每个子分析，全部定好后回复「可以」即批准方案并开始执行。",
      "AI 核对（快查 / 全查）直接说，模型会先问你；收尾人审仍由 Panel「核实」/选择框。",
      "人审通过后自动写入交接（notes/HANDOFF.md）；之后直接说要做文献、初稿或审稿。",
    ],
    commands: [
      { group: "研究", cmd: "/secret", blurb: "数据文件只许脚本读（模型读不到内容）；消息里写 @文件:s 同样有效，输入框里会换成红色" },
      { group: "工作台", cmd: "/panel", blurb: "打开科研工作台" },
      { group: "工作台", cmd: "/help", blurb: "打开本页" },
      { group: "能力", cmd: "/skill", blurb: "Skill：推荐与管理" },
      { group: "能力", cmd: "/plugin", blurb: "插件：推荐与管理" },
      { group: "能力", cmd: "/brain", blurb: "PsyClaw 记住了什么" },
      { group: "能力", cmd: "/learn", blurb: "教 PsyClaw 记住持久规则或复盘当前对话（/learn <要求>，/learn list，/learn remove）" },
      { group: "配置", cmd: "/model", blurb: "选择模型；最后一项添加或配置模型服务" },
      { group: "配置", cmd: "/prefs", blurb: "设置页：宠物、匿名遥测、方案是否要你批准" },
      { group: "配置", cmd: "/mcp", blurb: "MCP 服务器：连接、登录、启用；列表末尾有推荐 MCP 和生理信号能力包" },
      { group: "其他", cmd: "/export", blurb: "导出会话（Pi 自带）" },
    ],
    notes: [
      "斜杠命令只留打开页面和设置的几个；分析、核对、审稿、建规则等直接说。",
      "AI 核对（快查 / 全查）由模型先问你再做；人审由收尾门禁自动要求（Panel/选择框）。",
      "analysis / academic 收尾前须人审；交接与定稿会拦。",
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
