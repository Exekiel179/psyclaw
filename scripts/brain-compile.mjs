#!/usr/bin/env node
/**
 * Compile reusable writing / figure / reporting know-how from skills into PsyClaw's bundled brain (brain/).
 * Each source document goes to the model once; it returns concept pages written in its own words (no
 * copied sentences: ARS is CC BY-NC, so we take ideas, not text), with process steps left out (the
 * workflow's state machine stays in code). Every page cites its source and the source's hash, so a changed
 * source marks its pages for recompiling.
 *
 *   node scripts/brain-compile.mjs            dry run: sources, sizes, estimated tokens and cost
 *   node scripts/brain-compile.mjs --run      call the model and write brain/
 *
 * Model: the shared gateway (PSYCLAW_COMPILE_URL, default http://127.0.0.1:3425/v1, model
 * group/flash-quota-order), the same as the benchmark runs. Cost at DeepSeek peak prices.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync, appendFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const run = process.argv.includes("--run");
const URL = process.env.PSYCLAW_COMPILE_URL ?? "http://127.0.0.1:3425/v1";
const MODEL = process.env.PSYCLAW_COMPILE_MODEL ?? "group/flash-quota-order";
const KEY = process.env.PSYCLAW_COMPILE_KEY ?? "magpie-socsci";
const PRICE = { input: 0.30e-6, output: 1.20e-6 }; // USD per token, DeepSeek peak (uncached)

const ARS = "vendor/ars/academic-paper/references";
const NATURE = "vendor/nature-skills/skills";
export const SOURCES = [
  [`${ARS}/academic_writing_style.md`, "writing"],
  [`${ARS}/abstract_writing_guide.md`, "writing"],
  [`${ARS}/paper_structure_patterns.md`, "writing"],
  [`${ARS}/intro_title_rhetoric_guide.md`, "writing"],
  [`${ARS}/writing_judgment_framework.md`, "writing"],
  [`${ARS}/writing_quality_check.md`, "writing"],
  [`${ARS}/apa7_extended_guide.md`, "reporting"],
  [`${ARS}/statistical_visualization_standards.md`, "figures"],
  [`${ARS}/vlm_figure_verification.md`, "figures"],
  [`${NATURE}/nature-figure/SKILL.md`, "figures"],
  [`${NATURE}/nature-polishing/SKILL.md`, "writing"],
];

const system = [
  "You turn a writing or figure guide into reusable knowledge pages for a research assistant's knowledge base.",
  "Write in your own words: do not copy sentences or tables from the source. Keep facts, rules, thresholds and examples that a researcher would reuse; drop process steps (which agent runs when, checkpoints, file names, tool commands, version notes).",
  "One page per concept (2 to 6 pages per source). Each body is Markdown, at most 2,500 characters, starting with one sentence that says what the page is for; link related pages as [[area/slug]] using ids you create or ids listed as existing.",
  'Reply with a JSON array only: [{"id": "<area>/<slug>", "type": "guideline|checklist|template|example", "title": "...", "applies_to": ["write"|"figure"|"report"|"review"], "body": "..."}]. Use the area you are given; slugs are lowercase-with-hyphens English.',
].join(" ");

const estimateTokens = (text) => Math.ceil(text.length / 3.2);

function plan() {
  let tin = 0;
  const rows = SOURCES.map(([path, area]) => {
    const text = readFileSync(join(root, path), "utf8");
    const t = estimateTokens(system) + estimateTokens(text) + 200;
    tin += t;
    return { path, area, chars: text.length, tokens: t };
  });
  const tout = SOURCES.length * 3000;
  return { rows, tin, tout, usd: tin * PRICE.input + tout * PRICE.output };
}

async function call(user) {
  const response = await fetch(`${URL}/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${KEY}` },
    body: JSON.stringify({ model: MODEL, messages: [{ role: "system", content: system }, { role: "user", content: user }], max_tokens: 8000, reasoning_effort: "low" }),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const data = await response.json();
  return { text: data.choices?.[0]?.message?.content ?? "", usage: data.usage ?? {} };
}

function yamlList(values) { return `[${values.map((v) => JSON.stringify(v)).join(", ")}]`; }

async function main() {
  const p = plan();
  for (const r of p.rows) console.log(`${r.area.padEnd(9)} ${String(r.chars).padStart(6)} chars ~${String(r.tokens).padStart(5)} tokens  ${r.path}`);
  console.log(`\n${p.rows.length} calls; ~${p.tin} input + ~${p.tout} output tokens; ~$${p.usd.toFixed(3)} at DeepSeek peak price (upper bound: no cache).`);
  if (!run) { console.log("Dry run. Add --run to compile."); return; }
  const out = join(root, "brain");
  mkdirSync(out, { recursive: true });
  const existing = [];
  let usage = { prompt_tokens: 0, completion_tokens: 0 };
  for (const [path, area] of SOURCES) {
    const text = readFileSync(join(root, path), "utf8");
    const hash = createHash("sha256").update(text).digest("hex").slice(0, 16);
    const source = `${path.replace(/^vendor\//, "")}`;
    let pages = [];
    for (let attempt = 1; attempt <= 2 && !pages.length; attempt += 1) {
      try {
        const reply = await call(`Area: ${area}\nExisting page ids: ${existing.join(", ") || "(none yet)"}\nSource: ${source}\n\n${text}`);
        usage.prompt_tokens += reply.usage.prompt_tokens ?? 0; usage.completion_tokens += reply.usage.completion_tokens ?? 0;
        const json = /\[[\s\S]*\]/.exec(reply.text)?.[0];
        pages = json ? JSON.parse(json).filter((pg) => pg && typeof pg.id === "string" && typeof pg.body === "string") : [];
      } catch (error) { console.error(`  ${path}: ${error.message} (attempt ${attempt})`); }
    }
    for (const pg of pages) {
      const id = pg.id.startsWith(`${area}/`) ? pg.id : `${area}/${String(pg.id).split("/").pop()}`;
      if (existing.includes(id)) continue;
      const file = join(out, ...id.split("/")) + ".md";
      mkdirSync(dirname(file), { recursive: true });
      const type = ["guideline", "checklist", "template", "example"].includes(pg.type) ? pg.type : "guideline";
      writeFileSync(file, [
        "---", `type: ${type}`, `id: ${id}`, `title: ${JSON.stringify(String(pg.title ?? id))}`,
        `applies_to: ${yamlList(Array.isArray(pg.applies_to) ? pg.applies_to : [])}`,
        "sources:", `  - skill: ${JSON.stringify(source)}`, `    hash: ${hash}`,
        "status: confirmed", `updated_at: ${new Date().toISOString().slice(0, 10)}`, "---", "", String(pg.body).trim(), "",
      ].join("\n"));
      existing.push(id);
    }
    console.log(`  ${source}: ${pages.length} pages`);
    appendFileSync(join(out, "log.md"), `- ${new Date().toISOString()} compiled ${pages.length} pages from ${source} (${hash})\n`);
  }
  const usd = usage.prompt_tokens * PRICE.input + usage.completion_tokens * PRICE.output;
  console.log(`\n${existing.length} pages; ${usage.prompt_tokens} input + ${usage.completion_tokens} output tokens; $${usd.toFixed(3)} at DeepSeek peak price.`);
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
