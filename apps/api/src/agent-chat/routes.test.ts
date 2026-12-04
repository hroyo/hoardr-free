import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import type { AuthVariables } from "../middleware/auth.js";
import {
  agentChatHookToken,
  agentChatMessageIds,
  agentChatThreadId,
  type AgentChatTurn
} from "./contract.js";
import { createAgentChatRoutes, type AgentChatRuntime } from "./routes.js";
import type { AgentChatDurableChunk } from "./stream-adapter.js";
import { MemoryAgentChatStore } from "./store.js";
import type { AgentChatWorkflowInput } from "./workflow.js";

const userId = "user-1";
const hookSecret = "route-test-secret";

function control(data: AgentChatControlChunk["data"]): AgentChatControlChunk {
  return { type: "data-agent-chat-event", id: `route-${data.kind}`, data };
}

type AgentChatControlChunk = Extract<AgentChatDurableChunk, { type: "data-agent-chat-event" }>;

function createHarness(options: {
  principal?: "human" | "oauth" | "none";
  runtime?: Partial<AgentChatRuntime>;
} = {}) {
  const store = new MemoryAgentChatStore();
  const starts: AgentChatWorkflowInput[] = [];
  const resumes: Array<{ token: string; turn: AgentChatTurn; ownership: { userId: string; threadId: string } }> = [];
  let streamController: ReadableStreamDefaultController<AgentChatDurableChunk> | undefined;
  const runtime: AgentChatRuntime = {
    store,
    gatewayConfigured: () => true,
    hookSecret,
    model: "google/gemini-2.5-flash-lite",
    startWorkflow: async (input) => {
      starts.push(input);
      return { runId: `run-${starts.length}` };
    },
    resumeWorkflowHook: async (token, turn, ownership) => {
      resumes.push({ token, turn, ownership });
      return { runId: `resume-${resumes.length}` };
    },
    getWorkflowRun: () => ({
      getReadable: () => new ReadableStream<AgentChatDurableChunk>({
        start(controller) {
          streamController = controller;
        }
      })
    }),
    heartbeatMs: 5,
    idleTimeoutMs: 20,
    ...options.runtime
  };
  const app = new Hono<{ Variables: AuthVariables }>();
  app.use("*", async (c, next) => {
    const token = c.req.header("x-hoardr-session-token");
    if (token === "valid" && options.principal !== "none") {
      c.set("credentialKind", options.principal === "oauth" ? "oauth_bearer" : "better_auth_session");
      c.set("principal", { actorId: userId, actorType: "human", scopes: [], trustTier: 3 });
    }
    await next();
  });
  app.route("/v1/agent/chat", createAgentChatRoutes(runtime));
  return {
    app,
    store,
    starts,
    resumes,
    setDurableChunks(chunks: AgentChatDurableChunk[]) {
      if (!streamController) throw new Error("durable stream was not opened");
      for (const chunk of chunks) streamController.enqueue(chunk);
      streamController.close();
    }
  };
}

function postBody(overrides: Record<string, unknown> = {}) {
  return {
    clientMessageId: "client-1",
    message: "I need a dresser",
    context: { surface: "mobile_chat" },
    ...overrides
  };
}

async function post(app: Hono<{ Variables: AuthVariables }>, body: unknown = postBody(), headers: Record<string, string> = {}) {
  const clientMessageId = typeof body === "object" && body !== null && "clientMessageId" in body ? String(body.clientMessageId) : "client-1";
  return app.request("/v1/agent/chat/stream", {
    method: "POST",
    headers: {
      accept: "text/event-stream",
      "content-type": "application/json",
      "x-hoardr-session-token": "valid",
      "idempotency-key": clientMessageId,
      ...headers
    },
    body: JSON.stringify(body)
  });
}

function parseSse(text: string): Array<{ event: string; data: Record<string, unknown> }> {
  return text.split("\n\n").filter((block) => block.startsWith("event: ")).map((block) => {
    const [eventLine, dataLine] = block.split("\n");
    return {
      event: eventLine!.slice("event: ".length),
      data: JSON.parse(dataLine!.slice("data: ".length)) as Record<string, unknown>
    };
  });
}

function chunksForAttempt(attemptId: string, assistantMessageId: string): AgentChatDurableChunk[] {
  return [
    control({ kind: "turn-start", turnId: attemptId, assistantMessageId }),
    { type: "text-delta", id: "text-1", text: "I’ll watch for one." } as AgentChatDurableChunk,
    control({
      kind: "turn-complete",
      turnId: attemptId,
      finishReason: "stop",
      usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15, costMicros: 2, model: "google/gemini-2.5-flash-lite" }
    })
  ];
}

