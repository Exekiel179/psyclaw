import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, mkdtemp, writeFile, rm, truncate } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import {
  checkpointFor, checkpointForPosition, MAX_FILE_BYTES, previewRestore, recordCheckpoint, restore, ROOT_KEY, snapshot,
} from "../../src/project/checkpoints.js";
import { registerFileRewind, RESTORE_NO, RESTORE_YES, runStartKey } from "../../src/project/file-rewind.js";

async function project(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "psyclaw-rewind-"));
  await mkdir(join(root, ".psyclaw"), { recursive: true });
  await writeFile(join(root, ".psyclaw", "project.json"), "{}");
  return root;
}
const read = (root: string, p: string) => readFileSync(join(root, p), "utf8");

describe("file checkpoints (12-01)", () => {
  it("snapshots and restores: changed back, new removed, deleted found, raw data and .psyclaw untouched", async () => {
    const root = await project();
    await mkdir(join(root, "analysis/scripts"), { recursive: true });
    await mkdir(join(root, "data/raw"), { recursive: true });
    await writeFile(join(root, "analysis/scripts/a.py"), "v1");
    await writeFile(join(root, "notes.md"), "keep");
    await writeFile(join(root, "data/raw/x.csv"), "raw");
    const first = await snapshot(root);
    expect(await snapshot(root)).toBe(first); // nothing changed: same commit

    await writeFile(join(root, "analysis/scripts/a.py"), "v2");
    await rm(join(root, "notes.md"));
    await mkdir(join(root, "outputs/figures"), { recursive: true });
    await writeFile(join(root, "outputs/figures/f.png"), "png");
    await writeFile(join(root, "data/raw/x.csv"), "raw changed");
    await writeFile(join(root, ".psyclaw/state.json"), "s");
    const now = await snapshot(root);
    expect(now).not.toBe(first);

    const preview = await previewRestore(root, first, now);
    expect(preview).toEqual({ changed: ["analysis/scripts/a.py"], added: ["outputs/figures/f.png"], removed: ["notes.md"] });

    await restore(root, first, now);
    expect(read(root, "analysis/scripts/a.py")).toBe("v1");
    expect(read(root, "notes.md")).toBe("keep");
    expect(existsSync(join(root, "outputs"))).toBe(false); // emptied folders go too
    expect(read(root, "data/raw/x.csv")).toBe("raw changed");
    expect(read(root, ".psyclaw/state.json")).toBe("s");

    // And back again.
    const back = await snapshot(root);
    await restore(root, now, back);
    expect(read(root, "analysis/scripts/a.py")).toBe("v2");
    expect(read(root, "outputs/figures/f.png")).toBe("png");
    expect(existsSync(join(root, "notes.md"))).toBe(false);
  });

  it("leaves big files and the researcher's own git alone", async () => {
    const root = await project();
    execFileSync("git", ["init", "-q"], { cwd: root });
    await writeFile(join(root, "small.txt"), "a");
    await writeFile(join(root, "big.bin"), "");
    await truncate(join(root, "big.bin"), MAX_FILE_BYTES + 1);
    const c = await snapshot(root);
    const files = execFileSync("git", ["--git-dir", join(root, ".psyclaw/checkpoints.git"), "ls-tree", "-r", "--name-only", c], { encoding: "utf8" });
    expect(files.trim().split("\n")).toEqual(["small.txt"]);
    // The researcher's repository still has no commits and nothing staged.
    expect(execFileSync("git", ["status", "--porcelain"], { cwd: root, encoding: "utf8" })).toContain("?? small.txt");
  });

  it("finds the snapshot for a position, or the nearest earlier one", async () => {
    const root = await project();
    recordCheckpoint(root, ROOT_KEY, "c0", "before-run");
    recordCheckpoint(root, "a1", "c1", "after-run");
    recordCheckpoint(root, "a1", "c1b", "before-run");
    const parents: Record<string, string | null> = { u2: "a1", t2: "u2", a2: "t2", a1: "u1", u1: null };
    const parentOf = (id: string) => parents[id];
    expect(checkpointFor(root, "a1")?.commit).toBe("c1b");
    expect(checkpointForPosition(root, "t2", parentOf)?.commit).toBe("c1b");
    expect(checkpointForPosition(root, null, parentOf)?.commit).toBe("c0");
    expect(checkpointForPosition(root, "u1", parentOf)?.commit).toBe("c0");
  });
});

