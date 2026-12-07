import type { KeybindingsManager, TUI } from "@earendil-works/pi-tui";
import { matchesKey, truncateToWidth, wrapTextWithAnsi } from "@earendil-works/pi-tui";
import type { Theme } from "@earendil-works/pi-coding-agent";
import type { WakeOptionItem, WakeOptionsMode } from "../panel/hub.js";

export type WakeOptionsUiResult =
  | { type: "submit"; selectedIds: string[] }
  | { type: "cancel" };

const MAX_VISIBLE = 9;

/**
 * CLI renderer for psyclaw_ask — choice (radio) or checklist (toggle).
 */
export class WakeOptionsComponent {
  focused = false;
  private selectedIndex = 0;
  private readonly checked = new Set<string>();
  private completed = false;

  constructor(
    private readonly title: string,
    private readonly prompt: string | undefined,
    private readonly mode: WakeOptionsMode,
    private readonly items: WakeOptionItem[],
    private readonly allowMultiple: boolean,
    private readonly minSelections: number,
    private readonly tui: TUI,
    private readonly theme: Theme,
    private readonly keybindings: KeybindingsManager,
    private readonly done: (result: WakeOptionsUiResult) => void,
    initialIndex = 0,
  ) {
    if (initialIndex > 0 && initialIndex < this.items.length) this.selectedIndex = initialIndex;
    for (const item of items) {
      if (item.checked) this.checked.add(item.id);
    }
    const start = items[this.selectedIndex] ?? items[0];
    if (mode === "choice" && this.checked.size === 0 && start) {
      this.checked.add(start.id);
    }
  }

  invalidate(): void {}

  render(width: number): string[] {
    const contentWidth = Math.max(28, width - 4);
    const start = Math.min(
      Math.max(0, this.selectedIndex - Math.floor(MAX_VISIBLE / 2)),
      Math.max(0, this.items.length - MAX_VISIBLE),
    );
    const visible = this.items.slice(start, start + MAX_VISIBLE);
    const lines = [
      `  ${this.theme.fg("accent", this.theme.bold(truncateToWidth(`选择框 · ${this.title}`, Math.max(24, contentWidth - 2))))}`,
      "",
    ];
    const bodyWidth = Math.max(24, contentWidth - 2);
    if (this.prompt) {
      for (const paragraph of this.prompt.split(/\r?\n/)) {
        if (!paragraph.trim()) {
          lines.push("");
          continue;
        }
        for (const wrapped of wrapTextWithAnsi(paragraph, bodyWidth)) {
          lines.push(`  ${wrapped}`);
        }
      }
      lines.push("");
    }
    let dividerInserted = false;
    const hasNumbered = visible.some((it) => /^\d+\.\s/.test(it.label));
    for (const [offset, item] of visible.entries()) {
      const index = start + offset;
      const isActionItem = hasNumbered && !/^\d+\.\s/.test(item.label);
      if (isActionItem && !dividerInserted) {
        dividerInserted = true;
        lines.push(this.theme.fg("dim", "  ────────────────────"));
      }
      const focused = index === this.selectedIndex;
      const on = this.checked.has(item.id);
      const marker = this.mode === "checklist" || this.allowMultiple
        ? (on ? "[x]" : "[ ]")
        : (on ? "(•)" : "( )");
      const pointer = focused ? this.theme.fg("accent", ">") : " ";
      const prefix = `${pointer} ${marker} `;
      const numMatch = /^(\d+\.\s+)/.exec(item.label);
      const contIndent = " ".repeat(6 + (numMatch ? numMatch[1]!.length : 0));
      const wrappedLabel = wrapTextWithAnsi(item.label, Math.max(16, contentWidth - 6));
      wrappedLabel.forEach((seg, segIdx) => {
        const line = `${segIdx === 0 ? prefix : contIndent}${seg}`;
        lines.push(focused ? this.theme.bold(line) : line);
      });
      if (item.description && focused) {
        for (const descLine of wrapTextWithAnsi(item.description, Math.max(16, contentWidth - contIndent.length))) {
          lines.push(this.theme.fg("dim", `${contIndent}${descLine}`));
        }
      }
    }
    if (this.items.length > MAX_VISIBLE) {
      lines.push(this.theme.fg("dim", truncateToWidth(`  ${this.selectedIndex + 1}/${this.items.length}`, contentWidth)));
    }
    const hint = this.mode === "checklist" || this.allowMultiple
      ? "↑/↓ 移动 · Space 勾选 · Enter 提交 · Esc 取消"
      : "↑/↓ 移动 · Enter 确认 · Esc 取消";
    lines.push("", `  ${this.theme.fg("dim", truncateToWidth(hint, bodyWidth))}`);
    return lines;
  }

  handleInput(data: string): void {
    if (this.completed) return;
    if (this.keybindings.matches(data, "tui.select.cancel")) {
      this.completed = true;
      this.done({ type: "cancel" });
      return;
    }
    if (this.items.length === 0) return;
    if (this.keybindings.matches(data, "tui.select.up") || matchesKey(data, "k")) {
      this.selectedIndex = (this.selectedIndex - 1 + this.items.length) % this.items.length;
      this.tui.requestRender();
      return;
    }
    if (this.keybindings.matches(data, "tui.select.down") || matchesKey(data, "j")) {
      this.selectedIndex = (this.selectedIndex + 1) % this.items.length;
      this.tui.requestRender();
      return;
    }
    if (data === " " || matchesKey(data, "space")) {
      this.toggleCurrent();
      this.tui.requestRender();
      return;
    }
    if (this.keybindings.matches(data, "tui.select.confirm")) {
      if (this.mode === "choice" && !this.allowMultiple) {
        const current = this.items[this.selectedIndex];
        if (!current) return;
        this.completed = true;
        this.done({ type: "submit", selectedIds: [current.id] });
        return;
      }
      if (this.checked.size < this.minSelections) {
        return;
      }
      this.completed = true;
      this.done({ type: "submit", selectedIds: [...this.checked] });
    }
  }

  private toggleCurrent(): void {
    const current = this.items[this.selectedIndex];
    if (!current) return;
    if (this.mode === "choice" && !this.allowMultiple) {
      this.checked.clear();
      this.checked.add(current.id);
      return;
    }
    if (this.checked.has(current.id)) this.checked.delete(current.id);
    else this.checked.add(current.id);
  }
}
