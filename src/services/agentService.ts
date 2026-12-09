import { ensureAgent } from "@/lib/agent";
import { ensureThread } from "@/lib/thread";
import type { MessageOptions, MessageResponse, ToolCall } from "@/types/message";
import prisma from "@/lib/database/prisma";
import { getHistory } from "@/lib/agent/memory";
import { BaseMessage, HumanMessage } from "@langchain/core/messages";
import { Command } from "@langchain/langgraph";
import { processAttachmentsForAI } from "@/lib/storage/content";
import { CallbackHandler } from "@langfuse/langchain";

// Only instantiate when tracing is explicitly enabled to avoid silent errors
// when Langfuse credentials are absent.
const langfuseHandler = process.env.LANGFUSE_ENABLED === "true" ? new CallbackHandler() : null;

/**
 * Returns an async iterable producing incremental AI text chunks for a user text input.
 * Thread is ensured before streaming. The consumer (route) can package into SSE or any protocol.
 */
export async function streamResponse(params: {
  threadId: string;
  userText: string;
  opts?: MessageOptions;
}) {
  const { threadId, userText, opts } = params;
  await ensureThread(threadId, userText);

  // If allowTool is present, use Command with resume action instead of regular inputs
  if (opts?.allowTool) {
    // One decision covers every call in the paused step (see approveToolCall in builder.ts).
    const inputs = new Command({
      resume: { action: opts.allowTool === "allow" ? "continue" : "deny" },
    });

    const { agent, close } = await ensureAgent({
      model: opts?.model,
      provider: opts?.provider,
      tools: opts?.tools,
      approveAllTools: opts?.approveAllTools,
    });
    return streamAgent(agent, inputs, threadId, close);
  }

  // Build multimodal message with attachments
  let messageContent: string | Array<{ type: string; text?: string; image_url?: { url: string } }>;

  if (opts?.attachments && opts.attachments.length > 0) {
    // Process attachments and build content array
    const attachmentContents = await processAttachmentsForAI(opts.attachments);

    // Combine user text with attachment contents
    messageContent = [{ type: "text", text: userText }, ...attachmentContents];
  } else {
    // Simple text message
    messageContent = userText;
  }

  const inputs = {
    messages: [new HumanMessage({ content: messageContent })],
  };

  const { agent, close } = await ensureAgent({
    model: opts?.model,
    provider: opts?.provider,
    tools: opts?.tools,
    approveAllTools: opts?.approveAllTools,
  });
  return streamAgent(agent, inputs, threadId, close);
}

/** Starts the run; closes the MCP connections if it fails to start. */
async function streamAgent(
  agent: Awaited<ReturnType<typeof ensureAgent>>["agent"],
  inputs: unknown,
  threadId: string,
  close: () => Promise<void>,
) {
  try {
    // Type assertion needed for Command union with state update in v1
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const iterable = await agent.stream(inputs as any, {
      streamMode: ["updates"],
      configurable: { thread_id: threadId },
      ...(langfuseHandler ? { callbacks: [langfuseHandler] } : {}),
    });
    return generator(iterable, close);
  } catch (error) {
    await close();
    throw error;
  }
}

// Helper generator function to process stream chunks. `close` releases the run's MCP
// connections once the stream ends, however it ends.
async function* generator(
  iterable: AsyncIterable<unknown>,
  close: () => Promise<void>,
): AsyncGenerator<MessageResponse, void, unknown> {
  try {
    yield* processChunks(iterable);
  } finally {
    await close();
  }
}

async function* processChunks(
  iterable: AsyncIterable<unknown>,
): AsyncGenerator<MessageResponse, void, unknown> {
  for await (const chunk of iterable) {
    if (!chunk) continue;

    // Handle tuple format: [type, data]
    if (Array.isArray(chunk) && chunk.length === 2) {
      const [chunkType, chunkData] = chunk;

      if (
        chunkType === "updates" &&
        chunkData &&
        typeof chunkData === "object" &&
        !Array.isArray(chunkData)
      ) {
        // Handle updates: ['updates', { agent: { messages: [Array] } }]
        if (
          "agent" in chunkData &&
          chunkData.agent &&
          typeof chunkData.agent === "object" &&
          !Array.isArray(chunkData.agent) &&
          "messages" in chunkData.agent
        ) {
          const messages = Array.isArray(chunkData.agent.messages)
            ? chunkData.agent.messages
            : [chunkData.agent.messages];
          for (const message of messages) {
            if (!message) continue;

            const isAIMessage =
              message?.constructor?.name === "AIMessageChunk" ||
              message?.constructor?.name === "AIMessage";

            if (!isAIMessage) continue;

            const messageWithTools = message as Record<string, unknown>;
            const processedMessage = processAIMessage(messageWithTools);
            if (processedMessage) {
              yield processedMessage;
            }
          }
        }
      }
    }
  }
}

// Helper function to process any AI message and return the appropriate MessageResponse
function processAIMessage(message: Record<string, unknown>): MessageResponse | null {
  // Check if this is a tool call (content is array with functionCall)
  const hasToolCall =
    Array.isArray(message.content) &&
    message.content.some(
      (item: unknown) => item && typeof item === "object" && "functionCall" in item,
    );

  if (hasToolCall) {
    // Return full AIMessageData for tool calls to preserve all information
    return {
      type: "ai",
      data: {
        id: (message.id as string) || Date.now().toString(),
        content: typeof message.content === "string" ? message.content : "",
        tool_calls: (message.tool_calls as ToolCall[]) || undefined,
        additional_kwargs: (message.additional_kwargs as Record<string, unknown>) || undefined,
        response_metadata: (message.response_metadata as Record<string, unknown>) || undefined,
      },
    };
  } else {
    // Handle regular text content - extract text from various content types
    let text = "";
    if (typeof message.content === "string") {
      text = message.content;
    } else if (Array.isArray(message.content)) {
      text = message.content
        .map((c: string | { text?: string }) => (typeof c === "string" ? c : c?.text || ""))
        .join("");
    } else {
      text = String(message.content ?? "");
    }

    // Only return message if we have actual text content
    if (text.trim()) {
      return {
        type: "ai",
        data: { id: (message.id as string) || Date.now().toString(), content: text },
      };
    }
  }
  return null;
}

/** Fetch prior messages for a thread from the LangGraph checkpoint/memory system. */
export async function fetchThreadHistory(threadId: string): Promise<MessageResponse[]> {
  const thread = await prisma.thread.findUnique({ where: { id: threadId } });
  if (!thread) return [];
  try {
    const history = await getHistory(threadId);
    return history.map((msg: BaseMessage) => msg.toDict() as MessageResponse);
  } catch (e) {
    console.error("fetchThreadHistory error", e);
    return [];
  }
}
