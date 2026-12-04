import { createHash, randomUUID } from "node:crypto";
import { HoardrDomainError, type AppendOutboxInput, type CommandReceipt, type OutboxEvent, type WhyMemory } from "@hoardr/contracts";

export type TrajectoryRecord = {
  id: string;
  actorId: string;
  traceId: string;
  metadataJson: Record<string, unknown>;
  transcriptKey?: string;
  createdAt: string;
  expiresAt?: string;
};

export type OutcomeEventRecord = {
  id: string;
  eventType: "claimed" | "passed" | "gone" | "redeemed" | "replied";
  subjectType: string;
  subjectId: string;
  traceId: string;
  payload: Record<string, unknown>;
  createdAt: string;
};


export type NotificationRecord = {
  id: string;
  userId: string;
  type: string;
  title: string;
  body: string;
  dataJson: Record<string, unknown>;
  status: "unread" | "read";
  createdAt: string;
  readAt?: string;
};

export type LedgerRepository = {
  findCommandReceipt(callerScope: string, commandName: string, idempotencyKey: string): Promise<CommandReceipt | undefined>;
  insertCommandReceipt(receipt: CommandReceipt): Promise<"inserted" | "conflict">;
  completeCommandReceipt(callerScope: string, commandName: string, idempotencyKey: string, status: "completed" | "failed", responseJson?: Record<string, unknown>): Promise<void>;
  insertOutboxEvent(event: OutboxEvent & { nextAttemptAt?: Date }): Promise<void>;
  insertOutboxEventWithReceipt(receipt: CommandReceipt, event: OutboxEvent): Promise<"inserted" | "conflict">;
  listPendingOutboxEvents(now: Date, limit: number): Promise<OutboxEvent[]>;
  sweepPendingOutboxEvents(now: Date, limit: number, handler: (event: OutboxEvent, control: {
    markPublished: () => Promise<void>;
    markFailed: (error: string, nextAttemptAt: Date, deadLetter: boolean) => Promise<void>;
  }) => Promise<void>): Promise<number>;
  markOutboxPublished(id: string): Promise<void>;
  markOutboxAttemptFailed(id: string, error: string, nextAttemptAt: Date, deadLetter: boolean): Promise<void>;
  insertWhyMemory(input: Omit<WhyMemory, "id" | "createdAt"> & { id: string }): Promise<WhyMemory>;
  listWhyMemory(subjectType: string, subjectId: string): Promise<WhyMemory[]>;
  insertTrajectory(input: Omit<TrajectoryRecord, "id" | "createdAt"> & { id: string }): Promise<TrajectoryRecord>;
  insertOutcomeEvent(input: Omit<OutcomeEventRecord, "id" | "createdAt"> & { id: string }): Promise<OutcomeEventRecord>;
  insertNotification(notification: NotificationRecord): Promise<void>;
  listNotificationsForUser(userId: string, limit: number): Promise<NotificationRecord[]>;
  markNotificationRead(userId: string, notificationId: string, readAt: string): Promise<void>;
  deleteOutboxEventsBefore(cutoff: Date): Promise<number>;
  deleteExpiredTrajectories(now: Date): Promise<number>;
};

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>)
      .filter(([, entry]) => entry !== undefined)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, entry]) => [key, canonicalize(entry)]));
  }
  return value;
}

export function stableHash(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(canonicalize(value))).digest("hex");
}

export class IdempotencyConflictError extends HoardrDomainError {
  constructor() {
    super("IDEMPOTENCY_CONFLICT", "Idempotency key was already used with different input.");
    this.name = "IdempotencyConflictError";
  }
}

export class LedgerService {
  constructor(private readonly repository: LedgerRepository) {}

