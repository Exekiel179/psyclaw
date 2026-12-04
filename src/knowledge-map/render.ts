import { METHOD_ASPECTS, type CompilationState } from "./compiler-contracts.js";

/** One line per method note, grouped by paper; "（常规做法）" marks what the paper did without a reason. */
export function renderMethodsMarkdown(state: CompilationState): string[] {
  const lines: string[] = [];
  const titles = new Map(state.sources.map((s) => [s.id, `${s.title}（${s.year}）`]));
  const byId = state.methodsBySourceId ?? {};
  const ids = state.sources.map((s) => s.id).filter((id) => byId[id]?.length);
  if (!ids.length) return ["- 还没有记录研究方法。"];
  for (const id of ids) {
    lines.push(`### ${id} · ${titles.get(id) ?? id}`, "");
    for (const m of byId[id]!) {
      lines.push(`- **${METHOD_ASPECTS[m.aspect] ?? m.aspect}**：${m.practice}${m.routine ? "（常规做法，原文未说明理由）" : ""}（${m.evidenceLocator}${unchecked(m)}）`);
    }
    lines.push("");
  }
  return lines;
}

/** Marks an origin whose quote was not found word for word in the paper's text (or not checked). */
function unchecked(o: { quoteCheck?: string }): string {
  return o.quoteCheck === "quote-found" ? "" : "，未核对原文";
}

