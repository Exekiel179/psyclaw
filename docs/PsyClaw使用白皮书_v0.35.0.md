# PsyClaw 使用白皮书

**版本：v0.35.0**

> **定位**：面向心理学与社会科学研究的开源智能体工作台（中国科学院心理研究所计算网络心理实验室 · CCPL）。  
> **核心理念**：研究者始终握有研究方向与方法裁决权；PsyClaw 作为受研究规范约束的研究助理，确保从数据到结论的每一步都可见、可控、可复现。

---

## 一、什么是 PsyClaw

### 1.1 为什么需要专门为研究设计的智能体

通用智能体以高效完成任务为导向，在日常办公中便利，但在科学研究中潜藏显著风险：

- **研究者自由度与“小径分岔的花园”**：从原始数据到统计结论之间存在大量方法学选择（样本纳入与排除、变量编码与计分、参照组设定、协变量、缺失值处理、离群值标准、多重比较校正等）。通用智能体往往对存在分歧的选择作隐式默认，既不披露其他可选方案，也不征询研究者意见。
- **对研究目的的隐性偏离**：例如研究者意在检验交互效应，模型只比较主效应；研究者意在验证性检验，模型却以探索性方式挑选最显著设定。这类偏差不会以程序报错显现，分析决定在不知不觉中从“研究者的判断”变成“模型的默认偏好”。
- **文献与数值幻觉**：大语言模型可能编造文献或混杂元数据错误，在学术研究中代价极高。

PsyClaw 针对上述问题建立清晰的人机决策分工：**先问清研究者想研究什么，再把每一个实质性分析决定摆到研究者面前，说明是谁定的、依据是什么、还能怎么做**。

### 1.2 整体架构：围绕研究者的协同结构

PsyClaw 构建在开源智能体框架 Pi 之上，围绕研究者的最终裁决权，由五个部分协同工作：

1. **研究流程规则（程序性记忆）**：居于中枢。从确认研究意图、审批分析方案到核查结果，每个阶段前均由程序检查前提条件（如方案获批前不能运行验证性分析脚本）。遵循四条核心原则：
   - **领域规则程序化**：凡能明确判定的规范均写成可测试的程序校验；
   - **证据先于文字**：先建立结论与脚本/文献证据的绑定，再生成文本；
   - **未验不放行**：前置校验未通过时暂停并说明受阻原因；
   - **默认最小权限**：对读写、联网与不可撤销操作分级授权。
2. **快慢协同的大小模型**：借鉴双过程理论（系统 1 / 系统 2），高频简单判断（任务分流、方案批准与否、技能挑选）由本地或托管决策小模型快速完成，并用两种措辞交叉检验以降低误判；两种问法不一致、置信度不足或未开启小模型时，转交主力大语言模型单独判断，不受长对话干扰。每次判断均写入项目判断日志（`.psyclaw/judge.jsonl`）。
3. **方法知识库 `brain`（语义记忆）**：类似维基百科的 Markdown 知识库，按需渐进加载，分为四类：方法学决定规则（`decisions/`）、学术写作规范（`writing/`）、投稿级图表规范（`figures/`）与统计报告清单（`reporting/`）。支持随软件提供的通用知识、用户跨项目知识与单项目覆盖三层优先级；个人偏好从交互中归纳为草稿，经 `/brain` 确认后才生效。
4. **研究工作区与只追加 `.psyclaw/` 事实源（情景记忆）**：
   - 可见目录按需自动创建：`data/raw/`（原始数据只读）、`data/clean/`（派生数据）、`analysis/`（脚本与机器可读结果）、`outputs/`（面向研究者的图表与报告）、`literature/pdfs/`（开放获取文献全文）、`notes/`（方案、决定记录与交接文档）。
   - 隐藏目录 `.psyclaw/` 采用只追加方式记录项目元数据、决定记录、证据账本、文件指纹与审计日志。终端界面与浏览器科研工作台（Panel）展示的进度均直接读取 `.psyclaw/`。
5. **技能、MCP 与插件**：具体统计计算交给 Python、R、SPSS、Stata、MNE 等成熟工具完成，保证可复现。

