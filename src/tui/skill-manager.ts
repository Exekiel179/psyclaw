import type { KeybindingsManager, TUI } from "@earendil-works/pi-tui";
import { Key, matchesKey, truncateToWidth } from "@earendil-works/pi-tui";
import type { Theme } from "@earendil-works/pi-coding-agent";

/** "served": provided by a connected MCP server (12-01), available while the server is on. */
export type SkillManagerStatus = "core" | "served" | "enabled" | "disabled" | "missing" | "blocked";

export interface SkillManagerItem {
  id: string;
  name: string;
  description: string;
  status: SkillManagerStatus;
  sourceRef?: string;
  reason?: string;
  details?: string[];
  configuredEnabled?: boolean;
  /** Heading shown above the first item of a group, e.g. "本机已有（12）". */
  group?: string;
  /** A short dim label beside the name: where an installed skill comes from, or what a recommended one is for. */
  tag?: string;
}

export interface SkillManagerOptions {
  title?: string;
  itemLabel?: string;
  lockedMessage?: string;
  missingMessage?: string;
  footer?: string;
  enterAction?: "details" | "install";
  enabledText?: string;
  disabledText?: string;
  blockedText?: string;
  toggleEnabled?: boolean;
}

export type SkillManagerAction =
  | { type: "close" }
  | { type: "pick" }
  | { type: "toggle"; id: string; enabled: boolean }
  | { type: "toggle-all"; enabled: boolean }
  | { type: "install"; id: string };

const MAX_VISIBLE = 10;

function statusLabel(status: SkillManagerStatus): string {
  if (status === "core") return "[◆]";
  if (status === "served") return "[◇]";
  if (status === "enabled") return "[●]";
  if (status === "disabled") return "[ ]";
  if (status === "missing") return "[↓]";
  return "[!]";
}

function statusText(status: SkillManagerStatus, options: SkillManagerOptions): string {
  if (status === "core") return "内置，始终启用";
  if (status === "served") return "由 MCP 服务器提供，服务器连上就能用（在 /mcp 里启停服务器）";
  if (status === "enabled") return options.enabledText ?? "已启用，重启后按此配置加载";
  if (status === "disabled") return options.disabledText ?? "已安装，当前未启用";
  if (status === "missing") return "尚未安装";
  return options.blockedText ?? "暂不可用";
}

export class SkillManagerComponent {
  focused = false;
  private selectedIndex = 0;
  private notice = "";
  /** First Enter on a missing item arms install; second Enter confirms. */
  private pendingInstallId: string | undefined;

  constructor(
    private readonly items: SkillManagerItem[],
    private readonly tui: TUI,
    private readonly theme: Theme,
    private readonly keybindings: KeybindingsManager,
    private readonly done: (action: SkillManagerAction) => void,
    private readonly options: SkillManagerOptions = {},
  ) {}

  invalidate(): void {}