describe("file rewind in the session (12-01)", () => {
  type Entry = { id: string; parentId: string | null; type: string; message?: { role: string } };
  function session(entries: Entry[], leaf: string | null) {
    const byId = new Map(entries.map((e) => [e.id, e]));
    return { leaf, getLeafId() { return this.leaf; }, getEntry: (id: string) => byId.get(id) };
  }
  function harness(root: string, answer: string) {
    const handlers = new Map<string, (e: unknown, c: unknown) => Promise<unknown>>();
    registerFileRewind((name, h) => handlers.set(name, h as never));
    const asked: string[] = [];
    const notes: string[] = [];
    const entries: Entry[] = [
      { id: "u1", parentId: null, type: "message", message: { role: "user" } },
      { id: "a1", parentId: "u1", type: "message", message: { role: "assistant" } },
      { id: "u2", parentId: "a1", type: "message", message: { role: "user" } },
      { id: "a2", parentId: "u2", type: "message", message: { role: "assistant" } },
    ];
    const sm = session(entries, "u1");
    const ctx = { cwd: root, hasUI: true, sessionManager: sm, ui: { select: async (t: string) => { asked.push(t); return answer; }, notify: (m: string) => notes.push(m) } };
    const fire = (name: string, event: unknown = {}) => handlers.get(name)!(event, ctx);
    return { fire, sm, asked, notes };
  }

  it("keys a run by the entry the researcher's message hangs off", () => {
    const s = session([{ id: "u1", parentId: null, type: "message", message: { role: "user" } }, { id: "a1", parentId: "u1", type: "message", message: { role: "assistant" } }], "u1");
    expect(runStartKey(s)).toBe(ROOT_KEY);
    s.leaf = "a1";
    expect(runStartKey(s)).toBe("a1");
  });

  it("/fork before a message offers to restore, and restores on yes", async () => {
    const root = await project();
    const h = harness(root, RESTORE_YES);
    await writeFile(join(root, "plan.md"), "first");
    await h.fire("agent_start");              // before u1: root
    await writeFile(join(root, "plan.md"), "after one");
    h.sm.leaf = "a1"; await h.fire("agent_end");
    h.sm.leaf = "u2"; await h.fire("agent_start"); // before u2: a1
    await writeFile(join(root, "plan.md"), "after two");
    await writeFile(join(root, "extra.csv"), "x");
    h.sm.leaf = "a2"; await h.fire("agent_end");

    await h.fire("session_before_fork", { entryId: "u2", position: "before" });
    expect(h.asked[0]).toContain("plan.md");
    expect(read(root, "plan.md")).toBe("after one");
    expect(existsSync(join(root, "extra.csv"))).toBe(false);
    expect(h.notes.at(-1)).toContain("文件已恢复");

    // /tree back to the end of the old branch brings the later files back.
    await h.fire("session_tree", { newLeafId: "a2", oldLeafId: "a1" });
    expect(read(root, "plan.md")).toBe("after two");
    expect(read(root, "extra.csv")).toBe("x");
  });

  it("asks nothing when the files did not change, and keeps files on no", async () => {
    const root = await project();
    const h = harness(root, RESTORE_NO);
    await writeFile(join(root, "plan.md"), "same");
    await h.fire("agent_start");
    h.sm.leaf = "a1"; await h.fire("agent_end");
    await h.fire("session_tree", { newLeafId: null, oldLeafId: "a1" });
    expect(h.asked).toEqual([]);
    await writeFile(join(root, "plan.md"), "changed");
    await h.fire("session_tree", { newLeafId: null, oldLeafId: "a1" });
    expect(h.asked.length).toBe(1);
    expect(read(root, "plan.md")).toBe("changed");
  });

  it("does nothing outside a PsyClaw workspace", async () => {
    const root = await mkdtemp(join(tmpdir(), "psyclaw-rewind-plain-"));
    const h = harness(root, RESTORE_YES);
    await h.fire("agent_start");
    expect(existsSync(join(root, ".psyclaw"))).toBe(false);
  });
});
