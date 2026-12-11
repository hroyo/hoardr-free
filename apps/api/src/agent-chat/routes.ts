import { randomUUID } from "node:crypto";
import { Hono, type Context } from "hono";
import { modelIdFor } from "@hoardr/core";
import { getHookByToken, getRun, resumeHook, start } from "workflow/api";
import { HookConflictError, HookNotFoundError } from "workflow/errors";
import type { AuthVariables } from "../middleware/auth.js";
import {
  agentChatHookToken,
  agentChatMessageIds,
  agentChatStreamRequestSchema,
  agentChatSurfaces,
  agentChatThreadId,
  sseFrame,
  sseHeartbeat,
  type AgentChatStreamEvent,
  type AgentChatStreamRequest,
  type AgentChatSurface,
  type AgentChatTurn
} from "./contract.js";
import { adaptAgentChatRunStream, type AdaptedStreamItem, type AgentChatDurableChunk } from "./stream-adapter.js";
import { resolveAgentChatStore, type AgentChatStore } from "./store.js";
import { agentChatWorkflow, type AgentChatWorkflowInput } from "./workflow.js";

type WorkflowRunLike = {
  getReadable(options?: { startIndex?: number }): ReadableStream<AgentChatDurableChunk>;
};

export type AgentChatRuntime = {
  store?: AgentChatStore;
  model?: string;
  gatewayConfigured?: () => boolean;
  startWorkflow?: (input: AgentChatWorkflowInput) => Promise<{ runId: string }>;
  resumeWorkflowHook?: (token: string, turn: AgentChatTurn, ownership: { userId: string; threadId: string }) => Promise<{ runId: string }>;
  getWorkflowRun?: (runId: string) => WorkflowRunLike;
  hookSecret?: string;
  heartbeatMs?: number;
  idleTimeoutMs?: number;
};

function jsonError(status: number, type: string, message: string): Response {
  return Response.json({ type, message }, { status });
}

function unauthorized(message = "A human Hoardr session is required."): Response {
  return jsonError(401, "untrusted_sender", message);
}

function invalid(message: string): Response {
  return jsonError(400, "invalid_agent_chat_request", message);
}

function requireHumanSession(c: Context<{ Variables: AuthVariables }>): { userId: string } | Response {
  const principal = c.get("principal");
  const credentialKind = c.get("credentialKind");
  if (!principal || !credentialKind) return unauthorized();
  if (credentialKind !== "better_auth_session" || principal.actorType !== "human") {
    return jsonError(403, "untrusted_sender", "Agent chat requires a human session principal.");
  }
  return { userId: principal.actorId };
}

function defaultGatewayConfigured(): boolean {
  const key = process.env.AI_GATEWAY_API_KEY;
  const oidc = process.env.VERCEL_OIDC_TOKEN;
  return Boolean((key && !key.includes("replace-")) || (oidc && !oidc.includes("replace-")));
}

