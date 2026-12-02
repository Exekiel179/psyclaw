<p align="center">
  <img src="docs/assets/psyclaw-wordmark.svg" width="520" alt="PsyClaw">
</p>

<p align="center">
  <b>面向社会科学研究的智能体工作台</b><br>
  先问清你想研究什么，再把每一个分析决定摆到你面前：谁定的、依据是什么、还能怎么做
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/psyclaw"><img src="https://img.shields.io/npm/v/psyclaw?label=npm&color=8b93ff" alt="npm"></a>
  <a href="https://www.npmjs.com/package/psyclaw?activeTab=versions"><img src="https://img.shields.io/npm/v/psyclaw/preview?label=preview&color=b9a7f7" alt="preview"></a>
  <img src="https://img.shields.io/badge/node-%E2%89%A522.19-8b93ff" alt="Node >= 22.19">
  <img src="https://img.shields.io/badge/license-CC%20BY--NC%204.0-b9a7f7" alt="CC BY-NC 4.0">
</p>

<p align="center">
  中国科学院心理研究所计算网络心理实验室（CCPL）<br>
  <a href="https://github.com/Exekiel179/psyclaw">GitHub 项目</a> ·
  <a href="https://ccpl.psych.ac.cn/">课题组主页</a>
</p>

---

## 它做什么

| | |
| --- | --- |
| **先问清意图** | 研究模式先确认你想回答什么问题、怎么判断结果，再动数据。 |
| **方案逐条编号** | 每个分析决定都有编号和来源标记：● 你定的　○ PsyClaw 提的　◐ 惯例。 |
| **审阅面板** | 批准方案时、或随时输入 `/review`，逐条看依据和其他做法，可以同意或改选；不强制。 |
| **决定可追溯** | 谁定的、引用的原话、改过什么，都记在项目的 `.psyclaw/` 里，报告附做法对照。 |
| **文件可回退** | `/fork`、`/tree` 回到对话的某一步时，可以把文件一起恢复（不碰你自己的 git）。 |
| **可扩展** | Skill、插件和 MCP 服务器（如 MNE-MCP 自带的脑电分析 skill）在 `/skill`、`/plugin`、`/mcp` 里管理。 |

PsyClaw 不替代统计软件，也不会把没有核实过的引用、结果或审稿意见写成事实。

## 安装

需要 Node.js `>=22.19.0`。

```bash
npm install -g psyclaw@latest      # 正式版
npm install -g psyclaw@preview     # 预览版（最新功能）
```

<details>
<summary>中国大陆镜像 · 安装脚本 · Windows</summary>

```bash
npm install -g psyclaw@latest --registry=https://registry.npmmirror.com
# 或
PSYCLAW_CN=1 curl -fsSL https://exekiel179.github.io/psyclaw/install.sh | sh
```

```powershell
irm https://exekiel179.github.io/psyclaw/install.ps1 | iex
```

</details>

## 五分钟开始

```bash
cd my-study
psyclaw
```

1. 第一次启动没有模型配置时，会进入配置流程。API Key 只写进用户级的 `~/.psyclaw/agent/auth.json`，不进项目、不进 Git。
2. 按 `Shift+Tab` 在基础模式和研究模式之间切换。
3. 研究模式第一次做分析或写作时，PsyClaw 会在这个文件夹里建立研究工作区；数据不在 `data/` 里时会问一次要不要移到 `data/raw/`（只读保护）。其他文件夹用到时才建。
4. 说出你的研究问题，确认 PsyClaw 复述的意图，看方案，开工。

## 常用命令

| 需求 | 命令 |
| --- | --- |
| 启动 / 续接会话 | `psyclaw` · `psyclaw -c` |
| 审阅分析方案 | `/review` |
| 模型 | `/model` |
| Skill / 插件 / MCP | `/skill` · `/plugin` · `/mcp` |
| 设置（配色、语言、方案是否要批准、遥测） | `/settings` · `/lang` |
| 科研面板 | `/panel` |
| 回退到之前某一步 | `/fork` · `/tree` |
| 登记证据 | `psyclaw evidence add <path> --level user\|fulltext` |
| 更新 | `psyclaw check-updates` · `psyclaw update` |
| 遥测 | `psyclaw telemetry off\|on\|status`（默认开启，可关；不含研究内容） |

全部命令见 `psyclaw --help` 和对话里的 `/help`。

## 文档

**研究者**：[使用白皮书](docs/使用白皮书.md) · [ARS 模式](docs/PsyClaw-ARS模式.md) · [遥测说明](docs/telemetry.md) · [文档与产物目录规范](docs/文档规范.md)

**贡献者**（实现契约，不是日常使用说明）：[开工纪要](docs/开工纪要.md) · [架构蓝图](docs/架构蓝图.md) · [评测框架](docs/评测框架.md) · [技能与生态准入清单](docs/技能与生态准入清单.md) · [威胁模型](docs/威胁模型.md) · [AGENTS.md](AGENTS.md)

## 从源码开发

```bash
pnpm install && pnpm build && npm link
psyclaw --help
```

源码树里请用 Git 同步，不要跑 `psyclaw update`（它会拒绝覆盖本地修改）。

<details>
<summary>发布（维护者）</summary>

```bash
RELEASE_NOTES="改动一|改动二" pnpm release:preview   # 预览版，npm dist-tag preview
RELEASE_MESSAGE="release: describe the change" pnpm release:push   # 正式版
```

标签推送后由 GitHub Actions（Node 22 + Trusted Publishing）在三个平台检查并发布到 npm。

</details>

<details>
<summary>迁移与卸载</summary>

出现 `ModuleNotFoundError: No module named 'psyclaw.cli'`，说明还指向旧的 Python 入口。用 `Get-Command psyclaw -All` 或 `which -a psyclaw` 找到它并移除，再装当前的 npm 包：

```bash
npm uninstall -g psyclaw
npm install -g psyclaw@latest
```

只卸载程序：`npm uninstall -g psyclaw`。同时清除用户配置和会话：再删除 `~/.psyclaw`（不会删研究项目目录）。

</details>

## 更新说明

每个版本改了什么见 [CHANGELOG.md](CHANGELOG.md)；升级后第一次启动时，PsyClaw 也会在启动页列出这一版的变化。

## 许可证

[CC BY-NC 4.0](LICENSE)：可以自由使用和改编，需署名，不得用于商业目的。
