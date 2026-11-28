import { mkdtemp, mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import extension from "../../src/adapters/pi/extension.js";
import { loadDataAccess, scriptOnlyBlock } from "../../src/safety/data-access.js";
import { guardCliFileArgs, markScriptOnly, paintSecretMentions, parseSecretMarks, SECRET_COLOR } from "../../src/safety/secret-marks.js";

async function project() {
  const root = await mkdtemp(join(tmpdir(), "psyclaw-secret-"));
  await mkdir(join(root, "data"), { recursive: true });
  await writeFile(join(root, "data", "survey.csv"), "id,score\n1,3\n", "utf8");
  return root;
}

describe("@file:s marks", () => {
  it("parses marks and keeps plain mentions", () => {
    expect(parseSecretMarks("看看 @data/survey.csv:s 和 @notes.md 的关系")).toEqual({ text: "看看 @data/survey.csv 和 @notes.md 的关系", paths: ["data/survey.csv"] });
    expect(parseSecretMarks("@a.csv:s，@b.csv:s").paths).toEqual(["a.csv", "b.csv"]);
    expect(parseSecretMarks("email me@x.com:s").paths).toEqual([]);
    expect(parseSecretMarks("time 10:s").paths).toEqual([]);
  });

  it("a marked file becomes script-only, so reading it is blocked", async () => {
    const root = await project();
    const result = await markScriptOnly(root, ["data/survey.csv"]);
    expect(result.marked).toEqual(["data/survey.csv"]);
    const { entries } = await loadDataAccess(root);
    expect(scriptOnlyBlock("read", { path: "data/survey.csv" }, entries, root)).toBeTruthy();
    expect((await markScriptOnly(root, ["../outside.csv"])).failed.length).toBe(1);
  });

  it("the input handler marks the file and passes on a cleaned message with a note", async () => {
    const root = await project();
    const handlers: Record<string, any[]> = {};
    extension({ registerCommand() {}, registerTool() {}, on(name: string, h: any) { (handlers[name] ??= []).push(h); } } as any);
    const notes: string[] = [];
    const ctx = { cwd: root, hasUI: false, ui: { notify: (t: string) => notes.push(t) }, sessionManager: { getBranch: () => [] } };
    const first = handlers.input![0];
    const out = await first({ text: "分析 @data/survey.csv:s 的均值", source: "interactive" }, ctx);
    expect(out.action).toBe("transform");
    expect(out.text.startsWith("分析 @data/survey.csv 的均值")).toBe(true);
    expect(out.text).toContain("script-only");
    expect(notes.join("\n")).toContain("data/survey.csv");
    expect(JSON.parse(await readFile(join(root, ".psyclaw", "data-access.json"), "utf8")).entries).toContainEqual({ path: "data/survey.csv", access: "script-only" });
    expect(await first({ text: "no marks here", source: "interactive" }, ctx)).toBeUndefined();
  });

  it("the editor paints marks and mentions of script-only files", () => {
    const entries = [{ path: "data/secret", access: "script-only" as const }, { path: "data/survey.csv", access: "script-only" as const }];
    expect(paintSecretMentions("look at @x.csv:s", [], "/p")).toBe(`look at ${SECRET_COLOR("@x.csv:s")}`);
    expect(paintSecretMentions("use @data/survey.csv now", entries, "/p")).toBe(`use ${SECRET_COLOR("@data/survey.csv")} now`);
    expect(paintSecretMentions("use @data/secret/ids.csv", entries, "/p")).toContain(SECRET_COLOR("@data/secret/ids.csv"));
    expect(paintSecretMentions("use @data/open.csv", entries, "/p")).toBe("use @data/open.csv");
  });

  it("CLI @file arguments never carry a script-only file into the message", async () => {
    const root = await project();
    const marked = await guardCliFileArgs(root, ["@data/survey.csv:s", "hello"], (await loadDataAccess(root)).entries);
    expect(marked).toEqual({ args: ["hello"], marked: ["data/survey.csv"], refused: [] });
    const again = await guardCliFileArgs(root, ["@data/survey.csv", "@notes.md", "hi"], (await loadDataAccess(root)).entries);
    expect(again.refused).toEqual(["data/survey.csv"]);
    expect(again.args).toEqual(["@notes.md", "hi"]);
  });
});