function escapeMermaid(value: string): string {
  return value.replace(/"/g, "'").replace(/\n/g, " ");
}

export function renderKnowledgeMapMarkdown(state: CompilationState, title = "PsyClaw 科学知识编译报告"): string {
  const nodeById = new Map(state.nodes.map((n) => [n.id, n]));
  const lines: string[] = [
    `# ${title}`,
    "",
    `> 生成时间：${state.generatedAt} | 已编译文献：${state.sources.length} 篇 | 规范节点：${state.nodes.length} 个 | 关系边：${state.edges.length} 条 | 主题 Hub：${state.hubs.filter((h) => h.memberNodeIds.length > 0).length} 个 | 显式冲突：${state.conflicts.length} 处`,
    "",
    "## 1. 原始文献清单（Source Manifest）",
    "",
    "| 编号 | 年份 | 作者 | 标题 | 原文路径 |",
    "|---|---|---|---|---|",
    ...state.sources.map(
      (s) =>
        `| **${s.id}** | ${s.year} | ${s.authors.slice(0, 2).join(", ")}${s.authors.length > 2 ? " et al." : ""} | ${s.title} | \`${s.locator}\` |`,
    ),
    "",
    "## 2. 编译三元组清单（中英双语受控谓语）",
    "",
    "| 主语 | 中文谓语 | 英文标准码 | 宾语 | 多源支持 | 原文定位 |",
    "|---|---|---|---|---|---|",
    ...state.edges.map((e) => {
      const subj = nodeById.get(e.subjectId)?.canonicalLabel ?? e.subjectId;
      const obj = nodeById.get(e.objectId)?.canonicalLabel ?? e.objectId;
      const conflictTag = e.isConflict ? " ⚠️" : "";
      const origins = e.origins.map((o) => `${o.sourceId} (${o.locator}${unchecked(o)})`).join("; ");
      return `| ${subj} | **${e.predicateZh}**${conflictTag} | \`${e.predicate}\` | ${obj} | ${e.origins.length} 篇 | ${origins} |`;
    }),
    "",
    "## 3. 涌现主题 Hub（含滞后效应成员归属）",
    "",
  ];

  for (const hub of state.hubs) {
    if (hub.memberNodeIds.length === 0) continue;
    const members = hub.memberNodeIds
      .map((id) => {
        const n = nodeById.get(id);
        return n ? `${n.canonicalLabel}（${n.sourceIds.length}篇）` : id;
      })
      .join("、");
    lines.push(`### ${hub.label}`);
    if (hub.description) lines.push(`- 说明：${hub.description}`);
    lines.push(`- 支撑文献（${hub.supportingWorkIds.length} 篇）：${hub.supportingWorkIds.join(", ")}`);
    lines.push(`- 成员概念：${members}`);
    lines.push("");
  }

  lines.push("## 4. 知识图谱视图（Mermaid）", "", "```mermaid", "flowchart LR");
  const nodeIndex = new Map<string, string>();
  state.nodes.forEach((n, idx) => {
    const mid = `N${idx + 1}`;
    nodeIndex.set(n.id, mid);
    lines.push(`    ${mid}["${escapeMermaid(n.canonicalLabel)} (${n.sourceIds.length}篇)"]`);
  });
  for (const e of state.edges) {
    const s = nodeIndex.get(e.subjectId);
    const o = nodeIndex.get(e.objectId);
    if (!s || !o) continue;
    const arrow = e.isConflict ? "==>" : "-->";
    lines.push(`    ${s} ${arrow}|"${escapeMermaid(e.predicateZh)}"| ${o}`);
  }
  lines.push("```", "");

  lines.push("## 5. 显式学术冲突（Conflict Trace）", "");
  if (state.conflicts.length === 0) {
    lines.push("- 暂未检测到显式冲突边。");
  } else {
    for (const c of state.conflicts) {
      const refs = c.origins.map((o) => `${o.sourceId} [${o.locator}]`).join("; ");
      lines.push(`- **${c.subjectLabel}** —【${c.predicateZh} / \`${c.predicate}\`】→ **${c.objectLabel}**（出处：${refs}）`);
    }
  }
  lines.push("");

  lines.push("## 6. 研究方法记录（含常规做法）", "", ...renderMethodsMarkdown(state), "");

  lines.push("## 7. 编译轨迹指标（ASKS Diagnostics）", "");
  lines.push("| 步骤 | 文献 | 复用/新建/弃权 | 累积复用率 R_cum | 多源整合率 M(t) | 旧节点抖动 C(t) | 活跃 Hub |");
  lines.push("|---|---|---|---|---|---|---|");
  for (const m of state.metrics) {
    lines.push(
      `| ${m.step} | ${m.sourceId} | ${m.reuseCount}/${m.createCount}/${m.abstainCount} | ${(m.cumulativeReuseRate * 100).toFixed(1)}% | ${(m.multiSourceConsolidation * 100).toFixed(1)}% | ${(m.oldNodeChurn * 100).toFixed(1)}% | ${m.activeHubCount} |`,
    );
  }
  lines.push("");

  return lines.join("\n");
}

/**
 * Crisp terminal-friendly summary viewer for `psyclaw compile --view`.
 * Highlights Hubs, Theory Critiques/Limitations, Common Statistical Practices, and Conflicts.
 */
export function renderKnowledgeMapTerminal(state: CompilationState, title = "PsyClaw 知识编译终端视图"): string {
  const nodeById = new Map(state.nodes.map((n) => [n.id, n]));
  const lastMetric = state.metrics[state.metrics.length - 1];
  const label = (id: string) => nodeById.get(id)?.canonicalLabel ?? id;

  const critiquePreds = new Set(["critiques_theory", "challenges", "rebuts_methodologically", "limited_by"]);
  const statsPreds = new Set(["uses_statistical_practice", "uses_method", "measures"]);

  const critiques = state.edges.filter((e) => critiquePreds.has(e.predicate));
  const statsPractices = state.edges.filter((e) => statsPreds.has(e.predicate));

  const out: string[] = [
    `=== ${title} ===`,
    `文献: ${state.sources.length} 篇 | 规范概念: ${state.nodes.length} | 三元组: ${state.edges.length} | 活跃 Hub: ${state.hubs.filter((h) => h.memberNodeIds.length > 0).length} | 冲突: ${state.conflicts.length}`,
    `累积复用率 R_cum: ${lastMetric ? (lastMetric.cumulativeReuseRate * 100).toFixed(1) : "0.0"}% | 旧节点抖动 C(t): ${lastMetric ? (lastMetric.oldNodeChurn * 100).toFixed(1) : "0.0"}%`,
    "",
    "【主题 Hub】",
  ];
  for (const h of state.hubs) {
    if (h.memberNodeIds.length === 0) continue;
    out.push(`  • ${h.label} (${h.supportingWorkIds.length} 篇: ${h.supportingWorkIds.join(", ")})`);
  }

  out.push("", `【理论缺点与方法学争议 (${critiques.length} 条)】`);
  if (critiques.length === 0) {
    out.push("  (暂无)");
  } else {
    for (const e of critiques) {
      const refs = e.origins.map((o) => `${o.sourceId}${unchecked(o)}`).join(", ");
      out.push(`  • ${label(e.subjectId)} —[${e.predicateZh}]→ ${label(e.objectId)} (${refs})`);
    }
  }

  out.push("", `【通用统计做法与测量工具 (${statsPractices.length} 条)】`);
  if (statsPractices.length === 0) {
    out.push("  (暂无)");
  } else {
    for (const e of statsPractices) {
      const refs = e.origins.map((o) => {
        const quals = o.qualifiers ? ` | ${Object.values(o.qualifiers).join("; ")}` : "";
        return `${o.sourceId}${unchecked(o)}${quals}`;
      }).join(" ; ");
      out.push(`  • ${label(e.subjectId)} —[${e.predicateZh}]→ ${label(e.objectId)} (${refs})`);
    }
  }

  const methodCount = Object.values(state.methodsBySourceId ?? {}).reduce((n, list) => n + list.length, 0);
  out.push("", `【研究方法记录 (${methodCount} 条)】`);
  for (const line of renderMethodsMarkdown(state)) if (line) out.push(`  ${line.replace(/\*\*/g, "")}`);

  out.push("", `【全部三元组 (${state.edges.length} 条)】`);
  for (const e of state.edges) {
    const refs = e.origins.map((o) => `${o.sourceId}${unchecked(o)}`).join(",");
    out.push(`  - ${label(e.subjectId)} --[${e.predicateZh} / ${e.predicate}]--> ${label(e.objectId)} [${refs}]`);
  }
  return `${out.join("\n")}\n`;
}
