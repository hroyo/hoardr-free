import type { JudgeVerdict, Principal, WebhookEvent } from "@hoardr/contracts";
import type {
  AuthPort,
  AuthResolutionInput,
  ChannelMessageInput,
  ChannelPort,
  Clock,
  JudgeModelInput,
  JudgeModelPort,
  MeterChargeInput,
  MeterPort,
  QueueMessageInput,
  QueuePort,
  RealtimePort,
  StorageObjectInput,
  StoragePort
} from "./interfaces.js";

export class DeterministicClock implements Clock {
  private current: Date;

  constructor(startIso = "2026-01-01T00:00:00.000Z") {
    this.current = new Date(startIso);
  }

  now(): Date {
    return new Date(this.current);
  }

  isoNow(): string {
    return this.current.toISOString();
  }

  advance(milliseconds: number): void {
    this.current = new Date(this.current.getTime() + milliseconds);
  }
}

export class InMemoryStoragePort implements StoragePort {
  readonly objects = new Map<string, Uint8Array>();

  async putObject(input: StorageObjectInput): Promise<{ key: string; etag: string }> {
    const bytes = typeof input.body === "string" ? new TextEncoder().encode(input.body) : input.body;
    this.objects.set(input.key, new Uint8Array(bytes));
    return { key: input.key, etag: `test-etag-${this.objects.size}` };
  }

  async getObject(key: string): Promise<Uint8Array | undefined> {
    const value = this.objects.get(key);
    return value ? new Uint8Array(value) : undefined;
  }

  async createSignedReadUrl(key: string, expiresInSeconds: number): Promise<string> {
    return `https://storage.test/${encodeURIComponent(key)}?expires=${expiresInSeconds}`;
  }

  async deleteObject(key: string): Promise<void> {
    this.objects.delete(key);
  }
}

export class InMemoryMeterPort implements MeterPort {
  readonly charges: Array<MeterChargeInput & { chargeId: string }> = [];

  async assertWithinCap(): Promise<void> {}

  async charge(input: MeterChargeInput): Promise<{ chargeId: string; status: "accepted" | "completed" | "failed" }> {
    const existing = this.charges.find((charge) => charge.idempotencyKey === input.idempotencyKey);
    if (existing) return { chargeId: existing.chargeId, status: "completed" };
    const chargeId = `charge-${this.charges.length + 1}`;
    this.charges.push({ ...input, chargeId });
    return { chargeId, status: "completed" };
  }

  async getSpendCents(actorId: string): Promise<number> {
    return this.charges.filter((charge) => charge.actorId === actorId).reduce((sum, charge) => sum + charge.amountCents, 0);
  }
}

export class InMemoryJudgeModelPort implements JudgeModelPort {
  readonly calls: JudgeModelInput[] = [];

  async judge(input: JudgeModelInput): Promise<JudgeVerdict> {
    this.calls.push(input);
    const now = new Date().toISOString();
    return {
      listingId: input.listingId as JudgeVerdict["listingId"],
      policyVersionId: (input.policyVersionId ?? "policy-test") as JudgeVerdict["policyVersionId"],
      verdict: "needs_review",
      fairValueLowCents: 0,
      fairValueHighCents: 0,
      conditionGrade: "unknown",
      structuredAttributesJson: {},
      worthExplanation: "Wave 0 deterministic test double did not evaluate value.",
      confidence: 0,
      createdAt: now
    };
  }
}

export class InMemoryAuthPort implements AuthPort {
  constructor(private readonly principal: Principal = {
    actorId: "system-test",
    actorType: "system",
    scopes: ["*"],
    trustTier: 5
  }) {}

  async resolvePrincipal(): Promise<Principal> {
    return this.principal;
  }

  requireScope(principal: Principal, scope: string): void {
    if (!principal.scopes.includes("*") && !principal.scopes.includes(scope)) {
      throw new Error(`Missing required scope: ${scope}`);
    }
  }
}

export class InMemoryRealtimePort implements RealtimePort {
  readonly webhooks: WebhookEvent[] = [];
  readonly pushes: Array<{ userId: string; title: string; body: string; data?: Record<string, unknown> }> = [];
  readonly invalidations: Array<{ scope: string; keys: string[] }> = [];

  async publishWebhook(event: WebhookEvent): Promise<void> {
    this.webhooks.push(event);
  }

  async sendPush(userId: string, title: string, body: string, data?: Record<string, unknown>): Promise<void> {
    this.pushes.push({ userId, title, body, ...(data ? { data } : {}) });
  }

  async invalidateQueries(scope: string, keys: string[]): Promise<void> {
    this.invalidations.push({ scope, keys });
  }
}

export class InMemoryQueuePort implements QueuePort {
  readonly messages: Array<QueueMessageInput & { messageId: string }> = [];

  async enqueue(input: QueueMessageInput): Promise<{ messageId: string }> {
    const existing = this.messages.find((message) => message.idempotencyKey === input.idempotencyKey && message.topic === input.topic);
    if (existing) return { messageId: existing.messageId };
    const messageId = `message-${this.messages.length + 1}`;
    this.messages.push({ ...input, messageId });
    return { messageId };
  }

  async drain(topic: string, maxMessages: number): Promise<Array<{ messageId: string; payload: Record<string, unknown> }>> {
    return this.messages.filter((message) => message.topic === topic).slice(0, maxMessages).map(({ messageId, payload }) => ({ messageId, payload }));
  }
}

export class InMemoryChannelPort implements ChannelPort {
  readonly sent: Array<ChannelMessageInput & { messageId: string; channel?: string }> = [];

  async sendEmail(input: ChannelMessageInput): Promise<{ messageId: string }> {
    return this.record(input, "email");
  }

  async sendGiverMessage(input: ChannelMessageInput & { channel: "email" | "external_deep_link" }): Promise<{ messageId: string }> {
    return this.record(input, input.channel);
  }

  private async record(input: ChannelMessageInput, channel: string): Promise<{ messageId: string }> {
    const existing = this.sent.find((message) => message.idempotencyKey === input.idempotencyKey);
    if (existing) return { messageId: existing.messageId };
    const messageId = `channel-${this.sent.length + 1}`;
    this.sent.push({ ...input, channel, messageId });
    return { messageId };
  }
}

export function createInMemoryPorts() {
  return {
    storage: new InMemoryStoragePort(),
    meter: new InMemoryMeterPort(),
    judgeModel: new InMemoryJudgeModelPort(),
    auth: new InMemoryAuthPort(),
    realtime: new InMemoryRealtimePort(),
    queue: new InMemoryQueuePort(),
    channel: new InMemoryChannelPort(),
    clock: new DeterministicClock()
  };
}