class AgentChatHookOwnershipError extends Error {
  constructor() {
    super("Agent chat hook ownership does not match the authenticated thread.");
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function getOwnedAgentChatHook(
  token: string,
  ownership: { userId: string; threadId: string }
): Promise<{ runId: string }> {
  const hook = await getHookByToken(token);
  const metadata = await hook.metadata;
  if (!isRecord(metadata)
    || metadata.agentChat !== true
    || metadata.userId !== ownership.userId
    || metadata.threadId !== ownership.threadId
    || !agentChatSurfaces.includes(metadata.surface as AgentChatSurface)) {
    throw new AgentChatHookOwnershipError();
  }
  return { runId: hook.runId };
}

async function startWorkflowDefault(input: AgentChatWorkflowInput): Promise<{ runId: string }> {
  const ownership = { userId: input.userId, threadId: input.threadId };
  try {
    const run = await start(agentChatWorkflow, [input], {
      experimental_hook: {
        token: input.hookToken,
        metadata: { userId: input.userId, threadId: input.threadId, surface: input.surface, agentChat: true }
      },
      attributes: {
        userId: input.userId,
        threadId: input.threadId,
        surface: input.surface
      }
    });
    return { runId: run.runId };
  } catch (error) {
    if (HookConflictError.is(error)) {
      return getOwnedAgentChatHook(input.hookToken, ownership);
    }
    throw error;
  }
}

async function resumeWorkflowHookDefault(
  token: string,
  turn: AgentChatTurn,
  ownership: { userId: string; threadId: string }
): Promise<{ runId: string }> {
  await getOwnedAgentChatHook(token, ownership);
  const resumed = await resumeHook(token, turn);
  return { runId: resumed.runId };
}

function getWorkflowRunDefault(runId: string): WorkflowRunLike {
  return getRun(runId) as unknown as WorkflowRunLike;
}

type PreparedTurn = {
  threadId: string;
  turn: AgentChatTurn;
  assistantContent: string | undefined;
  startedThreadInRequest: boolean;
};

async function prepareTurn(
  store: AgentChatStore,
  userId: string,
  body: AgentChatStreamRequest
): Promise<PreparedTurn | Response> {
  const threadId = body.threadId ?? agentChatThreadId(userId, body.clientMessageId);
  const ids = agentChatMessageIds(threadId, body.clientMessageId);
  const turn: AgentChatTurn = {
    clientMessageId: body.clientMessageId,
    attemptId: `attempt_${randomUUID()}`,
    userMessageId: ids.userMessageId,
    assistantMessageId: ids.assistantMessageId,
    message: body.message
  };

  let startedThreadInRequest = false;
  if (body.threadId) {
    const thread = await store.getThread(threadId);
    if (!thread || thread.userId !== userId) {
      return jsonError(404, "agent_chat_thread_not_found", "Agent chat thread not found.");
    }
  } else {
    startedThreadInRequest = await store.insertThread({
      id: threadId,
      userId,
      ...(body.kind ? { kind: body.kind } : {}),
      ...(body.bundleId ? { bundleId: body.bundleId } : {})
    });
    if (!startedThreadInRequest) {
      const thread = await store.getThread(threadId);
      if (!thread || thread.userId !== userId) {
        return jsonError(409, "agent_chat_idempotency_conflict", "This client message id is already bound to a different thread.");
      }
    }
  }

  const insertedUser = await store.insertMessage({ id: turn.userMessageId, threadId, role: "user", content: turn.message });
  if (insertedUser) await store.touchThread(threadId);
  const userMessage = await store.getMessage(turn.userMessageId);
  if (!userMessage || userMessage.threadId !== threadId || userMessage.role !== "user" || userMessage.content !== turn.message) {
    return jsonError(409, "agent_chat_idempotency_conflict", "This client message id was already used with different content.");
  }
  const assistant = await store.getMessage(turn.assistantMessageId);
  if (assistant && (assistant.threadId !== threadId || assistant.role !== "assistant")) {
    return jsonError(409, "agent_chat_idempotency_conflict", "Assistant message id conflict.");
  }

  return {
    threadId,
    turn,
    assistantContent: assistant?.content,
    startedThreadInRequest
  };
}

function streamFromItems(items: AsyncIterable<AdaptedStreamItem>): ReadableStream<Uint8Array> {
  const iterator = items[Symbol.asyncIterator]();
  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const next = await iterator.next();
        if (next.done) {
          controller.close();
          return;
        }
        controller.enqueue(encoder.encode(next.value.kind === "heartbeat" ? sseHeartbeat() : sseFrame(next.value.event)));
      } catch (error) {
        controller.error(error);
      }
    },
    async cancel() {
      await iterator.return?.();
    }
  });
}

async function* replayItems(
  threadId: string,
  turn: AgentChatTurn,
  content: string
): AsyncGenerator<AdaptedStreamItem> {
  yield {
    kind: "event",
    event: { type: "thread", threadId, userMessageId: turn.userMessageId, assistantMessageId: turn.assistantMessageId }
  };
  yield { kind: "event", event: { type: "text_delta", delta: content } };
  yield {
    kind: "event",
    event: { type: "done", threadId, assistantMessageId: turn.assistantMessageId, finishReason: "stop" }
  };
}

