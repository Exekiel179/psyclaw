import type { KeybindingsManager, TUI } from "@earendil-works/pi-tui";
import { matchesKey, truncateToWidth, visibleWidth, wrapTextWithAnsi } from "@earendil-works/pi-tui";
import type { Theme } from "@earendil-works/pi-coding-agent";
import { decisionMark, MARK_CONVENTION, MARK_PSYCLAW, MARK_YOU } from "../research/marks.js";
import { stripRecommendTag } from "../research/plan-message.js";

/**
 * Plan review panel (12-01): every decided point of the plan, conventions included, read from the decision
 * record by code, so what the researcher sees does not depend on how the model retold the plan. Replaces the
 * 11-30 read-check, where Enter needed every point ticked. Nothing here is required: the researcher can agree
 * with a point (Space), switch it to another option (a number), or just press Enter. Colours follow the marks:
 * ● the researcher's (green), ◐ convention (yellow), ○ PsyClaw's (accent).
 */
export interface PlanReviewItem {
  id: string;
  /** D3, X1 … */
  label: string;
  rq?: string;
  by?: string;
  question: string;
  choice: string;
  /** Why it is settled: the researcher's words, the materials' words, or the convention and its source. */
  basis?: string;
  /** The option followed and the alternatives; empty when none were given. */
  options: string[];
}

export type PlanReviewResult =
  | { type: "submit"; agreed: string[]; changed: Array<{ id: string; option: number; label: string }>; seen: number }
  | { type: "cancel" };

const MAX_VISIBLE = 8;

export class PlanReviewComponent {
  focused = false;
  private selected = 0;
  private completed = false;
  private confirmArmed = false;
  private readonly agreed = new Set<string>();
  private readonly changed = new Map<string, number>();
  private readonly seen = new Set<number>([0]);
  /** Index (0-based) of the option each item currently follows, -1 when its choice is not among the options. */
  private readonly current: number[];

  constructor(
    private readonly title: string,
    private readonly items: PlanReviewItem[],
    private readonly enterLabel: string,
    private readonly tui: TUI,
    private readonly theme: Theme,
    private readonly keybindings: KeybindingsManager,
    private readonly done: (result: PlanReviewResult) => void,
  ) {
    this.current = items.map((item) => item.options.findIndex((o) => stripRecommendTag(o) === stripRecommendTag(item.choice)));
  }

  invalidate(): void {}

  private markColor(by: string | undefined, text: string): string {
    const mark = decisionMark(by);
    const color = mark === MARK_YOU ? "success" : mark === MARK_CONVENTION ? "warning" : "accent";
    return this.theme.fg(color, text);
  }

  private state(item: PlanReviewItem): string {
    const n = this.changed.get(item.id);
    if (n !== undefined) return this.theme.bold(this.theme.fg("error", `改为 ${n})`));
    if (this.agreed.has(item.id)) return this.theme.fg("success", "✓ 同意");
    return "";
  }

