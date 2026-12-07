import { describe, expect, it } from "vitest";
import { PlanReviewComponent, type PlanReviewItem, type PlanReviewResult } from "../../src/tui/plan-review.js";

const items: PlanReviewItem[] = [
  { id: "p:D1", label: "D1", rq: "RQ1", by: "researcher", question: "样本", choice: "全部", basis: "你说过：「不排除」", options: ["全部", "排除"] },
  { id: "p:D2", label: "D2", rq: "RQ4", by: "analyst", question: "反应时汇总", choice: "每格均值", basis: "惯例：便于方差分析", options: ["每格均值", "每格中位数", "试次水平混合模型"] },
  { id: "p:X1", label: "X1", by: "added", question: "分析者补充的分析", choice: "按站点分开估计", basis: "PsyClaw 补的：站点可能不同", options: [] },
];
const colors: string[] = [];
const theme = { fg: (c: string, t: string) => { colors.push(c); return `<${c}>${t}</${c}>`; }, bold: (t: string) => t };
const keys = { matches: (data: string, name: string) => (name === "tui.select.confirm" && data === "\r") || (name === "tui.select.cancel" && data === "\x1b") || (name === "tui.select.down" && data === "DOWN") || (name === "tui.select.up" && data === "UP") };
const make = () => {
  let out: PlanReviewResult | undefined;
  const c = new PlanReviewComponent("开始分析前看一下方案（3 条）", items, "确定并开始", { requestRender() {} } as any, theme as any, keys as any, (r) => { out = r; });
  return { c, result: () => out };
};

describe("plan review panel (12-01)", () => {
  it("shows every point grouped by research question, colour by who settled it, with basis and alternatives of the focused one", () => {
    const { c } = make();
    c.handleInput("DOWN");
    const text = c.render(140).join("\n");
    expect(text).toContain("RQ1");
    expect(text).toContain("RQ4");
    expect(text).toContain("<success>●</success> D1 样本：全部");
    expect(text).toContain("<warning>◐</warning> D2 反应时汇总：每格均值");
    expect(text).toContain("<accent>○</accent> X1");
    expect(text).toContain("依据：惯例：便于方差分析");
    expect(text).toContain("2) 每格中位数");
    expect(text).toContain("1) 每格均值（现在）");
    expect(text).toContain("已看 2/3");
    expect(text).not.toContain("不必全看");
  });

  it("arms confirmation on first Enter when nothing was ticked, and submits on second Enter", () => {
    const { c, result } = make();
    c.handleInput("\r");
    expect(result()).toBeUndefined();
    expect(c.render(120).join("\n")).toContain("尚未按空格逐条勾选：再按一次 Enter");
    c.handleInput("\r");
    expect(result()).toEqual({ type: "submit", agreed: [], changed: [], seen: 1 });
  });

  it("records agreement with Space and a switch with a number; picking the current option again is agreement", () => {
    const { c, result } = make();
    c.handleInput(" ");
    c.handleInput("DOWN");
    c.handleInput("2");
    expect(c.render(140).join("\n")).toContain("改为 2)");
    c.handleInput("DOWN");
    c.handleInput("1"); // X1 has no alternatives: nothing happens
    c.handleInput("\r");
    expect(result()).toEqual({ type: "submit", agreed: ["p:D1"], changed: [{ id: "p:D2", option: 2, label: "每格中位数" }], seen: 3 });
  });

  it("returns to the chat on Esc", () => {
    const { c, result } = make();
    c.handleInput("\x1b");
    expect(result()).toEqual({ type: "cancel" });
  });
});
