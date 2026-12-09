import { doublePrecision, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex, vector } from "drizzle-orm/pg-core";
import { users } from "./identity.js";
import { listings } from "./supply.js";
import { policyVersions } from "./judge.js";

export const wantBundles = pgTable("want_bundles", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  goalPrompt: text("goal_prompt").notNull().default(""),
  status: text("status", { enum: ["ACTIVE", "PAUSED", "COMPLETED", "ARCHIVED"] }).notNull().default("ACTIVE"),
  areaLabel: text("area_label"),
  latitude: doublePrecision("latitude"),
  longitude: doublePrecision("longitude"),
  radiusKm: doublePrecision("radius_km").notNull().default(15),
  strictnessTier: text("strictness_tier", { enum: ["chill", "picky", "full_raccoon"] }).notNull().default("picky"),
  constraintsJson: jsonb("constraints_json").$type<Record<string, unknown>>().notNull().default({}),
  threadId: text("thread_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow()
}, (table) => [
  index("want_bundles_user_status_idx").on(table.userId, table.status, table.updatedAt)
]);

export const wants = pgTable("wants", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  query: text("query").notNull(),
  category: text("category"),
  kind: text("kind", { enum: ["physical", "digital", "any"] }).notNull().default("any"),
  status: text("status", { enum: ["ACTIVE", "PAUSED", "FILLED", "WITHDRAWN"] }).notNull().default("ACTIVE"),
  strictnessTier: text("strictness_tier", { enum: ["chill", "picky", "full_raccoon"] }).notNull().default("picky"),
  maxPriceCents: integer("max_price_cents").notNull().default(0),
  minValueCents: integer("min_value_cents").notNull().default(0),
  mandateJson: jsonb("mandate_json").$type<Record<string, unknown>>().notNull().default({}),
  bundleId: text("bundle_id").references(() => wantBundles.id, { onDelete: "set null" }),
  latitude: doublePrecision("latitude"),
  longitude: doublePrecision("longitude"),
  radiusKm: doublePrecision("radius_km").notNull().default(25),
  embedding: vector("embedding", { dimensions: 1536 }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow()
}, (table) => [
  index("wants_user_status_idx").on(table.userId, table.status),
  index("wants_status_idx").on(table.status),
  index("wants_bundle_idx").on(table.bundleId),
  index("wants_embedding_hnsw_idx").using("hnsw", table.embedding.op("vector_cosine_ops"))
]);

export const listingEmbeddings = pgTable("listing_embeddings", {
  listingId: text("listing_id").primaryKey().references(() => listings.id, { onDelete: "cascade" }),
  contentHash: text("content_hash").notNull(),
  embedding: vector("embedding", { dimensions: 1536 }).notNull(),
  model: text("model").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow()
}, (table) => [
  index("listing_embeddings_embedding_hnsw_idx").using("hnsw", table.embedding.op("vector_cosine_ops")),
  index("listing_embeddings_content_hash_idx").on(table.contentHash)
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
  uniqueIndex("matches_want_cluster_unique").on(table.wantId, table.clusterId),
  index("matches_want_idx").on(table.wantId),
  index("matches_listing_idx").on(table.listingId)
]);

export const tasteProfiles = pgTable("taste_profiles", {
  userId: text("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  strictnessPolicyId: text("strictness_policy_id").references(() => policyVersions.id, { onDelete: "set null" }),
  categoryWeightsJson: jsonb("category_weights_json").$type<Record<string, number>>().notNull().default({}),
  physicsJson: jsonb("physics_jsonb").$type<Record<string, unknown>>().notNull().default({}),
  tagWeightsJson: jsonb("tag_weights_jsonb").$type<Record<string, { pos: number; neg: number; lastSeenAt: string; exemplarListingIds: string[]; sat?: number }>>().notNull().default({}),
  constitutionJson: jsonb("constitution_jsonb").$type<Record<string, unknown>>().notNull().default({}),
  signalsJson: jsonb("signals_jsonb").$type<Record<string, unknown>[]>().notNull().default([]),
  updatedSignalCursor: text("updated_signal_cursor"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow()
});

export const demandTables = {
  wants,
  wantBundles,
  listingEmbeddings,
  matches,
  tasteProfiles
};
