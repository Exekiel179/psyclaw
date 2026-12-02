import { describe, expect, it } from "vitest";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { activeLang, commandRank, commandText, COMMANDS, saveLang, UNLISTED_COMMANDS } from "../../src/i18n.js";

describe("one command list in one language (12-02)", () => {
  it("describes every listed command in both languages with its group, and keeps aliases unlisted", () => {
    expect(commandText("settings", "Open settings menu", "zh")).toMatch(/^系统 · 设置/);
    expect(commandText("settings", "Open settings menu", "en")).toMatch(/^System · Settings/);
    expect(commandText("quit", "Quit PsyClaw", "zh")).toContain("/exit");
    expect(commandText("some-skill", "from a skill", "zh")).toBe("from a skill"); // not in the table: unchanged
    for (const c of COMMANDS) {
      expect(c.zh).toMatch(/[一-鿿]/);
      if (c.name !== "lang") expect(c.en).not.toMatch(/[一-鿿]/); // the /lang line names 中文 itself
    }
    expect([...UNLISTED_COMMANDS].sort()).toEqual(["exit", "pi-settings", "prefs"]);
    expect(COMMANDS.map((c) => c.name)).not.toContain("exit");
    expect(commandRank("review")).toBeLessThan(commandRank("quit"));
  });

  it("keeps the language in its own file, Chinese by default", async () => {
    const path = join(await mkdtemp(join(tmpdir(), "psyclaw-lang-")), "psyclaw-lang.json");
    expect(activeLang(path)).toBe("zh");
    await saveLang("en", path);
    expect(activeLang(path)).toBe("en");
  });
});
