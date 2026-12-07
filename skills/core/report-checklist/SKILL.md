---
name: report-checklist
description: How to write the analysis report (outputs/report.md) — structure (main text for the reader, process records in one appendix), formal Chinese academic style, and what a quantitative write-up has to contain (paraphrases APA JARS-Quant).
topics:
  - report
license: MIT
---

# Writing the analysis report

Use this before writing the report (`outputs/report.md`, or the path the task names), anything under `paper/`, or `notes/HANDOFF.md`. Write the whole report with it; do not patch an earlier draft line by line.

The report has two parts. The main text reads like the results part of a journal article: a reader who never saw the conversation understands what was asked, what was done, what was found and how far it can be trusted. Everything that documents the process (做法对照, 决定核对, the AI check, file lists) goes into one appendix at the end. The main text points to the appendix once; it never repeats the process records.

## Structure

```
# <题目：研究对象与关系，不用问句>

## 摘要
<一段，约 150–250 字：研究问题、数据与样本量、主要方法、每个研究问题的主要结果（带效应量与区间）、一句结论与主要局限。>

## 1 研究问题与数据   ← 先逐条列出每个研究问题标签及其完整表述（RQ1、RQ1a …），之后正文和附录都用这些标签
## 2 分析方法
## 3 结果
### 3.1 <RQ 标签 + 内容，例如“RQ1a 性别与生还”>
### 3.2 …
### 3.x 敏感性分析（如有）
## 4 结论与局限

## 附录 分析过程记录
### 附录A 分析决定        ← 分析决定一览（你写）、三张代码生成的小表（原样放入）
### 附录B 决定核对      ← 决定核对做过时（.psyclaw/forkcheck/fork_check/decisions_table.md）
### 附录C 结果核查      ← AI 核查（psyclaw_check）的范围、发现与修正；没做写“未经核对”
### 附录D 可复现文件    ← 脚本入口、结果表、图、软件
```

How to write the appendix (it is read by the researcher, a supervisor or a reviewer, not by the agent):

- **附录A 分析决定.** psyclaw_plan action=compare returns the full record (notes/practice_comparison.md), the ids 附录A must cover, the research-question labels section 1 must list, and three short tables. Write 附录A in this order:
  1. **分析决定一览.** Your own summary of the decisions the researcher (or the materials) settled, grouped by analysis step: 样本与缺失、变量编码、模型、对比与汇总量、推断与多重比较、敏感性分析. Use a table | 步骤 | 做法 | 适用的研究问题 | 编号 | or short paragraphs. Merge a decision that is the same across research questions into one row (D10、D13、D16 → one row “全部 891 人，不排除”); merge near-duplicates that differ only in which research question they name (three α/Holm rows → one). Write each approach in plain words, not in the plan's wording (“先核实 survived 的取值，确认后编码 1 = 生还、0 = 未生还”, not “如何核验并编码 survived？：按推荐”). A decision that was later replaced (for example a covariate choice the researcher revised) appears once, with what was finally done. Name every id in brackets; code checks that none is missing. Process approvals (whether to start a check, confirming its result) go in one closing sentence, not in the table. End with “逐项记录见 `notes/practice_comparison.md`”.
  2. The three tables compare returned (分析者补充的分析, 分析中改动的做法, 按惯例确定的做法), unchanged.

- **附录B 决定核对.** Do not paste decisions_table.md: its wording is for the chat. Write one paragraph, then one table, then the file path.
  - The paragraph says what was re-run and the overall result, for example “分析完成后，把分析者按惯例处理的选择和事后通读脚本发现的选择逐一换成备选做法重跑，共核对 9 项，1 项改变了结论”. Decisions the researcher made are not repeated here; they are in 附录A.
  - The table has one row per checked choice: | 选择 | 现做法 | 换成 | 结论是否改变 |. In 结论是否改变, write 不变, 改变（which result: the research question and the statistic, not a file key such as `coefficients.csv/Intercept/p`）, or 未能核对（the reason in plain words: “改后的脚本运行出错：数据中没有票价列”“选项没有具体做法”）. If a change only moves a quantity no research question is about (an intercept), say so.
  - End with: 完整记录见 `.psyclaw/forkcheck/fork_check/decisions_table.md`。