  async executeIdempotent<T extends Record<string, unknown>>(input: {
    callerScope: string;
    commandName: string;
    idempotencyKey: string;
    commandInput: unknown;
    execute: () => Promise<T>;
  }): Promise<{ response: T; replayed: boolean; receipt: CommandReceipt }> {
    const inputHash = stableHash(input.commandInput);
    const existing = await this.repository.findCommandReceipt(input.callerScope, input.commandName, input.idempotencyKey);
    if (existing) {
      if (existing.inputHash !== inputHash) throw new IdempotencyConflictError();
      if (existing.status === "failed") throw new Error("Idempotent command previously failed; use a new idempotency key to retry.");
      if (!existing.responseJson) throw new Error("Idempotent command is still in progress or has no stored response.");
      return { response: existing.responseJson as T, replayed: true, receipt: existing };
    }

    const receipt: CommandReceipt = {
      callerScope: input.callerScope,
      commandName: input.commandName,
      idempotencyKey: input.idempotencyKey,
      inputHash,
      status: "accepted",
      traceId: randomUUID(),
      createdAt: new Date().toISOString()
    } as CommandReceipt;
    const inserted = await this.repository.insertCommandReceipt(receipt);
    if (inserted === "conflict") {
      const raced = await this.repository.findCommandReceipt(input.callerScope, input.commandName, input.idempotencyKey);
      if (!raced || raced.inputHash !== inputHash) throw new IdempotencyConflictError();
      if (raced.status === "failed") throw new Error("Idempotent command previously failed; use a new idempotency key to retry.");
      if (!raced.responseJson) throw new Error("Idempotent command is still in progress or has no stored response.");
      return { response: raced.responseJson as T, replayed: true, receipt: raced };
    }

    try {
      const response = await input.execute();
      await this.repository.completeCommandReceipt(input.callerScope, input.commandName, input.idempotencyKey, "completed", response);
      return { response, replayed: false, receipt: { ...receipt, status: "completed", responseJson: response, completedAt: new Date().toISOString() } };
    } catch (error) {
      await this.repository.completeCommandReceipt(input.callerScope, input.commandName, input.idempotencyKey, "failed", {
        error: error instanceof Error ? error.message : String(error)
      });
      throw error;
    }
  }

  async executeIdempotentWithOutbox<T extends Record<string, unknown>>(input: {
    callerScope: string;
    commandName: string;
    idempotencyKey: string;
    commandInput: unknown;
    eventType: string;
    eventPayload: (response: T) => Record<string, unknown>;
    execute: () => Promise<T>;
  }): Promise<{ response: T; replayed: boolean; receipt: CommandReceipt; event: OutboxEvent }> {
    const inputHash = stableHash(input.commandInput);
    const existing = await this.repository.findCommandReceipt(input.callerScope, input.commandName, input.idempotencyKey);
    if (existing) {
      if (existing.inputHash !== inputHash) throw new IdempotencyConflictError();
      const event = existing.responseJson?.event as OutboxEvent | undefined;
      const response = existing.responseJson?.response as T | undefined;
      if (!event || !response) throw new Error("Idempotent domain receipt exists without a stored response or event.");
      return { response, replayed: true, receipt: existing, event };
    }

    const traceId = randomUUID();
    const receipt: CommandReceipt = {
      callerScope: input.callerScope,
      commandName: input.commandName,
      idempotencyKey: input.idempotencyKey,
      inputHash,
      status: "accepted",
      traceId,
      createdAt: new Date().toISOString()
    } as CommandReceipt;
    const inserted = await this.repository.insertCommandReceipt(receipt);
    if (inserted === "conflict") {
      const raced = await this.repository.findCommandReceipt(input.callerScope, input.commandName, input.idempotencyKey);
      if (!raced || raced.inputHash !== inputHash) throw new IdempotencyConflictError();
      const event = raced.responseJson?.event as OutboxEvent | undefined;
      const response = raced.responseJson?.response as T | undefined;
      if (!event || !response) throw new Error("Idempotent domain receipt exists without a stored response or event.");
      return { response, replayed: true, receipt: raced, event };
    }

    const response = await input.execute();
    const event: OutboxEvent = {
      id: `evt_${randomUUID()}`,
      eventType: input.eventType,
      status: "PENDING",
      traceId,
      payload: input.eventPayload(response),
      createdAt: new Date().toISOString(),
      attempts: 0
    };
    await this.repository.insertOutboxEvent(event);
    const responseJson = {
      response,
      event: event as unknown as Record<string, unknown>
    };
    await this.repository.completeCommandReceipt(input.callerScope, input.commandName, input.idempotencyKey, "completed", responseJson);
    return {
      response,
      replayed: false,
      receipt: { ...receipt, status: "completed", responseJson, completedAt: new Date().toISOString() },
      event
    };
  }

