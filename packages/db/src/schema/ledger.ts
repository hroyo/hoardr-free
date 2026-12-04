import { index, integer, jsonb, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";

export const outboxEvents = pgTable("outbox_events", {
  id: text("id").primaryKey(),
  eventType: text("event_type").notNull(),
  traceId: text("trace_id").notNull(),
  status: text("status", { enum: ["PENDING", "PUBLISHED", "DEAD_LETTER"] }).notNull().default("PENDING"),
  payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
  attempts: integer("attempts").notNull().default(0),
  nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }),
  lastError: text("last_error"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  publishedAt: timestamp("published_at", { withTimezone: true })
}, (table) => [
  index("outbox_status_next_attempt_idx").on(table.status, table.nextAttemptAt),
  index("outbox_created_idx").on(table.createdAt)
]);

export const commandReceipts = pgTable("command_receipts", {
  id: text("id").primaryKey(),
  callerScope: text("caller_scope").notNull(),
  commandName: text("command_name").notNull(),
  idempotencyKey: text("idempotency_key").notNull(),
  inputHash: text("input_hash").notNull(),
  status: text("status", { enum: ["accepted", "completed", "failed"] }).notNull(),
  responseJson: jsonb("response_json").$type<Record<string, unknown>>(),
  traceId: text("trace_id").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  completedAt: timestamp("completed_at", { withTimezone: true })
}, (table) => [
  uniqueIndex("command_receipts_idempotency_unique").on(table.callerScope, table.commandName, table.idempotencyKey),
  index("command_receipts_trace_idx").on(table.traceId)
]);

export const trajectories = pgTable("trajectories", {
  id: text("id").primaryKey(),
  actorId: text("actor_id").notNull(),
  traceId: text("trace_id").notNull(),
  metadataJson: jsonb("metadata_json").$type<Record<string, unknown>>().notNull(),
  transcriptKey: text("transcript_key"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  expiresAt: timestamp("expires_at", { withTimezone: true })
}, (table) => [
  index("trajectories_trace_idx").on(table.traceId),
  index("trajectories_expiry_idx").on(table.expiresAt)
]);

export const outcomeEvents = pgTable("outcome_events", {
  id: text("id").primaryKey(),
  eventType: text("event_type", { enum: ["claimed", "passed", "gone", "redeemed", "replied"] }).notNull(),
  subjectType: text("subject_type").notNull(),
  subjectId: text("subject_id").notNull(),
  traceId: text("trace_id").notNull(),
  payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
}, (table) => [
  index("outcome_events_subject_idx").on(table.subjectType, table.subjectId)
]);

export const whyMemory = pgTable("why_memory", {
  id: text("id").primaryKey(),
  actorId: text("actor_id").notNull(),
  subjectType: text("subject_type").notNull(),
  subjectId: text("subject_id").notNull(),
  explanation: text("explanation").notNull(),
  evidenceJson: jsonb("evidence_json").$type<Record<string, unknown>>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
}, (table) => [
  index("why_memory_subject_idx").on(table.subjectType, table.subjectId)
]);

export const notifications = pgTable("notifications", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
  type: text("type").notNull(),
  title: text("title").notNull(),
  body: text("body").notNull(),
  dataJson: jsonb("data_json").$type<Record<string, unknown>>().notNull().default({}),
  status: text("status", { enum: ["unread", "read"] }).notNull().default("unread"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  readAt: timestamp("read_at", { withTimezone: true })
}, (table) => [
  index("notifications_user_created_idx").on(table.userId, table.createdAt),
  index("notifications_user_status_idx").on(table.userId, table.status)
]);

export const ledgerTables = {
  outboxEvents,
  commandReceipts,
  trajectories,
  outcomeEvents,
  whyMemory,
  notifications
};
