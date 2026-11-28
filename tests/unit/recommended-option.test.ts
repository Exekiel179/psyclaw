import { describe, expect, it } from "vitest";
import { recommendedOptionIndex } from "../../src/wake-options/runtime.js";

const opts = [
  { id: "pyvista", label: "A. 装 pyvista 补 3D 皮层渲染图" },
  { id: "check_quick", label: "B. 跑 AI /check quick（流程核对，推荐）" },
  { id: "verify", label: "C. 直接进入人审核实" },
];

describe("recommended option index (cursor start)", () => {
  it("finds the recommendation by id, label or number", () => {
    expect(recommendedOptionIndex(opts, "check_quick：先核对流程")).toBe(1);
    expect(recommendedOptionIndex(opts, "推荐 C：直接进入人审核实")).toBe(2);
    expect(recommendedOptionIndex(opts, "2")).toBe(1);
    expect(recommendedOptionIndex(opts, "B. 跑 AI /check quick（流程核对，推荐）")).toBe(1);
    expect(recommendedOptionIndex([{ id: "approve", label: "批准方案，开始分析" }, { id: "scope", label: "只先跑 Q1–Q2" }], "approve：方案已覆盖全部五个研究问题（选项1）")).toBe(0);
  });

  it("falls back to the first option", () => {
    expect(recommendedOptionIndex(opts, undefined)).toBe(0);
    expect(recommendedOptionIndex(opts, "随便")).toBe(0);
  });
});
