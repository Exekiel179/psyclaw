/**
 * Wires file checkpoints (./checkpoints.ts) into the session (12-01): snapshot at the start and end of
 * every run, and on /fork or /tree offer to put the files back to where the conversation goes.
 * Interactive sessions in a PsyClaw workspace only (`.psyclaw/project.json`).
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import {
  checkpointForPosition, CheckpointSkipped, describeRestore, isEmptyPreview, listFiles, previewRestore,
  recordCheckpoint, restore, ROOT_KEY, snapshot, type CheckpointRecord,
} from "./checkpoints.js";

interface SessionLike {
  getLeafId(): string | null;
  getEntry(id: string): { id: string; parentId: string | null; type?: string; message?: { role?: string } } | undefined;
}
interface UiLike {
  select(title: string, options: string[], opts?: { timeout?: number }): Promise<string | undefined>;
  notify(message: string, type?: "info" | "warning" | "error"): void;
}
interface CtxLike { cwd?: string; hasUI?: boolean; ui: UiLike; sessionManager?: SessionLike }
type On = (event: string, handler: (event: any, ctx: any) => unknown) => unknown;

export const RESTORE_YES = "文件也恢复到那一步（推荐）";
export const RESTORE_NO = "只回退对话，文件保持现在的样子";

function enabled(ctx: CtxLike | undefined): ctx is CtxLike & { cwd: string; sessionManager: SessionLike } {
  return !!ctx?.hasUI && typeof ctx.cwd === "string" && !!ctx.sessionManager && existsSync(join(ctx.cwd, ".psyclaw", "project.json"));
}

/** Where the conversation stands before a run: the entry the researcher's message hangs off. */
export function runStartKey(session: SessionLike): string {
  const leafId = session.getLeafId();
  if (!leafId) return ROOT_KEY;
  const leaf = session.getEntry(leafId);
  if (leaf?.type === "message" && leaf.message?.role === "user") return leaf.parentId ?? ROOT_KEY;
  return leafId;
}

export function registerFileRewind(on: On): void {
  let skippedNoted = false;
  const take = async (ctx: CtxLike & { cwd: string }, key: string, reason: CheckpointRecord["reason"]): Promise<string | undefined> => {
    try {
      const commit = await snapshot(ctx.cwd, `${reason} ${key}`);
      recordCheckpoint(ctx.cwd, key, commit, reason);
      return commit;
    } catch (error) {
      if (error instanceof CheckpointSkipped && !skippedNoted) {
        skippedNoted = true;
        ctx.ui.notify(`这个文件夹改动的文件太多（${error.message}），本会话不保存文件快照，回退对话时文件不能一起回退。`, "warning");
      }
      return undefined;
    }
  };

  on("agent_start", async (_event, ctx: CtxLike) => {
    if (!enabled(ctx)) return;
    await take(ctx, runStartKey(ctx.sessionManager), "before-run");
  });
  on("agent_end", async (_event, ctx: CtxLike) => {
    if (!enabled(ctx)) return;
    await take(ctx, ctx.sessionManager.getLeafId() ?? ROOT_KEY, "after-run");
  });

  /** Ask, then restore the files for conversation position `target`; `leaving` is the position left. */
  const offer = async (ctx: CtxLike & { cwd: string; sessionManager: SessionLike }, target: string | null, leaving: string | null): Promise<void> => {
    const parentOf = (id: string) => ctx.sessionManager.getEntry(id)?.parentId ?? null;
    const record = checkpointForPosition(ctx.cwd, target, parentOf);
    if (!record) return;
    // The files as they are now, kept under the position being left so going back there restores them.
    const current = await take(ctx, leaving ?? ROOT_KEY, "before-restore");
    if (!current) return;
    const preview = await previewRestore(ctx.cwd, record.commit, current).catch(() => undefined);
    if (!preview || isEmptyPreview(preview)) return;
    const choice = await ctx.ui.select(
      `那一步之后文件有改动：${listFiles(preview)}。文件也恢复到那一步吗？（${describeRestore(preview)}；现在的文件已存了快照，回到这里还能找回）`,
      [RESTORE_YES, RESTORE_NO],
    );
    if (choice !== RESTORE_YES) return;
    try {
      const done = await restore(ctx.cwd, record.commit, current);
      ctx.ui.notify(`文件已恢复到那一步：${describeRestore(done)}。`, "info");
    } catch (error) {
      ctx.ui.notify(`文件没能恢复：${(error as Error).message}`, "error");
    }
  };

  on("session_before_fork", async (event: { entryId: string; position: "before" | "at" }, ctx: CtxLike) => {
    if (!enabled(ctx)) return;
    const entry = ctx.sessionManager.getEntry(event.entryId);
    if (!entry) return;
    const target = event.position === "at" ? entry.id : entry.parentId;
    await offer(ctx, target, ctx.sessionManager.getLeafId());
  });
  on("session_tree", async (event: { newLeafId: string | null; oldLeafId: string | null }, ctx: CtxLike) => {
    if (!enabled(ctx) || event.newLeafId === event.oldLeafId) return;
    await offer(ctx, event.newLeafId, event.oldLeafId);
  });
}
