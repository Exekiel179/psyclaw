import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  acknowledgeBundledPiChangelog,
  activePalette,
  ensurePsyClawTheme,
  ensureQuietStartup,
  PSYCLAW_IDENTITY_PROMPT,
  savePalette,
} from "../../src/branding.js";
import { systemPromptLaunchArgs } from "../../src/chat.js";
import { PSYCLAW_PALETTES, PSYCLAW_THEME_NAME } from "../../src/psyclaw-theme.js";

describe("psyclaw identity prompt", () => {
  it("identifies as psyclaw and forbids disclosing pi / system prompt", () => {
    expect(PSYCLAW_IDENTITY_PROMPT).toContain("psyclaw");
    expect(PSYCLAW_IDENTITY_PROMPT.toLowerCase()).toContain("never call yourself \"pi\"");
    expect(PSYCLAW_IDENTITY_PROMPT).toContain("Anti-disclosure");
    expect(PSYCLAW_IDENTITY_PROMPT).toMatch(/system prompt|系统提示词/i);
    expect(PSYCLAW_IDENTITY_PROMPT.startsWith("You are PsyClaw")).toBe(true);
    expect(PSYCLAW_IDENTITY_PROMPT.toLowerCase()).not.toContain("operating inside pi");
  });

  it("launches with --system-prompt replace, not append onto pi base", () => {
    const args = systemPromptLaunchArgs(PSYCLAW_IDENTITY_PROMPT);
    expect(args[0]).toBe("--system-prompt");
    expect(args).not.toContain("--append-system-prompt");
    expect(args[1]).toBe(PSYCLAW_IDENTITY_PROMPT);
  });
});

describe("ensureQuietStartup", () => {
  it("hides the detailed startup resource inventory by default and merges", async () => {
    const dir = await mkdtemp(join(tmpdir(), "psyclaw-branding-"));
    const path = join(dir, "agent", "settings.json");
    try {
      const first = await ensureQuietStartup(path);
      expect(first.wrote).toBe(true);
      expect(JSON.parse(await readFile(path, "utf8"))).toMatchObject({ quietStartup: true });

      const second = await ensureQuietStartup(path);
      expect(second.wrote).toBe(false);

      const flipped = await ensureQuietStartup(path, false);
      expect(flipped.wrote).toBe(true);
      expect(JSON.parse(await readFile(path, "utf8"))).toMatchObject({ quietStartup: false });

      // A pre-existing field survives the merge.
      await writeFile(path, JSON.stringify({ theme: "dark" }), "utf8");
      await ensureQuietStartup(path);
      expect(JSON.parse(await readFile(path, "utf8"))).toEqual({ theme: "dark", quietStartup: true });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("treats a malformed settings file as empty and rewrites it", async () => {
    const dir = await mkdtemp(join(tmpdir(), "psyclaw-branding-"));
    const path = join(dir, "settings.json");
    try {
      await writeFile(path, "{not json", "utf8");
      const result = await ensureQuietStartup(path);
      expect(result.wrote).toBe(true);
      expect(JSON.parse(await readFile(path, "utf8"))).toEqual({ quietStartup: true });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("acknowledgeBundledPiChangelog", () => {
  it("records the bundled Pi version without overwriting other settings", async () => {
    const dir = await mkdtemp(join(tmpdir(), "psyclaw-branding-"));
    const path = join(dir, "settings.json");
    try {
      await writeFile(path, JSON.stringify({ theme: "psyclaw" }), "utf8");
      const first = await acknowledgeBundledPiChangelog("0.84.4", path);
      expect(first.wrote).toBe(true);
      expect(JSON.parse(await readFile(path, "utf8"))).toEqual({
        theme: "psyclaw",
        lastChangelogVersion: "0.84.4",
      });

      const second = await acknowledgeBundledPiChangelog("0.84.4", path);
      expect(second.wrote).toBe(false);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("ensurePsyClawTheme", () => {
  it("installs the theme file and sets it as the default, idempotently", async () => {
    const dir = await mkdtemp(join(tmpdir(), "psyclaw-theme-"));
    const themesDir = join(dir, "themes");
    const settingsPath = join(dir, "settings.json");
    try {
      const first = await ensurePsyClawTheme({ themesDir, settingsPath });
      expect(first.wroteTheme).toBe(true);
      expect(first.wroteSetting).toBe(true);

      const themeJson = JSON.parse(await readFile(join(themesDir, `${PSYCLAW_THEME_NAME}.json`), "utf8")) as { name: string };
      expect(themeJson.name).toBe(PSYCLAW_THEME_NAME);
      expect(JSON.parse(await readFile(settingsPath, "utf8"))).toMatchObject({ theme: PSYCLAW_THEME_NAME });

      const second = await ensurePsyClawTheme({ themesDir, settingsPath });
      expect(second.wroteTheme).toBe(false);
      expect(second.wroteSetting).toBe(false);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("installs all three palettes and keeps the one the researcher picked (11-30)", async () => {
    const dir = await mkdtemp(join(tmpdir(), "psyclaw-palette-"));
    const themesDir = join(dir, "themes");
    const settingsPath = join(dir, "settings.json");
    try {
      await ensurePsyClawTheme({ themesDir, settingsPath });
      for (const name of ["psyclaw", "psyclaw-amber", "psyclaw-ice"]) {
        expect(JSON.parse(await readFile(join(themesDir, `${name}.json`), "utf8"))).toMatchObject({ name });
      }
      const amber = PSYCLAW_PALETTES.find((p) => p.id === "amber")!;
      await savePalette(amber, settingsPath);
      expect(activePalette(settingsPath).id).toBe("amber");
      const again = await ensurePsyClawTheme({ themesDir, settingsPath });
      expect(again.wroteSetting).toBe(false);
      expect(activePalette(settingsPath).id).toBe("amber");
      await writeFile(settingsPath, JSON.stringify({ theme: "dark" }), "utf8");
      await ensurePsyClawTheme({ themesDir, settingsPath });
      expect(activePalette(settingsPath).id).toBe("indigo");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("preserves other settings when setting the theme", async () => {
    const dir = await mkdtemp(join(tmpdir(), "psyclaw-theme-"));
    const settingsPath = join(dir, "settings.json");
    try {
      await writeFile(settingsPath, JSON.stringify({ quietStartup: true }), "utf8");
      await ensurePsyClawTheme({ themesDir: join(dir, "themes"), settingsPath });
      expect(JSON.parse(await readFile(settingsPath, "utf8"))).toEqual({ quietStartup: true, theme: PSYCLAW_THEME_NAME });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
