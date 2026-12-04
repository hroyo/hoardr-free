import type { CommandReceipt, OutboxEvent, WhyMemory } from "@hoardr/contracts";
import type { HoardrDbClient } from "@hoardr/db/client";
import type { LedgerRepository, NotificationRecord, OutcomeEventRecord, TrajectoryRecord } from "@hoardr/core/domains/ledger/service";

type ReceiptRow = {
  caller_scope: string; command_name: string; idempotency_key: string; input_hash: string;
  status: CommandReceipt["status"]; response_json: Record<string, unknown> | string | null; trace_id: string;
  created_at: Date; completed_at: Date | null;
};
type OutboxRow = {
  id: string; event_type: string; trace_id: string; status: OutboxEvent["status"];
  payload: Record<string, unknown> | string; attempts: number; created_at: Date; published_at: Date | null;
};
type WhyRow = {
  id: string; actor_id: string; subject_type: string; subject_id: string; explanation: string;
  evidence_json: Record<string, unknown> | string; created_at: Date;
};
type TrajectoryRow = {
  id: string; actor_id: string; trace_id: string; metadata_json: Record<string, unknown> | string;
  transcript_key: string | null; created_at: Date; expires_at: Date | null;
};

type NotificationRow = {
  id: string; user_id: string; type: string; title: string; body: string;
  data_json: Record<string, unknown> | string; status: NotificationRecord["status"];
  created_at: Date; read_at: Date | null;
};

type OutcomeRow = {
  id: string; event_type: OutcomeEventRecord["eventType"]; subject_type: string; subject_id: string;
  trace_id: string; payload: Record<string, unknown> | string; created_at: Date;
};

function iso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function jsonObject(value: Record<string, unknown> | string): Record<string, unknown> {
  return typeof value === "string" ? JSON.parse(value) as Record<string, unknown> : value;
}

function asReceipt(row: ReceiptRow): CommandReceipt {
  return {
    callerScope: row.caller_scope,
    commandName: row.command_name,
    idempotencyKey: row.idempotency_key,
    inputHash: row.input_hash,
    status: row.status,
    ...(row.response_json ? { responseJson: jsonObject(row.response_json) } : {}),
    traceId: row.trace_id,
    createdAt: iso(row.created_at),
    ...(row.completed_at ? { completedAt: iso(row.completed_at) } : {})
  } as CommandReceipt;
}

function asOutbox(row: OutboxRow): OutboxEvent {
  return {
    id: row.id,
    eventType: row.event_type,
    status: row.status,
    traceId: row.trace_id,
    payload: jsonObject(row.payload),
    createdAt: iso(row.created_at),
    ...(row.published_at ? { publishedAt: iso(row.published_at) } : {}),
    attempts: row.attempts
  };
}

function asWhy(row: WhyRow): WhyMemory {
  return {
    id: row.id,
    actorId: row.actor_id,
    subjectType: row.subject_type,
    subjectId: row.subject_id,
    explanation: row.explanation,
    evidenceJson: jsonObject(row.evidence_json),
    createdAt: iso(row.created_at)
  };
}


function asNotification(row: NotificationRow): NotificationRecord {
  return {
    id: row.id,
    userId: row.user_id,
    type: row.type,
    title: row.title,
    body: row.body,
    dataJson: jsonObject(row.data_json),
    status: row.status,
    createdAt: iso(row.created_at),
    ...(row.read_at ? { readAt: iso(row.read_at) } : {})
  };
}

export class SqlLedgerRepository implements LedgerRepository {
  private readonly sql: HoardrDbClient["sql"];

  constructor(client: Pick<HoardrDbClient, "sql">) {
    this.sql = client.sql;
  }

  async findCommandReceipt(callerScope: string, commandName: string, idempotencyKey: string): Promise<CommandReceipt | undefined> {
    const rows = await this.sql<ReceiptRow[]>`
      select caller_scope, command_name, idempotency_key, input_hash, status, response_json, trace_id, created_at, completed_at
      from command_receipts
      where caller_scope = ${callerScope} and command_name = ${commandName} and idempotency_key = ${idempotencyKey}
      limit 1
    `;
    return rows[0] ? asReceipt(rows[0]) : undefined;
  }

  async insertCommandReceipt(receipt: CommandReceipt): Promise<"inserted" | "conflict"> {
    const rows = await this.sql<Array<{ id: string }>>`
      insert into command_receipts (id, caller_scope, command_name, idempotency_key, input_hash, status, trace_id)
      values (${`receipt_${crypto.randomUUID()}`}, ${receipt.callerScope}, ${receipt.commandName}, ${receipt.idempotencyKey}, ${receipt.inputHash}, ${receipt.status}, ${receipt.traceId})
      on conflict (caller_scope, command_name, idempotency_key) do nothing
      returning id
    `;
    return rows[0] ? "inserted" : "conflict";
  }

