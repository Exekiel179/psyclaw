import { describe, expect, it } from "vitest";
import { installTimeoutSeconds, PackageNet, parsePipInstall, PYPI_INDEX, routeCommand, type NetReport, type NetRoute } from "../../src/analysis/package-net.js";

const aliyun: NetRoute = { route: "aliyun (direct)", index: "https://mirrors.aliyun.com/pypi/simple", direct: true, kb_s: 971, minutes: 1.8 };

describe("parsePipInstall", () => {
  it("reads the command from the 11-28 run, resolving $P", () => {
    const cmd = 'cd /w && P=/Users/x/.local/share/uv/tools/mne-mcp/bin/python; export PATH="$HOME/.local/bin:$PATH"; uv pip install --python "$P" pyvista vtk 2>&1 | tail -5';
    expect(parsePipInstall(cmd)).toEqual({ manager: "uv", python: "/Users/x/.local/share/uv/tools/mne-mcp/bin/python", packages: ["pyvista", "vtk"] });
  });

  it("handles pip, python -m pip, specifiers, extras and requirement files", () => {
    expect(parsePipInstall("pip install -U 'numpy>=2' mne[hdf5] > log.txt")).toEqual({ manager: "pip", packages: ["numpy", "mne"] });
    expect(parsePipInstall("/opt/py/bin/python3 -m pip install --user statsmodels")).toEqual({ manager: "pip", python: "/opt/py/bin/python3", packages: ["statsmodels"] });
    expect(parsePipInstall("pip install -r requirements.txt")).toEqual({ manager: "pip", packages: [] });
    expect(parsePipInstall("pip install ./dist/pkg-1.0.whl")).toEqual({ manager: "pip", packages: [] });
  });

  it("leaves commands alone that already pick an index or are not installs", () => {
    expect(parsePipInstall("pip install -i https://pypi.tuna.tsinghua.edu.cn/simple vtk")).toBeUndefined();
    expect(parsePipInstall("PIP_INDEX_URL=https://x/simple pip install vtk")).toBeUndefined();
    expect(parsePipInstall("uv pip install --index-url https://x/simple vtk")).toBeUndefined();
    expect(parsePipInstall("python analysis/run.py")).toBeUndefined();
    expect(parsePipInstall("pip --version")).toBeUndefined();
  });
});

describe("routeCommand", () => {
  it("sets the index for this command and drops the proxy when direct is faster", () => {
    expect(routeCommand("uv pip install vtk", aliyun)).toBe(
      "unset HTTPS_PROXY HTTP_PROXY https_proxy http_proxy ALL_PROXY all_proxy; export PIP_INDEX_URL=https://mirrors.aliyun.com/pypi/simple UV_INDEX_URL=https://mirrors.aliyun.com/pypi/simple; uv pip install vtk",
    );
  });

  it("changes nothing when PyPI through the proxy is fastest", () => {
    expect(routeCommand("pip install vtk", { ...aliyun, index: PYPI_INDEX, direct: false })).toBe("pip install vtk");
  });
});

describe("install timeout and cache", () => {
  it("sizes the timeout from the estimate", () => {
    expect(installTimeoutSeconds(1.8)).toBe(216);
    expect(installTimeoutSeconds(0.2)).toBe(120);
    expect(installTimeoutSeconds(40)).toBe(1800);
    expect(installTimeoutSeconds(null)).toBeUndefined();
  });

  it("probes once per interpreter and package set within 30 minutes", async () => {
    let calls = 0;
    let t = 0;
    const report: NetReport = { total_mb: 105.7, routes: [aliyun], best: aliyun, ask_researcher_first: false, files: [] };
    const net = new PackageNet(async () => { calls += 1; return report; }, () => t);
    await net.check({ manager: "uv", python: "/p", packages: ["vtk", "pyvista"] });
    await net.check({ manager: "pip", python: "/p", packages: ["pyvista", "vtk"] });
    expect(calls).toBe(1);
    t += 31 * 60_000;
    await net.check({ manager: "uv", python: "/p", packages: ["vtk", "pyvista"] });
    expect(calls).toBe(2);
  });
});

describe("background install", () => {
  it("runs the command off the turn and reports exit code and log tail", async () => {
    const { mkdtempSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const { startBackgroundInstall, shellQuote } = await import("../../src/analysis/package-net.js");
    const dir = mkdtempSync(join(tmpdir(), "pkgbg-"));
    const ok = await new Promise<{ code: number | null; tail: string }>((resolve) =>
      startBackgroundInstall("echo Downloading vtk; echo Installed 2 packages", dir, join(dir, "logs", "a.log"), resolve));
    expect(ok.code).toBe(0);
    expect(ok.tail).toContain("Installed 2 packages");
    const bad = await new Promise<{ code: number | null }>((resolve) =>
      startBackgroundInstall("echo nope; exit 3", dir, join(dir, "logs", "b.log"), resolve));
    expect(bad.code).toBe(3);
    expect(shellQuote("it's")).toBe(`'it'\\''s'`);
  });
});
