import { describe, expect, it } from "vitest";
import type { Decision } from "../../src/research/decisions.js";
import { appendixCoverage, appendixGaps, askedRows, choiceOf, isWorkflowMetaText, renderPractice, renderPracticeAppendix, rowFor, rqOf, topicOf } from "../../src/research/practice.js";

const dec = (id: string, question: string, extra: Partial<Decision> = {}): Decision => ({
  id, question, options: [], status: "settled", by: "researcher", history: [], ...extra,
});

describe("做法对照 as a report appendix (12-07)", () => {
  it("shortens questions and resolves 按推荐", () => {
    expect(topicOf("RQ1a RQ1a（性别关联）：如何核验并编码 survived？")).toBe("如何核验并编码 survived？");
    expect(topicOf("RQ1a–RQ1c：预先规定显著性水平。")).toBe("预先规定显著性水平。");
    expect(topicOf("确认协变量与缺失值处理：我看到性别关联部分选择了加入年龄、票价调整，但舱位关联和交互分析选择不加额外协变量，请选一个统一处理方案。")).toBe("确认协变量与缺失值处理");
    expect(topicOf("Covariates")).toBe("Covariates");
    expect(rqOf({ question: "RQ1a–RQ1c：预先规定显著性水平。" })).toBe("RQ1a–RQ1c");
    expect(rqOf({ question: "x", rq: "H2" })).toBe("H2");
    expect(choiceOf({ choice: "按推荐", recommendation: "先检查实际取值（推荐）" })).toBe("先检查实际取值");
    expect(choiceOf({ choice: "全部891人（推荐）" })).toBe("全部891人");
  });

  it("folds the same decision across research questions into one row, without code excerpts", () => {
    const q = (rq: string) => `${rq} ${rq}（性别关联）：分析样本和排除标准？`;
    const decisions = [
      dec("p:D1", q("RQ1a"), { rq: "RQ1a", choice: "按推荐", recommendation: "全891人（推荐）" }),
      dec("p:D2", q("RQ1b"), { rq: "RQ1b", choice: "按推荐", recommendation: "全891人（推荐）" }),
      dec("d_9425ff6b09e3", "确认协变量与缺失值处理：我看到第一个问题选择了加入年龄、票价调整，但另外两个问题选择不加额外协变量，而年龄有177人缺失，请选一个统一处理方案。", { choice: "不加协变量" }),
      dec("d_4b6c19384fdb", "RQ1a–RQ1c：预先规定显著性水平。", { by: "analyst", choice: "双侧 .05", reason: "惯例" }),
    ];
    const rows = askedRows(decisions);
    const md = renderPractice(decisions, rows, [
      { d: "D1", status: "done", where: "analysis/results/cells.csv", evidence: "n,survived" },
      { d: "D2", status: "done", where: "analysis/results/cells.csv", evidence: "n,survived" },
      { d: "d_9425ff6b09e3", status: "done", where: "outputs/report.md", evidence: "不含其他协变量" },
    ]);
    expect(md).toContain("| D1、D2 | RQ1a、RQ1b | 分析样本和排除标准？ | 全891人 | 照做 | `analysis/results/cells.csv` |");
    expect(md).toContain("| 补问1 | — | 确认协变量与缺失值处理 | 不加协变量 | 照做 |");
    expect(md).toContain("| 惯例1 | RQ1a–RQ1c | 预先规定显著性水平。 | 双侧 .05 | 惯例 |");
    expect(md).not.toContain("n,survived");
    expect(md).not.toContain("RQ1a RQ1a");
    expect(md).not.toContain("d_9425");
  });

  it("lists what 附录A must cover and finds what the report leaves out", () => {
    const decisions = [
      dec("p:D1", "RQ1a RQ1a（性别）：样本？", { rq: "RQ1a", choice: "全部" }),
      dec("p:D2", "RQ1b RQ1b（舱位）：样本？", { rq: "RQ1b", choice: "全部" }),
      dec("p:D10", "RQ1a：模型？", { rq: "RQ1a", choice: "Logistic" }),
      dec("d_4b6c19384fdb", "RQ1a–RQ1b：α", { by: "analyst", choice: ".05", reason: "惯例" }),
    ];
    const rows = askedRows(decisions);
    const cov = appendixCoverage(decisions, rows, []);
    expect(cov).toEqual({ ids: ["D1", "D2", "D10", "惯例1"], rqs: ["RQ1a", "RQ1b"] });
    expect(renderPracticeAppendix(decisions, rows, []).tables).toContain("#### ◐ 按惯例确定的做法（1 项");
    const report = [
      "## 1 研究问题与数据", "RQ1a：生还是否与性别有关。",
      "## 2 分析方法", "RQ1b 写在这里不算列出。", "## 3 结果", "D2 出现在正文不算。",
      "## 附录 分析过程记录", "### 附录A 分析决定",
      "| 样本 | 全部 891 人 | RQ1a、RQ1b | D1、D10 |", "α 为 .05（惯例1）。",
      "### 附录B 决定核对", "D2 在这里也不算。",
    ].join("\n");
    expect(appendixGaps(report, cov)).toEqual({ ids: ["D2"], rqs: ["RQ1b"] });
    // D1 is not satisfied by D10, nor RQ1 by RQ1a
    expect(appendixGaps("RQ1a\n### 附录A\nD10", { ids: ["D1"], rqs: ["RQ1"] })).toEqual({ ids: ["D1"], rqs: ["RQ1"] });
  });

  it("maps RQ1 to I1 in rowFor and filters workflow meta prompts", () => {
    const intent = {
      said: [],
      versions: 1,
      current: {
        version: 1,
        at: "",
        items: [{ field: "question" as const, text: "探索糖尿病风险预测变量", source: "inferred" as const }],
      },
    };
    const rows = askedRows([
      dec("predictive_report_ai_review", "是否启动分析报告的 AI 核对？", { choice: "快速核对" }),
      dec("p:D1", "预测变量范围？", { rq: "全部", choice: "比较全变量和去临床指标模型" }),
    ], intent);
    expect(rows.map((r) => r.label)).toEqual(["D1", "I1"]);
    expect(rowFor(rows, "RQ1")?.key).toBe("I1");
    expect(rowFor(rows, "I1")?.key).toBe("I1");
    expect(isWorkflowMetaText("predictive_report_ai_review", "是否启动分析报告的 AI 核对？")).toBe(true);
    expect(isWorkflowMetaText("next_stage_after_analysis", "接下来想推进哪一步？")).toBe(true);
    expect(isWorkflowMetaText("p:D1", "预测变量范围？")).toBe(false);
  });
});
