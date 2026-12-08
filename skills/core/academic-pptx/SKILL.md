---
name: academic-pptx
description: Design and generate publication-grade academic presentation slides (outputs/presentation.pptx) from an analysis report and figures using PsyClaw's built-in 4-theme PPTX engine (psyclaw_export_bundle). Use after delivering a report/Word document or whenever the researcher asks for group-meeting, defense, or conference slides.
topics:
  - presentation
  - pptx
  - slides
license: MIT
---

# Academic Presentation Slides (Built-in PPTX Skill)

Use this skill whenever the researcher wants a group-meeting, thesis-defense, or conference slide deck (`outputs/presentation.pptx`) from the current analysis.

**Always use `psyclaw_export_bundle` with `formats: ["pptx"]` (or `["docx", "pptx"]` / `["all"]`)** — do NOT write ad-hoc `python-pptx` scripts unless the researcher explicitly asks for custom animations or raw Python code. The built-in engine is zero-dependency, renders 16:9 widescreen card layouts and aspect-ratio-preserved figures, and guarantees valid OpenXML.

## 1. Choose One of the 4 Built-in Academic Themes

Pick the theme that fits the researcher's audience (or ask briefly if unclear):

- `academic-navy`（深海学术蓝，默认）：深蓝架构封面 + 冰白圆角卡片 + 青绿强调。适合学位答辩、正式课题汇报。
- `nature-minimal`（顶刊极简白）：纯白画廊风 + 炭黑排版 + 期刊红细线。适合学术会议、顶刊风格口头报告。
- `editorial-warm`（人文暖纸风）：暖米纸底 + 深棕标题 + 陶土橙点缀。适合心理学、社会科学、教育与人文汇报。
- `clean-slate`（现代组会青灰）：青灰封面 + 柔灰底白卡 + 钴蓝点缀。适合实验室组会、数据分析复盘。

## 2. Craft Assertion–Evidence Content via `pptx` Options

Instead of dumping raw report paragraphs onto slides, read `outputs/report.md`, `notes/practice_comparison.md`, and list `outputs/figures/`, then pass structured `pptx` options to `psyclaw_export_bundle`:

1. **Title & Subtitle (`pptx.title`, `pptx.subtitle`, `pptx.author`)**:
   - Crisp declarative title (≤ 26 Chinese chars); 1-sentence subtitle summarizing the core finding.
2. **Headline KPIs (`pptx.kpis`, 3–4 items)**:
   - Highlight the most informative numbers: e.g. `N = 178`（纳入样本量）、`13 项`（检验指标）、`p < .001`（总体校正显著）、`8 条`（透明决策记录）。
3. **Structured Card Slides (`pptx.customSlides`, `kind: "cards"`)**:
   - Use **Assertion titles** (state the takeaway, e.g., `三组在全部 13 项化学指标上均呈现显著均值差异`, not just `结果`).
   - 2 to 4 cards per slide; each card has a short `heading` (4–12 chars) and concise `body` (≤ 65 chars). Never paste multi-sentence walls of text.
   - Recommended arc:
     1. 研究问题与数据概览（自动与 `kpis` 组合为顶部指标卡 + 底部要点卡）
     2. 分析方法与透明决策轨迹（点明主模型、多重校正、敏感性检验与做法对照）
     3. 核心定量发现（带关键效应量、均值差与 95% 区间）
     4. 关键图表展示页（`kind: "figure"`）
     5. 核查、局限与可复现说明（AI 核查、结论边界、脚本与复现包路径）
4. **Figure Showcase Slides (`kind: "figure"`)**:
   - Set `figureName` to an exact PNG/JPG filename in `outputs/figures/` (prefer `*_polished.png` when present).
   - Provide a 1-sentence quantitative `takeaway` (≤ 70 chars) so the bottom callout strip explains what the audience should notice in the plot.

## 3. Natural Post-Report Offer

After a report is delivered (or converted to Word `outputs/report.docx`), offer in one short sentence:
> 需要我顺手生成一套组会/答辩 PPT（可选深海学术蓝 / 顶刊极简白 / 人文暖纸风 / 现代组会青灰）或一键导出 HTML 透明复现包吗？
