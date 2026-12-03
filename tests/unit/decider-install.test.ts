import { describe, expect, it } from "vitest";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DECIDER_MODEL, deciderConsentText, deciderInstalled, deciderOptOutPath, deciderRunning, deciderSupported, installDecider, recordAutoInstallAttempt, removeDecider, shouldAutoInstallDecider, startDecider } from "../../src/router/decider-install.js";

describe("local decision model install (12-02)", () => {
  it("offers one-step install on Apple Silicon Macs only", () => {
    expect(deciderSupported("darwin", "arm64")).toBe(true);
    expect(deciderSupported("darwin", "x64")).toBe(false);
    expect(deciderSupported("linux", "x64")).toBe(false);
    expect(deciderSupported("win32", "x64")).toBe(false);
  });

  it("tells the researcher what it is for, that it is optional, the sizes and the non-commercial licence", () => {
    const text = deciderConsentText();
    expect(text).toContain("不装也完全能用");
    expect(text).toContain(`${DECIDER_MODEL.sizeMB} MB`);
    expect(text).toContain("CC BY-NC 4.0");
    expect(text).toContain("~/.psyclaw/decider/");
  });

  it("counts as installed only with its marker, server and model folder, and starts nothing otherwise", async () => {
    const dir = await mkdtemp(join(tmpdir(), "psyclaw-decider-"));
    expect(deciderInstalled(dir)).toBe(false);
    // A server already on the port (one started by hand) counts as running; otherwise nothing is started.
    expect(await startDecider(dir)).toBe(await deciderRunning());
    await mkdir(join(dir, "venv", "bin"), { recursive: true });
    await writeFile(join(dir, "venv", "bin", "startlux-decide"), "");
    await mkdir(join(dir, "models", DECIDER_MODEL.folder), { recursive: true });
    expect(deciderInstalled(dir)).toBe(false); // no marker yet: a half-finished install
    await writeFile(join(dir, "decider.json"), "{}");
    expect(deciderInstalled(dir)).toBe(true);
  });

  it("refuses to install where it is not supported, without downloading anything", async () => {
    if (deciderSupported()) return; // on an Apple Silicon Mac this would start a real install
    await expect(installDecider(() => undefined, await mkdtemp(join(tmpdir(), "psyclaw-decider-")))).rejects.toThrow("暂不支持");
  });

  it("installs by itself once per version, and never again after the researcher removed it", async () => {
    const home = await mkdtemp(join(tmpdir(), "psyclaw-home-"));
    const first = await shouldAutoInstallDecider("0.34.3", home);
    // Only an Apple Silicon Mac with nothing already answering on the port gets an automatic install.
    expect(first).toBe(deciderSupported() && !(await deciderRunning()));
    await recordAutoInstallAttempt("0.34.3", false, home);
    expect(await shouldAutoInstallDecider("0.34.3", home)).toBe(false); // a failed attempt is not retried this version
    await removeDecider(join(home, ".psyclaw", "decider"), home);
    expect(existsSync(deciderOptOutPath(home))).toBe(true);
    expect(await shouldAutoInstallDecider("0.35.0", home)).toBe(false); // removed: no automatic install again
  });
});
