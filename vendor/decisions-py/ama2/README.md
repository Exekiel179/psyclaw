# 分叉复跑检查（原型）

问题：AI 做一次心理学数据分析时，有哪些**会改变结论**的选择是它自己定的，研究者知不知道？

做法（单次分析，不需要多份分析）：

1. **找位置（代码，确定性）**：用 Python AST 在分析脚本里找出写着分析选择的地方，包括没写出来、用了默认值的地方（`ttest_ind` 没写 `equal_var`、`ols().fit()` 没写 `cov_type`、`anova_lm` 没写 `typ`、`mixedlm` 没写 `reml` 等）。
2. **只改一处（代码，机械）**：去掉一处行筛选；去掉列表里的一项（如某条排除规则）；去掉公式里的一项；交互改为主效应；去掉随机斜率；换一个常见参数。代码想不出的备选做法（换阈值、换变量构造）用 `--alternatives` 提供。
3. **重跑（代码）**：在临时副本里跑改过的脚本，原样基线跑两遍，两遍就不一致的结果（随机种子、插补）不参与比较。
4. **比结论（代码）**：读脚本写出的 JSON / CSV / 文本里的 p 值；默认只把数值出现在报告文字里的 p 值当结论点。p 跨过 α，或两边都显著但方向相反，算结论改变。
5. **查记录（代码给证据，模型下判断）**：沿数据流往回追列名（`excl_any → excl_att1 → AT01`），在决定记录、报告、研究者问答里找相关原文；加 `--judge` 时由模型判断：备选做法是否合理、原选择是谁定的、研究者知不知道（事先问过 / 只写进报告 / 没告诉）。

## 用法

```bash
# 一键示例（合成数据）
PYTHONPATH=. python3 -m ama2 demo [--judge]

# 任意分析
PYTHONPATH=. python3 -m ama2 check --workspace DIR --script results/analysis.py \
    --python DIR/../venv/bin/python --record DIR/results/decisions.md --record DIR/results/report.md [--judge]

# 本地基准运行目录（work/ + venv/ + questions.md）
PYTHONPATH=. python3 -m ama2 run-dir RUN_DIR [--judge]
```

输出：`fork_check.md`（给人读）和 `fork_check.json`。`--judge` 默认走本机共享网关（`FORK_JUDGE_BASE`、`FORK_JUDGE_MODEL` 可改）。

## 和 `_v0_gemini/` 的区别

旧原型的 AST 提取和执行是脱节的：求解器另写了一套固定流程（写死了 `attn_pass` 列、固定的清洗顺序），并没有运行被检查的脚本；Morris、Shapley、前缀缓存和诊断规则引擎都建立在这套固定流程上。这一版只保留“AST 找位置”，改为在**真实脚本**上一次改一处并重跑；去掉了 Morris / Shapley / DAG 缓存（单次重跑本来就只要几秒）和确定性推断规则引擎（是否合理交给模型判断）。

## 已知局限

- 只支持 Python 脚本；R 脚本（本地运行中约 2%）还不支持。
- 多脚本流水线可以用多个 `--script` 按顺序跑，但还没在 PsyClaw 的多脚本运行上测过。
- 只改一处，不看两处同时改的交互。
- 机械备选覆盖不到“换一种变量构造”“换一个估计方法”这类选择，需要 `--alternatives`（以后可由模型提出）。
- “结论点”靠报告里出现的三位小数匹配，`p < .001` 这类写法匹配不到。