  render(width: number): string[] {
    const contentWidth = Math.max(24, width - 4);
    const enabled = this.items.filter((item) => item.status === "core" || item.status === "served" || item.status === "enabled").length;
    const issues = this.items.filter((item) => item.status === "blocked").length;
    const selected = this.items[this.selectedIndex];
    const start = Math.min(
      Math.max(0, this.selectedIndex - Math.floor(MAX_VISIBLE / 2)),
      Math.max(0, this.items.length - MAX_VISIBLE),
    );
    const visible = this.items.slice(start, start + MAX_VISIBLE);
    const installedCount = this.items.filter((item) => item.status !== "missing").length;
    const missingCount = this.items.length - installedCount;
    const summary = `本机 ${installedCount} 个（启用 ${enabled}）· 推荐 ${missingCount} 个${issues ? ` · ${issues} 个需处理` : ""}`;
    const modeTip = this.options.toggleEnabled === false
      ? undefined
      : "提示：绘图/文献/审稿等专业 Skill 在研究模式直接用；自带独立大流程的重型 Skill 可按 Shift+Tab 切基础模式后 /<名> 运行。";
    const footer = this.options.footer
      ?? "↑/↓ 移动 · Space 启用/停用或安装 · p 按方向挑选 · Enter 看介绍 · Esc 关闭（外部 Skill 不安装也可）";
    const nameWidth = Math.min(32, Math.max(12, ...this.items.map((item) => item.name.length + 2)));
    const lines = [
      this.theme.fg("accent", this.theme.bold(truncateToWidth(this.options.title ?? "Skill 管理", contentWidth))),
      this.theme.fg("dim", truncateToWidth(summary, contentWidth)),
      ...(modeTip ? [this.theme.fg("dim", truncateToWidth(modeTip, contentWidth))] : []),
      "",
    ];

    for (const [offset, item] of visible.entries()) {
      const previous = offset > 0 ? visible[offset - 1] : this.items[start - 1];
      if (item.group && (offset === 0 || item.group !== previous?.group)) {
        if (lines.length > 3) lines.push("");
        lines.push(this.theme.fg("accent", truncateToWidth(`  ${item.group}`, contentWidth)));
      }
      const active = start + offset === this.selectedIndex;
      const prefix = active ? this.theme.fg("accent", ">") : " ";
      const state = item.status === "blocked"
        ? this.theme.fg("warning", statusLabel(item.status))
        : item.status === "enabled" || item.status === "core" || item.status === "served"
          ? this.theme.fg("success", statusLabel(item.status))
          : this.theme.fg("muted", statusLabel(item.status));
      const name = item.tag ? item.name.padEnd(nameWidth) : item.name;
      const label = `${prefix} ${state} ${active ? this.theme.bold(name) : name}${item.tag ? this.theme.fg("dim", item.tag) : ""}`;
      lines.push(truncateToWidth(label, contentWidth));
    }

    if (selected) {
      lines.push(
        "",
        this.theme.fg("borderMuted", "─".repeat(Math.max(1, Math.min(contentWidth, 72)))),
        this.theme.bold(truncateToWidth(selected.name, contentWidth)),
        this.theme.fg("muted", truncateToWidth(statusText(selected.status, this.options), contentWidth)),
        truncateToWidth(selected.description || "暂无说明", contentWidth),
      );
      if (selected.sourceRef) lines.push(this.theme.fg("dim", truncateToWidth(`来源：${selected.sourceRef}`, contentWidth)));
      for (const detail of selected.details ?? []) lines.push(this.theme.fg("dim", truncateToWidth(detail, contentWidth)));
      if (selected.reason) lines.push(this.theme.fg("warning", truncateToWidth(`原因：${selected.reason}`, contentWidth)));
    }
    if (this.notice) lines.push("", this.theme.fg("warning", truncateToWidth(this.notice, contentWidth)));
    lines.push("", this.theme.fg("dim", truncateToWidth(footer, contentWidth)));
    return lines;
  }

