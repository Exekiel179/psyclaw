import { describe, expect, it } from "vitest";
import { scriptInCommand, ShellClock } from "../../src/analysis/shell-timeout.js";

const MIN = 60_000;

function clockAt(start = 0) {
  let t = start;
  return { now: () => t, advance: (ms: number) => { t += ms; } };
}

describe("shell clock", () => {
  it("finds the script a command runs in full", () => {
    expect(scriptInCommand("cd /work && timeout 3000 Rscript results/analysis.R > /tmp/run3.log 2>&1")).toBe("results/analysis.R");
    expect(scriptInCommand("python3 -u results/analysis.py")).toBe("results/analysis.py");
    expect(scriptInCommand("Rscript -e 'summary(lm(y ~ x))'")).toBeUndefined();
  });

  it("stays quiet for single commands, however slow", () => {
    const c = clockAt();
    const clock = new ShellClock(c.now, undefined);
    clock.start("bash", "t1", "ls");
    c.advance(5_000);
    expect(clock.finish("t1")).toBeUndefined();
    clock.start("bash", "t3", "Rscript -e 'fit <- glmer(...)'");
    c.advance(9 * MIN);
    expect(clock.finish("t3")).toBeUndefined();
    clock.start("read", "t2", undefined);
    expect(clock.finish("t2")).toBeUndefined();
  });

  it("speaks up from the second slow full run of the same script", () => {
    const c = clockAt();
    const clock = new ShellClock(c.now, undefined);
    clock.start("bash", "t1", "Rscript results/analysis.R");
    c.advance(12 * MIN);
    expect(clock.finish("t1")).toBeUndefined();

    clock.start("bash", "t2", "cd /work && Rscript results/analysis.R > log 2>&1");
    c.advance(10 * MIN);
    const second = clock.finish("t2")!;
    expect(second).toContain("results/analysis.R has now run in full 2 times (22.0 min in total)");
    expect(second).toContain("rerun only the section you changed");
  });

  it("adds the remaining budget when one is set", () => {
    const c = clockAt();
    const clock = new ShellClock(c.now, 90);
    clock.start("bash", "t1", "Rscript fit.R");
    c.advance(20 * MIN);
    expect(clock.finish("t1")).toBeUndefined();
    clock.start("bash", "t2", "Rscript fit.R");
    c.advance(10 * MIN);
    expect(clock.finish("t2")).toContain("About 60 of 90 budget minutes remain.");
  });
});

describe("budget reminders", () => {
  it("reminds every 3 minutes, every minute in the last quarter, and not without a budget", () => {
    let t = 0;
    const clock = new ShellClock(() => t, 20);
    expect(clock.budgetNote()).toMatch(/About 20 of 20/);
    t += 60_000;
    expect(clock.budgetNote()).toBeUndefined();
    t += 2 * 60_000;
    expect(clock.budgetNote()).toMatch(/About 17 of 20/);
    t = 16 * 60_000;
    expect(clock.budgetNote()).toMatch(/About 4 of 20.*Finish the deliverables/);
    t += 60_000;
    expect(clock.budgetNote()).toMatch(/About 3 of 20/);
    t = 21 * 60_000;
    expect(clock.budgetNote()).toMatch(/used up/);
    expect(new ShellClock(() => 0, undefined).budgetNote()).toBeUndefined();
  });
});

describe("probe and rerun counts", () => {
  it("speaks up at the 8th inline probe and the 4th full run of one script", () => {
    const clock = new ShellClock(() => 0, undefined);
    const notes: (string | undefined)[] = [];
    for (let i = 1; i <= 8; i += 1) { clock.start("bash", `p${i}`, `python3 -c "print(${i})"`); notes.push(clock.finish(`p${i}`)); }
    expect(notes.slice(0, 7).every((n) => n === undefined)).toBe(true);
    expect(notes[7]).toMatch(/inline probe number 8/);
    const runs: (string | undefined)[] = [];
    for (let i = 1; i <= 4; i += 1) { clock.start("bash", `r${i}`, "python3 results/analysis.py"); runs.push(clock.finish(`r${i}`)); }
    expect(runs.slice(0, 3).every((n) => n === undefined)).toBe(true);
    expect(runs[3]).toMatch(/run in full 4 times/);
  });
});
