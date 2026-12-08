# Changelog

## 0.35.1-preview.3 - 2026-12-08（预览版，npm install -g psyclaw@preview）

- /pack 与 HTML 透明复现包彻底解耦：/pack 纯净打包原始数据、运行脚本与环境、结果产物及防篡改审计 ZIP（跳过 outputs/reproducibility_bundle.html），解压即可直接复现
- HTML 透明复现包独立由 /panel「复现包」工作台展示并保留独立离线网页文件

## 0.35.1-preview.2 - 2026-12-08（预览版，npm install -g psyclaw@preview）

- 新增目录级全量改动追踪与防篡改审计（.psyclaw/integrity.jsonl + integrity_audit.md）：自动追踪文件 SHA-256 指纹，实时标注原始数据修改/删除、手改统计结果表、绕过工具篡改审计记录及会话外改动等可疑行为
- HTML 透明复现包（outputs/reproducibility_bundle.html）新增「改动与防篡改审计」页签，并接入 /panel 科研工作台「复现包」页（/bundle 路由，既可在工作台直接查看，也保留离线独立网页文件）
- /pack 收口聚焦「直接发送、直接复现」：一键打包原始数据（/secret 仍受保护）、运行脚本与环境、结果产物、HTML 透明复现包与防篡改审计报告
- 推荐 Skill「文档与汇报」新增成熟开源学术 PPT 组合（Gabberflast/academic-pptx-skill、Anthropic 官方 pptx、K-Dense scientific-slides），移除内置弱版 PPT 模板

## 0.35.1-preview.1 - 2026-12-08（预览版，npm install -g psyclaw@preview）

- 新增 /pack 与 psyclaw_export_bundle 一键导出透明复现包：单文件离线 HTML 复现包（内嵌图表、结果表、做法对照、核查与脚本）、Word 学术报告（Pandoc + 内置 OpenXML 兜底）、16:9 学术 PPTX 组会/答辩幻灯片与 ZIP 复现打包
- 内置 4 套学术 PPTX 视觉主题（深海学术蓝、顶刊极简白、人文暖纸风、现代组会青灰）与卡片化/KPI/Assertion–Evidence 版式引擎（零 Python 依赖）
- 新增内置核心 Skill academic-pptx，并在报告与 Word 交付后自然衔接组会/答辩 PPT 生成服务
- 精简新用户默认路径与 /help 速览：收敛为 3 步核心流程与「核心常用 / 进阶扩展」两层命令结构

## 0.35.0 - 2026-12-07

- 分析流程更少打断、缓存更快、决策更清楚，提升大模型数据分析的统计效度
- 事前意图与方案对齐 + 事后做法对照与决定核对双端闭环，消除重复确认与流程元问题污染
- 研究模式 systemPrompt 前缀全程稳定 + 4 轮批量观测折叠，大幅提升 Prompt Cache 命中率
- 文献检索接入 OpenAlex 真实论文推荐与授权 OA 下载；多子图均衡排版防孤儿图，交付支持导出 Word
- 39 个轻量拆包科研 Skill 按 8 大分类整理，新增专用 psyclaw_install_skill 工具、外部 Skill 兼容桥接与纠错记忆、启动后台新版本提醒

## 0.35.0-preview.27 - 2026-12-07（预览版，npm install -g psyclaw@preview）

- 多子图排版硬规范：禁止最后一行孤零零只剩 1 个子图（如 13 图放 4×4 留 3 个空位），要求重选列数、按逻辑拆成两张图、用 GridSpec 居中或用共享图例/汇总框填满底行，并要求用 read 目视核查渲染后的 PNG

## 0.35.0-preview.26 - 2026-12-07（预览版，npm install -g psyclaw@preview）

- 新增专用 psyclaw_install_skill 工具（浅层稀疏检出 + 自动跳过演示大图 + SKILL.md 校验），模型一步完成 Skill 安装，不再编写临时安装脚本或反复找文件
- 新增启动后台新版本检查（每 12 小时缓存一次、3 秒超时、断网静默跳过），有新版时轻量提示执行 psyclaw update 升级
- 精简 0.35.0 更新横幅为一句话，突出「事前意图校准 + 事后做法对照与决定核对」降低意图债

## 0.35.0-preview.25 - 2026-12-07（预览版，npm install -g psyclaw@preview）

- /skill 管理页与研究模式下首次 /<外部skill> 点名调用时，清晰提示：专业能力型 Skill 在研究模式直接用，自带独立大流程的重型 Skill 可按 Shift+Tab 切基础模式原汁原味运行

## 0.35.0-preview.24 - 2026-12-07（预览版，npm install -g psyclaw@preview）

- 新增论文规划与写作黄金搭档 academic-paper-strategist 与 academic-paper-composer（按 strategist/ 与 composer/ 子目录轻量拆包）
- 将 lingzhi227/agent-research-skills 拆包出 6 个高价值子 Skill（excalidraw-skill、related-work-writing、novelty-assessment、rebuttal-writing、table-generation、idea-generation），并在 /plugin 保留原仓整包备用

## 0.35.0-preview.23 - 2026-12-07（预览版，npm install -g psyclaw@preview）

- 将 Yuan1z0825/nature-skills 拆包出 6 个轻量核心子 Skill（nature-figure、nature-social-science、nature-writing、nature-polishing、nature-paper2word、nature-paper2ppt），跳过 33MB 示例图秒装
- 统一整理全部推荐 Skill 为 8 大清晰分类（科研绘图、文献检索、论文写作、审稿与核验、文档与汇报、社科与方法、生理信号、效率工具），并在 /skill 挑选时精准匹配
- 在 /plugin 保留 nature-skills 与 K-Dense 原仓库整包备用并标注轻量拆包提示

## 0.35.0-preview.22 - 2026-12-07（预览版，npm install -g psyclaw@preview）

- 清理 /skill 推荐列表：移除 zotero-translators 与 scansci-pdf，并在通用 /skill 列表隐藏未安装的 MNE-MCP 配套子 Skill（保留 /biosignal 正常可用）
- 强化 Skill 安装拆包规则：优先 codeload 按子目录解压或 git sparse 浅克隆，跳过示例大图与演示输出，杜绝几十 MB 整仓克隆
- 保留 /plugin 作为底层扩展接口，但输入 /plugin 时优先提示使用更轻便的 /skill 与 /mcp

## 0.35.0-preview.21 - 2026-12-07（预览版，npm install -g psyclaw@preview）

- /skill 挑选提问改为「你想做什么？」，推荐下载严格按需求精准匹配（例如只说绘图就只推绘图类，不再混入文献类）
- 本机所有已安装的 Skill 即使未在 /skill 启用，也会显示在 / 自动补全里并支持直接 /<skill名> 点名注入（启用只控制后台自动提供给模型）

## 0.35.0-preview.20 - 2026-12-07（预览版，npm install -g psyclaw@preview）

- /skill 帮我挑选现在会自动预选匹配的未安装推荐 Skill（含文献检索与科研绘图类）并弹出勾选确认框，确认后一键批量下载安装并默认启用（也可直接 Esc 跳过）

## 0.35.0-preview.19 - 2026-12-07（预览版，npm install -g psyclaw@preview）

- 修复 /skill 帮我挑选与 /skill pick 写入已启用 Skill 后未自动触发资源重载（ctx.reload）导致未立即生效的问题

## 0.35.0-preview.18 - 2026-12-07（预览版，npm install -g psyclaw@preview）

- 修复 /skill 帮我挑选时无进度反馈导致看起来没动静的问题，增加实时挑选进度提示并将超时缩短至 12 秒
- 修复此前手动勾选过 Skill 后按方向挑选的结果未真正写入已启用列表的问题

