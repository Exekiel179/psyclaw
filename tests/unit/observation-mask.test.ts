import { describe, expect, it } from "vitest";
import { maskToolObservations, maskToolObservationsStable, type MaskableMessage } from "../../src/adapters/pi/observation-mask.js";

function tool(toolName: string, text: string, isError = false): MaskableMessage {
  return { role: "toolResult", toolName, isError, content: [{ type: "text", text }] };
}

function text(message: MaskableMessage | undefined): string {
  const content = message?.content;
  if (!Array.isArray(content)) return "";
  const part = content.find((item) => item && typeof item === "object" && item.type === "text");
  return part && typeof part === "object" && "text" in part && typeof part.text === "string" ? part.text : "";
}

describe("maskToolObservations", () => {
  it("leaves a short recent trajectory unchanged", () => {
    const messages = [
      { role: "user", content: "run the model" },
      tool("bash", "n = 659"),
      tool("read", "beta = 0.05"),
    ];
    expect(maskToolObservations(messages)).toBe(messages);
  });

  it("keeps the tail of an old tool result and the latest result intact", () => {
    const old = `${"A".repeat(3_000)}RESULT 0.051`;
    const latest = "p = .010";
    const messages = [
      tool("bash", old),
      ...Array.from({ length: 6 }, (_, index) => tool("bash", `step ${index}`)),
      tool("bash", latest),
    ];
    const masked = maskToolObservations(messages);
    expect(masked).not.toBe(messages);
    expect(text(masked[0])).toContain("psyclaw:observation-masked omitted");
    expect(text(masked[0]).endsWith("RESULT 0.051")).toBe(true);
    expect(text(masked[0]).length).toBeLessThan(old.length);
    expect(text(masked.at(-1))).toBe(latest);
    expect(masked[1]).toBe(messages[1]);
  });

  it("sends only the later copy of an identical tool result", () => {
    const body = "figure written\n".repeat(400);
    const messages = [
      tool("bash", body),
      tool("bash", "edited 60_figures.R"),
      tool("bash", body),
    ];
    const masked = maskToolObservations(messages, { keepRecent: 6 });
    expect(text(masked[0])).toContain("duplicate bash omitted");
    expect(text(masked[0])).not.toContain("figure written");
    expect(text(masked[2])).toBe(body);
    expect(maskToolObservations(masked, { keepRecent: 6 })[2]).toBe(masked[2]);
  });

  it("keeps an error even when its text matches a later success", () => {
    const body = "exit 1";
    const messages = [tool("bash", body, true), tool("bash", body, false)];
    expect(maskToolObservations(messages)).toBe(messages);
  });

  it("caps an oversized recent result without dropping its ending", () => {
    const body = `${"H".repeat(20_000)}p = .012`;
    const masked = maskToolObservations([tool("Rscript", body)], { recentChars: 1_000 });
    const kept = text(masked[0]);
    expect(kept.endsWith("p = .012")).toBe(true);
    expect(kept.length).toBeLessThan(body.length);
    expect(maskToolObservations(masked, { recentChars: 1_000 })).toBe(masked);
  });
});

function payload(messages: readonly MaskableMessage[]): string {
  return messages.map((message) => {
    if (message.role === "toolResult") return `T:${text(message)}`;
    const content = message.content;
    return `${message.role}:${typeof content === "string" ? content : ""}`;
  }).join("\n");
}

function commonPrefix(left: string, right: string): number {
  const limit = Math.min(left.length, right.length);
  let index = 0;
  while (index < limit && left.charCodeAt(index) === right.charCodeAt(index)) index += 1;
  return index;
}

function replay(mask: (messages: MaskableMessage[]) => MaskableMessage[]): { sent: number; hit: number; miss: number; hitRate: number } {
  const figure = `FIGURE\n${"row,value\n".repeat(700)}`;
  const history: MaskableMessage[] = [{ role: "user", content: "analyze the study" }];
  let previous = "";
  let sent = 0;
  let hit = 0;
  let miss = 0;
  for (let step = 0; step < 16; step += 1) {
    const body = step === 3 || step === 10 ? figure : `STEP ${step}\n${"x".repeat(7_000)}TAIL ${step}`;
    history.push({ role: "assistant", content: `run ${step}` });
    history.push(tool("bash", body));
    const current = payload(mask([...history]));
    const prefix = commonPrefix(previous, current);
    sent += current.length;
    hit += prefix;
    miss += current.length - prefix;
    previous = current;
  }
  return { sent, hit, miss, hitRate: hit / sent };
}

