import { doublePrecision, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import { users } from "./identity.js";
import { listings } from "./supply.js";

export const wants = pgTable("wants", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  query: text("query").notNull(),
  category: text("category"),
  status: text("status", { enum: ["ACTIVE", "PAUSED", "FILLED", "WITHDRAWN"] }).notNull().default("ACTIVE"),
  strictnessTier: text("strictness_tier", { enum: ["chill", "picky", "full_raccoon"] }).notNull().default("picky"),
  maxPriceCents: integer("max_price_cents").notNull().default(0),
  mandateJson: jsonb("mandate_json").$type<Record<string, unknown>>().notNull().default({}),
  bundleId: text("bundle_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow()
}, (table) => [
  index("wants_user_status_idx").on(table.userId, table.status),
  index("wants_status_idx").on(table.status)
]);

export const matches = pgTable("matches", {
  id: text("id").primaryKey(),
  wantId: text("want_id").notNull().references(() => wants.id, { onDelete: "cascade" }),
  listingId: text("listing_id").notNull().references(() => listings.id, { onDelete: "cascade" }),
  status: text("status", { enum: ["CANDIDATE", "REVALIDATING", "ALERTED", "DROPPED_STALE", "CLAIM_PENDING", "PASSED", "EXPIRED"] }).notNull().default("CANDIDATE"),
  score: doublePrecision("score").notNull(),
  worthExplanation: text("worth_explanation").notNull(),
  distanceMeters: integer("distance_meters"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow()
}, (table) => [
  uniqueIndex("matches_want_listing_unique").on(table.wantId, table.listingId),
  index("matches_want_idx").on(table.wantId),
  index("matches_listing_idx").on(table.listingId)
]);

export const demandTables = {
  wants,
  matches
};