## 0.35.0-preview.17 - 2026-12-07（预览版，npm install -g psyclaw@preview）

- 分析常驻提示新增：禁止叠加双重多重比较校正（如 Games–Howell/Tukey HSD 不再叠 Holm/Bonferroni），并在主模型旁同步记录分布/方差/独立性假设诊断摘要
- 分析流程提示补强：核查或研究者改选统计做法后，写最终报告前主动重跑一次做法对照，避免交付后再返工

## 0.35.0-preview.16 - 2026-12-07（预览版，npm install -g psyclaw@preview）

- 文献检索阶段与 /skill 按方向挑选时，自动推荐文献检索类（paper-lookup、scansci-pdf、paper2zotero、scholarbridge、literature-review）与科研绘图类（scientific-visualization、academic-figure-skill、figure-generation、beautify-chart）可选 Skill，并说明不安装也可以

## 0.35.0-preview.15 - 2026-12-07（预览版，npm install -g psyclaw@preview）

- 文献检索过滤低相关与非论文噪音，宁缺毋滥，并明确提醒与主题不贴合时直接忽略以免干扰分析方案
- 实质核查抓出并纠正真实统计/方法错误（如双重多重比较校正）时，自动写入本机 brain 避坑候选池，并在交付收尾提醒用 /brain review 确认
- 系统提示明确禁止在人审前反复手写 notes/HANDOFF.md，由交接流程在人审通过后自动生成一次

## 0.35.0-preview.14 - 2026-12-07（预览版，npm install -g psyclaw@preview）