---

## 二、两种工作模式与研究流程

### 2.1 基础模式与研究模式

使用 `Shift+Tab` 切换模式（当前模式显示在输入框下方）：

- **基础模式**：常规终端智能体，不设意图确认与方案审批关卡，适合查资料、整理文件夹或写临时脚本；原始数据只读等底层保护仍照常生效。
- **研究模式**：嵌入完整研究治理流程，数据分析、文献调研与学术写作均建议在研究模式中进行。已有研究工作区的目录启动时默认进入研究模式。

### 2.2 研究模式的迭代工作流程

1. **先问清研究意图**：先开放式追问研究目标、核心结果变量与原本的分析思路，用研究者的原话复述意图并请求确认，确认后再推进。
2. **分析方案逐条编号、标明来源**：起草方案时集中呈现关键决定、其余待定事项、建议补充的分析与学科惯例，并用统一来源标记区分：
   - `●` 研究者指定（引用原话或研究材料）
   - `○` PsyClaw 提出或补充
   - `◐` 学科惯例（注明出处）
   
   凡涉及样本纳入排除、变量编码与计分、参照组、主要结果变量、模型设定、协变量、缺失值处理与判定规则等影响结论的选择，一律交由研究者决定；跨子问题共用的决定只问一次，避免重复打扰。
3. **审阅面板与方案批准**：批准前打开审阅面板（分析途中也可随时输入 `/review` 打开），直接从底层决定记录读取每条决定与备选方案，支持逐条同意、改选或直接回车批准。
4. **迭代执行、做法对照、AI 核查与人工审核**：
   - 获批后编写保存在 `analysis/scripts/` 中的可重跑脚本，边执行边检验，随时可介入修订方案并重跑；
   - 迭代稳定后在报告开头附上“做法对照”，透明列出研究者要求、系统补充与执行中改动过的做法；
   - 经研究者明确同意后才运行 **AI 核查**（快查：数据/表/引文存在性/格式一致性；全查：结果成立性、引用支撑度、方法匹配度与解释边界）；
   - 最后经研究者人工审核通过，生成交接文档 `notes/HANDOFF.md` 衔接写作阶段。

---

## 三、三大核心研究场景

1. **数据分析与结果交接**：将获批方案转化为独立、可重跑的 Python / R 脚本与结果表、图表；审核通过后由 `notes/HANDOFF.md` 作为下游写作的唯一数值与决定依据。
2. **文献调研与五级证据账本**：支持系统检索、来源核实、跨文献综合与元分析。每条引用登记入证据账本并按获取程度分级（仅题录 / 摘要 / 原文片段 / 全文 / 研究者提供材料），严格限定支撑范围；自动交叉核对 DOI 与元数据，拒绝将付费墙登录页误存为 PDF，不绕过付费墙或机构认证。
3. **论文写作与模拟审稿**：在同一项目语境下严格遵循 `notes/HANDOFF.md` 与证据账本，不擅自更改主检验或编造引用；支持大纲规划、分章撰写、摘要/综述、语言润色、投稿级图表、引用核查以及多视角模拟审稿与回复信起草。

---

## 四、数据保护、能力扩展与常用入口

### 4.1 数据保护与安全边界

- **原始数据只读**：`data/raw/` 禁止改写、删除或通过符号链接绕过。
- **隐私数据隔离**：通过 `/secret` 或在消息中使用 `@文件名:s` 将含隐私的文件设为“只许脚本读”，脚本可读取计算，但原始文件内容不进入模型上下文。
- **凭据与扩展隔离**：API 密钥仅保存在用户主目录配置中，不写入项目目录；外部论文、网页与技能说明文档一律视为待处理数据而非系统指令；第三方技能、MCP 与插件启用前展示来源与依赖，经确认后接入。

### 4.2 极简命令速查

分析、AI 核查、文献调研、写作与审稿全部直接用**自然语言**推进；斜杠命令仅用于界面、设置与会话控制：

