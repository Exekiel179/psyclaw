import { describe, expect, it } from "vitest";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inflateRawSync } from "node:zlib";
import { packReadme, planPack, writePack, zipBuffer } from "../../src/project/pack.js";

/** Reads a zip written by zipBuffer back into name → content (local headers only, as written). */
function unzip(buf: Buffer): Map<string, string> {
  const out = new Map<string, string>();
  let at = 0;
  while (buf.readUInt32LE(at) === 0x04034b50) {
    const size = buf.readUInt32LE(at + 18);
    const nameLength = buf.readUInt16LE(at + 26);
    const name = buf.subarray(at + 30, at + 30 + nameLength).toString("utf8");
    const data = buf.subarray(at + 30 + nameLength, at + 30 + nameLength + size);
    out.set(name, inflateRawSync(data).toString("utf8"));
    at += 30 + nameLength + size;
  }
  return out;
}

async function project(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "psyclaw-pack-"));
  const put = async (rel: string, text: string) => { await mkdir(join(root, rel, ".."), { recursive: true }); await writeFile(join(root, rel), text); };
  await put("BRIEF.md", "# Brief");
  await put("analysis/scripts/01_clean.py", "print(1)");
  await put("analysis/scripts/02_model.py", "print(2)");
  await put("analysis/results/table1.csv", "a,b");
  await put("outputs/report.md", "# 报告");
  await put("notes/做法对照.md", "对照");
  await put(".psyclaw/decisions.jsonl", "{}");
  await put(".psyclaw/intent.jsonl", "{}");
  await put(".psyclaw/judge.jsonl", "{}"); // not a record that goes out
  await put("data/raw/survey.csv", "x");
  await put("data/README.txt", "codebook");
  await put("data/secret/ids.csv", "secret");
  await put(".venv/lib/x.py", "venv");
  return root;
}

describe("/pack (12-02)", () => {
  it("packs the work, records and materials, leaves data out unless asked, and never packs /secret files", async () => {
    const root = await project();
    const noData = await planPack(root, { withData: false });
    const names = noData.entries.map((e) => e.name);
    expect(names).toEqual(expect.arrayContaining(["analysis/scripts/01_clean.py", "analysis/results/table1.csv", "outputs/report.md", "notes/做法对照.md", "records/decisions.jsonl", "records/intent.jsonl", "BRIEF.md", "data/README.txt"]));
    expect(names).not.toContain("data/raw/survey.csv");
    expect(names.some((n) => n.includes(".venv") || n.includes("judge"))).toBe(false);
    const withData = await planPack(root, { withData: true });
    expect(withData.entries.map((e) => e.name)).toContain("data/raw/survey.csv");
    expect(withData.entries.map((e) => e.name)).not.toContain("data/secret/ids.csv");
    expect(withData.skippedSecret).toContain("data/secret/ids.csv");
  });

  it("writes a zip under outputs/ with README_PACK.md, and the next pack leaves the earlier zip out", async () => {
    const root = await project();
    const first = await writePack(root, { withData: false, version: "0.34.0", now: new Date(2026, 11, 2, 15, 30) });
    expect(first.zipPath).toMatch(/outputs\/psyclaw-pack-[^/]+-pack-20261202-1530\.zip$/);
    const files = unzip(await readFile(first.zipPath));
    expect(files.get("outputs/report.md")).toBe("# 报告");
    expect(files.get("README_PACK.md")).toContain("analysis/scripts/01_clean.py");
    expect(files.get("README_PACK.md")).toContain("没有放入");
    expect(files.has("environment.txt")).toBe(true);
    const second = await planPack(root, { withData: false });
    expect(second.entries.some((e) => e.name.endsWith(".zip"))).toBe(false);
  });

  it("round-trips UTF-8 names and content through the zip writer", () => {
    const zip = zipBuffer([{ name: "notes/做法对照.md", data: Buffer.from("对照内容") }]);
    expect(unzip(zip).get("notes/做法对照.md")).toBe("对照内容");
    expect(zip.readUInt32LE(zip.length - 22)).toBe(0x06054b50);
  });

  it("lists scripts in run order in the README", () => {
    const text = packReadme({ project: "p", at: new Date(0), version: "x", withData: true, plan: { entries: [
      { name: "analysis/scripts/02_model.py", abs: "", part: "work" }, { name: "analysis/scripts/01_clean.py", abs: "", part: "work" },
    ], skippedSecret: [], skippedLarge: [] } });
    expect(text.indexOf("01_clean.py")).toBeLessThan(text.indexOf("02_model.py"));
  });
});
