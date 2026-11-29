import { describe, expect, it } from "vitest";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { brainIndex, brainRoots, checkLinks, loadBrain, parsePage, searchBrain, writePage } from "../../src/brain/brain.js";
import { areaFor, captureCandidates, markCandidate, preferenceSentences, readCandidates } from "../../src/brain/preferences.js";

const page = (type: string, id: string, title: string, body: string, extra = "") => `---\ntype: ${type}\nid: ${id}\ntitle: ${title}\n${extra}---\n\n${body}\n`;

describe("brain pages", () => {
  it("merges bundled, user and project layers by id, indexes confirmed pages and checks links", async () => {
    const home = await mkdtemp(join(tmpdir(), "brain-home-"));
    const cwd = await mkdtemp(join(tmpdir(), "brain-cwd-"));
    const bundled = await mkdtemp(join(tmpdir(), "brain-bundled-"));
    await mkdir(join(bundled, "figures"), { recursive: true });
    await writeFile(join(bundled, "figures", "basics.md"), page("guideline", "figures/basics", "Figure basics", "Label axes with units. See [[figures/colour]] and [[writing/missing]].", "applies_to: [figure]\n"));
    await writeFile(join(bundled, "figures", "colour.md"), page("guideline", "figures/colour", "Colour", "Use colour-blind safe palettes."));
    await mkdir(join(cwd, ".psyclaw", "brain", "figures"), { recursive: true });
    await writeFile(join(cwd, ".psyclaw", "brain", "figures", "colour.md"), page("guideline", "figures/colour", "Colour (lab)", "Use the lab palette."));
    await mkdir(join(home, ".psyclaw", "brain", "preferences"), { recursive: true });
    await writeFile(join(home, ".psyclaw", "brain", "preferences", "draft.md"), page("preference", "preferences/draft", "Draft", "Not yet confirmed.", "status: draft\n"));
    const roots = brainRoots(cwd, home, bundled);
    const pages = await loadBrain(cwd, roots);
    expect(pages.map((p) => [p.id, p.layer])).toEqual([["figures/basics", "bundled"], ["figures/colour", "project"], ["preferences/draft", "user"]]);
    const index = brainIndex(pages);
    expect(index).toContain("figures:\n- [[figures/basics]] Figure basics — Label axes with units.");
    expect(index).toContain("[[figures/colour]] Colour (lab) — Use the lab palette.");
    expect(index).not.toContain("preferences/draft");
    expect(brainIndex(pages, { stage: "write" })).not.toContain("figures/basics");
    const { broken, backlinks } = checkLinks(pages);
    expect(broken).toEqual([{ from: "figures/basics", to: "writing/missing" }]);
    expect(backlinks.get("figures/colour")).toEqual(["figures/basics"]);
    expect(searchBrain(pages, "palette colour")[0]!.id).toBe("figures/colour");
    const path = await writePage(join(home, ".psyclaw", "brain"), { id: "writing/results", type: "guideline", title: "Results", applies_to: ["write"], sources: [{ skill: "ars:academic_writing_style#Results" }], status: "confirmed", updated_at: "2026-11-29", body: "Report the estimate with its interval." }, "compiled");
    expect(parsePage(await readFile(path, "utf8"), "x", "user", path)).toMatchObject({ id: "writing/results", sources: [{ skill: "ars:academic_writing_style#Results" }] });
    expect(await readFile(join(home, ".psyclaw", "brain", "log.md"), "utf8")).toContain("writing/results: compiled");
  });
});

describe("learning preferences", () => {
  it("keeps lasting instructions in the researcher's words, not one-off requests, until confirmed", async () => {
    expect(preferenceSentences("以后图里不要用中文。这次先画个草图。帮我跑一下回归")).toEqual(["以后图里不要用中文。"]);
    expect(preferenceSentences("From now on, report effect sizes before p values.")).toEqual(["From now on, report effect sizes before p values."]);
    expect(preferenceSentences("这次不要做多重比较校正")).toEqual([]);
    expect(areaFor("图里不要中文")).toBe("figure");
    expect(areaFor("摘要不超过 250 字")).toBe("writing");
    const dir = await mkdtemp(join(tmpdir(), "brain-prefs-"));
    const first = await captureCandidates(dir, "以后图里不要用中文。", "/p", "2026-11-29T00:00:00Z");
    expect(first).toMatchObject([{ said: "以后图里不要用中文。", area: "figure", state: "new" }]);
    expect(await captureCandidates(dir, "以后图里不要用中文。")).toEqual([]); // not proposed twice
    await markCandidate(dir, first[0]!.id, "discarded");
    expect((await readCandidates(dir))[0]!.state).toBe("discarded");
    expect(await captureCandidates(dir, "以后图里不要用中文。")).toEqual([]); // a discarded one stays discarded
  });
});
