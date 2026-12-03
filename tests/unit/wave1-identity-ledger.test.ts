import { describe, expect, it } from "vitest";
import { IdentityService, type IdentityRepository } from "../../packages/core/src/domains/identity/service";
import { LedgerService, stableHash, type LedgerRepository } from "../../packages/core/src/domains/ledger/service";
import { OutboxDeliveryService } from "../../packages/core/src/domains/ledger/delivery";
import { signWebhookPayload, verifyWebhookSignature } from "../../packages/core/src/ports/auth/webhook-signatures";
import type { CommandReceipt, OutboxEvent, WhyMemory } from "@hoardr/contracts";

function memoryLedgerRepository() {
  const receipts = new Map<string, CommandReceipt>();
  const outbox = new Map<string, OutboxEvent>();
  const why: WhyMemory[] = [];
  const key = (scope: string, command: string, idem: string) => `${scope}:${command}:${idem}`;
  return {
    receipts,
    outbox,
    repository: {
      async findCommandReceipt(scope: string, command: string, idem: string) { return receipts.get(key(scope, command, idem)); },
      async insertCommandReceipt(receipt: CommandReceipt) {
        const k = key(receipt.callerScope, receipt.commandName, receipt.idempotencyKey);
        if (receipts.has(k)) return "conflict" as const;
        receipts.set(k, receipt);
        return "inserted" as const;
      },
      async completeCommandReceipt(scope: string, command: string, idem: string, status: "completed" | "failed", responseJson?: Record<string, unknown>) {
        const k = key(scope, command, idem);
        const existing = receipts.get(k);
        if (existing) receipts.set(k, { ...existing, status, ...(responseJson ? { responseJson } : {}), completedAt: new Date().toISOString() });
      },
      async insertOutboxEvent(event: OutboxEvent) { outbox.set(event.id, event); },
      async insertOutboxEventWithReceipt(receipt: CommandReceipt, event: OutboxEvent) {
        const k = key(receipt.callerScope, receipt.commandName, receipt.idempotencyKey);
        if (receipts.has(k)) return "conflict" as const;
        receipts.set(k, receipt);
        outbox.set(event.id, event);
        return "inserted" as const;
      },
      async listPendingOutboxEvents(_now: Date, limit: number) { return [...outbox.values()].filter((event) => event.status === "PENDING").slice(0, limit); },
      async sweepPendingOutboxEvents(now: Date, limit: number, handler: (event: OutboxEvent, control: { markPublished: () => Promise<void>; markFailed: (error: string, nextAttemptAt: Date, deadLetter: boolean) => Promise<void> }) => Promise<void>) {
        const events = [...outbox.values()].filter((event) => event.status === "PENDING").slice(0, limit);
        for (const event of events) {
          await handler(event, {
            markPublished: async () => { outbox.set(event.id, { ...event, status: "PUBLISHED", publishedAt: now.toISOString() }); },
            markFailed: async () => { outbox.set(event.id, { ...event, attempts: event.attempts + 1 }); }
          });
        }
        return events.length;
      },
      async markOutboxPublished(id: string) { const event = outbox.get(id); if (event) outbox.set(id, { ...event, status: "PUBLISHED", publishedAt: new Date().toISOString() }); },
      async markOutboxAttemptFailed(id: string, error: string) { const event = outbox.get(id); if (event) outbox.set(id, { ...event, attempts: event.attempts + 1, lastError: error } as never); },
      async insertWhyMemory(input: Omit<WhyMemory, "createdAt">) { const memory = { ...input, createdAt: new Date().toISOString() }; why.push(memory); return memory; },
      async listWhyMemory(subjectType: string, subjectId: string) { return why.filter((memory) => memory.subjectType === subjectType && memory.subjectId === subjectId); },
      async insertTrajectory(input: never) { return input as never; },
      async insertOutcomeEvent(input: never) { return input as never; },
      async deleteOutboxEventsBefore() { return 0; },
      async deleteExpiredTrajectories() { return 0; }
    } satisfies LedgerRepository
  };
}

