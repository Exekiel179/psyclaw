/**
 * Study materials and quotes (12-02): helpers research mode uses to check the researcher's and the materials'
 * words and to find the research-question labels. They came from the analysis (estimand) mode, which was
 * removed on 12-02; the analysis mode itself is in git history (src/analysis/estimand.ts before 12-02).
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

const MIN_QUOTE = 12;

// --- quotes -------------------------------------------------------------------------------

export function norm(s: string): string {
  return s.toLowerCase().replace(/[‐‑‒–—―]/g, "-").replace(/×/g, "x").replace(/[`*_>#"'“”‘’\\]/g, "").replace(/\s+/g, " ").trim();
}

/** The verbatim parts of a quote: the quoted segments, else the parts between ellipses. */
export function fragments(quote: string): string[] {
  const q = quote.trim();
  const quoted = [...q.matchAll(/["“]([^"“”]+)["”]/g)].map((m) => m[1]!);
  const parts = quoted.length ? quoted : q.split(/\.\.\.|…/);
  return parts.flatMap((x) => x.split(/\.\.\.|…/)).map((x) => norm(x)).filter((x) => x.length >= MIN_QUOTE);
}

export function quoteFound(quote: string | undefined, source: string): boolean {
  const parts = fragments(quote ?? "");
  const src = norm(source);
  return parts.length > 0 && parts.every((x) => src.includes(x.replace(/[.,;:]+$/, "")));
}

/** Briefs and data notes in the project (.md/.txt/.rst), without results, analysis output and dot folders. */
export function materialsText(cwd: string): string {
  const out: string[] = [];
  const walk = (dir: string, depth: number) => {
    if (depth > 4) return;
    let names: string[];
    try { names = readdirSync(dir); } catch { return; }
    for (const name of names) {
      const p = join(dir, name);
      const rel = relative(cwd, p).split(sep).join("/");
      if (name.startsWith(".") || /^(results|analysis|outputs|paper|node_modules|logs)(\/|$)/.test(rel) || rel === "data/PROFILE.md") continue;
      let st;
      try { st = statSync(p); } catch { continue; }
      if (st.isDirectory()) walk(p, depth + 1);
      else if (/\.(md|txt|rst)$/i.test(name) && st.size < 2_000_000) out.push(readFileSync(p, "utf8"));
    }
  };
  walk(cwd, 0);
  return out.join("\n");
}

/** Research-question labels the materials use (RQ1, H2a, ...), in order of first appearance. H0 (a null hypothesis) is not a label. */
export function researchQuestionLabels(text: string): string[] {
  const seen: string[] = [];
  for (const m of text.matchAll(/\b(RQ\s?[1-9]\d*[a-z]?|H[1-9]\d*[a-z]?)\b/gi)) {
    const label = m[1]!.toUpperCase().replace(/\s+/g, "");
    if (!seen.includes(label)) seen.push(label);
  }
  if (seen.length) return seen;
  // No labels: a "Research questions" / "研究问题" / "Hypotheses" section with a numbered list → RQ1..RQn.
  const section = /^#{1,4}\s*(?:research questions?|研究问题|hypothes[ie]s|假设)[^\n]*\n([\s\S]*?)(?=^#{1,4}\s|$(?![\s\S]))/im.exec(text);
  if (!section) return seen;
  const items = [...section[1]!.matchAll(/^\s*(\d{1,2})[.)、]\s+\S/gm)].map((m) => Number(m[1]));
  for (const n of items) if (!seen.includes(`RQ${n}`)) seen.push(`RQ${n}`);
  return seen;
}

// --- specification -------------------------------------------------------------------------

/** A table shell given as text, a list or an object (rows / columns / cells) as one line of text. */
