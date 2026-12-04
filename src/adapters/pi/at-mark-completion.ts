/**
 * `@path:` in the input offers the two PsyClaw marks in Pi's ↑↓ list (user, 12-04): `:s` (script-only; the model
 * never sees the file's contents) for a file, `:c` (compile the papers in it) for a folder. Shown only while the
 * token ends in a bare ":", so Enter on an already typed `@path:s` still sends the message.
 */
import { stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

const TOKEN = /(?:^|[\s(（,，;；])(@([^\s@":]+):)$/u;

export interface AtMarkItem { value: string; label: string; description: string }

export async function atMarkSuggestions(
  textBeforeCursor: string,
  cwd: string,
  kindOf: (path: string) => Promise<"file" | "dir" | undefined> = defaultKindOf,
): Promise<{ items: AtMarkItem[]; prefix: string } | undefined> {
  const m = TOKEN.exec(textBeforeCursor);
  if (!m) return undefined;
  const prefix = m[1]!;
  const path = m[2]!;
  const full = path === "~" ? homedir() : path.startsWith("~/") ? join(homedir(), path.slice(2)) : resolve(cwd, path);
  const kind = await kindOf(full);
  if (!kind) return undefined;
  const items = kind === "dir"
    ? [{ value: `${prefix}c`, label: ":c", description: "编译这个文件夹里的论文，生成文献图谱" }]
    : [{ value: `${prefix}s`, label: ":s", description: "只让分析脚本读，模型看不到内容" }];
  return { items, prefix };
}

async function defaultKindOf(path: string): Promise<"file" | "dir" | undefined> {
  try {
    const s = await stat(path);
    return s.isDirectory() ? "dir" : s.isFile() ? "file" : undefined;
  } catch {
    return undefined;
  }
}
