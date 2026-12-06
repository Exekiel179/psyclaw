import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { closeResearchWorkbench, openResearchWorkbench } from "./workbench.js";
import {
  extractAssistantDelta,
  extractAssistantText,
  messageIdOf,
  panelHub,
  type ChatHistoryEntry,
} from "./hub.js";

function extractUserText(message: unknown): string {
  if (!message || typeof message !== "object") return "";
  const row = message as { role?: unknown; content?: unknown };
  if (row.role !== "user") return "";
  if (typeof row.content === "string") return row.content;
  if (!Array.isArray(row.content)) return "";
  return row.content
    .map((part) => {
      if (typeof part === "string") return part;
      if (part && typeof part === "object" && (part as { type?: unknown }).type === "text" && typeof (part as { text?: unknown }).text === "string") {
        return (part as { text: string }).text;
      }
      return "";
    })
    .join("");
}

function hydrateHistoryFromSession(ctx: unknown): void {
  const sm = (ctx as { sessionManager?: { getBranch?: () => Array<{ type?: string; message?: unknown }> } } | undefined)?.sessionManager;
  const branch = typeof sm?.getBranch === "function" ? sm.getBranch() : [];
  if (!branch.length) return;
  const entries: ChatHistoryEntry[] = [];
  for (const item of branch) {
    const msg = item?.message as { role?: string } | undefined;
    if (!msg) continue;
    if (msg.role === "user") {
      const text = extractUserText(msg).trim();
      if (text) entries.push({ role: "user", text });
    } else if (msg.role === "assistant") {
      const text = extractAssistantText(msg).trim();
      if (text) entries.push({ role: "assistant", text });
    }
  }
  if (entries.length) panelHub.seedHistory(entries);
}

/**
 * Optional Pi extension for the local web projection. Binding is always loopback.
 */
export default function psyclawPanelExtension(pi: ExtensionAPI): void {
  let streamSeq = 0;
  const startedStreams = new Set<string>();

  pi.registerCommand("panel", {
    description: "打开科研工作台（浏览器）",
    handler: async (args, ctx) => {
      const trailing = args.trim().toLowerCase();
      const help = trailing === "help" || trailing === "view=help";
      hydrateHistoryFromSession(ctx);
      try {
        const { url, opened } = await openResearchWorkbench({
          cwd: ctx.cwd,
          isProjectTrusted: () => ctx.isProjectTrusted(),
          isIdle: () => ctx.isIdle(),
          sendUserMessage: (message, options) => pi.sendUserMessage(message, options ?? {}),
          sendHiddenInstallTask: (task) => {
            if (typeof pi.sendMessage === "function") {
              pi.sendMessage(
                { customType: "psyclaw-install-task", content: task, display: false },
                ctx.isIdle() ? { triggerTurn: true } : { deliverAs: "followUp" },
              );
              return;
            }
            pi.sendUserMessage(task, ctx.isIdle() ? {} : { deliverAs: "followUp" });
          },
        }, help ? { view: "help" } : {});
        ctx.ui.notify(
          opened ? `科研工作台已打开：${url}` : `工作台已启动，请手动访问：${url}`,
          opened ? "info" : "warning",
        );
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        ctx.ui.notify(`科研工作台启动失败：${detail}`, "error");
      }
    },
  });

  if (typeof pi.on === "function") {
    pi.on("session_start", (_event, ctx) => {
      hydrateHistoryFromSession(ctx);
    });

    pi.on("message_start", (event) => {
      const message = event.message as { role?: string };
      if (message?.role === "user") {
        const text = extractUserText(event.message).trim();
        if (text) {
          panelHub.recordChat("user", text);
          panelHub.broadcast({ type: "user_echo", text });
        }
        return;
      }
      if (message?.role !== "assistant") return;
      // Do not broadcast assistant_start yet: tool-call-only assistant turns have no text and would create empty bubbles.
      messageIdOf(event.message, `msg_${++streamSeq}`);
    });

    pi.on("message_update", (event) => {
      const message = event.message as { role?: string };
      if (message?.role !== "assistant") return;
      const messageId = messageIdOf(event.message, `msg_${streamSeq || ++streamSeq}`);
      const text = extractAssistantText(event.message);
      const delta = extractAssistantDelta(event.assistantMessageEvent);
      if (!delta.trim() && !text.trim()) return;
      if (!startedStreams.has(messageId)) {
        startedStreams.add(messageId);
        panelHub.broadcast({ type: "assistant_start", messageId });
      }
      panelHub.broadcast({
        type: "assistant_delta",
        messageId,
        delta: delta || "",
        text,
      });
    });

    pi.on("message_end", (event) => {
      const message = event.message as { role?: string };
      if (message?.role !== "assistant") return;
      const messageId = messageIdOf(event.message, `msg_${streamSeq || ++streamSeq}`);
      const text = extractAssistantText(event.message);
      const wasStarted = startedStreams.delete(messageId);
      if (!text.trim()) {
        if (wasStarted) panelHub.broadcast({ type: "assistant_end", messageId, text: "" });
        return;
      }
      panelHub.recordChat("assistant", text, messageId);
      panelHub.broadcast({ type: "assistant_end", messageId, text });
    });

    pi.on("agent_settled", () => {
      startedStreams.clear();
      panelHub.broadcast({ type: "agent_settled" });
    });

    pi.on("session_shutdown", async (event) => {
      // /reload tears down and rebuilds the extension runner; keep the loopback
      // workbench (and its SSE clients) alive so reload does not hang on close.
      if (event.reason === "reload") return;
      await closeResearchWorkbench();
    });
  }
}