  async completeCommandReceipt(callerScope: string, commandName: string, idempotencyKey: string, status: "completed" | "failed", responseJson?: Record<string, unknown>): Promise<void> {
    await this.sql`
      update command_receipts
      set status = ${status}, response_json = ${JSON.stringify(responseJson ?? {})}::jsonb, completed_at = now()
      where caller_scope = ${callerScope} and command_name = ${commandName} and idempotency_key = ${idempotencyKey}
    `;
  }

  async insertOutboxEvent(event: OutboxEvent & { nextAttemptAt?: Date }): Promise<void> {
    await this.sql`
      insert into outbox_events (id, event_type, trace_id, status, payload, attempts, next_attempt_at)
      values (${event.id}, ${event.eventType}, ${event.traceId}, ${event.status}, ${JSON.stringify(event.payload)}::jsonb,
        ${event.attempts}, ${event.nextAttemptAt ? event.nextAttemptAt.toISOString() : null})
    `;
  }

  async insertOutboxEventWithReceipt(receipt: CommandReceipt, event: OutboxEvent): Promise<"inserted" | "conflict"> {
    return this.sql.begin(async (sql) => {
      const insertedReceipts = await sql<Array<{ id: string }>>`
        insert into command_receipts (id, caller_scope, command_name, idempotency_key, input_hash, status, response_json, trace_id, completed_at)
        values (${`receipt_${crypto.randomUUID()}`}, ${receipt.callerScope}, ${receipt.commandName}, ${receipt.idempotencyKey}, ${receipt.inputHash},
          ${receipt.status}, ${JSON.stringify(receipt.responseJson ?? {})}::jsonb, ${receipt.traceId}, ${receipt.completedAt ?? null})
        on conflict (caller_scope, command_name, idempotency_key) do nothing
        returning id
      `;
      if (!insertedReceipts[0]) return "conflict";
      await sql`
        insert into outbox_events (id, event_type, trace_id, status, payload, attempts)
        values (${event.id}, ${event.eventType}, ${event.traceId}, ${event.status}, ${JSON.stringify(event.payload)}::jsonb, ${event.attempts})
      `;
      return "inserted";
    });
  }

  async listPendingOutboxEvents(now: Date, limit: number): Promise<OutboxEvent[]> {
    const rows = await this.sql<OutboxRow[]>`
      select id, event_type, trace_id, status, payload, attempts, created_at, published_at
      from outbox_events
      where status = 'PENDING' and (next_attempt_at is null or next_attempt_at <= ${now.toISOString()})
      order by created_at asc
      limit ${limit}
    `;
    return rows.map(asOutbox);
  }

  async sweepPendingOutboxEvents(now: Date, limit: number, handler: (event: OutboxEvent, control: {
    markPublished: () => Promise<void>;
    markFailed: (error: string, nextAttemptAt: Date, deadLetter: boolean) => Promise<void>;
  }) => Promise<void>): Promise<number> {
    return this.sql.begin(async (sql) => {
      const rows = await sql<OutboxRow[]>`
        select id, event_type, trace_id, status, payload, attempts, created_at, published_at
        from outbox_events
        where status = 'PENDING' and (next_attempt_at is null or next_attempt_at <= ${now.toISOString()})
        order by created_at asc
        limit ${limit}
        for update skip locked
      `;
      for (const row of rows) {
        const event = asOutbox(row);
        await handler(event, {
          markPublished: async () => {
            await sql`update outbox_events set status = 'PUBLISHED', published_at = now(), last_error = null where id = ${event.id}`;
          },
          markFailed: async (error: string, nextAttemptAt: Date, deadLetter: boolean) => {
            await sql`
              update outbox_events
              set attempts = attempts + 1,
                  status = ${deadLetter ? "DEAD_LETTER" : "PENDING"},
                  next_attempt_at = ${deadLetter ? null : nextAttemptAt.toISOString()},
                  last_error = ${error}
              where id = ${event.id}
            `;
          }
        });
      }
      return rows.length;
    });
  }

  async markOutboxPublished(id: string): Promise<void> {
    await this.sql`update outbox_events set status = 'PUBLISHED', published_at = now(), last_error = null where id = ${id}`;
  }

  async markOutboxAttemptFailed(id: string, error: string, nextAttemptAt: Date, deadLetter: boolean): Promise<void> {
    await this.sql`
      update outbox_events
      set attempts = attempts + 1,
          status = ${deadLetter ? "DEAD_LETTER" : "PENDING"},
          next_attempt_at = ${deadLetter ? null : nextAttemptAt.toISOString()},
          last_error = ${error}
      where id = ${id}
    `;
  }

