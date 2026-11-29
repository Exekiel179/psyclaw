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
      "可选：/init 或 /init <研究目标> 搭建工作区。",
      "Shift+Tab 在基础模式和研究模式之间切换。有工作区的文件夹默认进研究模式。",
      "研究模式下直接说要分析什么：逐项确认每个子分析，全部定好后回复「可以」即批准方案并开始执行。",
      "大段 `/check quick` / `/check full` 须人先同意再开；收尾人审仍由 Panel「核实」/选择框。",
      "人审通过后 /handoff 写入交接；直接继续文献、初稿或 /ars review。",
    ],
    commands: [
      { group: "研究", cmd: "/init [目标]", blurb: "初始化项目；尾随文本为研究目标" },
      { group: "研究", cmd: "/secret [文件|off 文件|list]", blurb: "数据文件只许脚本读（模型读不到内容）；消息里写 @文件:s 同样有效，输入框里会换成红色" },
      { group: "研究", cmd: "/plan [目标]", blurb: "查看或新建分析方案；逐项确认，全部定好后回「可以」即批准" },
      { group: "研究", cmd: "/handoff", blurb: "人审通过后写入 analysis/HANDOFF.md" },
      { group: "研究", cmd: "/check quick [焦点]", blurb: "过程性 AI 核对：数据/引文真实性/格式" },
      { group: "研究", cmd: "/check full [焦点]", blurb: "整体性 AI 验证：结果成立性、引文与方法合理性" },
      { group: "研究", cmd: "/ars brainstorm [主题]", blurb: "研究方向头脑风暴" },
      { group: "研究", cmd: "/ars grill [主题]", blurb: "逐题学术压力测试" },
      { group: "研究", cmd: "/ars review [说明]", blurb: "多角色模拟同行评审" },
      { group: "研究", cmd: "/ars loop [目标|stop]", blurb: "有界推进；附带 stop 请求停止" },
      { group: "工作台", cmd: "/panel [help]", blurb: "打开科研工作台" },
      { group: "工作台", cmd: "/help", blurb: "打开本页" },
      { group: "能力", cmd: "/skill [preference]", blurb: "打开 Skill 管理页；preference 查看或重置方法主题的 skill 选择" },
      { group: "能力", cmd: "/create <种类> <需求>", blurb: "创建项目级 skill / hook / rule / subagent" },
      { group: "能力", cmd: "/skill:<name>", blurb: "显式调用已启用技能" },
      { group: "能力", cmd: "/biosignal", blurb: "生理信号能力包：选型研究域并安装配置" },
      { group: "能力", cmd: "/agents [任务]", blurb: "浏览或运行 Subagent" },
      { group: "能力", cmd: "/ars [任务|doctor|stop]", blurb: "学术模式；尾随任务启动完整流程" },
      { group: "配置", cmd: "/provider [id]", blurb: "查看或切换 Provider；含「自定义 OpenAI 兼容接口」" },
      { group: "配置", cmd: "/mcp", blurb: "MCP 服务器：连接、登录、启用、工具可见方式" },
      { group: "配置", cmd: "/mcp-recommended", blurb: "推荐 MCP 目录：查看并安装" },
      { group: "配置", cmd: "/plugin", blurb: "打开 Plugin 管理页" },
      { group: "其他", cmd: "/export", blurb: "导出会话" },
      { group: "其他", cmd: "/prefs pet [on|off]", blurb: "启动横幅宠物" },
      { group: "其他", cmd: "/prefs telemetry [on|off]", blurb: "匿名产品遥测" },
    ],
    notes: [
      "斜杠命令只有十几个：同类功能放在一个命令下，用第一个词选子功能（如 /check quick、/ars grill、/prefs pet）。",
      "/check quick = 过程性 AI 核对；/check full = 整体性 AI 验证。人审由收尾门禁自动要求（Panel/选择框）。",
      "analysis / academic 收尾前须人审；/handoff 与定稿会拦。",
      "ARS / Nature / 写作与 analysis-plan、academic-grill 已随 npm 包提供。",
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
