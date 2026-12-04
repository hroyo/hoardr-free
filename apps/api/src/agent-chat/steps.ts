import { getWritable } from "workflow";
import { estimateCostMicros } from "@hoardr/core";
import type { AgentChatControlChunk, AgentChatControlPayload } from "./contract.js";
import { resolveAgentChatStore } from "./store.js";

async function writeControlChunk(data: AgentChatControlPayload): Promise<void> {
  if (data.kind === "turn-complete") {
    console.log(JSON.stringify({ type: "agent_chat_turn_usage", turnId: data.turnId, finishReason: data.finishReason, usage: data.usage }));
  }
  const writer = getWritable<AgentChatControlChunk>().getWriter();
  try {
    await writer.write({
      type: "data-agent-chat-event",
      id: `control-${"turnId" in data ? data.turnId : "run"}-${data.kind}-${Date.now()}-${Math.random().toString(36).slice(2)}`,
      data
    });
  } finally {
    writer.releaseLock();
  }
}

/** Writes one control chunk to the durable run stream. Stream I/O is legal only in steps. */
export async function writeAgentChatControl(data: AgentChatControlPayload): Promise<void> {
  "use step";

  await writeControlChunk(data);
}

export async function writeAgentChatTurnComplete(input: {
  turnId: string;
  finishReason: "stop" | "tool_limit" | "cancelled";
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  model: string;
}): Promise<void> {
  "use step";

  await writeControlChunk({
    kind: "turn-complete",
    turnId: input.turnId,
    finishReason: input.finishReason,
    usage: {
      inputTokens: input.inputTokens,
      outputTokens: input.outputTokens,
      totalTokens: input.totalTokens,
      costMicros: estimateCostMicros(input.model, input.inputTokens, input.outputTokens),
      model: input.model
    }
  });
}

export async function closeAgentChatWorkflowStream(): Promise<void> {
  "use step";

  await getWritable<AgentChatControlChunk>().close();
}

export async function persistAgentChatAssistantMessage(input: {
  messageId: string;
  threadId: string;
  content: string;
}): Promise<void> {
  "use step";

  const store = resolveAgentChatStore();
  await store.insertMessage({
    id: input.messageId,
    threadId: input.threadId,
    role: "assistant",
    content: input.content
  });
  await store.touchThread(input.threadId);
}

export async function markAgentChatThreadActive(threadId: string): Promise<void> {
  "use step";

  await resolveAgentChatStore().touchThread(threadId);
}