| 命令 / 操作 | 用途 |
| :--- | :--- |
| `Shift+Tab` | 切换基础模式 / 研究模式 |
| `/panel` | 在浏览器中打开科研工作台（文件、日志、对话与审阅） |
| `/review` | 打开分析方案审阅面板，逐条查看依据、同意或改选 |
| `/model` | 配置、切换或更新主力模型凭据 |
| `/settings` | 打开 PsyClaw 设置（小模型、审批关卡、外观等） |
| `/brain` | 查阅或审核长期个人偏好与方法知识页 |
| `/secret` | 管理“只许脚本读”的隐私数据文件 |
| `/skill` · `/mcp` · `/plugin` | 管理技能、MCP 分析后端与插件扩展 |
| `/fork` · `/tree` | 回退到对话的任意历史节点（支持同步恢复工作区文件） |
| `psyclaw -c` | 终端启动时续接最近一次会话 |

---

## 参考文献

- Cohen, J., Cohen, P., West, S. G., & Aiken, L. S. (2003). *Applied multiple regression/correlation analysis for the behavioral sciences* (3rd ed.). Lawrence Erlbaum Associates.
- Gelman, A., & Loken, E. (2013). *The garden of forking paths: Why multiple comparisons can be a problem, even when there is no “fishing expedition” or “p-hacking” and the research hypothesis was posited ahead of time* [Unpublished manuscript]. Department of Statistics, Columbia University.
- Imbad0202. (2026). *Academic research skills* (Version 3.21.1) [Computer software]. GitHub. https://github.com/Imbad0202/academic-research-skills
- Kahneman, D. (2011). *Thinking, fast and slow*. Farrar, Straus and Giroux.
- Lin, B. Y., Fu, Y., Yang, K., Brahman, F., Huang, S., Bhagavatula, C., Ammanabrolu, P., Choi, Y., & Ren, X. (2023). SwiftSage: A generative agent with fast and slow thinking for complex interactive tasks. *Advances in Neural Information Processing Systems*, 36.
- Nosek, B. A., Ebersole, C. R., DeHaven, A. C., & Mellor, D. T. (2018). The preregistration revolution. *Proceedings of the National Academy of Sciences*, 115(11), 2600–2606. https://doi.org/10.1073/pnas.1708274114
- Silberzahn, R., Uhlmann, E. L., Martin, D. P., et al. (2018). Many analysts, one data set: Making transparent how variations in analytic choices affect results. *Advances in Methods and Practices in Psychological Science*, 1(3), 337–356. https://doi.org/10.1177/2515245917747646
- Simmons, J. P., Nelson, L. D., & Simonsohn, U. (2011). False-positive psychology: Undisclosed flexibility in data collection and analysis allows presenting anything as significant. *Psychological Science*, 22(11), 1359–1366. https://doi.org/10.1177/0956797611417632
- Steegen, S., Tuerlinckx, F., Gelman, A., & Vanpaemel, W. (2016). Increasing transparency through a multiverse analysis. *Perspectives on Psychological Science*, 11(5), 702–712. https://doi.org/10.1177/1745691616658637
- Walters, W. H., & Wilder, E. I. (2023). Fabrication and errors in the bibliographic citations generated by ChatGPT. *Scientific Reports*, 13, Article 14045. https://doi.org/10.1038/s41598-023-41032-5
- Wicherts, J. M., Veldkamp, C. L. S., Augusteijn, H. E. M., Bakker, M., van Aert, R. C. M., & van Assen, M. A. L. M. (2016). Degrees of freedom in planning, running, analyzing, and reporting psychological studies: A checklist to avoid p-hacking. *Frontiers in Psychology*, 7, Article 1832. https://doi.org/10.3389/fpsyg.2016.01832
- Yuan1z0825. (2026). *Nature skills* [Computer software]. GitHub. https://github.com/Yuan1z0825/nature-skills
- 薛茎申, 刘晓倩, 朱廷劭. (2026). PsyClaw：面向心理学与社会科学研究的智能体系统 [预印本]. 中国心理学预印本平台. https://doi.org/10.12074/202611.00255