  handleInput(data: string): void {
    if (this.items.length === 0) {
      if (this.keybindings.matches(data, "tui.select.cancel")) this.done({ type: "close" });
      return;
    }
    if (this.keybindings.matches(data, "tui.select.cancel")) {
      this.done({ type: "close" });
      return;
    }
    if (this.keybindings.matches(data, "tui.select.up") || matchesKey(data, "k")) {
      this.selectedIndex = (this.selectedIndex - 1 + this.items.length) % this.items.length;
      this.notice = "";
      this.pendingInstallId = undefined;
      this.tui.requestRender();
      return;
    }
    if (this.keybindings.matches(data, "tui.select.down") || matchesKey(data, "j")) {
      this.selectedIndex = (this.selectedIndex + 1) % this.items.length;
      this.notice = "";
      this.pendingInstallId = undefined;
      this.tui.requestRender();
      return;
    }

    // Batch operations: `a` enables every manageable item, `d` disables every
    // manageable item. Core and blocked items are skipped by the handler.
    if (matchesKey(data, "a")) {
      this.done({ type: "toggle-all", enabled: true });
      return;
    }
    if (matchesKey(data, "d")) {
      this.done({ type: "toggle-all", enabled: false });
      return;
    }
    if (matchesKey(data, "p") && this.options.toggleEnabled !== false) {
      this.done({ type: "pick" });
      return;
    }

    const item = this.items[this.selectedIndex]!;
    // `r` reinstalls an already-present recommended item without changing the
    // Space/Enter enable-disable path.
    if (matchesKey(data, "r") && this.options.toggleEnabled !== false) {
      if (item.status === "core" || item.status === "served") {
        this.notice = item.status === "served" ? "这个 Skill 由 MCP 服务器提供，升级服务器即更新。" : this.options.lockedMessage ?? "核心 Skill 始终启用，不能重新安装。";
        this.tui.requestRender();
        return;
      }
      if (item.status === "missing") {
        this.notice = "尚未安装；请用 Enter/Space 安装，而不是重新安装。";
        this.tui.requestRender();
        return;
      }
      if (this.pendingInstallId !== item.id) {
        this.pendingInstallId = item.id;
        this.notice = `再按 r 确认重新安装「${item.name}」；↑/↓ 取消本次确认。`;
        this.tui.requestRender();
        return;
      }
      this.pendingInstallId = undefined;
      this.done({ type: "install", id: item.id });
      return;
    }

    // Space: immediate install/toggle. Enter on missing: first shows intro,
    // second confirms install. Plugins may force Enter to install-only.
    if (matchesKey(data, Key.space) || this.keybindings.matches(data, "tui.select.confirm")) {
      const isEnter = this.keybindings.matches(data, "tui.select.confirm");
      if (item.id === "__pick__") {
        this.done({ type: "pick" });
        return;
      }
      if (this.options.toggleEnabled === false) {
        if (isEnter && (item.status === "missing" || this.options.enterAction === "install")) {
          if (item.status === "missing" && this.pendingInstallId !== item.id) {
            this.pendingInstallId = item.id;
            this.notice = [
              `介绍：${item.description || item.name}`,
              item.sourceRef ? `来源：${item.sourceRef}` : undefined,
              `再按 Enter 确认安装「${item.name}」；↑/↓ 取消本次确认。`,
            ].filter(Boolean).join(" · ");
            this.tui.requestRender();
            return;
          }
          this.pendingInstallId = undefined;
          this.done({ type: "install", id: item.id });
          return;
        }
        if (this.options.enterAction === "details") {
          this.notice = this.options.lockedMessage
            ?? item.reason
            ?? (item.sourceRef ? `固定来源：${item.sourceRef}` : `查看 ${this.options.itemLabel ?? "项目"} 详情。`);
          this.tui.requestRender();
          return;
        }
        this.notice = `此处只管理推荐安装；${this.options.itemLabel ?? "项目"}的启停与移除由其原生管理器处理。`;
        this.tui.requestRender();
        return;
      }
      if (item.status === "served") {
        this.notice = "这个 Skill 由 MCP 服务器提供，不能在这里单独启停；在 /mcp 里启停对应的服务器。";
        this.tui.requestRender();
        return;
      }
      if (item.status === "core") {
        this.notice = this.options.lockedMessage ?? (isEnter
          ? "这是 PsyClaw 核心 Skill，始终加载且不会被同名第三方 Skill 覆盖。"
          : "核心 Skill 始终启用，不能在这里停用。");
        this.tui.requestRender();
        return;
      }
      if (item.status === "missing") {
        if (isEnter && this.pendingInstallId !== item.id) {
          this.pendingInstallId = item.id;
          this.notice = [
            `介绍：${item.description || item.name}`,
            item.sourceRef ? `来源：${item.sourceRef}` : undefined,
            `再按 Enter 确认安装「${item.name}」（不安装也可以，外部 Skill 效果不一定比内置流程更优）；Space 可直接安装；↑/↓ 取消。`,
          ].filter(Boolean).join(" · ");
          this.tui.requestRender();
          return;
        }
        this.pendingInstallId = undefined;
        this.done({ type: "install", id: item.id });
        return;
      }
      if (item.status === "blocked" && item.configuredEnabled === true) {
        this.done({ type: "toggle", id: item.id, enabled: false });
        return;
      }
      if (item.status === "blocked") {
        this.notice = item.reason ?? `该 ${this.options.itemLabel ?? "Skill"} 未通过来源、许可或依赖预检。`;
        this.tui.requestRender();
        return;
      }
      // Installed: enabled → disable, disabled → enable.
      this.done({ type: "toggle", id: item.id, enabled: item.status === "disabled" });
      return;
    }
  }
}