  async appendOutbox(callerScope: string, input: AppendOutboxInput): Promise<OutboxEvent> {
    const inputHash = stableHash(input);
    const existing = await this.repository.findCommandReceipt(callerScope, "ledger.outbox.append", input.idempotencyKey);
    if (existing) {
      if (existing.inputHash !== inputHash) throw new IdempotencyConflictError();
      const event = existing.responseJson?.event as OutboxEvent | undefined;
      if (!event) throw new Error("Outbox receipt exists without a stored event response.");
      return event;
    }

    const event: OutboxEvent = {
      id: `evt_${randomUUID()}`,
      eventType: input.eventType,
      status: "PENDING",
      traceId: input.traceId,
      payload: input.payload,
      createdAt: new Date().toISOString(),
      attempts: 0
    };
    const now = new Date().toISOString();
    const receipt: CommandReceipt = {
      callerScope,
      commandName: "ledger.outbox.append",
      idempotencyKey: input.idempotencyKey,
      inputHash,
      status: "completed",
      responseJson: { event: event as unknown as Record<string, unknown> },
      traceId: input.traceId,
      createdAt: now,
      completedAt: now
    } as CommandReceipt;
    const inserted = await this.repository.insertOutboxEventWithReceipt(receipt, event);
    if (inserted === "conflict") {
      const raced = await this.repository.findCommandReceipt(callerScope, "ledger.outbox.append", input.idempotencyKey);
      if (!raced || raced.inputHash !== inputHash) throw new IdempotencyConflictError();
      const racedEvent = raced.responseJson?.event as OutboxEvent | undefined;
      if (!racedEvent) throw new Error("Outbox receipt exists without a stored event response.");
      return racedEvent;
    }
    return event;
  }

  async listPendingOutbox(now: Date, limit: number): Promise<OutboxEvent[]> {
    return this.repository.listPendingOutboxEvents(now, limit);
  }

  async sweepOutbox(now: Date, limit: number, deliver: (event: OutboxEvent) => Promise<void>, maxAttempts = 8): Promise<number> {
    return this.repository.sweepPendingOutboxEvents(now, limit, async (event, control) => {
      try {
        await deliver(event);
        await control.markPublished();
      } catch (error) {
        const attempts = event.attempts + 1;
        const backoffSeconds = Math.min(3600, 2 ** Math.min(attempts, 8));
        await control.markFailed(
          (error instanceof Error ? error.message : String(error)).slice(0, 1000),
          new Date(Date.now() + backoffSeconds * 1000),
          attempts >= maxAttempts
        );
      }
    });
  }

  async markPublished(id: string): Promise<void> {
    await this.repository.markOutboxPublished(id);
  }

  async markAttemptFailed(id: string, error: string, attempts: number, maxAttempts = 8): Promise<void> {
    const backoffSeconds = Math.min(3600, 2 ** Math.min(attempts, 8));
    const deadLetter = attempts >= maxAttempts;
    await this.repository.markOutboxAttemptFailed(id, error.slice(0, 1000), new Date(Date.now() + backoffSeconds * 1000), deadLetter);
  }

  async appendWhyMemory(input: Omit<WhyMemory, "id" | "createdAt">): Promise<WhyMemory> {
    return this.repository.insertWhyMemory({ ...input, id: `why_${randomUUID()}` });
  }

  async whyMemoryFor(subjectType: string, subjectId: string): Promise<WhyMemory[]> {
    return this.repository.listWhyMemory(subjectType, subjectId);
  }

  async appendTrajectory(input: Omit<TrajectoryRecord, "id" | "createdAt">): Promise<TrajectoryRecord> {
    return this.repository.insertTrajectory({ ...input, id: `traj_${randomUUID()}` });
  }

  async appendOutcomeEvent(input: Omit<OutcomeEventRecord, "id" | "createdAt">): Promise<OutcomeEventRecord> {
    return this.repository.insertOutcomeEvent({ ...input, id: `outcome_${randomUUID()}` });
  }


  async notify(input: { userId: string; type: string; title: string; body: string; dataJson?: Record<string, unknown> }): Promise<NotificationRecord> {
    const notification: NotificationRecord = {
      id: `ntf_${randomUUID()}`,
      userId: input.userId,
      type: input.type,
      title: input.title,
      body: input.body,
      dataJson: input.dataJson ?? {},
      status: "unread",
      createdAt: new Date().toISOString()
    };
    await this.repository.insertNotification(notification);
    return notification;
  }

  async listNotificationsForUser(userId: string, limit = 30): Promise<NotificationRecord[]> {
    return this.repository.listNotificationsForUser(userId, limit);
  }

  async markNotificationRead(userId: string, notificationId: string): Promise<void> {
    await this.repository.markNotificationRead(userId, notificationId, new Date().toISOString());
  }

  async cleanup(input: { outboxRetentionDays: number; now?: Date }): Promise<{ outboxDeleted: number; trajectoriesDeleted: number }> {
    const now = input.now ?? new Date();
    const cutoff = new Date(now.getTime() - input.outboxRetentionDays * 24 * 60 * 60 * 1000);
    return {
      outboxDeleted: await this.repository.deleteOutboxEventsBefore(cutoff),
      trajectoriesDeleted: await this.repository.deleteExpiredTrajectories(now)
    };
  }
}
