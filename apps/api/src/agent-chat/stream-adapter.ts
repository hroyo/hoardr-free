import type { ModelCallStreamPart } from "@ai-sdk/workflow";
import type { AgentChatControlChunk, AgentChatMatchCard, AgentChatStreamEvent } from "./contract.js";
import { userSafeAgentError } from "./contract.js";

export type AgentChatDurableChunk = ModelCallStreamPart | AgentChatControlChunk;

const toolStatusLabels: Record<string, string> = {
  search_free_stuff: "Searching verified free-stuff inventory",
  get_scan_stats: "Reading the scan receipt",
  declare_want: "Declaring your want",
  list_wants: "Reviewing your wants",
  update_want: "Updating your want",
  withdraw_want: "Withdrawing your want",
  check_matches: "Checking what changed",
  browse_local_inventory: "Browsing local inventory",
  get_taste_profile: "Reading taste profile",
  update_taste_profile: "Updating taste profile",
  record_match_feedback: "Recording feedback"
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isControlChunk(chunk: unknown): chunk is AgentChatControlChunk {
  return isRecord(chunk) && chunk.type === "data-agent-chat-event" && isRecord(chunk.data) && typeof chunk.data.kind === "string";
}

function matchCard(value: unknown): AgentChatMatchCard | undefined {
  if (!isRecord(value) || !isRecord(value.match) || !isRecord(value.want) || !isRecord(value.listing)) return undefined;
  return value as unknown as AgentChatMatchCard;
}

/**
 * Narrow adapter from WorkflowAgent's durable model-call stream into the
 * mobile shell's deliberately small SSE contract. It is stateful because the
 * multi-turn run stream is flat: control chunks mark turn boundaries, and only
 * model chunks inside the requested turn are forwarded.
 */
export class AgentChatSseAdapter {
  private active = false;
  private terminal = false;

  constructor(
    private readonly turnId: string,
    private readonly threadId: string,
    private readonly assistantMessageId: string
  ) { }

  accept(chunk: AgentChatDurableChunk): AgentChatStreamEvent[] {
    if (this.terminal) return [];

    if (isControlChunk(chunk)) {
      const data = chunk.data;
      if ("turnId" in data && data.turnId !== this.turnId) return [];
      switch (data.kind) {
        case "turn-start":
          this.active = true;
          return [];
        case "status":
          return this.active ? [{ type: "status", label: data.label }] : [];
        case "match": {
          const card = matchCard(data.match);
          return this.active && card ? [{ type: "match", match: card }] : [];
        }
        case "turn-complete":
          if (!this.active) return [];
          this.terminal = true;
          return [{
            type: "done",
            threadId: this.threadId,
            assistantMessageId: this.assistantMessageId,
            finishReason: data.finishReason
          }];
        case "turn-error":
          if (!this.active) return [];
          this.terminal = true;
          return [{ type: "error", message: data.message, retryable: data.retryable }];
      }
    }

    if (!this.active) return [];
    const part = chunk as ModelCallStreamPart;
    if (part.type === "text-delta") {
      return [{ type: "text_delta", delta: part.text }];
    }
    if (part.type === "tool-call" && !part.providerExecuted) {
      const label = toolStatusLabels[part.toolName];
      return label ? [{ type: "status", label }] : [];
    }
    return [];
  }

  get isTerminal(): boolean {
    return this.terminal;
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export type AdaptedStreamItem =
  | { kind: "event"; event: AgentChatStreamEvent }
  | { kind: "heartbeat" };

/**
 * Reads a durable run stream and yields only the requested turn. Heartbeats
 * keep SSE intermediaries from treating legitimate tool/model pauses as dead
 * connections; a longer idle ceiling guarantees a terminal user-safe error
 * rather than an indefinitely hanging client.
 */
export async function* adaptAgentChatRunStream(
  stream: ReadableStream<AgentChatDurableChunk>,
  options: {
    turnId: string;
    threadId: string;
    assistantMessageId: string;
    heartbeatMs?: number;
    idleTimeoutMs?: number;
    now?: () => number;
  }
): AsyncGenerator<AdaptedStreamItem> {
  const adapter = new AgentChatSseAdapter(options.turnId, options.threadId, options.assistantMessageId);
  const heartbeatMs = options.heartbeatMs ?? 15_000;
  const idleTimeoutMs = options.idleTimeoutMs ?? 90_000;
  const now = options.now ?? (() => Date.now());
  const reader = stream.getReader();
  let lastActivity = now();
  let finished = false;

  const readNext = () => reader.read().then((result) => ({ type: "read" as const, result }));
  let pendingRead = readNext();

  try {
    while (!finished && !adapter.isTerminal) {
      const outcome = await Promise.race([
        pendingRead,
        delay(heartbeatMs).then(() => ({ type: "heartbeat" as const }))
      ]);

      if (outcome.type === "heartbeat") {
        yield { kind: "heartbeat" };
        if (now() - lastActivity >= idleTimeoutMs) {
          yield {
            kind: "event",
            event: { type: "error", message: "The agent took too long to answer. Your message is saved; try again.", retryable: true }
          };
          finished = true;
        }
        continue;
      }

      pendingRead = readNext();
      lastActivity = now();
      if (outcome.result.done) {
        if (!adapter.isTerminal) {
          yield {
            kind: "event",
            event: { type: "error", message: "The agent stream ended before this answer completed. Your message is saved; try again.", retryable: true }
          };
        }
        finished = true;
        continue;
      }

      for (const event of adapter.accept(outcome.result.value)) {
        yield { kind: "event", event };
      }
    }
  } catch (error) {
    const message = userSafeAgentError(error instanceof Error ? error.message : String(error));
    yield { kind: "event", event: { type: "error", message, retryable: true } };
  } finally {
    try {
      await reader.cancel();
    } catch {
      // Cancellation is best-effort at the response boundary.
    }
    reader.releaseLock();
  }
}
