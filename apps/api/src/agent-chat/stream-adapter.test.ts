import { describe, expect, it } from "vitest";
import type { AgentChatControlChunk, AgentChatMatchCard } from "./contract.js";
import { AgentChatSseAdapter, adaptAgentChatRunStream, type AgentChatDurableChunk } from "./stream-adapter.js";

function control(data: AgentChatControlChunk["data"]): AgentChatControlChunk {
  return { type: "data-agent-chat-event", id: `test-${data.kind}`, data };
}

function streamOf(chunks: AgentChatDurableChunk[]): ReadableStream<AgentChatDurableChunk> {
  return new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk);
      controller.close();
    }
  });
}

const matchCard = {
  match: { id: "match-1", worthExplanation: "Solid value", score: 0.91 },
  want: { id: "want-1", query: "dresser" },
  listing: { id: "listing-1", title: "Oak dresser", lastSeenAt: new Date(0).toISOString() }
} as unknown as AgentChatMatchCard;

describe("AgentChatSseAdapter", () => {
  it("maps only the requested attempt into the mobile SSE contract", () => {
    const adapter = new AgentChatSseAdapter("attempt-2", "thread-1", "assistant-1");
    const events = [
      control({ kind: "turn-start", turnId: "attempt-1", assistantMessageId: "old" }),
      { type: "text-delta", id: "old-text", text: "old" } as AgentChatDurableChunk,
      control({ kind: "turn-complete", turnId: "attempt-1", finishReason: "stop", usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2, costMicros: 1, model: "test" } }),
      control({ kind: "turn-start", turnId: "attempt-2", assistantMessageId: "assistant-1" }),
      control({ kind: "status", turnId: "attempt-2", label: "Checking what changed" }),
      { type: "tool-call", toolCallId: "tool-1", toolName: "check_matches", input: {} } as AgentChatDurableChunk,
      { type: "text-delta", id: "text-1", text: "Three " } as AgentChatDurableChunk,
      { type: "text-delta", id: "text-1", text: "keepers." } as AgentChatDurableChunk,
      control({ kind: "match", turnId: "attempt-2", match: matchCard }),
      control({ kind: "turn-complete", turnId: "attempt-2", finishReason: "tool_limit", usage: { inputTokens: 10, outputTokens: 3, totalTokens: 13, costMicros: 2, model: "test" } })
    ].flatMap((chunk) => adapter.accept(chunk as AgentChatDurableChunk));

    expect(events).toEqual([
      { type: "status", label: "Checking what changed" },
      { type: "status", label: "Checking what changed" },
      { type: "text_delta", delta: "Three " },
      { type: "text_delta", delta: "keepers." },
      { type: "match", match: matchCard },
      { type: "done", threadId: "thread-1", assistantMessageId: "assistant-1", finishReason: "tool_limit" }
    ]);
    expect(adapter.isTerminal).toBe(true);
  });

  it("turns a turn-error control chunk into the terminal error frame", () => {
    const adapter = new AgentChatSseAdapter("attempt-1", "thread-1", "assistant-1");
    expect(adapter.accept(control({ kind: "turn-start", turnId: "attempt-1", assistantMessageId: "assistant-1" }))).toEqual([]);
    expect(adapter.accept(control({ kind: "turn-error", turnId: "attempt-1", message: "temporary", retryable: true }))).toEqual([
      { type: "error", message: "temporary", retryable: true }
    ]);
  });


  it("preserves the pending durable read across heartbeat frames", async () => {
    const stream = new ReadableStream({
      start(controller) {
        setTimeout(() => {
          controller.enqueue(control({ kind: "turn-start", turnId: "attempt-1", assistantMessageId: "assistant-1" }));
          controller.enqueue({ type: "text-delta", id: "text-1", text: "survived heartbeat" });
          controller.enqueue(control({ kind: "turn-complete", turnId: "attempt-1", finishReason: "stop", usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2, costMicros: 1, model: "test" } }));
          controller.close();
        }, 15);
      }
    });
    const items = [];
    for await (const item of adaptAgentChatRunStream(stream, {
      turnId: "attempt-1",
      threadId: "thread-1",
      assistantMessageId: "assistant-1",
      heartbeatMs: 2,
      idleTimeoutMs: 100
    })) {
      items.push(item);
    }
    expect(items.some((item) => item.kind === "heartbeat")).toBe(true);
    expect(items).toContainEqual({ kind: "event", event: { type: "text_delta", delta: "survived heartbeat" } });
    expect(items.at(-1)).toEqual({ kind: "event", event: { type: "done", threadId: "thread-1", assistantMessageId: "assistant-1", finishReason: "stop" } });
  });

  it("emits a terminal error if the durable stream closes before the turn completes", async () => {
    const items = [];
    for await (const item of adaptAgentChatRunStream(streamOf([]), {
      turnId: "attempt-1",
      threadId: "thread-1",
      assistantMessageId: "assistant-1"
    })) {
      items.push(item);
    }
    expect(items).toEqual([{
      kind: "event",
      event: {
        type: "error",
        message: "The agent stream ended before this answer completed. Your message is saved; try again.",
        retryable: true
      }
    }]);
  });
});
