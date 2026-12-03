import { z } from "zod";
import { ClusterIdSchema, IdempotencyKeySchema, ListingIdSchema, UserIdSchema } from "../ids.js";

export const PricingModeSchema = z.enum(["free", "fixed", "auction"]);
export type PricingMode = z.infer<typeof PricingModeSchema>;

export const ListingStatusSchema = z.enum([
  "INGESTED",
  "PREFILTERED_OUT",
  "JUDGING",
  "ACTIVE",
  "REJECTED",
  "STALE",
  "GONE",
  "CLAIMED",
  "EXPIRED"
]);
export type ListingStatus = z.infer<typeof ListingStatusSchema>;

export const ListingSourceSchema = z.object({
  id: z.string().min(1),
  kind: z.enum(["first_party", "craigslist", "freecycle", "reddit", "agent_posted", "promoter_campaign", "other"]),
  externalKey: z.string().min(1).optional(),
  url: z.url().optional(),
  enabled: z.boolean(),
  createdAt: z.iso.datetime()
});
export type ListingSource = z.infer<typeof ListingSourceSchema>;

export const ListingSchema = z.object({
  id: ListingIdSchema,
  clusterId: ClusterIdSchema,
  sourceId: z.string().min(1),
  ownerUserId: UserIdSchema.optional(),
  title: z.string().min(1),
  description: z.string().default(""),
  category: z.string().min(1).optional(),
  pricingMode: PricingModeSchema.default("free"),
  askPriceCents: z.number().int().nonnegative().default(0),
  quantityTotal: z.number().int().positive().default(1),
  quantityRemaining: z.number().int().nonnegative().default(1),
  status: ListingStatusSchema,
  neighborhood: z.string().min(1).optional(),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  imageKeys: z.array(z.string().min(1)).default([]),
  attributesJson: z.record(z.string(), z.unknown()).default({}),
  lastSeenAt: z.iso.datetime(),
  freshUntil: z.iso.datetime(),
  verifiedAt: z.iso.datetime().optional(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime()
});
export type Listing = z.infer<typeof ListingSchema>;

export const ListingClusterSchema = z.object({
  id: ClusterIdSchema,
  canonicalListingId: ListingIdSchema.optional(),
  dedupeKeysJson: z.record(z.string(), z.unknown()).default({}),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime()
});
export type ListingCluster = z.infer<typeof ListingClusterSchema>;

export const IngestListingInputSchema = z.object({
  idempotencyKey: IdempotencyKeySchema,
  sourceId: z.string().min(1),
  externalKey: z.string().min(1).optional(),
  url: z.url().optional(),
  title: z.string().min(1),
  description: z.string().default(""),
  category: z.string().min(1).optional(),
  pricingMode: PricingModeSchema.default("free"),
  askPriceCents: z.number().int().nonnegative().default(0),
  quantity: z.number().int().positive().default(1),
  neighborhood: z.string().min(1).optional(),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  imageKeys: z.array(z.string().min(1)).default([]),
  attributesJson: z.record(z.string(), z.unknown()).default({}),
  observedAt: z.iso.datetime()
});
export type IngestListingInput = z.infer<typeof IngestListingInputSchema>;

export const IngestListingResultSchema = z.object({
  status: z.enum(["accepted", "completed", "failed"]),
  listingId: ListingIdSchema.optional(),
  clusterId: ClusterIdSchema.optional(),
  verifiedAt: z.iso.datetime()
});
export type IngestListingResult = z.infer<typeof IngestListingResultSchema>;

export const RevalidateListingInputSchema = z.object({
  idempotencyKey: IdempotencyKeySchema,
  listingId: ListingIdSchema
});
export type RevalidateListingInput = z.infer<typeof RevalidateListingInputSchema>;

export const RevalidateListingResultSchema = z.object({
  status: z.enum(["accepted", "completed", "failed"]),
  listingStatus: ListingStatusSchema,
  verifiedAt: z.iso.datetime()
});
export type RevalidateListingResult = z.infer<typeof RevalidateListingResultSchema>;

export const SearchListingsInputSchema = z.object({
  query: z.string().optional(),
  status: z.array(ListingStatusSchema).default(["ACTIVE"]),
  limit: z.number().int().min(1).max(100).default(20),
  cursor: z.string().optional()
});
export type SearchListingsInput = z.infer<typeof SearchListingsInputSchema>;
