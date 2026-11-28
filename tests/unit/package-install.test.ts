import { describe, expect, it } from "vitest";
import { INSTALL_TIMEOUT_HINT, isInstallCommand, SHELL_TIMEOUT_HINT, ShellClock } from "../../src/analysis/shell-timeout.js";

const MIN = 60_000;

describe("package installs", () => {
  it("recognises install commands", () => {
    for (const cmd of [
      'uv pip install --python "$P" pyvista vtk 2>&1 | tail -5',
      "pip install -U mne",
      "python3 -m pip install numpy",
      "conda install -c conda-forge mne",
      "Rscript -e 'install.packages(\"lme4\")'",
      "Rscript -e 'BiocManager::install(\"limma\")'",
      "uv add pandas",
    ]) expect(isInstallCommand(cmd), cmd).toBe(true);
    for (const cmd of ["python3 analysis/meg_pipeline.py", "ls ~/.cache/uv", "pip --version", "grep install README.md"]) {
      expect(isInstallCommand(cmd), cmd).toBe(false);
    }
  });

  it("gives install commands the mirror hint on timeout and other commands the usual one", () => {
    const clock = new ShellClock(() => 0, undefined);
    clock.start("bash", "a", "uv pip install vtk");
    clock.start("bash", "b", "Rscript results/analysis.R");
    expect(clock.timeoutHint("a")).toBe(INSTALL_TIMEOUT_HINT);
    expect(clock.timeoutHint("b")).toBe(SHELL_TIMEOUT_HINT);
    expect(INSTALL_TIMEOUT_HINT).toContain("fastest download route");
  });
});