describe("Wave 1 ledger idempotency and outbox", () => {
  it("hashes object input independent of key order", () => {
    expect(stableHash({ b: 2, a: { d: 4, c: 3 } })).toBe(stableHash({ a: { c: 3, d: 4 }, b: 2 }));
  });

  it("replays the same command and rejects the same key with different input", async () => {
    const { repository } = memoryLedgerRepository();
    const ledger = new LedgerService(repository);
    const input = {
      callerScope: "agent_1",
      commandName: "test.command",
      idempotencyKey: "same-key",
      commandInput: { value: 1 },
      execute: async () => ({ ok: true })
    };
    const first = await ledger.executeIdempotent(input);
    const second = await ledger.executeIdempotent(input);
    expect(first.replayed).toBe(false);
    expect(second.replayed).toBe(true);
    expect(second.response).toEqual({ ok: true });
    await expect(ledger.executeIdempotent({ ...input, commandInput: { value: 2 } })).rejects.toMatchObject({ code: "IDEMPOTENCY_CONFLICT" });
  });


  it("sweeps pending outbox rows through the queue and marks them published", async () => {
    const { repository, outbox } = memoryLedgerRepository();
    const ledger = new LedgerService(repository);
    const event = await ledger.appendOutbox("agent_1", { idempotencyKey: "sweep-key", eventType: "test.event", traceId: "trace-1", payload: { ok: true } });
    const sent: Array<Record<string, unknown>> = [];
    const queue = {
      enqueue: async (input: { payload: Record<string, unknown> }) => {
        sent.push(input.payload);
        return { messageId: "message-1" };
      },
      drain: async () => []
    };
    const delivery = new OutboxDeliveryService(ledger, queue);
    await expect(delivery.enqueuePending(10)).resolves.toBe(1);
    expect(sent).toHaveLength(1);
    expect(outbox.get(event.id)?.status).toBe("PUBLISHED");
  });

  it("appends an outbox event idempotently", async () => {
    const { repository } = memoryLedgerRepository();
    const ledger = new LedgerService(repository);
    const input = { idempotencyKey: "outbox-key", eventType: "test.event", traceId: "trace-1", payload: { hello: "world" } };
    const first = await ledger.appendOutbox("agent_1", input);
    const second = await ledger.appendOutbox("agent_1", input);
    expect(second.id).toBe(first.id);
    expect(first.status).toBe("PENDING");
  });
});

describe("Wave 1 webhook signatures", () => {
  it("accepts a valid signature and rejects tampering or stale timestamps", () => {
    const timestamp = Math.floor(Date.now() / 1000).toString();
    const body = JSON.stringify({ type: "test" });
    const signature = signWebhookPayload("secret", timestamp, body);
    expect(verifyWebhookSignature({ secret: "secret", timestamp, body, signature })).toBe(true);
    expect(verifyWebhookSignature({ secret: "secret", timestamp, body: `${body}x`, signature })).toBe(false);
    expect(verifyWebhookSignature({ secret: "secret", timestamp: "1", body, signature })).toBe(false);
  });
});

describe("Wave 1 identity principal resolution", () => {
  it("intersects api key, agent, and delegation scopes and uses the lower cap", async () => {
    const repository = {
      insertUser: async () => { throw new Error("unused"); },
      findUser: async () => undefined,
      findUserBySessionToken: async () => undefined,
      insertAgent: async () => { throw new Error("unused"); },
      findAgent: async () => ({
        id: "agent_1",
        ownerUserId: "user_1",
        name: "Agent",
        actorType: "agent",
        scopes: ["supply:read", "identity:write"],
        apiSpendCapCents: 500,
        commerceSpendCapCents: 300,
        trustTier: 2,
        status: "ACTIVE",
        createdAt: new Date().toISOString()
      }),
      updateAgentStatus: async () => undefined,
      upsertDelegation: async () => undefined,
      findDelegation: async () => ({
        agentId: "agent_1",
        userId: "user_1",
        scopes: ["supply:read"],
        apiSpendCapCents: 100,
        status: "ACTIVE"
      }),
      updateDelegationStatus: async () => undefined,
      insertApiKey: async () => undefined,
      findApiKeyByHash: async () => ({ id: "key_1", agentId: "agent_1", scopes: ["supply:read", "identity:write"], status: "ACTIVE" }),
      revokeApiKey: async () => undefined,
      findOAuthTokenByHash: async () => ({ id: "oauth_token_1", clientId: "client_1", agentId: "agent_1", scopes: ["supply:read", "identity:write"], expiresAt: new Date(Date.now() + 60_000), status: "ACTIVE" }),
      revokeOAuthAccessToken: async () => undefined,
      insertWebhookEndpoint: async () => undefined,
      listActiveWebhookEndpoints: async () => [],
      recordTrustTier: async () => undefined
    } as unknown as IdentityRepository;
    const identity = new IdentityService(repository);
    const principal = await identity.resolveApiKeyPrincipal("secret");
    expect(principal).toMatchObject({
      actorId: "agent_1",
      actorType: "agent",
      scopes: ["supply:read"],
      apiSpendCapCents: 100,
      commerceSpendCapCents: 300,
      onBehalfOfUserId: "user_1"
    });
    await expect(identity.resolveOAuthPrincipal("oauth-token")).resolves.toMatchObject({
      actorId: "agent_1",
      actorType: "agent",
      scopes: ["supply:read"],
      apiSpendCapCents: 100,
      commerceSpendCapCents: 300,
      onBehalfOfUserId: "user_1"
    });
  });
});
