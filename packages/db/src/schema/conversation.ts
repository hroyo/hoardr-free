import { index, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { users } from "./identity.js";

export const agentThreads = pgTable("agent_threads", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  kind: text("kind", { enum: ["general", "project", "give"] }).notNull().default("general"),
  bundleId: text("bundle_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow()
}, (table) => [
  index("agent_threads_user_idx").on(table.userId, table.updatedAt)
]);

export const agentMessages = pgTable("agent_messages", {
  id: text("id").primaryKey(),
  threadId: text("thread_id").notNull().references(() => agentThreads.id, { onDelete: "cascade" }),
  role: text("role", { enum: ["user", "assistant"] }).notNull(),
  content: text("content").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
}, (table) => [
  index("agent_messages_thread_idx").on(table.threadId, table.createdAt)
]);

export const conversationTables = {
  agentThreads,
  agentMessages
};
