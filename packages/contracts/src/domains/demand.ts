import { z } from "zod";
import { BundleIdSchema, IdempotencyKeySchema, ListingIdSchema, MatchIdSchema, UserIdSchema, WantIdSchema } from "../ids.js";

export const WantStatusSchema = z.enum(["ACTIVE", "PAUSED", "FILLED", "WITHDRAWN"]);
export type WantStatus = z.infer<typeof WantStatusSchema>;

export const MandateSchema = z.object({
  pickupWindows: z.array(z.object({
    startsAt: z.iso.datetime(),
    endsAt: z.iso.datetime()
  })).default([]),
  maxDistanceMeters: z.number().int().positive().optional(),
  conditionFloor: z.enum(["new", "like_new", "good", "fair", "poor", "unknown"]).optional(),
  autoCommitMaxPriceCents: z.number().int().nonnegative().default(0),
  escalationChannel: z.enum(["push", "email", "webhook", "none"]).default("push"),
  exclusions: z.array(z.string().min(1)).default([])
}).catchall(z.unknown());
export type Mandate = z.infer<typeof MandateSchema>;

export const WantSchema = z.object({
  id: WantIdSchema,
  userId: UserIdSchema,
  query: z.string().min(1),
  category: z.string().min(1).optional(),
  status: WantStatusSchema,
  strictnessTier: z.enum(["chill", "picky", "full_raccoon"]),
  maxPriceCents: z.number().int().nonnegative().default(0),
  mandateJson: MandateSchema,
  bundleId: BundleIdSchema.optional(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime()
});
export type Want = z.infer<typeof WantSchema>;

export const MatchStatusSchema = z.enum([
  "CANDIDATE",
  "REVALIDATING",
  "ALERTED",
  "DROPPED_STALE",
  "CLAIM_PENDING",
  "PASSED",
  "EXPIRED"
]);
export type MatchStatus = z.infer<typeof MatchStatusSchema>;

export const MatchSchema = z.object({
  id: MatchIdSchema,
  wantId: WantIdSchema,
  listingId: ListingIdSchema,
  status: MatchStatusSchema,
  score: z.number().min(0).max(1),
  worthExplanation: z.string().min(1),
  distanceMeters: z.number().int().nonnegative().optional(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime()
});
export type Match = z.infer<typeof MatchSchema>;

export const DeclareWantInputSchema = z.object({
  idempotencyKey: IdempotencyKeySchema,
  userId: UserIdSchema,
  query: z.string().min(1),
  category: z.string().min(1).optional(),
  strictnessTier: z.enum(["chill", "picky", "full_raccoon"]).default("picky"),
  maxPriceCents: z.number().int().nonnegative().default(0),
  mandateJson: MandateSchema,
  bundleId: BundleIdSchema.optional()
});
export type DeclareWantInput = z.infer<typeof DeclareWantInputSchema>;

export const DeclareWantResultSchema = z.object({
  status: z.enum(["accepted", "completed", "failed"]),
  want: WantSchema.optional(),
  verifiedAt: z.iso.datetime()
});
export type DeclareWantResult = z.infer<typeof DeclareWantResultSchema>;
