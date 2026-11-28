import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { checkDecisions, decisionPointsNotice } from "../../src/analysis/decision-points.js";
import { defaultAnalysisPlan } from "../../src/project/workspace.js";
import { readDecisions, recordAsked, recordSettled } from "../../src/research/decisions.js";

describe("decision check", () => {
  it("flags an empty record, open decisions, and missing verdict rules", async () => {
    expect(checkDecisions([]).some((f) => f.startsWith("No decisions recorded"))).toBe(true);
    const root = await mkdtemp(join(tmpdir(), "psyclaw-decision-check-"));
    await recordAsked(root, { id: "groups", question: "Analyse the two groups separately or pooled?" });
    let findings = checkDecisions(await readDecisions(root));
    expect(findings.some((f) => f.includes("1 decision(s) still open") && f.includes("groups"))).toBe(true);
    expect(findings.some((f) => f.startsWith("No verdict rules recorded"))).toBe(true);
    await recordSettled(root, { id: "groups", by: "researcher", choice: "separately", quote: "分开分析" });
    await recordSettled(root, { question: "Alpha and multiplicity family", by: "analyst", choice: ".05, Holm across H1-H3", reason: "APA convention" });
    findings = checkDecisions(await readDecisions(root));
    expect(findings).toEqual([]);
  });

  it("gives a non-blocking check (appended after a script run) only while decisions are missing", async () => {
    const root = await mkdtemp(join(tmpdir(), "psyclaw-decision-points-"));
    await mkdir(join(root, "analysis/scripts"), { recursive: true });
    await mkdir(join(root, "analysis/plans"), { recursive: true });
    await writeFile(join(root, "analysis/scripts/run_all.R"), "cat(1)\n", "utf8");
    expect(await decisionPointsNotice(root)).toBeUndefined();
    await writeFile(join(root, "analysis/plans/plan.md"), defaultAnalysisPlan(), "utf8");
    expect(await decisionPointsNotice(root)).toContain("Decision check (notes/decisions.md), not a blocker");
    await recordSettled(root, { question: "Alpha level", by: "analyst", choice: ".05 two-sided", reason: "convention" });
    expect(await decisionPointsNotice(root)).toBeUndefined();
  });
});
