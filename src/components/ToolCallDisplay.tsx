import React, { useState } from "react";
import { ChevronDown, ChevronRight, Settings2Icon, Check, X } from "lucide-react";
import type { ToolCall, FunctionCall, ToolApprovalCallbacks } from "@/types/message";

interface ToolCallDisplayProps {
  toolCalls?: ToolCall[];
  functionCalls?: FunctionCall[];
  approvalCallbacks?: ToolApprovalCallbacks;
  showApprovalButtons?: boolean;
}

const formatArgs = (args: Record<string, unknown> | string) => {
  const argsToFormat = typeof args === "string" ? JSON.parse(args) : args;
  return (
    <pre className="overflow-x-auto rounded bg-gray-100 p-2 text-sm">
      {JSON.stringify(argsToFormat, null, 2)}
    </pre>
  );
};

const ToolCallItem: React.FC<{
  name: string;
  args: Record<string, unknown>;
}> = ({ name, args }) => {
  const [isExpanded, setIsExpanded] = useState(false);

  return (
    <div className="rounded-r border-l-4 border-gray-200 bg-gray-200/30 p-3">
      <button
        className="-m-1 flex w-full cursor-pointer items-center gap-2 rounded p-1 text-left hover:bg-gray-200/50"
        onClick={() => setIsExpanded(!isExpanded)}
      >
        {isExpanded ? (
          <ChevronDown className="h-4 w-4 flex-shrink-0 text-gray-600" />
        ) : (
          <ChevronRight className="h-4 w-4 flex-shrink-0 text-gray-600" />
        )}
        <Settings2Icon className="h-4 w-4 flex-shrink-0 text-gray-600" />
        <span className="font-medium text-gray-800">{name}</span>
      </button>

      {isExpanded && (
        <div className="mt-2 ml-6">
          <div className="mb-1 text-sm font-medium text-gray-700">Arguments:</div>
          {formatArgs(args)}
        </div>
      )}
    </div>
  );
};

export const ToolCallDisplay: React.FC<ToolCallDisplayProps> = ({
  toolCalls = [],
  functionCalls = [],
  approvalCallbacks,
  showApprovalButtons = false,
}) => {
  const [responded, setResponded] = useState(false);
  const hasToolCalls = toolCalls.length > 0;
  const hasFunctionCalls = functionCalls.length > 0;

  const batchId = toolCalls.find((toolCall) => toolCall.id)?.id;

  if (!hasToolCalls && !hasFunctionCalls) {
    return null;
  }

  return (
    <div className="space-y-2">
      {hasToolCalls && (
        <div className="space-y-2">
          {toolCalls.map((toolCall, index) => (
            <ToolCallItem key={toolCall.id || index} name={toolCall.name} args={toolCall.args} />
          ))}
        </div>
      )}

      {hasFunctionCalls && (
        <div className="space-y-2">
          {functionCalls.map((functionCall, index) => (
            <ToolCallItem key={index} name={functionCall.name} args={functionCall.args} />
          ))}
        </div>
      )}

      {/* One decision covers every call in this step: the agent pauses once for the batch. */}
      {showApprovalButtons && approvalCallbacks && batchId && !responded && (
        <div className="flex items-center justify-end gap-2">
          {toolCalls.length > 1 && (
            <span className="mr-auto text-xs text-gray-600">
              Your decision applies to all {toolCalls.length} tool calls.
            </span>
          )}
          <button
            onClick={() => {
              setResponded(true);
              approvalCallbacks.onDeny(batchId);
            }}
            className="flex items-center gap-1 rounded border border-red-200 px-3 py-1 text-sm font-medium text-red-700 transition-colors hover:bg-red-100"
          >
            <X className="h-3 w-3" />
            {toolCalls.length > 1 ? "Deny all" : "Deny"}
          </button>
          <button
            onClick={() => {
              setResponded(true);
              approvalCallbacks.onApprove(batchId);
            }}
            className="flex items-center gap-1 rounded border border-green-200 px-3 py-1 text-sm font-medium text-green-700 transition-colors hover:bg-green-100"
          >
            <Check className="h-3 w-3" />
            {toolCalls.length > 1 ? "Allow all" : "Allow"}
          </button>
        </div>
      )}
    </div>
  );
};