  render(width: number): string[] {
    const w = Math.max(32, width - 4);
    const count = (mark: string) => this.items.filter((i) => decisionMark(i.by) === mark).length;
    const lines = [
      this.theme.fg("accent", this.theme.bold(truncateToWidth(this.title, w))),
      truncateToWidth([
        this.markColor("researcher", `${MARK_YOU} 你定的 ${count(MARK_YOU)}`),
        this.markColor("analyst", `${MARK_CONVENTION} 惯例 ${count(MARK_CONVENTION)}`),
        this.markColor("added", `${MARK_PSYCLAW} PsyClaw 提的或补的 ${count(MARK_PSYCLAW)}`),
      ].join("   "), w),
      "",
    ];
    const start = Math.min(Math.max(0, this.selected - Math.floor(MAX_VISIBLE / 2)), Math.max(0, this.items.length - MAX_VISIBLE));
    if (start > 0) lines.push(this.theme.fg("dim", `  ↑ 上面还有 ${start} 条`));
    let lastRq: string | undefined = start > 0 ? this.items[start - 1]?.rq : undefined;
    for (let i = start; i < Math.min(this.items.length, start + MAX_VISIBLE); i++) {
      const item = this.items[i]!;
      if (item.rq && item.rq !== lastRq) lines.push(this.theme.fg("muted", this.theme.bold(truncateToWidth(`  ${item.rq}`, w))));
      lastRq = item.rq;
      const focused = i === this.selected;
      const pointer = focused ? this.theme.fg("accent", ">") : " ";
      const n = this.changed.get(item.id);
      const shown = stripRecommendTag(n !== undefined ? item.options[n - 1]! : item.choice);
      const shortQ = item.rq && item.question.startsWith(item.rq)
        ? item.question.slice(item.rq.length).replace(/^(?:\s*[（(][^）)]*[）)])?\s*[:：\-—]?\s*/, "") || item.question
        : item.question;
      const prefix = `${pointer} ${this.markColor(item.by, decisionMark(item.by))} `;
      const state = this.state(item);
      const stateW = state ? visibleWidth(state) : 0;
      const maxLeft = Math.max(10, w - (state ? stateW + 2 : 0));
      const textBudget = Math.max(6, maxLeft - visibleWidth(prefix));
      const fullLine = `${item.label} ${shortQ}：${shown}`;
      if (focused) {
        const wrapped = wrapTextWithAnsi(fullLine, textBudget);
        const contPad = " ".repeat(visibleWidth(prefix));
        wrapped.forEach((part, idx) => {
          const styled = this.theme.bold(part);
          if (idx === 0) {
            const left = `${prefix}${styled}`;
            if (state) {
              const pad = Math.max(2, w - visibleWidth(left) - stateW);
              lines.push(`${left}${" ".repeat(pad)}${state}`);
            } else {
              lines.push(left);
            }
          } else {
            lines.push(`${contPad}${styled}`);
          }
        });
      } else {
        const truncated = truncateToWidth(fullLine, textBudget);
        const styledText = this.agreed.has(item.id)
          ? this.theme.fg("success", truncated)
          : truncated;
        const left = `${prefix}${styledText}`;
        if (state) {
          const pad = Math.max(2, w - visibleWidth(left) - stateW);
          lines.push(`${left}${" ".repeat(pad)}${state}`);
        } else {
          lines.push(left);
        }
      }
      if (!focused) continue;
      if (item.basis) {
        for (const bl of wrapTextWithAnsi(`依据：${item.basis}`, Math.max(16, w - 6))) {
          lines.push(this.theme.fg("dim", `      ${bl}`));
        }
      }
      if (item.options.length > 1) {
        const opts = item.options.map((o, k) => {
          const text = `${k + 1}) ${stripRecommendTag(o)}`;
          if (n === k + 1) return this.theme.bold(this.theme.fg("error", text));
          return k === this.current[i] ? this.theme.bold(`${text}（现在）`) : text;
        });
        for (const o of opts) {
          for (const ol of wrapTextWithAnsi(o, Math.max(16, w - 6))) {
            lines.push(`      ${ol}`);
          }
        }
      } else {
        lines.push(this.theme.fg("dim", truncateToWidth("      没有列出其他做法：要改就按 Esc 回到对话，直接写你的做法", w)));
      }
    }
    const rest = this.items.length - (start + MAX_VISIBLE);
    if (rest > 0) lines.push(this.theme.fg("dim", `  ↓ 下面还有 ${rest} 条`));
    lines.push(
      "",
      ...(this.confirmArmed ? [this.theme.fg("warning", truncateToWidth(`尚未按空格逐条勾选：再按一次 Enter 确认按当前方案${this.enterLabel}，或按 ↑/↓ 与空格逐条核对`, w))] : []),
      truncateToWidth(`已看 ${this.seen.size}/${this.items.length} · ${this.theme.fg("success", `同意 ${this.agreed.size}`)} · ${this.theme.fg("error", `改过 ${this.changed.size}`)}`, w),
      this.theme.fg("dim", truncateToWidth(`↑/↓ 逐条看 · 空格 同意 · 数字 改选 · Enter ${this.enterLabel} · Esc 回到对话`, w)),
    );
    return lines;
  }

  handleInput(data: string): void {
    if (this.completed) return;
    if (this.keybindings.matches(data, "tui.select.cancel")) {
      this.completed = true;
      this.done({ type: "cancel" });
      return;
    }
    if (this.keybindings.matches(data, "tui.select.confirm")) {
      if (this.items.length > 1 && this.agreed.size === 0 && this.changed.size === 0 && !this.confirmArmed) {
        this.confirmArmed = true;
        this.tui.requestRender();
        return;
      }
      this.completed = true;
      this.done({
        type: "submit",
        agreed: [...this.agreed],
        changed: [...this.changed.entries()].map(([id, option]) => ({ id, option, label: this.items.find((i) => i.id === id)!.options[option - 1]! })),
        seen: this.seen.size,
      });
      return;
    }
    this.confirmArmed = false;
    if (this.items.length === 0) return;
    if (this.keybindings.matches(data, "tui.select.up") || matchesKey(data, "k")) {
      this.move(-1);
      return;
    }
    if (this.keybindings.matches(data, "tui.select.down") || matchesKey(data, "j")) {
      this.move(1);
      return;
    }
    const item = this.items[this.selected]!;
    if (data === " " || matchesKey(data, "space")) {
      if (this.changed.has(item.id) || !this.agreed.has(item.id)) {
        this.changed.delete(item.id);
        this.agreed.add(item.id);
      } else this.agreed.delete(item.id);
      this.tui.requestRender();
      return;
    }
    if (/^[1-9]$/.test(data)) {
      const n = Number(data);
      if (n > item.options.length || item.options.length < 2) return;
      if (n - 1 === this.current[this.selected]) {
        this.changed.delete(item.id);
        this.agreed.add(item.id);
      } else {
        this.agreed.delete(item.id);
        this.changed.set(item.id, n);
      }
      this.tui.requestRender();
    }
  }

  private move(step: number): void {
    this.selected = (this.selected + step + this.items.length) % this.items.length;
    this.seen.add(this.selected);
    this.tui.requestRender();
  }
}
