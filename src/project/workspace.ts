import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { RESIDENT_METHOD_RULES } from "../analysis/method-rules.js";
import { atomicWriteFile } from "../project/jsonl.js";
import { assertSafeProjectPath, ensureProjectDirectories, projectPaths } from "../project/paths.js";

export const PSYCLAW_MD = "psyclaw.md" as const;
export const ANALYSIS_HANDOFF = "analysis/HANDOFF.md" as const;
export const ANALYSIS_PLAN_TEMPLATE = "analysis/plans/plan.md" as const;

export function defaultPsyClawMarkdown(projectLabel = "未命名研究项目"): string {
  return [
    `# ${projectLabel}`,
    "",
    "本文件是项目上层约定（PsyClaw 0.34+）。这个文件夹默认进入研究模式；Shift+Tab 在基础模式和研究模式之间切换。",
    "",
    "## 目录",
    "",
    "- `data/raw/` — 原始数据（只读；指纹仅用于防篡改，不作学术核验）",
    "- `data/secret/` — 不进入模型上下文；分析脚本可在磁盘上打开。/secret 可改级别",
    "- `data/clean/` — 可分析派生数据",
    "- `analysis/scripts|configs|results|plans/` — 脚本、规格、结果、分析方案",
    "- `analysis/HANDOFF.md` — 分析→学术交接",
    "- `literature/` — 文献",
    "- `paper/` — 手稿与导出",
    "- `psyclaw.md` — 本说明（根目录）",
    "- `.psyclaw/` — 账本、agents、skills、系统交接、ars-runs",
    "",
    "## 流水线",
    "",
    "初始化仓库 → 澄清 → 审查 → 形成方案（`/plan`）→ 审查 → 分析 → AI `/check quick` → **人审核实** → 分析报告 / HANDOFF → academic/ARS → 定稿前人审。",
    "",
    "第一要务：把结果跑出来。第二：AI `/check quick` 核查核心字段后，analysis/academic 收尾必须人在 Panel「核实」。不把 SHA256 当学术过关证明。",
    "",
    "## 模式",
    "",
    "| 模式 | 用途 |",
    "| --- | --- |",
    "| chat | 普通对话 |",
    "| analysis | 数据分析与 `/plan` 统计方案 |",
    "| academic | ARS 写作审稿（消费 HANDOFF，不重选检验） |",
    "",
  ].join("\n");
}

export function defaultAnalysisHandoff(): string {
  return [
    "# Analysis → Academic handoff",
    "",
    "- Status: draft",
    "- Question / design:",
    "- Primary results paths:",
    "- Key numbers (N, effects):",
    "- Limits / unverified items:",
    "- Ready for academic: no",
    "",
  ].join("\n");
}

/** Starting plan with the analysis-plan hypotheses-to-models table already laid out. */
export function defaultAnalysisPlan(): string {
  return [
    "# Analysis plan",
    "",
    "## Hypotheses to models",
    "",
    "One row per hypothesis and one per exploratory variable. Scope as worded: whole sample, restricted to <group>, moderation, or exploratory, no direction.",
    `Standing method rules: ${RESIDENT_METHOD_RULES}`,
    "Topic detail (change scores, interactions, mediation, multilevel models, SEM, reporting) is injected with the matching method skill. Do not re-derive it when that block is present.",
    "",
    "| ID | Scope as worded | Outcome | Focal term | Implied tests | Status |",
    "| --- | --- | --- | --- | --- | --- |",
    "",
    "## Decisions",
    "",
    "Every analytic fork is one decision in the project's decision record (.psyclaw/decisions.jsonl); code writes notes/decisions.md and the plan's Decisions section from it. Settle each before running any outcome model: sample and exclusion rules, coding and scoring keys, unit of analysis, groups analysed separately or pooled, model family and estimator, random effects and covariates, missing data, alpha, multiplicity family and method, criteria for support.",
    "Ask the researcher with psyclaw_ask when the brief and data leave a fork open and reasonable analysts differ; a framework default does not settle it. Record what the brief settles (by brief, with the quote) and what a convention settles (by analyst, with the reason) with psyclaw_decide. Alpha, tails, multiplicity and support rules are declarations: record them by analyst, do not ask.",
    "Without a researcher to ask, make the option closest to the brief's wording primary, run the main alternative as a labelled sensitivity analysis, and report both when their conclusions differ. A later change is a deviation: record it with psyclaw_decide (same id) and its reason.",
    "",
    "## Variables and coding",
    "",
    "## Multiplicity and robustness",
    "",
  ].join("\n");
}

/**
 * Does not run academic-grill or force a separate run command.
 */
export async function scaffoldWorkspace(root: string, options?: { label?: string }): Promise<{
  root: string;
  psyclawMd: string;
  handoff: string;
}> {
  await ensureProjectDirectories(root);
  const paths = projectPaths(root);
  const psyclawMdPath = join(paths.root, PSYCLAW_MD);
  try {
    await readFile(psyclawMdPath, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    await writeFile(psyclawMdPath, defaultPsyClawMarkdown(options?.label), "utf8");
  }
  const handoffPath = await assertSafeProjectPath(root, ANALYSIS_HANDOFF);
  try {
    await readFile(handoffPath, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    await mkdir(join(root, "analysis"), { recursive: true });
    await atomicWriteFile(handoffPath, defaultAnalysisHandoff());
  }
  const planPath = await assertSafeProjectPath(root, ANALYSIS_PLAN_TEMPLATE);
  try {
    await readFile(planPath, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    await mkdir(join(root, "analysis", "plans"), { recursive: true });
    await atomicWriteFile(planPath, defaultAnalysisPlan());
  }
  // Ensure paper/ exists for manuscripts.
  await mkdir(join(root, "paper"), { recursive: true });
  return { root, psyclawMd: PSYCLAW_MD, handoff: ANALYSIS_HANDOFF };
}