async function* liveItems(
  durableStream: ReadableStream<AgentChatDurableChunk> | undefined,
  streamError: unknown,
  threadId: string,
  turn: AgentChatTurn,
  heartbeatMs: number | undefined,
  idleTimeoutMs: number | undefined
): AsyncGenerator<AdaptedStreamItem> {
  yield {
    kind: "event",
    event: { type: "thread", threadId, userMessageId: turn.userMessageId, assistantMessageId: turn.assistantMessageId }
  };
  if (!durableStream) {
    yield {
      kind: "event",
      event: {
        type: "error",
        message: streamError instanceof Error ? streamError.message : "The durable agent stream is unavailable. Your message is saved; try again.",
        retryable: true
      }
    };
    return;
  }
  yield* adaptAgentChatRunStream(durableStream, {
    turnId: turn.attemptId,
    threadId,
    assistantMessageId: turn.assistantMessageId,
    ...(heartbeatMs !== undefined ? { heartbeatMs } : {}),
    ...(idleTimeoutMs !== undefined ? { idleTimeoutMs } : {})
  });
}

function sseResponse(items: AsyncIterable<AdaptedStreamItem>): Response {
  return new Response(streamFromItems(items), {
    status: 200,
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      "x-accel-buffering": "no"
    }
  });
}

/**
 * Owned route module for the first-party durable agent chat. Integration mount:
 * `app.route("/v1/agent/chat", createAgentChatRoutes())`.
 */
