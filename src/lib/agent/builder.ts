import {
  StateGraph,
  MessagesAnnotation,
  END,
  START,
  BaseCheckpointSaver,
  interrupt,
  Command,
} from "@langchain/langgraph";
import { ToolNode } from "@langchain/langgraph/prebuilt";
import { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { SystemMessage, ToolMessage, ContentBlock } from "@langchain/core/messages";
import { ToolCall } from "@langchain/core/messages/tool";
import { DynamicTool } from "@langchain/core/tools";

export class AgentBuilder {
  private toolNode: ToolNode;
  private readonly model: BaseChatModel;
  private tools: DynamicTool[];
  private systemPrompt: string = "";
  private approveAllTools: boolean = false;
  private checkpointer?: BaseCheckpointSaver;

  constructor({
    tools,
    llm,
    prompt,
    checkpointer,
    approveAllTools,
  }: {
    tools: DynamicTool[];
    llm: BaseChatModel;
    prompt: string;
    checkpointer?: BaseCheckpointSaver;
    approveAllTools?: boolean;
  }) {
    if (!llm) {
      throw new Error("Language model (llm) is required");
    }
    this.tools = tools || [];
    this.toolNode = new ToolNode(tools || []);
    this.systemPrompt = prompt;
    this.model = llm;
    this.checkpointer = checkpointer;
    this.approveAllTools = approveAllTools || false;
  }

  private shouldApproveTool(state: typeof MessagesAnnotation.State) {
    const { messages } = state;
    const lastMessage = messages[messages.length - 1];
    if (
      "tool_calls" in lastMessage &&
      Array.isArray(lastMessage.tool_calls) &&
      lastMessage.tool_calls?.length
    ) {
      return "tool_approval";
    }
    return END;
  }

  /**
   * Pauses for the user's decision on EVERY tool call the model made in this step.
   * The model can request several calls at once and the ToolNode runs all of them,
   * so the interrupt lists the whole batch and one decision covers it. (Approving
   * only the last call let the earlier ones run unreviewed.)
   *
   * Resume values:
   * - `continue`: run every call in the batch
   * - `deny`: run none; each call gets a ToolMessage saying the user denied it
   * - `feedback`: like deny, with `data` as the message the model reads
   * - `update`: replace the arguments (only when the batch has a single call)
   */
  private async approveToolCall(state: typeof MessagesAnnotation.State) {
    if (this.approveAllTools) {
      return new Command({ goto: "tools" });
    }
    const { messages } = state;
    const lastMessage = messages[messages.length - 1];
    if (
      !("tool_calls" in lastMessage) ||
      !Array.isArray(lastMessage.tool_calls) ||
      !lastMessage.tool_calls.length
    ) {
      return new Command({ goto: "agent" });
    }
    const toolCalls = lastMessage.tool_calls as ToolCall[];

    const humanReview = interrupt<
      {
        question: string;
        toolCalls: ToolCall[];
      },
      {
        action: string;
        data?: string | ContentBlock[] | Record<string, unknown>;
      }
    >({
      question: toolCalls.length > 1 ? "Run these tool calls?" : "Run this tool call?",
      toolCalls,
    });
    const reviewAction = humanReview.action;
    const reviewData = humanReview.data;

    if (reviewAction === "continue") {
      return new Command({ goto: "tools" });
    }

    if (reviewAction === "update" && toolCalls.length === 1 && reviewData) {
      const toolCall = toolCalls[0];
      const updatedMessage = {
        role: "ai",
        content: lastMessage.content,
        tool_calls: [{ id: toolCall.id, name: toolCall.name, args: reviewData }],
        id: lastMessage.id,
      };
      return new Command({
        goto: "tools",
        update: { messages: [updatedMessage] },
      });
    }

    if (reviewAction === "deny" || reviewAction === "feedback") {
      const content =
        reviewAction === "feedback" && reviewData
          ? (reviewData as string | ContentBlock[])
          : "The user denied this tool call. It was not run.";
      // Every call needs a result, or the next model call fails on a dangling tool call.
      const toolMessages = toolCalls.map(
        (toolCall) =>
          new ToolMessage({
            name: toolCall.name,
            content,
            tool_call_id: toolCall.id ?? "",
            status: "error",
          }),
      );
      return new Command({
        goto: "agent",
        update: { messages: toolMessages },
      });
    }

    throw new Error(`Invalid review action: ${reviewAction}`);
  }

  private async callModel(state: typeof MessagesAnnotation.State) {
    if (!this.model || !this.model.bindTools) {
      throw new Error("Invalid or missing language model (llm)");
    }
    const messages = [
      // Add always system prompt so it is not duplicated in the messages
      new SystemMessage(this.systemPrompt),
      ...state.messages,
    ];
    const modelInvoker = this.model.bindTools(this.tools);
    const response = await modelInvoker.invoke(messages);
    return { messages: response };
  }

  build() {
    const stateGraph = new StateGraph(MessagesAnnotation);
    stateGraph
      .addNode("agent", this.callModel.bind(this))
      .addNode("tools", this.toolNode)
      .addNode("tool_approval", this.approveToolCall.bind(this), {
        ends: ["tools", "agent"],
      })
      .addEdge(START, "agent")
      .addConditionalEdges("agent", this.shouldApproveTool.bind(this), ["tool_approval", END])
      .addEdge("tools", "agent");

    const compiledGraph = stateGraph.compile({ checkpointer: this.checkpointer });
    return compiledGraph;
  }
}
