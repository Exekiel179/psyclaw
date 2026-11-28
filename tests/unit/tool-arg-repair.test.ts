import { describe, expect, it } from "vitest";
import { mkdtemp, writeFile, mkdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseStringified, repairToolArgs, withArgRepair } from "../../src/adapters/pi/arg-repair.js";
import { maskedPlaceholderReason, MASK_MARK } from "../../src/adapters/pi/observation-mask.js";
import { moveTimeoutPrefix } from "../../src/analysis/shell-timeout.js";
import { runAnalysisEntrypoint } from "../../src/analysis/runtime-tools.js";

const askSchema = {
  type: "object",
  properties: {
    id: { type: "string" }, title: { type: "string" }, recommendation: { type: "string" },
    options: { type: "array" },
  },
};

describe("tool argument repair", () => {
  it("restores an array sent as a string with sibling keys swallowed (11-28 psyclaw_ask)", () => {
    const args: Record<string, unknown> = {
      id: "d_route",
      options: '[{"id": "a", "label": "A"}, {"id": "b", "label": "B"}], "recommendation": "推荐 A", "title": "下一步路线"}',
    };
    repairToolArgs(args, askSchema);
    expect(args.options).toEqual([{ id: "a", label: "A" }, { id: "b", label: "B" }]);
    expect(args.title).toBe("下一步路线");
    expect(args.recommendation).toBe("推荐 A");
  });

  it("escapes raw newlines inside strings (11-28 edit)", () => {
    const parsed = parseStringified('[{"oldText": "a\nb", "newText": "c\td"}]');
    expect(parsed?.value).toEqual([{ oldText: "a\nb", newText: "c\td" }]);
  });

  it("keeps the leading array when junk follows it, and never overwrites keys the call sent", () => {
    const args: Record<string, unknown> = { title: "mine", options: '[{"id":"a"}], "title": "theirs", "nope": 1}' };
    repairToolArgs(args, askSchema);
    expect(args).toEqual({ title: "mine", options: [{ id: "a" }] });
    expect(parseStringified('[{"oldText":"x","newText":"y"}], "newText2": ""}]')?.value).toEqual([{ oldText: "x", newText: "y" }]);
  });

  it("leaves strings alone where the schema wants a string, and runs before the tool's own preparation", () => {
    const args = { title: "[not json" };
    expect(repairToolArgs(args, askSchema)).toEqual({ title: "[not json" });
    const seen: unknown[] = [];
    const tool = withArgRepair({ parameters: askSchema, prepareArguments: (a: unknown) => { seen.push(a); return a; } });
    tool.prepareArguments({ options: '[{"id":"a"}]' });
    expect(seen).toEqual([{ options: [{ id: "a" }] }]);
  });
});

describe("mask placeholder guard", () => {
  it("blocks a call that carries the placeholder back", () => {
    const input = { path: "a.py", content: `x = 1\n${MASK_MARK} omitted 813 chars of an earlier tool argument; the file or output on disk has the full text]\n` };
    expect(maskedPlaceholderReason("write", input)).toMatch(/Read the file first/);
    expect(maskedPlaceholderReason("write", { path: "a.py", content: "x = 1" })).toBeUndefined();
  });
});

describe("timeout prefix", () => {
  it("moves `timeout N` into the tool's own limit (macOS has no timeout command)", () => {
    const input: Record<string, unknown> = { command: "cd /w && timeout 3000 Rscript results/analysis.R > log 2>&1" };
    expect(moveTimeoutPrefix("bash", input)).toBe(true);
    expect(input).toEqual({ command: "cd /w && Rscript results/analysis.R > log 2>&1", timeout: 1800 });
    const short: Record<string, unknown> = { command: "timeout -k 5 2m python x.py", timeout: 30 };
    moveTimeoutPrefix("bash", short);
    expect(short).toEqual({ command: "python x.py", timeout: 120 });
    const none: Record<string, unknown> = { command: "echo timeout 5 seconds" };
    expect(moveTimeoutPrefix("bash", none)).toBe(false);
  });
});

describe("psyclaw_run_analysis interpreter and args", () => {
  it("passes args, uses and remembers the named interpreter, and keys the cache on both", async () => {
    const root = await mkdtemp(join(tmpdir(), "psyclaw-run-"));
    await mkdir(join(root, "analysis"), { recursive: true });
    await writeFile(join(root, "analysis", "meg_pipeline.py"), "print('hi')\n");
    const calls: Array<{ command: string; args: readonly string[] }> = [];
    const run = async (command: string, args: readonly string[]) => { calls.push({ command, args }); return { stdout: "ok", stderr: "", exitCode: 0 }; };
    const python = process.execPath.replace(/node$/, "node"); // any executable; name is checked below
    await expect(runAnalysisEntrypoint(root, { entrypoint: "analysis/meg_pipeline.py", interpreter: python, run })).rejects.toThrow(/python or Rscript/);

    const fake = join(root, "bin", "python3");
    await mkdir(join(root, "bin"));
    await writeFile(fake, "#!/bin/sh\n", { mode: 0o755 });
    const first = await runAnalysisEntrypoint(root, { entrypoint: "analysis/meg_pipeline.py", interpreter: fake, args: ["--steps", "8"], run });
    expect(first).toContain(`Ran analysis/meg_pipeline.py --steps 8 with ${fake}`);
    expect(calls.at(-1)).toEqual({ command: fake, args: ["analysis/meg_pipeline.py", "--steps", "8"] });
    expect(JSON.parse(await readFile(join(root, ".psyclaw", "run-interpreter.json"), "utf8"))).toEqual({ python: fake });

    const again = await runAnalysisEntrypoint(root, { entrypoint: "analysis/meg_pipeline.py", args: ["--steps", "8"], run });
    expect(again).toContain("Cached run");
    await runAnalysisEntrypoint(root, { entrypoint: "analysis/meg_pipeline.py", args: ["--steps", "7"], run });
    expect(calls.at(-1)).toEqual({ command: fake, args: ["analysis/meg_pipeline.py", "--steps", "7"] });
    expect(calls).toHaveLength(2);
  });
});
