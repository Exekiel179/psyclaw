import { describe, expect, it } from "vitest";
import { parseStringified, repairToolArgs, withArgRepair } from "../../src/adapters/pi/arg-repair.js";
import { maskedPlaceholderReason, MASK_MARK } from "../../src/adapters/pi/observation-mask.js";
import { moveTimeoutPrefix } from "../../src/analysis/shell-timeout.js";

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

describe("junk after a property name", () => {
  it("renames the key to the property (11-29 psyclaw_ask)", () => {
    const args: Record<string, unknown> = { title: "下一步", 'recommendation" string="true': "1 稳健性包" };
    repairToolArgs(args, { properties: { title: { type: "string" }, recommendation: { type: "string" } } });
    expect(args).toEqual({ title: "下一步", recommendation: "1 稳健性包" });
  });
});
