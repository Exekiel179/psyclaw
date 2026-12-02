import { describe, expect, it, vi } from "vitest";
import { SkillManagerComponent, type SkillManagerAction, type SkillManagerItem } from "../../src/tui/skill-manager.js";
import { injectPanelPalette, paletteForTheme } from "../../src/psyclaw-theme.js";

describe("/skill groups MCP-served skills (12-01)", () => {
  const items: SkillManagerItem[] = [
    { id: "core:a", name: "core-a", description: "", status: "core", group: "PsyClaw 内置" },
    { id: "mcp:mne:mne-erp", name: "mne-erp", description: "ERP", status: "served", group: "mne MCP 自带" },
    { id: "mcp:mne:mne-ica", name: "mne-ica", description: "ICA", status: "served", group: "mne MCP 自带" },
    { id: "x", name: "local-x", description: "", status: "enabled", group: "其他 Skill" },
  ];
  const make = () => {
    const actions: SkillManagerAction[] = [];
    const c = new SkillManagerComponent(items, { requestRender: vi.fn() } as never,
      { bold: (t: string) => t, fg: (_c: string, t: string) => t } as never,
      { matches: (d: string, b: string) => (b === "tui.select.down" && d === "DOWN") || (b === "tui.select.confirm" && d === "ENTER") } as never,
      (a) => actions.push(a));
    return { c, actions };
  };

  it("shows one heading per group, served skills marked and counted as on", () => {
    const lines = make().c.render(80);
    expect(lines.filter((l) => l.trim() === "mne MCP 自带")).toHaveLength(1);
    expect(lines.some((l) => l.includes("PsyClaw 内置"))).toBe(true);
    expect(lines.some((l) => l.includes("[◇] mne-erp"))).toBe(true);
    expect(lines[1]).toContain("本机 4 个（启用 4）");
  });

  it("a served skill cannot be toggled here", () => {
    const { c, actions } = make();
    c.handleInput("DOWN");
    c.handleInput(" ");
    expect(actions).toEqual([]);
    expect(c.render(80).join("\n")).toContain("在 /mcp 里启停");
  });
});

describe("Panel follows the /prefs palette (12-01)", () => {
  it("injects the chosen palette's brand colours at the end of <head>", () => {
    const html = "<html><head><style>:root{--brand-primary:#4f56d6}</style></head><body></body></html>";
    const amber = injectPanelPalette(html, paletteForTheme("psyclaw-amber"));
    expect(amber).toMatch(/--brand-primary:#a86f1c.*<\/head>/s);
    expect(amber.indexOf("psyclaw-palette")).toBeGreaterThan(amber.indexOf("#4f56d6"));
    expect(injectPanelPalette(html, paletteForTheme(undefined))).toContain("--brand-primary:#4f56d6");
  });
});