export function createAgentChatRoutes(runtime: AgentChatRuntime = {}) {
  const routes = new Hono<{ Variables: AuthVariables }>();
  const store = runtime.store ?? resolveAgentChatStore();
  const startWorkflow = runtime.startWorkflow ?? startWorkflowDefault;
  const resumeWorkflowHook = runtime.resumeWorkflowHook ?? resumeWorkflowHookDefault;
  const getWorkflowRun = runtime.getWorkflowRun ?? getWorkflowRunDefault;
  const gatewayConfigured = runtime.gatewayConfigured ?? defaultGatewayConfigured;
  // Model resolves per request surface — the two conversational surfaces run
  // different instruction sets and may want different renderers (models.ts).
  const modelFor = (surface: AgentChatSurface) =>
    runtime.model ?? modelIdFor(surface === "mobile_project_intake" ? "agentProjectIntake" : "agentChat");
  const hookSecret = runtime.hookSecret ?? process.env.AGENT_CHAT_HOOK_SECRET;

  // Plan 19 — thread resume: the chat/give/project surfaces re-enter the
  // latest durable thread instead of starting cold each session.
  routes.get("/threads/latest", async (c) => {
    const session = requireHumanSession(c);
    if (session instanceof Response) return session;
    const kindParam = c.req.query("kind");
    if (kindParam !== undefined && kindParam !== "general" && kindParam !== "project" && kindParam !== "give") {
      return invalid("kind must be one of general, project, give.");
    }
    const bundleId = c.req.query("bundleId") ?? undefined;
    const thread = await store.listLatestThreadForUser(session.userId, kindParam, bundleId);
    if (!thread) return Response.json({ type: "agent_chat_thread_not_found", message: "No agent chat thread found." }, { status: 404 });
    return Response.json({ thread }, { status: 200 });
  });

  routes.get("/threads/:threadId/messages", async (c) => {
    const session = requireHumanSession(c);
    if (session instanceof Response) return session;
    const thread = await store.getThread(c.req.param("threadId"));
    if (!thread || thread.userId !== session.userId) {
      return Response.json({ type: "agent_chat_thread_not_found", message: "Agent chat thread not found." }, { status: 404 });
    }
    const limit = Math.min(200, Math.max(1, Number(c.req.query("limit") ?? 60) || 60));
    const messages = await store.listMessages(thread.id, limit);
    return Response.json({ thread, messages }, { status: 200 });
  });

  routes.post("/stream", async (c) => {
    const session = requireHumanSession(c);
    if (session instanceof Response) return session;
    if (!gatewayConfigured()) {
      return jsonError(503, "agent_chat_gateway_unavailable", "Agent chat model gateway is not configured.");
    }
    if (!hookSecret) {
      return jsonError(503, "agent_chat_hook_secret_unavailable", "Agent chat durable hook signing is not configured.");
    }
    const accept = c.req.header("accept") ?? "";
    if (!accept.includes("text/event-stream")) {
      return invalid("accept must include text/event-stream.");
    }
    if ((c.req.header("content-type") ?? "").toLowerCase().includes("application/json") === false) {
      return invalid("content-type must be application/json.");
    }

    let rawBody: unknown;
    try {
      rawBody = await c.req.raw.json();
    } catch {
      return invalid("Expected a JSON object body.");
    }
    const parsed = agentChatStreamRequestSchema.safeParse(rawBody);
    if (!parsed.success) return invalid("Request body does not match the agent chat stream contract.");
    const body = parsed.data;
    const idempotencyKey = c.req.header("idempotency-key");
    if (!idempotencyKey || idempotencyKey !== body.clientMessageId) {
      return invalid("idempotency-key must equal clientMessageId.");
    }

    let prepared: PreparedTurn | Response;
    try {
      prepared = await prepareTurn(store, session.userId, body);
    } catch (error) {
      return jsonError(503, "agent_chat_history_unavailable", error instanceof Error ? error.message : "Agent chat history is unavailable.");
    }
    if (prepared instanceof Response) return prepared;

    const { threadId, turn } = prepared;
    if (prepared.assistantContent !== undefined) {
      return sseResponse(replayItems(threadId, turn, prepared.assistantContent));
    }
    const hookToken = agentChatHookToken(threadId, hookSecret);
    const workflowBaseInput = {
      threadId,
      hookToken,
      userId: session.userId,
      model: modelFor(body.context.surface),
      surface: body.context.surface
    } as const;

    let runId: string;
    try {
      if (prepared.startedThreadInRequest) {
        runId = (await startWorkflow({
          ...workflowBaseInput,
          initialTurn: turn
        })).runId;
      } else {
        try {
          runId = (await resumeWorkflowHook(hookToken, turn, { userId: session.userId, threadId })).runId;
        } catch (error) {
          if (!HookNotFoundError.is(error)) throw error;
          // A start can die after the application thread row is committed but
          // before the atomic start hook exists. In that narrow empty-history
          // case, re-admitting with the same hook token is the idempotent repair.
          const messageCount = await store.countMessages(threadId);
          if (messageCount > 1) {
            return jsonError(409, "agent_chat_run_unavailable", "This conversation's durable run has ended; start a new thread.");
          }
          runId = (await startWorkflow({
            ...workflowBaseInput,
            initialTurn: turn
          })).runId;
        }
      }
    } catch (error) {
      if (error instanceof AgentChatHookOwnershipError) {
        return jsonError(403, "agent_chat_hook_ownership_mismatch", "This conversation hook does not belong to the authenticated thread.");
      }
      if (HookNotFoundError.is(error)) {
        return jsonError(409, "agent_chat_run_unavailable", "This conversation's durable run is not active.");
      }
      return jsonError(502, "agent_chat_workflow_unavailable", "The durable agent workflow could not be started or resumed.");
    }

    let durableStream: ReadableStream<AgentChatDurableChunk> | undefined;
    let streamError: unknown;
    try {
      durableStream = getWorkflowRun(runId).getReadable({ startIndex: 0 });
    } catch (error) {
      streamError = error;
    }
    return sseResponse(liveItems(durableStream, streamError, threadId, turn, runtime.heartbeatMs, runtime.idleTimeoutMs));
  });

  return routes;
}