  async insertWhyMemory(input: Omit<WhyMemory, "createdAt">): Promise<WhyMemory> {
    const rows = await this.sql<WhyRow[]>`
      insert into why_memory (id, actor_id, subject_type, subject_id, explanation, evidence_json)
      values (${input.id}, ${input.actorId}, ${input.subjectType}, ${input.subjectId}, ${input.explanation}, ${JSON.stringify(input.evidenceJson)}::jsonb)
      returning id, actor_id, subject_type, subject_id, explanation, evidence_json, created_at
    `;
    const row = rows[0];
    if (!row) throw new Error("Why-memory insert returned no row.");
    return asWhy(row);
  }

  async listWhyMemory(subjectType: string, subjectId: string): Promise<WhyMemory[]> {
    const rows = await this.sql<WhyRow[]>`
      select id, actor_id, subject_type, subject_id, explanation, evidence_json, created_at
      from why_memory where subject_type = ${subjectType} and subject_id = ${subjectId}
      order by created_at asc
    `;
    return rows.map(asWhy);
  }

  async insertTrajectory(input: Omit<TrajectoryRecord, "createdAt">): Promise<TrajectoryRecord> {
    const rows = await this.sql<TrajectoryRow[]>`
      insert into trajectories (id, actor_id, trace_id, metadata_json, transcript_key, expires_at)
      values (${input.id}, ${input.actorId}, ${input.traceId}, ${JSON.stringify(input.metadataJson)}::jsonb,
        ${input.transcriptKey ?? null}, ${input.expiresAt ? new Date(input.expiresAt).toISOString() : null})
      returning id, actor_id, trace_id, metadata_json, transcript_key, created_at, expires_at
    `;
    const row = rows[0];
    if (!row) throw new Error("Trajectory insert returned no row.");
    return {
      id: row.id,
      actorId: row.actor_id,
      traceId: row.trace_id,
      metadataJson: jsonObject(row.metadata_json),
      ...(row.transcript_key ? { transcriptKey: row.transcript_key } : {}),
      createdAt: iso(row.created_at),
      ...(row.expires_at ? { expiresAt: iso(row.expires_at) } : {})
    };
  }


  async insertNotification(notification: NotificationRecord): Promise<void> {
    await this.sql`
      insert into notifications (id, user_id, type, title, body, data_json, status, created_at, read_at)
      values (${notification.id}, ${notification.userId}, ${notification.type}, ${notification.title}, ${notification.body},
        ${JSON.stringify(notification.dataJson)}::jsonb, ${notification.status}, ${notification.createdAt}, ${notification.readAt ?? null})
    `;
  }

  async listNotificationsForUser(userId: string, limit: number): Promise<NotificationRecord[]> {
    const rows = await this.sql<NotificationRow[]>`
      select id, user_id, type, title, body, data_json, status, created_at, read_at
      from notifications
      where user_id = ${userId}
      order by created_at desc
      limit ${limit}
    `;
    return rows.map(asNotification);
  }

  async markNotificationRead(userId: string, notificationId: string, readAt: string): Promise<void> {
    await this.sql`
      update notifications
      set status = 'read', read_at = ${readAt}
      where user_id = ${userId} and id = ${notificationId}
    `;
  }

  async deleteOutboxEventsBefore(cutoff: Date): Promise<number> {
    const rows = await this.sql<Array<{ id: string }>>`
      delete from outbox_events
      where status in ('PUBLISHED', 'DEAD_LETTER') and created_at < ${cutoff.toISOString()}
      returning id
    `;
    return rows.length;
  }

  async deleteExpiredTrajectories(now: Date): Promise<number> {
    const rows = await this.sql<Array<{ id: string }>>`
      delete from trajectories where expires_at is not null and expires_at < ${now.toISOString()} returning id
    `;
    return rows.length;
  }

  async insertOutcomeEvent(input: Omit<OutcomeEventRecord, "createdAt">): Promise<OutcomeEventRecord> {
    const rows = await this.sql<OutcomeRow[]>`
      insert into outcome_events (id, event_type, subject_type, subject_id, trace_id, payload)
      values (${input.id}, ${input.eventType}, ${input.subjectType}, ${input.subjectId}, ${input.traceId}, ${JSON.stringify(input.payload)}::jsonb)
      returning id, event_type, subject_type, subject_id, trace_id, payload, created_at
    `;
    const row = rows[0];
    if (!row) throw new Error("Outcome insert returned no row.");
    return {
      id: row.id,
      eventType: row.event_type,
      subjectType: row.subject_type,
      subjectId: row.subject_id,
      traceId: row.trace_id,
      payload: jsonObject(row.payload),
      createdAt: iso(row.created_at)
    };
  }
}
