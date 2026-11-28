/**
 * Marking data files as script-only from the message itself (0.34).
 *
 * - In a message, `@path:s` marks that file script-only: the model cannot read or print its contents,
 *   analysis scripts can still open it on disk. The mark is written to .psyclaw/data-access.json
 *   (the same store /data-access and /secret use), and the message keeps `@path` plus a note.
 * - On the command line, Pi inlines `@file` arguments into the first message. `@path:s` there marks
 *   the file and leaves it out of the message; a plain `@path` that is already script-only is refused,
 *   so a protected file never reaches the model through the CLI.
 * - The input editor paints `@path:s`, and `@path` of any script-only file, in the secret colour.
 */
import { accessFor, setDataAccess, toProjectRelative, type DataAccessEntry } from "./data-access.js";

export const SECRET_SUFFIX = ":s";
/** Secret colour (PsyClaw error red, #e06c75) for script-only file mentions in the editor. */
export const SECRET_COLOR = (text: string) => `\x1b[38;2;224;108;117m${text}\x1b[39m`;

const MARK = /(^|[\s(（,，;；])@([^\s@]+?):s(?=$|[\s,，。;；:：)）!?！？])/g;
const MENTION = /(^|[\s(（,，;；])@([^\s@]+?)(?=$|[\s,，。;；:：)）!?！？])/g;

/** Find `@path:s` marks; returns the message with the marks turned into plain `@path` mentions. */
export function parseSecretMarks(text: string): { text: string; paths: string[] } {
  const paths: string[] = [];
  const out = String(text ?? "").replace(MARK, (_m, lead: string, path: string) => {
    if (!paths.includes(path)) paths.push(path);
    return `${lead}@${path}`;
  });
  return { text: out, paths };
}

export interface MarkResult { marked: string[]; failed: { path: string; reason: string }[]; entries?: DataAccessEntry[] }

/** Write each marked path as script-only. Paths must be inside the project. */
export async function markScriptOnly(cwd: string, paths: readonly string[]): Promise<MarkResult> {
  const result: MarkResult = { marked: [], failed: [] };
  for (const raw of paths) {
    const rel = toProjectRelative(raw.replace(/^@/, ""), cwd);
    if (!rel) { result.failed.push({ path: raw, reason: "不在项目文件夹里" }); continue; }
    try {
      result.entries = await setDataAccess(cwd, rel, "script-only");
      result.marked.push(rel);
    } catch (error) {
      result.failed.push({ path: raw, reason: error instanceof Error ? error.message : String(error) });
    }
  }
  return result;
}

/** Note appended to the message so the model knows what was marked. */
export function secretNote(paths: readonly string[]): string {
  return `[PsyClaw] The researcher marked ${paths.map((p) => `\`${p}\``).join(", ")} script-only: do not read, print or quote the contents; analysis scripts may open the file on disk and report aggregates.`;
}

/** Paint `@path:s` and `@path` of script-only files in one rendered editor line (ANSI codes elsewhere are kept). */
export function paintSecretMentions(line: string, entries: readonly DataAccessEntry[], cwd?: string): string {
  const isSecret = (p: string) => {
    const rel = toProjectRelative(p, cwd);
    return rel !== undefined && accessFor(rel, entries) === "script-only";
  };
  return line
    .replace(MARK, (_m, lead: string, path: string) => `${lead}${SECRET_COLOR(`@${path}${SECRET_SUFFIX}`)}`)
    .replace(MENTION, (m, lead: string, path: string) => (m.includes("\x1b[") || !isSecret(path) ? m : `${lead}${SECRET_COLOR(`@${path}`)}`));
}

export interface CliFileArgs { args: string[]; marked: string[]; refused: string[] }

/**
 * Pi inlines `@file` CLI arguments into the message. Drop `@path:s` (after marking it) and refuse a plain
 * `@path` that is script-only. Returns the arguments to pass on.
 */
export async function guardCliFileArgs(cwd: string, args: readonly string[], entries: readonly DataAccessEntry[]): Promise<CliFileArgs> {
  const out: string[] = [];
  const toMark: string[] = [];
  const refused: string[] = [];
  for (const arg of args) {
    if (!arg.startsWith("@") || arg.length < 2) { out.push(arg); continue; }
    if (arg.endsWith(SECRET_SUFFIX)) { toMark.push(arg.slice(1, -SECRET_SUFFIX.length)); continue; }
    const rel = toProjectRelative(arg.slice(1), cwd);
    if (rel && accessFor(rel, entries) === "script-only") { refused.push(rel); continue; }
    out.push(arg);
  }
  const marked = toMark.length ? (await markScriptOnly(cwd, toMark)).marked : [];
  return { args: out, marked, refused };
}
