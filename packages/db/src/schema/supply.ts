import type { CatalogCanonicalCategory, CatalogProjection, CatalogProjectionAttributes, CatalogSubcategory, SupplyDesireProfile } from "@hoardr/contracts";
import { sql } from "drizzle-orm";
import { boolean, doublePrecision, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import { users } from "./identity.js";

export const sources = pgTable("sources", {
  id: text("id").primaryKey(),
  kind: text("kind", { enum: ["first_party", "craigslist", "freecycle", "reddit", "agent_posted", "promoter_campaign", "other"] }).notNull(),
  externalKey: text("external_key"),
  url: text("url"),
  enabled: boolean("enabled").notNull().default(true),
  ingestWindowStartedAt: timestamp("ingest_window_started_at", { withTimezone: true }),
  ingestCountInWindow: integer("ingest_count_in_window").notNull().default(0),
  ingestCircuitOpenedAt: timestamp("ingest_circuit_opened_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
}, (table) => [
  uniqueIndex("sources_kind_external_key_unique").on(table.kind, table.externalKey)
]);

export const rawCaptures = pgTable("raw_captures", {
  id: text("id").primaryKey(),
  sourceId: text("source_id").notNull().references(() => sources.id, { onDelete: "cascade" }),
  externalKey: text("external_key"),
  objectKey: text("object_key"),
  payloadHash: text("payload_hash"),
  capturedAt: timestamp("captured_at", { withTimezone: true }).notNull().defaultNow()
}, (table) => [
  index("raw_captures_source_idx").on(table.sourceId, table.externalKey)
]);

export const listingClusters = pgTable("listing_clusters", {
  id: text("id").primaryKey(),
  canonicalListingId: text("canonical_listing_id"),
  dedupeKeysJson: jsonb("dedupe_keys_json").$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow()
});

export const listings = pgTable("listings", {
  id: text("id").primaryKey(),
  clusterId: text("cluster_id").notNull().references(() => listingClusters.id, { onDelete: "cascade" }),
  sourceId: text("source_id").notNull().references(() => sources.id, { onDelete: "restrict" }),
  externalKey: text("external_key"),
  ownerUserId: text("owner_user_id").references(() => users.id, { onDelete: "set null" }),
  title: text("title").notNull(),
  description: text("description").notNull().default(""),
  category: text("category"),
  pricingMode: text("pricing_mode", { enum: ["free", "fixed", "auction"] }).notNull().default("free"),
  askPriceCents: integer("ask_price_cents").notNull().default(0),
  quantityTotal: integer("quantity_total").notNull().default(1),
  quantityRemaining: integer("quantity_remaining").notNull().default(1),
  status: text("status", { enum: ["INGESTED", "PREFILTERED_OUT", "JUDGING", "ACTIVE", "REJECTED", "STALE", "GONE", "CLAIMED", "EXPIRED"] }).notNull().default("ACTIVE"),
  neighborhood: text("neighborhood"),
  latitude: doublePrecision("latitude"),
  longitude: doublePrecision("longitude"),
  imageKeys: jsonb("image_keys").$type<string[]>().notNull().default([]),
  attributesJson: jsonb("attributes_json").$type<Record<string, unknown>>().notNull().default({}),
  canonicalCategory: text("canonical_category").$type<CatalogCanonicalCategory>(),
  subcategory: text("subcategory").$type<CatalogSubcategory>(),
  attrs: jsonb("attrs").$type<CatalogProjectionAttributes>().notNull().default({}),
  catalogProjection: jsonb("catalog_projection").$type<CatalogProjection>(),
  // Tier-1.5 Taste Curator output (SERENDIPITY v2 §3) — the Object of Desire
  // profile. desire_profile is the source of truth; the countable subset is
  // mirrored into GIN-indexed attrs. Null = not yet scored by the sweep.
  desireProfile: jsonb("desire_profile").$type<SupplyDesireProfile>(),
  desireScoredAt: timestamp("desire_scored_at", { withTimezone: true }),
  desireEscalatedAt: timestamp("desire_escalated_at", { withTimezone: true }),
  version: integer("version").notNull().default(1),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
  freshUntil: timestamp("fresh_until", { withTimezone: true }).notNull(),
  verifiedAt: timestamp("verified_at", { withTimezone: true }),
  takedownRequestedAt: timestamp("takedown_requested_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow()
}, (table) => [
  index("listings_status_created_idx").on(table.status, table.createdAt),
  index("listings_canonical_category_idx").on(table.canonicalCategory),
  index("listings_attrs_gin_idx").using("gin", table.attrs),
  index("listings_desire_sweep_idx").on(table.status, table.desireScoredAt).where(sql`desire_scored_at is null`),
  index("listings_owner_idx").on(table.ownerUserId),
  index("listings_cluster_idx").on(table.clusterId),
  uniqueIndex("listings_source_external_key_unique").on(table.sourceId, table.externalKey)
]);

export const listingPhotos = pgTable("listing_photos", {
  id: text("id").primaryKey(),
  listingId: text("listing_id").references(() => listings.id, { onDelete: "cascade" }),
  ownerUserId: text("owner_user_id").references(() => users.id, { onDelete: "cascade" }),
  position: integer("position").notNull().default(0),
  status: text("status", { enum: ["processing", "ready", "failed"] }).notNull().default("ready"),
  width: integer("width").notNull(),
  height: integer("height").notNull(),
  thumbhash: text("thumbhash").notNull(),
  dominantHex: text("dominant_hex").notNull(),
  phash: text("phash").notNull(),
  dhash: text("dhash").notNull(),
  variantsJson: jsonb("variants_json").$type<Record<string, {
    key: string;
    width: number;
    height: number;
    bytes: number;
    contentType: string;
  }>>().notNull(),
  sourceHash: text("source_hash").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow()
}, (table) => [
  index("listing_photos_listing_idx").on(table.listingId, table.position),
  index("listing_photos_phash_idx").on(table.phash)
]);

/**
 * Server-side listing drafts — the first-party lane's extraction handoff.
 * The draft endpoint runs the client-lane JEV battery over uploaded photos
 * and persists the extraction here; at post time the judge seeds from this
 * row instead of re-paying for pixels. Never client-supplied: the extraction
 * is written only by the server, keyed to the drafting user, and consumed
 * exactly once. `correctionsJson` captures the human's edits to the drafted
 * fields — labeled extraction-quality datapoints for the calibration loop.
 */
export const listingDrafts = pgTable("listing_drafts", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  photoIds: jsonb("photo_ids").$type<string[]>().notNull(),
  extractionJson: jsonb("extraction_json").$type<Record<string, unknown>>().notNull(),
  draftJson: jsonb("draft_json").$type<Record<string, unknown>>().notNull(),
  correctionsJson: jsonb("corrections_json").$type<Record<string, unknown>>(),
  listingId: text("listing_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  consumedAt: timestamp("consumed_at", { withTimezone: true })
}, (table) => [
  index("listing_drafts_user_idx").on(table.userId, table.createdAt)
]);

export const supplyTables = {
  listingDrafts,
  sources,
  rawCaptures,
  listingClusters,
  listings,
  listingPhotos
};
