import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createPanelServer } from "../src/panel/server.js";

/** Boot an in-process panel server on an ephemeral port and run the probe. */
export async function withServer(root: string, fn: (base: string) => Promise<void>): Promise<void> {
  const htmlPath = join(root, "panel.html");
  await writeFile(htmlPath, "<!DOCTYPE html><title>panel</title>", "utf8");
  const server = createPanelServer(root, { panelHtmlPath: htmlPath });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  try {
    await fn(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

/** POST JSON helper for panel endpoints. */
export const postJson = (base: string, path: string, body: unknown) =>
  fetch(`${base}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

/**
 * A stand-in for the large-model side call that judges what a message means (src/router/llm-judge.ts).
 * Spread into a test's ctx. The default answers stand in for a model reading the test's short messages;
 * a test can pass its own answer function.
 */
export function fakeJudge(answer: (question: string, text: string) => string = defaultJudgeAnswer) {
  return {
    model: { id: "fake-judge" },
    modelRegistry: {
      async complete(_model: unknown, context: { messages: Array<{ content: string }> }) {
        const user = String(context.messages[0]?.content ?? "");
        const question = /Question: (.*)/.exec(user)?.[1] ?? "";
        const text = user.slice(user.indexOf("Text:") + 5);
        return { content: [{ type: "text", text: JSON.stringify({ answer: answer(question, text) }) }] };
      },
    },
  };
}

export function defaultJudgeAnswer(question: string, text: string): string {
  if (/approval/.test(question)) return /可以|确认|同意|批准|\bok\b|\byes\b/i.test(text) && !/但|不过|but/i.test(text) ? "approve" : "other";
  if (/ask the assistant to do/.test(question)) return /分析|差异|比较|调节|analy/i.test(text) ? "analysis" : "other";
  if (/kind of writing/.test(question)) return "academic-paper";
  if (/research question/.test(question)) return /差异|比较|是否|whether|differ/i.test(text) ? "yes" : "no";
  return "no";
}
