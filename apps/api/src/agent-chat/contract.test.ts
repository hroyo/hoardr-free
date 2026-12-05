import { describe, expect, it } from "vitest";
import {
  agentChatHookToken,
  agentChatMessageIds,
  agentChatStreamRequestSchema,
  agentChatThreadId,
  sseFrame,
  userSafeAgentError
} from "./contract.js";

describe("agent chat contract", () => {
  it("accepts the exact mobile request shape and rejects unknown fields", () => {
    const valid = {
      threadId: "agt_0123456789abcdef",
      clientMessageId: "client-1",
      message: "I need a dresser",
      context: { surface: "mobile_chat" }
    };
    expect(agentChatStreamRequestSchema.safeParse(valid).success).toBe(true);
    expect(agentChatStreamRequestSchema.safeParse({ ...valid, extra: true }).success).toBe(false);
    expect(agentChatStreamRequestSchema.safeParse({ ...valid, context: { surface: "web" } }).success).toBe(false);
  });

  it("derives stable thread and message ids scoped by user and client message id", () => {
    expect(agentChatThreadId("user-1", "client-1")).toBe(agentChatThreadId("user-1", "client-1"));
    expect(agentChatThreadId("user-1", "client-1")).not.toBe(agentChatThreadId("user-2", "client-1"));
    const ids = agentChatMessageIds("agt_test", "client-1");
    expect(ids).toEqual(agentChatMessageIds("agt_test", "client-1"));
    expect(ids.userMessageId).toMatch(/^agm_u_[a-f0-9]{40}$/);
    expect(ids.assistantMessageId).toMatch(/^agm_a_[a-f0-9]{40}$/);
  });

  it("derives deterministic but non-client-addressable hook tokens", () => {
    const token = agentChatHookToken("agt_visible_thread", "test-secret");
    expect(token).toBe(agentChatHookToken("agt_visible_thread", "test-secret"));
    expect(token).not.toContain("agt_visible_thread");
    expect(token).not.toBe(agentChatHookToken("agt_visible_thread", "other-secret"));
    expect(token).toMatch(/^aghk_[a-f0-9]{48}$/);
  });

  it("maps gateway and model failures to a saved-message user-safe state", () => {
    expect(userSafeAgentError("AI gateway upstream timeout")).toBe("The agent model is temporarily unavailable. Your message is saved; try again in a moment.");
    expect(userSafeAgentError("model stream failed")).toBe("The agent model is temporarily unavailable. Your message is saved; try again in a moment.");
    expect(userSafeAgentError("database constraint failed")).toBe("The agent hit a temporary error. Your message is saved; try again in a moment.");
  });

  it("serializes SSE frames with the event name outside the JSON data", () => {
    expect(sseFrame({
      type: "done",
      threadId: "agt_test",
      assistantMessageId: "agm_a_test",
      finishReason: "stop"
    })).toBe('event: done\ndata: {"threadId":"agt_test","assistantMessageId":"agm_a_test","finishReason":"stop"}\n\n');
  });
});
