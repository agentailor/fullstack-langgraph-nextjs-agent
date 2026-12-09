import { NextRequest } from "next/server";
import { streamResponse } from "@/services/agentService";
import type { MessageResponse, FileAttachment } from "@/types/message";
import { createSseSink, type SseSink } from "./sse-sink";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * SSE endpoint that streams incremental AI response chunks produced by the LangGraph React agent.
 * Query params:
 *  - content: user message text
 *  - threadId: (currently unused for history; placeholder for future multi-turn support)
 */
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const userContent = searchParams.get("content") || "";
  const threadId = searchParams.get("threadId") || "unknown";
  const model = searchParams.get("model") || undefined;
  const provider = searchParams.get("provider") || undefined;
  const allowTool = searchParams.get("allowTool") as "allow" | "deny" | null;
  const toolsParam = searchParams.get("tools") || "";
  const approveAllTools = searchParams.get("approveAllTools") === "true";
  const attachmentsParam = searchParams.get("attachments") || "";

  const tools = toolsParam
    ? toolsParam
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean)
    : undefined;

  // Parse attachments from JSON
  let attachments: FileAttachment[] | undefined;
  if (attachmentsParam) {
    try {
      attachments = JSON.parse(attachmentsParam);
    } catch (error) {
      console.error("Failed to parse attachments:", error);
    }
  }

  // Thread existence handled in service.

  let sink: SseSink | null = null;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      // Writes after the client disconnects are dropped instead of throwing, so the run keeps
      // going to the end (and is saved) even when the tab is closed.
      const out = createSseSink(controller);
      sink = out;

      // Initial comment to establish stream
      out.comment("connected");

      // Run the agent streaming in the background
      (async () => {
        try {
          const iterable = await streamResponse({
            threadId,
            userText: userContent,
            opts: {
              model,
              provider,
              tools,
              allowTool: allowTool || undefined,
              approveAllTools,
              attachments,
            },
          });
          for await (const chunk of iterable) {
            // Only forward AI/tool chunks; ignore human/system
            if (chunk.type === "ai" || chunk.type === "tool") {
              out.send(chunk);
            }
          }

          // Signal completion
          out.event("done", {});
        } catch (err: unknown) {
          console.error("Agent stream error:", err);
          out.event("error", { message: (err as Error)?.message || "Stream error", threadId });
        } finally {
          out.close();
        }
      })();
    },
    cancel() {
      // The client went away. The run keeps draining to the end; its writes are dropped.
      sink?.disconnect();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