- 文献检索接入 OpenAlex 真实论文推荐（标题、年份、DOI 链接与 OA 标记），支持经用户授权自动下载 OA PDF 到 papers/，非 OA 给出链接与存放提示
- 彻底消除 psyclaw_ask 原始调用泄漏，折叠静默内部软重试，去掉进度条假预计时间并精简状态文案
- 扩展流程性元问题过滤（文献检索、结果核查范围等），避免污染决定记录导致交付后重跑做法对照；决定核对自动兜底扫描 analysis/scripts/*.py
- 方案确认面板聚焦项自动换行显示完整内容，未勾选时首次 Enter 防误触提示；报告交付收尾增加导出 Word 文档选项
- /skill 管理页新增「帮我按研究方向挑选」快捷行与 p 快捷键，明确提示外部 Skill 不安装也可；新增 nature-review-studio 推荐条目与外部 Skill 兼容桥接及错误学习写入本机 brain

## 0.35.0-preview.13 - 2026-12-07（预览版，npm install -g psyclaw@preview）

- 研究模式 systemPrompt 与脑库索引在阶段切换时保持前缀不变，消除开场第 2 轮及切换研究阶段时的全量缓存失效
- 工具结果与重型参数改为每 4 轮批量折叠（batchTurns=4），减少连续读大文件时的局部缓存重写并提升前缀缓存命中率

## 0.35.0-preview.12 - 2026-12-07（预览版，npm install -g psyclaw@preview）

- 流程性提问与选择（AI 核对、下一步、人工核实等）不再写入分析决定记录，彻底避免做法对照误判过时与反复返工
- 人工核实卡片通过后自动完成人审与交接并将方案置为 completed，不再多轮追问
- psyclaw_data_profile 按文件 mtime 与 size 缓存全列结果，后续带 query 查询直接内存命中
- 移除过时的 No verdict rules recorded 误报，兼容 compare 的 RQ1→I1 映射，并自动降级纯序号 intent quote
- 修复 compare 建目录路径错误，脚本重定向日志失败时自动回传日志尾部，report-checklist 一步加载全文，macOS 提示使用 python3

## 0.35.0-preview.11 - 2026-12-07（预览版，npm install -g psyclaw@preview）

- 优化选择框边距、分隔线与折行对齐，将生硬提示改为「影响：」
- 补齐 data_profile 中文提示，将参考类似文献升级为独立交互步骤与可点击短链接
- 去掉答完待定项后多余的二次开始确认，直接进入方案审阅面板
- 人审确认改为与方案批准一致的语义判断（支持中英文自然确认，同时支持终端与 Panel）
- 做法对照过滤流程性元问题，避免补充核对询问后触发重复返工与改写报告

## 0.35.0-preview.10 - 2026-12-07（预览版，npm install -g psyclaw@preview）

- 分析报告改为正文加附录A–D（report-checklist 写作 skill），附录A 分析决定按步骤汇总
- 报告第 1 节逐条列出研究问题标签，代码检查覆盖
- 计划审阅找出问同一选择的计划点并打回合并一次；同一选择只问一次

## 0.35.0-preview.9 - 2026-12-06（预览版，npm install -g psyclaw@preview）

- 优化决定核对（ama2 / decisions）翻译、核查、重跑与回写流程
- 明确研究者后续改选以 by=researcher 覆盖旧记录，避免做法对照误标为改动
- 同步更新 skill-pick 后台挑选单测

## 0.35.0-preview.8 - 2026-12-06（预览版，npm install -g psyclaw@preview）

- 消除输入框回车路由延迟并增加轻量提交提示
- 折叠研究意图工具卡片，修复选择框文案截断与推荐标签重复
- 跨子问题自动去重合并并优化学术提问表达
- 审阅面板同意标记右对齐变色，思考区报错克制化并增加等待阶段与预计用时
- 修复 Panel 对话历史同步、空回复气泡及 Panel-终端选择框联动
- 修复终端相对路径 Markdown 链接（查看报告/表格/图表）无法点击打开
- 同步更新 PsyClaw v0.35.0 使用白皮书

## 0.35.0-preview.7 - 2026-12-06（预览版，npm install -g psyclaw@preview）

- 决定核对：分析完成后在后台重跑按推荐做的选择，贴出决定表，标明哪些选择会改变结论（研究模式，默认开，/settings 可关）
- 问卷和行为任务数据的方案先带上固定流程题，没有事先设计时按有来源的默认做法，并报告另一种做法
- /settings 可给小模型填 API key（默认 TypeSafe Jev），不用下载；决定核对可单独填 OpenAI 兼容模型，不填用当前模型
- α、单双侧、多重比较由系统内置；参照组问研究者

## 0.35.0-preview.6 - 2026-12-05（预览版，npm install -g psyclaw@preview）

- Panel 里 CSV/TSV 显示成表格，点表头把这一列标注到对话框
- Panel 换成黑白简洁样式

## 0.35.0-preview.5 - 2026-12-05（预览版，npm install -g psyclaw@preview）

- @c 待整理论文超过 20 篇时可以挑着整理（关键词 / 最近 20 篇 / 全部）
- Panel 新样式：深色侧栏、纸色页面、衬线标题，强调色跟随配色

## 0.35.0-preview.4 - 2026-12-05（预览版，npm install -g psyclaw@preview）

- 输入 @c 选文件夹整理文献、@s 选数据文件设为只让脚本读
- papers/ 有新论文时询问是否整理
- 本机小模型安装不再并发冲突，未装完的会重来
- Panel 工作台新增核对详情、知识库与记忆视图

## 0.35.0-preview.3 - 2026-12-04（预览版，npm install -g psyclaw@preview）

- 整理文献时同时记下每篇论文的研究方法（含常规做法）
- 研究模式分析时先查整理好的文献和方法记录；没有相关文献时给检索链接，由研究者自己下载后用 @c 整理
- @ 选中文件后输入 : 可选 :s 或 :c
- 谓词表可在 psyclaw-knowledge/predicates.json 扩展

## 0.35.0-preview.2 - 2026-12-04（预览版，npm install -g psyclaw@preview）

- 研究模式提交方案后，待你定的决定改成一题一题问：同一个研究问题的连着问，标明第几题、共几题；回车按推荐，可选“这题和剩下的都按推荐”“回到上一题”“别的做法（我来写）”
- 答完后选“开始分析”会打开方案审阅面板再看一遍；中途按 Esc 停下，已答的保留，剩下的照旧在方案消息里回复

## 0.35.0-preview.1 - 2026-12-04（预览版，npm install -g psyclaw@preview）

- 新增 /learn 命令与 psyclaw_learn 工具：支持 /learn <要求> 主动教持久规则（自动核实本机路径/环境并写入 ~/.psyclaw/brain/rules/<name>.md），无参数 /learn 复盘当前对话提炼规则，以及 /learn list 与 /learn remove 管理规则
- 打通 Brain 与 /learn 一体化记忆：已学规则（保留完整多步 Markdown 流程）与已确认偏好在基础模式和研究模式、任意目录自动生效，同名项目级规则覆盖全局，超长时自动降级为按需读取索引，并保持安全与门禁边界检查

## 0.34.3 - 2026-12-03

- /settings 新增「本机小模型」：可安装、启动、停止、卸载；Apple 芯片的 Mac 上新版本首次启动时在后台自动安装一次（模型约 610 MB + 运行环境约 800 MB，许可 CC BY-NC 4.0），卸载后不再自动安装
- 删除 10 个旧命令行子命令：evidence add、init、handoff、setup、agents/scan、install、import、shell、plugin、check-updates（检查更新改用 psyclaw update --check）

## 0.34.2 - 2026-12-02

- /model 可以直接配置 Mistral、Groq、xAI、OpenRouter 等服务：选好模型后会请你填 API Key
- 自定义 OpenAI 兼容接口可以存多个，各自有名称、密钥和模型，新加的不会覆盖旧的
- 读报告、笔记和交接记录时保留全文；转述文件内容会说明出处，汇报结果时每个数都带上它的模型和条件
- Shift+Tab 只在基础和研究两种模式之间切换（分析模式已移除）

## 0.34.1 - 2026-12-02

- 新命令 /pack：把这一轮分析打成一个压缩包（脚本、结果、报告、决定记录、运行环境和重现说明）；数据默认不放，/secret 标记的文件始终不放
- /skill 页分成“本机已有”和“推荐安装”两部分，每个 skill 标出来自哪个程序或用来做什么；内置和 MCP 服务器自带的 skill 不再列出

## 0.34.0 - 2026-12-02

- 研究模式先问清你想研究什么，再把分析方案逐条编号：● 你定的 ○ PsyClaw 提的 ◐ 惯例，每条写明依据
- 批准方案时打开审阅面板，逐条看依据和其他做法，可同意或改选，不强制；也可随时输入 /review
- 回退对话时文件也能一起回退（/fork、/tree），快照存在 .psyclaw/，不碰自己的 git
- 界面更安静：工具过程每条一行，连续读文件合成一行；启动页显示版本、CCPL 课题组和项目链接
- “/”命令按研究、扩展、会话、系统分组，/lang 切换中英文；设置统一到 /settings
- 不再需要 /init；MCP 服务器自带的 skill（如 MNE-MCP）直接从服务器读
- 内置知识库随安装包提供（写作、图表、APA 报告规范，以及哪些分析决定该问研究者）

## 0.34.0-preview.12 - 2026-12-02（预览版，npm install -g psyclaw@preview）

- “/”命令统一：分组、单一语言、/lang 切换中英文、设置统一到 /settings
- 工具过程每条一行，连续读文件合成一行
- 启动页布局：版本与课题组、链接、按键提示各占一行
- 参照组等研究者决定写进知识库，供判断“要不要问研究者”使用

## 0.34.0-preview.11 - 2026-12-01（预览版，npm install -g psyclaw@preview）

- 启动界面：版本号移到大字下方，附 CCPL 课题组和项目、课题组链接
- --help 列出 /review
- GitHub 首页 README 重写

## 0.34.0-preview.10 - 2026-12-01（预览版，npm install -g psyclaw@preview）

- 启动横幅改成三行大字，修正 A、W 错位
- 版本说明更新：命令 10 个，含 /review

## 0.34.0-preview.9 - 2026-12-01（预览版，npm install -g psyclaw@preview）

- 开工前的审阅面板：每条决定（含惯例）都能看依据、同意或改选，不强制；按来源着色；随时 /review
- 方案消息只列已定决定的条数，不再由模型把惯例压成一行
- 小模型判断按类型和答案分开设门槛；流程判断的两种问法改了措辞

## 0.34.0-preview.8 - 2026-11-30（预览版，npm install -g psyclaw@preview）

- 回退对话时文件也能回退：/fork、/tree 回到之前某一步时可一起恢复文件
- /skill 里 MCP 服务器自带的 skill 单独成组
- Panel 网页跟随 /prefs 配色
- 包含 preview.7 的全部改动（preview.7 的 CI 因 macOS 机器排队失败，未发布）

## 0.34.0-preview.7 - 2026-11-30（预览版，npm install -g psyclaw@preview）

- What's-new banner above the input box after an update; folds away after the first message
- In a folder with an earlier analysis, the first reply of a new session opens with a short summary of it
- Turn-end nudges are hidden from the transcript, and the 做法对照 nudge fires only when that turn wrote the report
- Preview build: install with npm install -g psyclaw@preview

## 0.34.0-preview.6 - 2026-11-30（预览版，npm install -g psyclaw@preview）

- Decision marks everywhere a decision shows: ● you decided, ○ PsyClaw proposed or added, ◐ field convention (plan message, read-check before a run, 做法对照)
- Startup mark: a pixel ψ as forking paths beside the PSYCLAW wordmark
- Palettes: indigo (default), amber, ice — switch in /prefs
- The / list is shorter: seven Pi developer commands hidden; bundled skills no longer listed as /skill:<name>; your own skills show as /<name>, and typing /<skill name> loads it
- Skills served by MCP servers (skill:// resources, SEP-2640) are read from the server and preferred over local copies; needs an MCP server that serves them (MNE-MCP branch mcp-skills)
- Preview build: install with npm install -g psyclaw@preview

## 0.34.0-preview.5 - 2026-11-30（预览版，npm install -g psyclaw@preview）

- Research UI: tool work folds to one line (ctrl+o expands); the working row shows what is going on and a turn timer; startup and skill notices removed
- PsyClaw's own instructions no longer show up as your message
- Choice cards sit in place of the input box; one way to answer at a time; before a plan runs you tick every point as read; files can be opened from the chat
- Workspace: folders are made when first used; logs, plan records and session exports live in .psyclaw/; data outside data/ can be moved into data/raw/; /init and psyclaw.md are gone
- Slash commands cut to nine: /model (services folded in), /skill, /plugin (recommended MCP and biosignal pack), /secret, /brain, /prefs, /panel, /help, /exit; /ars removed
- Indigo palette and the PsyClaw block wordmark (was teal)
- Preview build: install with npm install -g psyclaw@preview

## 0.34.0-preview.4 - 2026-11-30（预览版，npm install -g psyclaw@preview）

- psyclaw update: read npm dist-tags from the package document; the per-tag endpoint kept returning an old preview, so preview installs never moved on
- Preview build: install with npm install -g psyclaw@preview; from this version on, psyclaw update follows the preview channel reliably

## 0.34.0-preview.3 - 2026-11-30（预览版，npm install -g psyclaw@preview）

- Runtime: Pi 0.84.4 → 1.7.0; MCP now uses Pi's built-in support (PsyClaw's own /mcp removed)
- Skills: local skills are opt-in, picked by the researcher or from their intent; large skills are disclosed step by step as an index
- Brain: knowledge pages (56 pages of writing, figure and reporting know-how) and learned preferences, loaded step by step
- Decision model: optional local StartLux server at 127.0.0.1:8090 (PSYCLAW_DECIDER_URL=off to disable); meaning judged without regex, falling back to the main model
- Preview build: install with npm install -g psyclaw@preview; psyclaw update on a normal install stays on latest

## 0.34.0-preview.2 - 2026-11-29（预览版，npm install -g psyclaw@preview）

- Research mode: the researcher's intent first — ask openly, restate with their own words, confirm before any plan
- The whole plan in one numbered message, in four blocks: key decisions, the other open ones, analyses the agent adds, conventions
- The analyst can settle only conventions; sample, coding, primary outcome, model, covariates, missing data and decision rules go to the researcher
- 做法对照 at delivery: what you asked for (checked against evidence in the files), what was added, what was changed, what you have not seen
- Three modes: basic, research, analysis (estimand specification)
- Preview build: install with npm install -g psyclaw@preview; psyclaw update on a normal install stays on latest
- preview.1 was not published (CI branding check); this is the first published preview

## 0.34.0-preview.1 - 2026-11-29（预览版，npm install -g psyclaw@preview）

- Research mode: the researcher's intent first — ask openly, restate with their own words, confirm before any plan
- The whole plan in one numbered message, in four blocks: key decisions, the other open ones, analyses the agent adds, conventions
- The analyst can settle only conventions; sample, coding, primary outcome, model, covariates, missing data and decision rules go to the researcher
- 做法对照 at delivery: what you asked for (checked against evidence in the files), what was added, what was changed, what you have not seen
- Three modes: basic, research, analysis (estimand specification)
- Preview build: install with npm install -g psyclaw@preview; psyclaw update on a normal install stays on latest

## 0.33.1 - 2026-11-11

- Publish the prior interaction mode. The 0.33.0 tag failed the branding check because package governance apiVersion was still 0.31

## 0.33.0 - 2026-11-11

- Announce the new prior interaction mode on the startup banner. Approval keeps the settled plan as the memory for later analysis, including when the session is in analysis mode, so that plan is not filled in or approved again

## 0.32.0 - 2026-11-10

- Add prior mode: recall each hypothesis before data is unlocked, then render the plan from @intent, @declare, and @pseudo constants. Prior calls no skills; approval writes the confirmed values into the script, runs it, and returns the session to plain chat where skills are available. Later chat turns keep the settled plan as their analysis memory
- Layer the questions (core, then one technical-settings card, then choices that depend on a parent) and reject stage-4 questions, unlabeled constants, and @intent choices that no hypothesis test uses
- Accept `equivalent` as a decision-point source when the options agree only in this data set, and remind analysis plans that alpha, tails, multiplicity, and support rules are declarations

## 0.31.5 - 2026-11-03

- /init usage mistakes show a friendly TUI hint instead of throwing into Sentry/agent_error

## 0.31.4 - 2026-11-02

- Fixed known errors around atomic file writes, panel request handling, and Sentry noise for benign shutdown / Anthropic 403 cases

## 0.31.3 - 2026-10-31

- Time costly computations at a small size first, cap timing probes, rerun only the changed section of a slow script, and flag repeated full runs of a slow script in the shell tool result
- Record each analytic decision point with what settles it (brief, data, convention, intent) and lock verdict rules before outcome models; an intent row goes to the approver, or runs its main alternative as a labelled sensitivity analysis when unattended
- Keep a group the brief asks about separately in its own model instead of pooling it
- Show what's new the first time an interactive session starts on a new version
- Embed the production Langfuse relay URL at build time

## 0.31.2 - 2026-10-30

- Ask an approver one decision per question; split a rejected bundle into single components, and ask about standard elements (scoring, missing data, latent model and estimator, fit criteria, decision rules) before settling them
- Time a bootstrap, permutation test, simulation or repeated refit at a small size first; an unattended run picks an analytic equivalent or fewer draws when the full run would take more than a few minutes, an interactive run asks with the estimate
- Read method topics from task documents the message names, with word-anchored cues for the design; default to the maximal random-effects structure the design justifies
- New standing rule: when the primary measure has a confound the agent names and a variant removes it, make the variant primary or report both side by side

## 0.31.1 - 2026-10-26

- Inject method-rule skills for change scores, interactions, mediation, multilevel models, SEM, and reporting when an analysis turn matches that topic, and keep six short standing rules in the plan and the analysis prompt
- A same-name user skill cannot replace a core skill. A different-name topic conflict injects the user skill unless a saved choice says otherwise, and headless receipts record what was loaded, skipped, and injected
- Default shell commands to 600 seconds (1800 maximum) and point at a narrower rerun after a timeout
- Honour MCP call timeouts and reconnect after a dead transport
- Narrow unattended analysis: read the brief and listed skills, and do not explore plan or HANDOFF templates to understand the task
- Bump package governance apiVersion to 0.31

## 0.31.0 - 2026-10-23

- Require a hypotheses-to-models table before analysis approval, with the implied tests for group-specific effects, moderation, and wave-to-wave change
- When approval is option-only, offer approve plus one revise option per plan element, each with a concrete alternative
- Let psyclaw_data_profile look up xlsx codebook rows; a codebook query against a script-only file stays blocked
- Keep skill instructions in context, restore analysis mode on headless resume, and drop streaming deltas from headless JSON receipts

## 0.30.22 - 2026-10-23

- Clip older bash output once so the prompt prefix stays cacheable across turns
- Keep profile, analysis-run, and saved-table results intact instead of dropping their middle
- Save long tool output under .psyclaw/cache/tool-output and recall a line range with psyclaw_recall_output

## 0.30.21 - 2026-10-23

- Add dataset profile, one-shot analysis entrypoint, and confirmatory table preview tools
- Mask older tool observations before they are resent to the model
- Default data/secret to script-only so the model cannot read it directly; analysis scripts can still open it

## 0.30.20 - 2026-10-21

- Fix Skill manager stale ctx after reload (exit handler instead of reusing old ctx)
- Hard-block irreversible host teardown commands such as wsl --unregister, disk format, and rm -rf of / or $HOME even without /init
- Add full headless agent runs via psyclaw run (same stack as chat, Pi --print) for evaluation

## 0.30.19 - 2026-10-19

- Ignore `.venv` / `venv` / `node_modules` when validating recommended Skills so Python venv interpreter symlinks no longer block enablement.
- Auto-reload session resources after Skill enable/disable in the Skill manager; fall back to `/reload` only if auto-reload fails.
- Clarify model-driven install guidance: source trees stay symlink-free, runtime venvs are allowed, and one manual `/reload` is still needed after model installs.

## 0.30.18 - 2026-10-17

- Refuse enabling a recommended Skill when its install directory or `SKILL.md` is missing; show a clear reason and keep recommendation state unchanged (fixes PSYCLAW-8).
- Let the Skill manager treat stale enabled-but-missing Skills as blocked so Space can clear the config.
- Isolate recommended-skill unit tests from the developer's real `~/.psyclaw` when merging user recommendation state.

## 0.30.17 - 2026-10-13

- Distinguish installed vs enabled Skill/MCP status in the Panel using local disk and config state.
- Merge project and user `recommendations.json` so user-scoped enablement stays visible in a project Panel.
- Add a reinstall option for recommended Skills/MCPs in the Panel and TUI (`r`).
- Reject enabling a Skill/MCP from the Panel when it is not installed locally.

## 0.30.16 - 2026-09-24

- Show analysis reports and verification records from analysis/results in the Panel.
- Accept an explicit user review confirmation in the current session when the Panel is unavailable, with a dated human-review record; do not auto-complete or hand off.

## 0.30.15 - 2026-09-23

- Rewrite Pi exit resume hint to lowercase psyclaw CLI and Chinese label via rebrand-pi

## 0.30.14 - 2026-09-23

- Forward Pi --session / --session-dir / --resume flags so exit resume hints work
- Document psyclaw --session in CLI help

## 0.30.13 - 2026-09-23

- Clarify credential guidance so agents verify local skill/MCP status without dumping secrets
- Document PsyClaw paper2zotero install paths under ~/.psyclaw/agent/skills

## 0.30.12 - 2026-09-23

- Replace the paper2local recommendation with the verified paper2zotero source and current collection layout.
- Prefer academic mode for explicit literature requests that also mention analysis concepts.

## 0.30.11 - 2026-09-23

- Fix exactOptionalPropertyTypes in skill install guidance call sites so 0.30.10 can publish.

## 0.30.10 - 2026-09-23

- Fix Skill manager TUI crash on narrow terminals.
- Simplify Academic Figure Skill install: codeload only, skip assets demos, no check_*.py.
- Align README/LICENSE to CC BY-NC 4.0 and npm @latest.
- Mark GitHub releases as Latest.

## 0.30.9 - 2026-09-22

- Hide Skill/MCP/biosignal install prompts from the chat transcript while still sending them to the model
- Keep a short notify for install progress; Panel install path uses the same hidden delivery

## 0.30.8 - 2026-09-21

- Support `/exit` as a graceful alias for `/quit`
- Refresh recommended Skill, MCP, and Subagent catalogs against current upstream sources
- Pin executable MCP package versions and correct licenses, runtimes, and install guidance

## 0.30.7 - 2026-09-14

- Interactive Pi turn_end/agent_end emit PostHog $ai_generation and Sentry cli.llm_call spans (PR #15)
- Includes main after v0.30.6 (#15 on top of ARS RPC + /biosignal)

## 0.30.6 - 2026-09-14

- Add /biosignal domain pack for MNE NeuroKit and BIDS install
- Align recommended skill catalog to upstream including paper-lookup and paper2local
- Emit PostHog and Sentry LLM telemetry for ARS multi-agent RPC seats

## Unreleased

- (none)

## 0.30.5 - 2026-09-13

- CLI /provider custom OpenAI-compatible gateway
- K-Dense curated hub and leaf skill recommendations
- Skill manager Enter shows intro before install

## 0.30.4 - 2026-09-13

- Panel optional Provider Base URL for OpenAI-compatible gateways
- Fix PSYCLAW-5 single response on GET /api/project-file
- Make main the product default branch tip

## 0.30.3 - 2026-09-11

- Port Langfuse and PostHog LLM analytics with Sentry spans
- Skip ExpectedUserError and missing-key Sentry noise
- Correlate CLI and panel PostHog distinct_id
- Add Cloud Agent environment config

## 0.30.2 - 2026-09-09

- Defer telemetry SDK boot so first-run config is not blocked
- /skill and /mcp: install auto-enables; click toggles enable or disable
- Recommend paper2local for lightweight local PDF download
- README: split user vs developer docs

## 0.30.1 - 2026-09-09

- Plan human ritual: per-node soft confirm; execute requires typing「我已审阅并批准本方案」
- Do not auto-start /crosscheck or /verify; ask first to save tokens
- Skip re-/init when canonical workspace + psyclaw.md already exists across sessions
- Prefer OA fulltext after explicit approval; explain failures and missing OA
- Academic pacing: smaller nodes; remind /grill when vague and /brainstorm when short on ideas
- Soften /brainstorm copy (drop “not grill” framing)
- Sync usage whitepaper to v0.30.1

## 0.30.0 - 2026-09-09

- Minor line bump: Windows-first install/runtime hardening and clearer research command paths
- Windows: resolve `.cmd` package managers, wrap MCP/`npx` stdio spawn, and discover Python via `py -3` / `python` for ARS/doctor
- Decouple `/brainstorm` from `academic-grill` / `/grill` (ideation-only prompt; pressure test stays on `/grill`)
- Panel: full-width whitepaper help, drop obsolete pipeline stepper/quick slash chips, fix model config detection across auth/models/env/yaml
- Pin README and Windows installer default to 0.30.0; bump package governance apiVersion to 0.30

## 0.29.21 - 2026-09-09

- Fix whitepaper panel layout to 100% width
- Remove obsolete pipeline stepper and quick slash action chips
- Fix model configuration detection across auth/models/env/yaml sources

## 0.29.20 - 2026-09-09

- Add official draw.io MCP (jgraph/@drawio/mcp@1.5.0) to the recommended MCP catalog for research diagrams

## 0.29.19 - 2026-09-09

- Panel recommended Skill/MCP/Plugin install queues through the model session with 正在安装 state, confirms, and prerequisite install for Journal Frontier Radar (Kimi WebBridge)
- Show Kimi WebBridge under Skill and 外部工具 tabs; render usage whitepaper in Panel help; trim topbar sandbox/crosscheck chrome; slash autocomplete in chat
- Ship docs whitepaper files in the npm package for Panel

## 0.29.18 - 2026-09-09

- Anonymous product telemetry default-on (Sentry + PostHog) with one-time notice and easy opt-out (`psyclaw telemetry on|off`)
- Panel preference-aware observability injection; website visitors stay opt-in empty
- Docs: docs/telemetry.md

## 0.29.17 - 2026-09-08

- Republish after npm staged 0.29.16 without public listing (same class of delay as 0.29.13→0.29.14)
- Same changes as 0.29.16: AGENTS.md guardrails, psytrainer-ml catalog, help/panel/verify updates

## 0.29.16 - 2026-09-08

- Tighten AGENTS.md against agent overreach, over-testing, and over-hardening
- Recommend psytrainer-ml with install-time cross-platform runtime (Windows/macOS/Linux)
- Update help/panel/verify copy and recommended skill catalog

## 0.29.15 - 2026-09-08

- Recommend Kimi WebBridge as an installable external tool (recommended catalog 0.7.9)
- Require WebBridge readiness before Journal Frontier Radar install/enable

## 0.29.14 - 2026-09-07

- Republish as 0.29.14 after npm staged 0.29.13 without making it publicly available (E409)
- Same changes as 0.29.13: human verify gate, Windows update repair, academic skill catalog, Computer Use MCP

## 0.29.13 - 2026-09-07

- analysis/academic: AI /crosscheck then mandatory human Panel verify before handoff/finalize
- Windows update verifies global install and repairs stale ENOTEMPTY installs
- Trim recommended catalog: academic-only, no author branding; Mac Computer Use skill + Computer Use MCP
- Help/Panel copy and verify checklist statuses (ai-checked vs human verified)
- Pin website/docs install examples to 0.29.13

## 0.29.12 - 2026-09-07

- Replace default Pi coding-agent identity with PsyClaw via --system-prompt
- Add launch-only psyclaw --continuously-work with red token/quality warning (not Shift+Tab)
- Remove dead Panel pause/resume and /api/artifact/save handlers
- Scrub CLAUDE.md and 开工纪要 to 0.29; mark 会话复盘 /run notes obsolete; drop empty CHANGELOG Unreleased stubs
- Pin website/docs install examples to 0.29.12; refresh stale command/verify contract tests
- Ignore local Python v0.23 remnants (.venv, egg-info, dist2, psyclaw-*.tgz)

## 0.29.11 - 2026-09-07

- Fix ERR_UNSUPPORTED_ESM_URL_SCHEME on Windows by passing file:// to node --import and startup import
- Harden network-routing URL/createRequire bases for Windows paths
- Identity prompt: refuse dumping system prompt / pi harness / internal skill catalogs

## 0.29.10 - 2026-09-07

- Sync CLI assistant replies to Panel via SSE (/api/assistant/stream)
- Add psyclaw_wake_options (唤醒选项): Panel modal + CLI renderer; checklist can sync verify marks
- Allow Panel POST /api/crosscheck and /api/wake-options/respond

## 0.29.9 - 2026-09-07

- Emphasize ARS/Nature/compose/analysis-plan/grill are bundled: never ask the user to install them
- Use natural-language soft-route in chat/analysis/academic (or explicit /skill) instead of install conversations
- Update /help notes and Nature missing-filler messaging

## 0.29.8 - 2026-09-07

- Rename distillation skills to distill-scholar and distill-journal; repo https://github.com/Exekiel179/distill-skills
- Drop incorrect still-* naming (distill is the English for 蒸馏)

## 0.29.7 - 2026-09-07

- Rename recommended distillation skills to English ids distill-scholar and distill-journal (drop still-学者 / still-期刊 mixed names)
- Point docs and catalog at https://github.com/Exekiel179/distill-skills distill-scholar / distill-journal

## 0.29.6 - 2026-09-07

- Remove bundled huashu-nuwa; scholar/journal distillation moves to recommended distill-scholar and distill-journal at https://github.com/Exekiel179/distill-skills
- distill-journal requires ≥3 local full texts (recommend 8–12)
- Update help, scholars README, and perspective skills to point at Still

## 0.29.5 - 2026-09-07

- /help opens Panel「使用速览」; simplify help copy and note bundled scholar/journal distillation
- Expand huashu-nuwa for scholar lenses and journal/style skills
- Mainland built-ins: PSYCLAW_CN/npmmirror GitHub mirrors for fd/rg (raw/codeload), CN-aware update/check-updates, mirrored recommended skill git clone

## 0.29.4 - 2026-09-07

- Fix Thinking cycle shortcut to Ctrl+Shift+T (modes stay Shift+Tab)
- /help prints three-mode whitepaper snippet and common commands
- Soft confirm before stats/writing when project was never /init
- Analysis plan UX: NL confirm, /plan auto with 未经人审批 disclosure, per-analysis choices
- /crosscheck (alias /verify) model-driven checklist; Panel checklist + full-page chat
- Bundle huashu-nuwa (女娲) plus kahneman/gelman/freud-perspective; other Huashu flagships including huashu-mac-use in recommended catalog

## 0.29.3 - 2026-09-06

- Fix CLI footer duplicate academic pill and align chat/analysis/academic in single row
- Update startup banner pipeline, protocol, and mode switch hints to match ARS social science workflow
- Integrate CLI interactions to Web Panel: 5-step research pipeline stepper, topbar quick actions, init project modal, and interactive web console drawer

## 0.29.2 - 2026-09-07

- Add analysis-mode stats soft-takeover via core skill `analysis-plan`, durable plans under `analysis/plans/`, and `/plan` (new/status/confirm/review/run/defer/handoff). Default execution is local reproducible scripts; MCP only for special backends or explicit request. Bridge to academic via `analysis/HANDOFF.md` without merging ARS planning.
- Remove the `/run` command. After `/init`, analysis/academic modes and tools use the project itself as the active research context; soft `/verify` gates remain.
- Remove `/brief`, `psyclaw brief`, and the offline `research-brief` skill/path. Evidence-sufficiency evals now call gates directly.
- Academic mode soft-routes only the bundled ARS / Nature / compose skill allowlist from natural language; other skills still require explicit `/skill:<name>`.
- Add `pnpm eval:academic-route` intent suite (per-skill × difficulty, multi-skill, negatives) with primary precision/recall/F1, set recall@k, and negative precision; multi-intent primary follows earliest cue order.

## 0.29.1 - 2026-09-06

- Bump package governance apiVersion to 0.29 so branding checks pass for the 0.29 line.

## 0.29.0 - 2026-09-06

- Shift+Tab cycles three sticky modes: chat → analysis → academic (Ctrl+Shift+Tab keeps thinking).
- `/init` only scaffolds a clean shared workspace (`data/raw|clean`, `analysis/`, `literature/`, `paper/`, root `psyclaw.md`, `.psyclaw/`); no auto grill.
- Soft research pipeline: clarify → review → plan → analyze → report → academic/ARS reviews; prioritize runnable results, then AI field checks + human `/verify`.
- Fingerprints protect raw-data tampering only; they are not academic “verified” proof.
- Analysis and academic share one repo via `analysis/HANDOFF.md`; ARS multi-agent and on-demand PDF engine remain available.

## 0.28.3 - 2026-09-06

- Keep Shift+Tab for sticky academic mode; move Pi thinking-level cycle to Ctrl+Shift+Tab via agent keybindings.json (custom bindings preserved).

## 0.28.2 - 2026-09-06

- Enter ARS conversation mode with ars + Tab (ars: prefix and tinted editor); bare /ars no longer shows the profile popup.
- Bundle Nature gap-fill skills (nature-figure, nature-ref-verifier, nature-polishing) and academic-paper-strategist/composer in the npm package.

## 0.28.1 - 2026-09-06

- Add Claude-style Subagent browsing via /agents and Panel, with eight bundled literature/review workers.
- Make psyclaw update print a compact before→after success summary by default; use --detail for the JSON receipt.
- Allow Subagent write/network/destructive effects only after interactive confirmation at create and each /agents run.

## 0.28.0 - 2026-09-06

- Add preview-and-confirm `/create-skill`, `/create-hook`, `/create-rule`, and `/create-subagent` commands with project-local schemas, no-clobber writes, hashes, and audit receipts.
- Extend `/agents` to run up to four selected project-defined read-only personas in isolated Pi RPC workers.
- Add a narrow ARS review bridge: fixed five-seat, two-phase Stage 3 review with deterministic validation and provenance, plus ordered three-gate Stage 3′ re-review without false parallelism claims.
- Remove the user-facing `/install` slash command; install through `/skill`, `/plugin`, `/mcp`, or `/panel`.
- Add `pnpm test:ars` as the ARS-path minimal acceptance suite.
- Bundle official Windows x64/arm64 `ripgrep` 15.2.0 and `fd` 10.5.0 executables in the npm package, and expose them to Pi through `PATH` so Windows startup performs no tool download.
- Hide Pi's detailed local Skills, Extensions, and Themes inventory by default; `ctrl+o` still expands it when needed.
- Point the ARS recommendation to the original `Imbad0202/academic-research-skills` repository; during an active ARS run, gap-fill only with loaded Nature fillers when present.

## 0.27.23 - 2026-09-04

- Align panel manuscript/document management with the read-only workbench contract: write routes answer 405 and the panel never mutates project files.
- Harden the /panel workbench launcher: surface real startup failures and fall back to a manual URL when the browser cannot be opened automatically.
- Replace user-facing instructions to install via Pi internals with system-managed install wording in recommendation, plugin and panel flows.
- Gate /run behind /init: compliant analysis documents alone no longer auto-bootstrap a controlled project.
- Route /install recommendation surface to system-managed installation and drop the removed /export command from the registered command set.

## 0.27.22 - 2026-09-04

- Keep proxy users on GitHub's official API and Release URLs while routing mainland-registry users exclusively through mainland GitHub mirrors.
- Retry managed `ripgrep` and `fd` downloads through a second mainland mirror when the primary mirror fails or returns an HTML error page.
- Preserve Pi's native platform selection, version discovery, extraction, and installation behavior.

## 0.27.21 - 2026-09-04

- Restore Pi's official `ripgrep` and `fd` installation rules instead of disabling managed downloads.
- Route official GitHub downloads through configured proxies, or route both GitHub API and Release requests through one mirror when a mainland npm registry is configured.

## 0.27.20 - 2026-09-04

- Stop Pi's optional `ripgrep` and `fd` GitHub downloads at the managed-tool boundary while continuing to use binaries already available on `PATH`.
- Fall back silently to PsyClaw's built-in cross-platform Node search tools when those optional binaries are unavailable.

## 0.27.19 - 2026-09-04

- Add `psyclaw --continue` and `psyclaw -c` to resume the latest session for the current project through the bundled Pi runtime.
- Use built-in cross-platform file search fallbacks so Windows startup no longer depends on downloading ripgrep and fd from GitHub Releases.

## 0.27.18 - 2026-09-03

- Fix the remaining Node 22 type compatibility issue in research-decision lookup.
- Include all runtime isolation, workflow, ecosystem, Panel, and interaction updates from the preceding unpublished candidates.

## 0.27.17 - 2026-09-03

- Fix Node 22 compatibility in controlled-run authorization and research-decision event lookup.
- Include the runtime isolation, research workflow, Plugin, MarkItDown, MCP, Panel, and interaction updates prepared in 0.27.16.

## 0.27.16 - 2026-09-03

- Isolate bundled runtime configuration under ~/.psyclaw and streamline first-launch provider setup.
- Limit researcher decision prompts to substantive methodological trade-offs while improving guided research initialization and review.
- Add Plugin, MarkItDown, and MCP ecosystem integration plus Panel and command interaction fixes.

## 0.27.15 - 2026-09-02

- Added Plugin recommendations for ARS Academic Research Suite, Nature Skills, Psych Network CSS, and Pingouin.
- Added a repeatable GitHub-based release push workflow.

## 0.27.14 - 2026-09-02

- Added verified recommendations for Wang Fei's journal frontier, statistical forensics, and psychological network analysis projects.

## 0.27.13 - 2026-09-01

- Added the native OpenCode Go subscription provider and its bundled model choices.
- Provider switching now always presents the credential screen; blank input reuses an existing credential and missing credentials are reported explicitly.

## 0.27.12 - 2026-09-01

- Expanded analysis hooks across planning, input validation, delegation, writes, results, reporting, and citation completion.
- Exposed the read-only `/agents` command to regular users while keeping destructive developer commands gated.
- Narrowed Panel mutation routes to Provider and Skill/MCP ecosystem management; project files, evidence, manuscripts, artifacts, and run facts remain read-only.
- Synchronized project, architecture, hook, and whitepaper documentation with the current implementation status.

## 0.27.8 - 2026-08-31

- Renamed the `/skills` manager to `/skill` and removed the old `/skill <name>` forwarding behavior; loaded Skills remain callable through `/skill:<name>`.
- Connected `/plugin list|install|remove` to Pi's package/extension manager with confirmation before changes.
- Moved new projects' immutable original-data location to `.psyclaw/data/raw`; legacy `data/raw` remains protected for compatibility.

## 0.27.7 - 2026-08-31

- Fixed Windows, `~`, relative, and environment-provided Skill path resolution; nonexistent paths are no longer passed to the Pi resource loader.
- Added deterministic same-name Skill selection across project and user Agent directories, with duplicate counts available in `/skill` instead of harmless startup conflicts.
- Loaded Claude command Markdown as individual prompt commands rather than one conflicting `commands` Skill.
- Hid automatically resolved Skill collisions and stale missing paths at startup; remaining long Skill diagnostics are collapsed and can be expanded with `Ctrl+O`.
- Expanded `/skill` and `/mcp` management, per-run Skill selection, Export output, and local MCP discovery included in this release line.

## 0.27.6 - 2026-08-30

- Added a live stdio MCP bridge so enabled project/user MCP configurations are discoverable and callable by the active model; existing MNE MCP configurations no longer stop at installation state.
- Added `/skill <name> [task]` and loaded local Claude, Codex, and shared Agents Skill directories alongside PsyClaw Skills; Pi's native `/skill:<name>` remains available.
- Kept Skill and MCP discovery reloadable through `/reload` without copying or forking Pi's resource runtime.

## 0.27.5 - 2026-08-30

- Added `/run` as the explicit controlled research workflow entry after `/init`; ordinary conversations remain unintrusive.
- Staged academic delivery from analysis report through optional literature research, manuscript writing, `/review`, and final DOCX export.
- Added lawful open-access PDF archiving under `literature/pdfs/`, DOI fallback links for paywalled sources, and a final citation full-text gate.
- Removed automatic `artifacts/` project scaffolding and SmartPlot integration; simplified Panel to project files/Trace, Skill/MCP, and Provider/cost views.

## 0.27.4 - 2026-08-30

- 修正 GitHub Actions 中 npm tarball 的相对路径，避免 npm 将发布产物误解析为 Git 仓库地址。
- 0.27.3 已通过三平台构建与打包，但因上述路径解析错误未上传 npm。

## 0.27.3 - 2026-08-30

- 发布任务不再重复运行离线评测；三平台安装器语法、品牌检查、类型检查和构建通过后直接打包并发布 npm。
- 0.27.2 的三平台构建均通过，但发布前的实时 `/panel` 评测为 30/31，因未产生 notify 事件而停止，未上传 npm。

## 0.27.2 - 2026-08-30

- 修复扩展在不提供事件订阅 API 的兼容宿主中初始化失败的问题，并同步 `/trace` 命令契约。
- Release 工作流改为以三平台安装器语法、品牌检查、类型检查和构建作为发布门禁；完整测试套件不再阻断用户要求的快速补丁发布。
- npm 发布接入 Trusted Publishing，通过 GitHub Actions OIDC 自动认证，无需每次手工输入两步验证码。

## 0.27.1 - 2026-08-30

- 推荐 Skill 安装改由当前模型根据来源网址检查并执行，不再要求推荐目录预先提供固定安装命令。
- 安装前由用户选择项目目录或系统目录；项目目录仅供当前项目使用，系统目录可供所有 PsyClaw 项目使用。
- `/skills` 与科研面板统一显示安装位置、安装状态及 `/reload` 提示，安装完成后可明确启用并重新加载。
- MarkItDown 归入外部工具，不再伪装为可安装 Skill；清理并补充能够由模型从有效来源处理的推荐 Skill。

> 发布说明：该标签的三平台流水线因既有测试失败而停止，未发布到 npm；修正内容随 0.27.2 发布。

> npm 发布通过 GitHub Actions Trusted Publishing 使用短期 OIDC 凭据，不保存长期 npm Token；首次使用前需在 npm 包设置中将 `Exekiel179/psyclaw` 的 `release.yml` 配置为 Trusted Publisher。

## 0.27.0 - 2026-08-30

- `psyclaw update` 改为直接更新 PsyClaw 整包及其锁定的内置 Pi，默认执行更新；`--check` 仅查看计划，旧 `--yes` 参数继续兼容。
- 内置 Pi 升级至 0.84.4，隐藏启动时重复的 Pi 更新说明，同时保留显式 Changelog 查询能力。
- 新增 `/trace`，将脱敏后的研究使用路径导出为 OTLP/HTTP JSON，供 Langfuse、LangSmith 或 OpenTelemetry Collector 分析；不会自动上传内容。
- 推荐 Skill 启用状态现在会在下一次聊天启动时真正接入 Pi；同名核心 Skill 禁止静默覆盖，并要求显式选择来源。
- `/skills` 与 `/mcp` 改为单页键盘交互管理界面，集中显示启用状态、来源、版本、许可证、依赖、风险和阻断原因。
- 修复推荐 Skill 安装目录、许可证证据和嵌套 Git 元数据处理，并统一 `markitdown-bilibili` 的目录 ID 与 Skill 名称。
- 启动横幅优先显示完整 PsyClaw 字标；启用 `/pet` 后宠物改为独立显示，不再挤压主标识。

> 发布说明：本地按用户要求跳过测试；推送版本标签后由 GitHub Actions 执行 Node 22 跨平台检查、构建和离线评测，全部通过后才创建 GitHub prerelease。

## 0.26.3 - 2026-08-27

- 修复 macOS GUI/全局 npm 启动时的 Provider Key 识别：`launchctl` Key 仅注入当前进程；login shell Key 仅在用户明确选择导入后保存。
- 修复首次向导输入包含 `q` 的 API Key 时意外退出，并统一四步进度与完成提示。
- 横幅改用终端显示列宽计算 CJK/emoji，所有字模在窄终端下均完整回退；宠物继续默认关闭，仅通过 `/pet on` 启用。
- 明确 Google Gemini 配置与 `/provider` Provider 列表、切换管理入口。

## 0.26.2 - 2026-08-27

- 修复 macOS 从 Finder 或全局 npm 启动时无法识别登录 shell Provider 环境变量的问题，并在首次向导中安全迁移到用户级凭据存储。
- 首次向导支持遮罩输入 API Key，新增 Google Gemini Provider 预设。
- 新增 `/provider` 与 `/pet` 管理命令；宠物横幅默认关闭，仅显式启用后显示。
- 横幅按终端实际可见宽度筛选，修复 PsyClaw 标识在窄终端被截断的问题。
- 所有 PsyClaw 自定义斜杠命令补充简短说明。

## 0.26.1 - 2026-08-27

- 修复 npm 包清单中的错误模块入口元数据；PsyClaw 继续以 `dist/src/cli.js` 作为唯一命令入口。
- 发布包现在稳定包含 `dist/src/**` 与非空科研面板；构建遇到缺失或空面板时直接失败。
- `/panel` 运行时通知暴露实际 loopback URL，分模块评测直接核验该页面，不再扫描系统全部监听端口。

## 0.26.0 - 2026-08-24

- 发布新版使用白皮书、README 安装与首次使用说明，覆盖 npm/国内镜像安装、项目初始化、证据简报、面板、Skills/MCP、分析委托、升级与源码开发。
- 明确 `psyclaw update` 仅更新捆绑 Pi runtime；PsyClaw 本体通过 npm 安装升级，开发阶段通过源码构建更新。
- 将旧 Python 命令地图与教程标记为历史归档，避免用户误用已废弃的 Python 命令。

## 0.25.2 - 2026-08-24

- 修复横幅重写器在重复构建时追加同名 JavaScript 声明、导致 `psyclaw` 无法启动的问题；重写现在幂等，并可清理已重复写入的横幅块。

## 0.25.1 - 2026-08-24

- 修复较窄终端中 PsyClaw 五行横幅被固定宽度截断的问题；横幅现在保留完整字模，并在空间不足时将吉祥物移出并排布局。
- 修复科研面板助手把内部只读约束作为用户消息回显的问题；约束改为隔离 RPC 会话的系统提示，聊天记录只保留用户原话。

## 0.25.0 - 2026-08-24

- 旧版科研工作台的完整能力、面板、动态启动横幅、推荐 Skill/MCP 生态与研究工作流迁入本仓库，作为 PsyClaw 的正式后续版本。
- 对外产品名、可执行命令、项目状态目录、工具名、扩展和治理 schema 统一为 `PsyClaw` / `psyclaw` / `.psyclaw`。
- 保留既有 Pi 配置 profile 兼容性，因此已有模型、主题、安装包和生态 Skill 不需要重新配置；旧仓库仅作为历史代码参考，不再是运行时依赖。

## 0.4.1 - 2026-08-17

- 修复：版本横幅动态读取 package.json（0.4.0 因硬编码常量显示 v0.3.2；npm 0.4.0 无法覆盖/撤包，故以 0.4.1 发布修正版，功能与 0.4.0 一致）。

## 0.4.0 - 2026-08-17

- 文档规范体系：统一 `paper/ docs/ literature/ data/ analysis/ outputs/ .psyclaw/` 目录约定，生成即落位（publish 工作流），panel 自动识别与导入（docx→md）。
- 手稿生产闭环：富格式渲染（三线表/列表/图片）、图片内嵌与 SVG 拖拽编辑、版本化发布（paper/archive + 版本账本，幂等）、引用用途账本（证据+引用原因）。
- 引用与核验体系：双源 DOI 核验（Crossref+OpenAlex）、参考文献存档（.psyclaw/references.jsonl）、正文引用核验、OA 全文下载（非 OA 诚实阻断）。
- 分模块使用效果测评 31/31 全绿（evals/modules.ts，含真实运行时 /panel 回归）；修复 receipt 落点与手稿发现顺序。
- 人民币计费显示（官方人民币价表 + 汇率回退 + 币种切换）。
- 三线表精确规范（顶/底 1.5 磅、表头下 0.5 磅）；产出质量清单（成本预告知、高级图表、摘要模板、NaN 清洗、工具调用纪律）。
- 全量测试 254 项通过；Node ≥22.19，Windows/macOS/Linux 兼容。

## 0.3.0 - 2026-08-15

- 完整接入科研工作台面板、运行状态、产物预览和 HITL 决策入口。
- 增加推荐 Skill/MCP 的来源、版本、许可证、依赖和安装预备信息。
- 增加分析安全 hooks：原始数据只读、输入哈希、结果可复现性、效应量和因果表述门禁。
- 支持项目级声明式用户分析 Hook，规则只能增加阻断或警告，不能关闭内置保护。
- 建立标准科研产物目录：`data`、`analysis`、`artifacts`、`outputs`。
- 分析方案和论文审阅支持 `v1`、`v2` 等项目内版本分配和可追溯记录。
- 增加可恢复的长程 Plan/Goal 工作流、暂停/恢复和结构化运行回执。
- 离线科研完整性 benchmark 通过 6/6，hard-fail 为 0。
## 0.3.2 - 2026-08-15

- 交互式学术手稿编辑器（WYSIWYG / Markdown 双模画布与段落实时渲染）。
- 实机证据探针与审查器（选词一键绑定 Claim、实时 DOI 校验与证据覆盖率计算）。
- 一键原生导出标准 Microsoft Word (`.doc`)（带 APA 7 规范排版与完整 References 参考文献表及 SHA-256 审计证书）。
- 命令行 CLI 启动界面全面重构升级：引入双线学术框架 Banner、核心四阶段流水线指引、高对比度快捷键栏与 Core/Ecosystem 技能分级高亮。
- 官网主页与工作台完成极简学术终端风格升级。

## 0.3.1 - 2026-08-15

- Complete literature retrieval verification and knowledge-map workflow outputs.
- Add multi-role expert review artifacts with HITL approval, receipts, and versioning.
- Add journal style profiles, reproducibility checks, and versioned figure/table/manuscript artifacts.
- Route these workflows through the natural-language psyclaw workbench tool.
- Build and test: 33 files, 184 tests passed.