describe("agent chat routes", () => {
  it("fails closed when no authenticated principal is present", async () => {
    const { app } = createHarness({ principal: "none" });
    const response = await post(app);
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ type: "untrusted_sender" });
  });

  it("rejects non-session credentials even when they resolve to a human", async () => {
    const { app } = createHarness({ principal: "oauth" });
    const response = await post(app);
    expect(response.status).toBe(403);
  });

  it("requires the idempotency header to equal clientMessageId", async () => {
    const { app } = createHarness();
    const response = await post(app, postBody(), { "idempotency-key": "different" });
    expect(response.status).toBe(400);
  });

  it("starts one workflow with an HMACed hook token and adapts the first turn stream", async () => {
    const harness = createHarness();
    const responsePromise = post(harness.app);
    const response = await responsePromise;
    expect(response.status).toBe(200);
    expect(harness.starts).toHaveLength(1);
    const input = harness.starts[0]!;
    expect(input.threadId).toBe(agentChatThreadId(userId, "client-1"));
    expect(input.hookToken).toBe(agentChatHookToken(input.threadId, hookSecret));
    expect(input.hookToken).not.toBe(input.threadId);
    expect(input.initialTurn.message).toBe("I need a dresser");

    // The fake stream is installed after start because the attempt id is server-generated.
    harness.setDurableChunks(chunksForAttempt(input.initialTurn.attemptId, input.initialTurn.assistantMessageId));
    const frames = parseSse(await response.text());
    expect(frames.map((frame) => frame.event)).toEqual(["thread", "text_delta", "done"]);
    expect(frames[0]?.data).toMatchObject({
      threadId: input.threadId,
      userMessageId: input.initialTurn.userMessageId,
      assistantMessageId: input.initialTurn.assistantMessageId
    });
    expect(frames[1]?.data).toEqual({ delta: "I’ll watch for one." });
    expect(frames[2]?.data).toMatchObject({ threadId: input.threadId, finishReason: "stop" });
  });

  it("resumes the owned hook for a follow-up turn", async () => {
    const harness = createHarness();
    const threadId = "agt_existing_thread";
    await harness.store.insertThread({ id: threadId, userId });
    const response = await post(harness.app, postBody({ threadId, clientMessageId: "client-2", message: "what changed?" }));
    expect(response.status).toBe(200);
    expect(harness.starts).toHaveLength(0);
    expect(harness.resumes).toHaveLength(1);
    const resume = harness.resumes[0]!;
    expect(resume.token).toBe(agentChatHookToken(threadId, hookSecret));
    expect(resume.ownership).toEqual({ userId, threadId });
    harness.setDurableChunks(chunksForAttempt(resume.turn.attemptId, resume.turn.assistantMessageId));
    expect(parseSse(await response.text()).map((frame) => frame.event)).toEqual(["thread", "text_delta", "done"]);
  });

  it("replays a completed assistant turn without starting or resuming workflow work", async () => {
    const harness = createHarness();
    const threadId = agentChatThreadId(userId, "client-1");
    const ids = agentChatMessageIds(threadId, "client-1");
    await harness.store.insertThread({ id: threadId, userId });
    await harness.store.insertMessage({ id: ids.userMessageId, threadId, role: "user", content: "I need a dresser" });
    await harness.store.insertMessage({ id: ids.assistantMessageId, threadId, role: "assistant", content: "I am watching for a dresser." });

    const response = await post(harness.app);
    expect(response.status).toBe(200);
    expect(harness.starts).toHaveLength(0);
    expect(harness.resumes).toHaveLength(0);
    const frames = parseSse(await response.text());
    expect(frames.map((frame) => frame.event)).toEqual(["thread", "text_delta", "done"]);
    expect(frames[1]?.data).toEqual({ delta: "I am watching for a dresser." });
  });

  it("rejects reuse of a clientMessageId with different content", async () => {
    const harness = createHarness();
    const threadId = agentChatThreadId(userId, "client-1");
    const ids = agentChatMessageIds(threadId, "client-1");
    await harness.store.insertThread({ id: threadId, userId });
    await harness.store.insertMessage({ id: ids.userMessageId, threadId, role: "user", content: "original" });
    const response = await post(harness.app);
    expect(response.status).toBe(409);
  });

  it("hides threads owned by another user", async () => {
    const harness = createHarness();
    await harness.store.insertThread({ id: "agt_other_user", userId: "user-2" });
    const response = await post(harness.app, postBody({ threadId: "agt_other_user" }));
    expect(response.status).toBe(404);
    expect(harness.starts).toHaveLength(0);
    expect(harness.resumes).toHaveLength(0);
  });

  it("fails closed before workflow admission when the gateway is not configured", async () => {
    const { app, starts } = createHarness({ runtime: { gatewayConfigured: () => false } });
    const response = await post(app);
    expect(response.status).toBe(503);
    expect(starts).toHaveLength(0);
  });
});
