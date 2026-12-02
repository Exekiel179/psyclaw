import { describe, expect, it } from "vitest";
import { homedir } from "node:os";
import { skillManagerItems, skillSourceLabel } from "../../src/adapters/pi/extension.js";

const row = (name: string, extra: object) => ({ id: name, name, description: `${name} desc`, collection: false, installed: true, enabled: true, scope: "local", blocked: false, source: "local", ...extra }) as any;

describe("/skill page (12-02)", () => {
  it("names the program a local skill folder belongs to", () => {
    expect(skillSourceLabel(`${homedir()}/.claude/skills/x`, "/tmp/p")).toBe("Claude Code");
    expect(skillSourceLabel(`${homedir()}/.codex/skills/x`, "/tmp/p")).toBe("Codex");
    expect(skillSourceLabel("/tmp/p/.pi/skills/x", "/tmp/p")).toBe("本项目");
  });

  it("lists installed and recommended apart, without built-in or MCP-served skills", () => {
    const items = skillManagerItems([
      row("scientific-writing", { sourceRef: `${homedir()}/.claude/skills/scientific-writing` }),
      row("mne-erp", { sourceRef: `${homedir()}/.codex/skills/mne-erp` }),
      row("paper-lookup", { installed: false, enabled: false, source: "recommended", stage: "文献检索", sourceRef: "https://github.com/x/y" }),
    ], [{ server: "mne", name: "mne-erp", description: "", location: "" }] as any, "/tmp/p");
    expect(items.map((i) => i.name)).toEqual(["scientific-writing", "paper-lookup"]); // mne-erp is served: not listed
    expect(items[0]).toMatchObject({ group: "本机已有（1）", tag: "Claude Code", status: "enabled" });
    expect(items[1]).toMatchObject({ group: "推荐安装（1）", tag: "文献检索", status: "missing" });
    expect(items.some((i) => i.status === "core" || i.status === "served")).toBe(false);
  });
});