- **附录C 结果核查.** Three short paragraphs: what the check covered; what it confirmed; what it found and how it was fixed, and whether the reported numbers come from the rerun. Say what the check does not cover.
- **附录D 可复现文件.** A list is fine here: entry script and each step, result tables, formatted tables, figures, software.
- All appendix text follows the style rules below: formal headings and sentences, no “你”, no tool names.

- In 2 分析方法 say once: “分析中每项决定的来源及执行情况见附录A”.
- Section 1 lists every research-question label the report uses (RQ1, RQ1a …), one full sentence each, for example “RQ1a：乘客的生还是否与性别有关”. After that the main text and the appendix use the labels; code checks that each label used in the plan is listed there.
- An item under 我改的 changes what the researcher decided: say it in the main text as well, in one sentence where that method is described, with the reason (for example “研究者最初选择纳入年龄和票价；为使三个研究问题使用同一样本，最终未纳入，详见附录A”).
- Tables in the main text are the ones a reader needs to check a claim (cell counts, every model term, the focal contrasts). Long tables go to outputs/tables/ and are referred to.

## Style: formal written Chinese with explanation

Two failures to avoid: compressed jargon that has to be read twice, and conversational prose that reads like speech. Aim for written register with enough explanation that a graduate student in a neighbouring field understands each sentence on the first reading.

1. **术语首次出现时给一句注解**，之后不再重复。例：“标准化风险差（先按样本中的舱位分布对预测生还概率加权平均，再求男女之差）”。
2. **方法中的每个选择附理由**，必要时说明代价：断言 → 理由 → 代价或适用边界。例：“模型不纳入年龄。理由在于：年龄缺失 177 人，纳入后样本降至 714 人，三个研究问题将不再基于同一样本。”摘要和结论中，理由融入句子（“由于……”），不用“理由在于：”。
3. **一句一个判断。** 长定语拆成分句；去掉括号后仍超过约 90 字的句子拆开。
4. **规范书面语。** 不用设问句；不用口语词（“东西”“好用”“看一下”“其实”“挺”“说白了”）；第一人称收敛为“本分析”“本报告”。
5. **诚实限定。** 观察性数据只写“关联”，不写“导致”“影响”；探索性分析写明是探索性的；全称断言（“所有”“完全”“证明”）改为有限定的说法。
6. **正文不出现内部用语。** No decision ids (D11, d_9425…), no tool or file names of the workflow (psyclaw_*, jsonl, 决定记录, 分轮提问, 做法对照将……列为), no references to the conversation (“你发来的核对表”“研究者在后续确认中”), no “PsyClaw”. Say what was decided and by whom in plain terms (“研究者确定……”“按领域惯例……”). Process detail belongs in the appendix.
7. **结果段落首句给结论**，其后给数字。数字按 APA 7 书写：χ²(2) = 28.79, p < .001；概率与百分点分清；p 小于 .001 写“p < .001”；同类数字保留相同位数。
8. 结果写成段落，不用项目符号罗列；“其一……其二……”只用于段内衔接。

After writing, read each paragraph once against points 1–6.

## What the main text must contain

This is a paraphrase of the quantitative journal article reporting standards (JARS-Quant; Appelbaum et al., 2018, American Psychologist). It is not a copy of the APA tables. The source is https://apastyle.apa.org/jars.

- Design, the sample size in each group, exclusions, and missing data.
- Every model term that was estimated: the estimate, its direction, and its uncertainty or p value. Covariates included. Not only the focal term.
- An effect size with the estimate, and the interval when the software returns one.
- Which results were confirmatory and which were exploratory.
- The software and the script path that produced the numbers (in 附录D). No number without that script.
- If cross-check or verify did not run, say the results were not cross-checked (未经核对), in 附录C and in one sentence of 4 结论与局限.
