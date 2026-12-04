import { index, integer, jsonb, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import { users } from "./identity.js";
import { listings } from "./supply.js";

export const claims = pgTable("claims", {
  id: text("id").primaryKey(),
  listingId: text("listing_id").notNull().references(() => listings.id, { onDelete: "cascade" }),
  claimantUserId: text("claimant_user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  wantId: text("want_id"),
  settlementId: text("settlement_id"),
  status: text("status", { enum: ["PROPOSED", "AWAITING_APPROVAL", "RESERVED", "CONTACTING", "FULFILLED", "RELEASED", "FAILED", "DISPUTED"] }).notNull().default("RESERVED"),
  quantity: integer("quantity").notNull().default(1),
  version: integer("version").notNull().default(1),
  leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true }),
  approvedAt: timestamp("approved_at", { withTimezone: true }),
  pickupDetailsText: text("pickup_details_text"),
  pickupDetailsUpdatedAt: timestamp("pickup_details_updated_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow()
}, (table) => [
  index("claims_listing_idx").on(table.listingId),
  index("claims_claimant_idx").on(table.claimantUserId),
  index("claims_lease_expiry_idx").on(table.status, table.leaseExpiresAt)
]);


export const contactThreads = pgTable("contact_threads", {
  id: text("id").primaryKey(),
  claimId: text("claim_id").notNull().references(() => claims.id, { onDelete: "cascade" }),
  listingId: text("listing_id").notNull().references(() => listings.id, { onDelete: "cascade" }),
  claimantUserId: text("claimant_user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  ownerUserId: text("owner_user_id").references(() => users.id, { onDelete: "set null" }),
  status: text("status", { enum: ["OPEN", "HANDOFF_CONFIRMED", "CLOSED"] }).notNull().default("OPEN"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow()
}, (table) => [
  uniqueIndex("contact_threads_claim_unique").on(table.claimId),
  index("contact_threads_claimant_idx").on(table.claimantUserId),
  index("contact_threads_owner_idx").on(table.ownerUserId)
]);

export const contactMessages = pgTable("contact_messages", {
  id: text("id").primaryKey(),
  threadId: text("thread_id").notNull().references(() => contactThreads.id, { onDelete: "cascade" }),
  claimId: text("claim_id").notNull().references(() => claims.id, { onDelete: "cascade" }),
  senderActorType: text("sender_actor_type", { enum: ["human", "external_agent", "system"] }).notNull().default("human"),
  senderActorId: text("sender_actor_id").notNull(),
  kind: text("kind", { enum: ["text", "proposal", "counter", "accept", "handoff_confirm", "needs_input", "pickup_details", "report"] }).notNull(),
  payloadJson: jsonb("payload_json").$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
}, (table) => [
  index("contact_messages_thread_created_idx").on(table.threadId, table.createdAt),
  index("contact_messages_claim_idx").on(table.claimId)
]);

export const transactionsTables = {
  claims,
  contactThreads,
  contactMessages
};