describe("stable observation mask", () => {
  it("clips a seen result once and leaves that clip unchanged on the next turn", () => {
    const big = `${"A".repeat(5_000)}END`;
    const seen = maskToolObservationsStable([
      { role: "user", content: "go" },
      { role: "assistant", content: "1" },
      tool("bash", big),
      { role: "assistant", content: "2" },
      tool("bash", "small-2"),
    ]);
    const later = maskToolObservationsStable([
      { role: "user", content: "go" },
      { role: "assistant", content: "1" },
      tool("bash", big),
      { role: "assistant", content: "2" },
      tool("bash", "small-2"),
      { role: "assistant", content: "3" },
      tool("bash", "small-3"),
    ]);
    expect(text(seen[2])).toContain("psyclaw:observation-masked omitted");
    expect(text(seen[2]).endsWith("END")).toBe(true);
    expect(text(later[2])).toBe(text(seen[2]));
    expect(text(seen[4])).toBe("small-2");
    expect(text(later[4])).toBe("small-2");
    expect(text(later.at(-1))).toBe("small-3");
  });

  it("keeps a settled confirmatory table, including its middle", () => {
    const middle = `${"M".repeat(2_000)}BETA 0.42${"M".repeat(2_000)}`;
    const masked = maskToolObservationsStable([
      { role: "assistant", content: "1" },
      tool("psyclaw_read_results", middle),
      { role: "assistant", content: "2" },
      tool("bash", "next"),
    ]);
    expect(text(masked[1])).toBe(middle);
    expect(text(masked[1])).toContain("BETA 0.42");
  });

  it("keeps a loaded skill body whole after later turns, while bash output of the same size is clipped", () => {
    const skill = `${"S".repeat(2_000)}2. From hypotheses to models${"S".repeat(2_000)}`;
    const masked = maskToolObservationsStable([
      { role: "assistant", content: "1" },
      tool("psyclaw_skill", skill),
      tool("bash", skill),
      { role: "assistant", content: "2" },
      tool("bash", "next"),
    ]);
    expect(text(masked[1])).toBe(skill);
    expect(text(masked[2])).not.toContain("From hypotheses to models");
  });

  it("stubs the new duplicate when the earlier result is still whole", () => {
    const body = "Z".repeat(2_000);
    const masked = maskToolObservationsStable([
      { role: "assistant", content: "1" },
      tool("bash", body),
      { role: "assistant", content: "2" },
      tool("bash", body),
    ]);
    expect(text(masked[1])).toBe(body);
    expect(text(masked[3])).toContain("duplicate bash omitted");
    expect(text(masked[3])).not.toContain("ZZZ");
  });

  it("sends a repeat whole when the earlier copy was clipped, so a re-read recovers the middle", () => {
    const body = `${"Z".repeat(2_000)}H1a: hypothesis${"Z".repeat(2_000)}`;
    const masked = maskToolObservationsStable([
      { role: "assistant", content: "1" },
      tool("read", body),
      { role: "assistant", content: "2" },
      tool("read", body),
    ]);
    expect(text(masked[1])).not.toContain("H1a: hypothesis");
    expect(text(masked[3])).toBe(body);
  });

  it("keeps the read of a document the user named whole after later turns", () => {
    const brief = `${"B".repeat(2_000)}H1a: hypothesis${"B".repeat(2_000)}`;
    const readCall = (id: string, path: string): MaskableMessage => ({
      role: "assistant",
      content: [{ type: "toolCall", id, name: "read", arguments: { path } }],
    });
    const masked = maskToolObservationsStable([
      { role: "user", content: "Read BRIEF.md and complete the task." },
      readCall("c1", "/work/BRIEF.md"),
      { ...tool("read", brief), toolCallId: "c1" },
      readCall("c2", "/work/notes.md"),
      { ...tool("read", brief.replaceAll("B", "N")), toolCallId: "c2" },
      { role: "assistant", content: "next" },
      tool("bash", "small"),
    ]);
    expect(text(masked[2])).toBe(brief);
    expect(text(masked[4])).toContain("psyclaw:observation-masked omitted");
    expect(text(masked[4])).not.toContain("H1a: hypothesis");
  });

  it("keeps reports, notes and handoffs whole after later turns, and says what to do when it clips (12-02)", () => {
    const report = `${"R".repeat(3_000)}slope 49.07 g/mm${"R".repeat(3_000)}`;
    const readCall = (id: string, path: string): MaskableMessage => ({ role: "assistant", content: [{ type: "toolCall", id, name: "read", arguments: { path } }] });
    const masked = maskToolObservationsStable([
      { role: "user", content: "你好" },
      readCall("h", "/work/notes/HANDOFF.md"),
      { ...tool("read", report), toolCallId: "h" },
      readCall("r", "/work/outputs/task2_report.md"),
      { ...tool("read", report.replaceAll("R", "Q")), toolCallId: "r" },
      readCall("s", "/work/analysis/scripts/model.py"),
      { ...tool("read", report.replaceAll("R", "S")), toolCallId: "s" },
      { role: "assistant", content: "next" },
      tool("bash", "small"),
    ]);
    expect(text(masked[2])).toBe(report);
    expect(text(masked[4])).toBe(report.replaceAll("R", "Q"));
    expect(text(masked[6])).toContain("read it again (with an offset) before relying on that part");
  });

  it("keeps a longer cache prefix than the sliding window on a 16-call trajectory", () => {
    const sliding = replay(maskToolObservations);
    const stable = replay(maskToolObservationsStable);
    const batched = replay((msgs) => maskToolObservationsStable(msgs, { batchTurns: 4 }));
    console.log(`observation-mask comparison chars sent=${sliding.sent}->${stable.sent}->${batched.sent} cacheHit=${sliding.hit}->${stable.hit}->${batched.hit} cacheMiss=${sliding.miss}->${stable.miss}->${batched.miss} hitRate=${sliding.hitRate.toFixed(3)}->${stable.hitRate.toFixed(3)}->${batched.hitRate.toFixed(3)}`);
    expect(stable.sent).toBeLessThan(sliding.sent);
    expect(stable.miss).toBeLessThan(sliding.miss);
    expect(stable.hitRate).toBeGreaterThan(sliding.hitRate);
    expect(batched.miss).toBeLessThan(stable.miss);
    expect(batched.hitRate).toBeGreaterThan(stable.hitRate);
  });

  it("folds in batches of batchTurns so intermediate turns keep an identical prefix", () => {
    const big = (n: number) => `${String(n).repeat(4_000)}END-${n}`;
    const turn = (n: number): MaskableMessage[] => [{ role: "assistant", content: `a${n}` }, tool("bash", big(n))];
    const h3 = [{ role: "user", content: "go" }, ...turn(1), ...turn(2), ...turn(3)];
    const h4 = [...h3, ...turn(4)];
    const h5 = [...h4, ...turn(5)];
    const h6 = [...h5, ...turn(6)];
    const m3 = maskToolObservationsStable(h3, { batchTurns: 4 });
    const m4 = maskToolObservationsStable(h4, { batchTurns: 4 });
    const m5 = maskToolObservationsStable(h5, { batchTurns: 4 });
    const m6 = maskToolObservationsStable(h6, { batchTurns: 4 });
    // Turns 1..4 stay whole (zero prefix invalidation between turn 3 and turn 4)
    expect(text(m3[2])).toBe(big(1));
    expect(text(m4[2])).toBe(big(1));
    // Turn 5 crosses the 4-turn epoch boundary: turns 1..4 fold once together
    expect(text(m5[2])).toContain("psyclaw:observation-masked omitted");
    expect(text(m5[8])).toContain("psyclaw:observation-masked omitted");
    expect(text(m5[10])).toBe(big(5));
    // Turn 6 keeps the exact same folded prefix as turn 5
    expect(text(m6[2])).toBe(text(m5[2]));
    expect(text(m6[10])).toBe(big(5));
  });
});
