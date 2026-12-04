import { doublePrecision, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import { users } from "./identity.js";
import { listings } from "./supply.js";
import { policyVersions } from "./judge.js";

export const wants = pgTable("wants", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  query: text("query").notNull(),
  category: text("category"),
  status: text("status", { enum: ["ACTIVE", "PAUSED", "FILLED", "WITHDRAWN"] }).notNull().default("ACTIVE"),
  strictnessTier: text("strictness_tier", { enum: ["chill", "picky", "full_raccoon"] }).notNull().default("picky"),
  maxPriceCents: integer("max_price_cents").notNull().default(0),
  minValueCents: integer("min_value_cents").notNull().default(0),
  mandateJson: jsonb("mandate_json").$type<Record<string, unknown>>().notNull().default({}),
  bundleId: text("bundle_id"),
  latitude: doublePrecision("latitude"),
  longitude: doublePrecision("longitude"),
  radiusKm: doublePrecision("radius_km").notNull().default(25),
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
  clusterId: text("cluster_id"),
  score: doublePrecision("score").notNull(),
  dealMarginCents: integer("deal_margin_cents").notNull().default(0),
  worthExplanation: text("worth_explanation").notNull(),
  worthComponentsJson: jsonb("worth_components_json").$type<Record<string, unknown>>().notNull().default({}),
  distanceMeters: integer("distance_meters"),
  alertedAt: timestamp("alerted_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow()
}, (table) => [
  uniqueIndex("matches_want_listing_unique").on(table.wantId, table.listingId),
  index("matches_want_idx").on(table.wantId),
  index("matches_listing_idx").on(table.listingId)
]);

export const tasteProfiles = pgTable("taste_profiles", {
  userId: text("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  strictnessPolicyId: text("strictness_policy_id").references(() => policyVersions.id, { onDelete: "set null" }),
  categoryWeightsJson: jsonb("category_weights_json").$type<Record<string, number>>().notNull().default({}),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow()
});

export const demandTables = {
  wants,
  matches,
  tasteProfiles
};
