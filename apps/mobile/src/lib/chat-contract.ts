import type { Listing, Match, Want } from "@hoardr/contracts";
import type { ListingPhotoView } from "./api";

/**
 * Assumed WS3b streaming contract for the first-party agent chat shell.
 *
 * The endpoint is intentionally documented next to the client because it may not
 * be live when this shell lands. Reconcile this file with apps/api/src/agent-chat
 * before enabling the route in production navigation.
 *
 * POST {API_BASE_URL}/v1/agent/chat/stream
 * Headers:
 * - accept: text/event-stream
 * - content-type: application/json
 * - cookie (native) or x-hoardr-session-token (web interim), supplied by the canonical auth-credentials seam
 * - idempotency-key: <clientMessageId>
 *
 * Request JSON: AgentChatStreamRequest. `clientMessageId` is stable across a
 * retry of the same composer submission; the server owns all persisted ids.
 *
 * Response: Server-Sent Events using LF line endings, one JSON object per
 * `data:` line, and one of these event names per block. Comment-only heartbeat
 * blocks are transport noise and carry no agent meaning:
 * - `thread`      -> { threadId, userMessageId, assistantMessageId } (first, once)
 * - `status`      -> { label } zero or more times while tools run
 * - `text_delta`  -> { delta } ordered assistant text fragments
 * - `match`       -> { match: AgentChatMatchCard } zero or more keeper cards
 * - `done`        -> { threadId, assistantMessageId, finishReason } terminal success
 * - `error`       -> { message, retryable } terminal failure
 *
 * Unknown or malformed frames are rejected by the client rather than swallowed:
 * this stream crosses the API trust boundary and partial agent output must never
 * silently masquerade as a complete answer.
 */
export const agentChatStreamPath = "/v1/agent/chat/stream" as const;

export type AgentChatStreamRequest = {
  threadId?: string;
  clientMessageId: string;
  message: string;
  context: {
    surface: "mobile_chat" | "mobile_project_intake";
  };
};

export type AgentChatMatchCard = {
  match: Match;
  want: Want;
  listing: Listing;
  photos?: ListingPhotoView[];
  freshnessLabel?: string;
};

export type AgentChatStreamEvent =
  | { type: "thread"; threadId: string; userMessageId: string; assistantMessageId: string }
  | { type: "status"; label: string }
  | { type: "text_delta"; delta: string }
  | { type: "match"; match: AgentChatMatchCard }
  | { type: "done"; threadId: string; assistantMessageId: string; finishReason: "stop" | "tool_limit" | "cancelled" }
  | { type: "error"; message: string; retryable: boolean };

export type StreamAgentChatInput = {
  apiBaseUrl: string;
  credentialHeaders: Record<string, string>;
  request: AgentChatStreamRequest;
  onEvent: (event: AgentChatStreamEvent) => void;
  signal?: AbortSignal;
};

export type StreamAgentChatResult = {
  sawDone: boolean;
  sawTerminalError: boolean;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requireString(value: unknown, field: string): string {
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(`Malformed agent stream frame: ${field} must be a non-empty string.`);
  }
  return value;
}

function requireBoolean(value: unknown, field: string): boolean {
  if (typeof value !== "boolean") {
    throw new Error(`Malformed agent stream frame: ${field} must be a boolean.`);
  }
  return value;
}

function requireRecord(value: unknown, field: string): Record<string, unknown> {
  if (!isRecord(value)) {
    throw new Error(`Malformed agent stream frame: ${field} must be an object.`);
  }
  return value;
}

/**
 * Validates the envelope of a server frame. Domain objects inside match cards
 * remain structural because the frozen contracts package is client-owned schema,
 * not a direct dependency of the future endpoint's internal row representation.
 */
export function parseAgentStreamFrame(eventName: string, rawData: string): AgentChatStreamEvent {
  let data: unknown;
  try {
    data = JSON.parse(rawData);
  } catch {
    throw new Error(`Malformed agent stream frame: ${eventName} data is not JSON.`);
  }
  const frame = requireRecord(data, eventName);

  switch (eventName) {
    case "thread":
      return {
        type: "thread",
        threadId: requireString(frame.threadId, "threadId"),
        userMessageId: requireString(frame.userMessageId, "userMessageId"),
        assistantMessageId: requireString(frame.assistantMessageId, "assistantMessageId")
      };
    case "status":
      return { type: "status", label: requireString(frame.label, "label") };
    case "text_delta":
      return { type: "text_delta", delta: requireString(frame.delta, "delta") };
    case "match": {
      const card = requireRecord(frame.match, "match");
      const match = requireRecord(card.match, "match.match");
      const want = requireRecord(card.want, "match.want");
      const listing = requireRecord(card.listing, "match.listing");
      requireString(match.id, "match.match.id");
      requireString(match.worthExplanation, "match.match.worthExplanation");
      if (typeof match.score !== "number" || !Number.isFinite(match.score)) {
        throw new Error("Malformed agent stream frame: match.match.score must be finite.");
      }
      requireString(want.query, "match.want.query");
      requireString(listing.id, "match.listing.id");
      requireString(listing.title, "match.listing.title");
      requireString(listing.lastSeenAt, "match.listing.lastSeenAt");
      return { type: "match", match: card as unknown as AgentChatMatchCard };
    }
    case "done": {
      const finishReason = requireString(frame.finishReason, "finishReason");
      if (finishReason !== "stop" && finishReason !== "tool_limit" && finishReason !== "cancelled") {
        throw new Error("Malformed agent stream frame: finishReason is not in the documented contract.");
      }
      return {
        type: "done",
        threadId: requireString(frame.threadId, "threadId"),
        assistantMessageId: requireString(frame.assistantMessageId, "assistantMessageId"),
        finishReason
      };
    }
    case "error":
      return {
        type: "error",
        message: requireString(frame.message, "message"),
        retryable: requireBoolean(frame.retryable, "retryable")
      };
    default:
      throw new Error(`Malformed agent stream frame: unsupported event "${eventName}".`);
  }
}
