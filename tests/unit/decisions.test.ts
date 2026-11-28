import { describe, expect, it } from "vitest";
import { mkdtemp, mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  DECISIONS_MARKDOWN_PATH,
  DECISIONS_PATH,
  openDecisions,
  readDecisions,
  recordAsked,
  recordSettled,
} from "../../src/research/decisions.js";

async function workspace(withNotes = true): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "psyclaw-decisions-"));
  if (withNotes) await mkdir(join(root, "notes"), { recursive: true });
  return root;
}

describe("decision record", () => {
  it("keeps a question open until it is settled, then records who settled it", async () => {
    const root = await workspace();
    const asked = await recordAsked(root, {
      id: "outliers",
      question: "How should outlying reaction times be handled?",
      options: [{ id: "a", label: "Trim beyond 2.5 SD" }, { id: "b", label: "Keep all trials" }],
      recommendation: "Trim beyond 2.5 SD",
    });
    expect(asked.by).toBe("open");
    expect((await openDecisions(root)).map((d) => d.id)).toEqual(["outliers"]);

    await recordSettled(root, { id: "outliers", by: "researcher", choice: "Keep all trials", quote: "Keep all trials", via: "terminal", selectedIds: ["b"] });
    const [decision] = await readDecisions(root);
    expect(decision).toMatchObject({ id: "outliers", status: "settled", by: "researcher", choice: "Keep all trials", via: "terminal" });
    expect(decision!.options).toHaveLength(2);
    expect(await openDecisions(root)).toEqual([]);
  });

  it("keeps history when a decision changes and reopens when asked again", async () => {
    const root = await workspace();
    await recordSettled(root, { id: "alpha", question: "Alpha level", by: "analyst", choice: ".05 two-sided", reason: "APA convention" });
    await recordSettled(root, { id: "alpha", by: "researcher", choice: ".01", quote: "use .01" });
    let [decision] = await readDecisions(root);
    expect(decision).toMatchObject({ choice: ".01", by: "researcher" });
    expect(decision!.history.map((h) => h.choice)).toEqual([".05 two-sided", ".01"]);
    expect(decision!.reason).toBeUndefined();

    await new Promise((resolve) => setTimeout(resolve, 5));
    await recordAsked(root, { id: "alpha", question: "Alpha level (again)" });
    [decision] = await readDecisions(root);
    expect(decision!.status).toBe("open");
  });

  it("refuses settled decisions without their basis", async () => {
    const root = await workspace();
    await expect(recordSettled(root, { question: "Q", by: "researcher", choice: "x" })).rejects.toThrow(/quote/);
    await expect(recordSettled(root, { question: "Q", by: "analyst", choice: "x" })).rejects.toThrow(/reason/);
    await expect(recordSettled(root, { question: "Q", by: "open" as never, choice: "x" })).rejects.toThrow(/by must be/);
    await expect(recordSettled(root, { id: "missing", by: "analyst", choice: "x", reason: "r" })).rejects.toThrow(/no decision with id/);
  });

  it("writes notes/decisions.md from the record and folds in old choice logs", async () => {
    const root = await workspace();
    await mkdir(join(root, ".psyclaw"), { recursive: true });
    await writeFile(join(root, ".psyclaw/choices.jsonl"), `${JSON.stringify({
      schemaVersion: "psyclaw/choice-record/v1",
      id: "choice_old",
      prompt: "Pool the two samples?",
      originalResponse: "分开分析",
      selectedIds: ["separate"],
      selectedLabels: ["Separate"],
      source: "free-text",
      recordedAt: "2026-11-01T00:00:00.000Z",
    })}\n`, "utf8");
    await recordSettled(root, { question: "Scoring key", by: "brief", choice: "Reverse items 3 and 7", quote: "items 3 and 7 are reverse-keyed" });
    const decisions = await readDecisions(root);
    expect(decisions.map((d) => d.id)[0]).toBe("choice_old");
    expect(decisions[0]).toMatchObject({ by: "researcher", choice: "Separate", via: "legacy" });
    const markdown = await readFile(join(root, DECISIONS_MARKDOWN_PATH), "utf8");
    expect(markdown).toContain("Pool the two samples?");
    expect(markdown).toContain("| 材料 |");
    expect(markdown).toContain(DECISIONS_PATH);
  });

  it("does not create notes/ outside a workspace", async () => {
    const root = await workspace(false);
    await recordAsked(root, { question: "Q?" });
    await expect(readFile(join(root, DECISIONS_MARKDOWN_PATH), "utf8")).rejects.toThrow();
    expect(await readFile(join(root, DECISIONS_PATH), "utf8")).toContain("Q?");
  });
});
