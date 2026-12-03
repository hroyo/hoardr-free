import { z } from "zod";
import { CampaignIdSchema, ClaimIdSchema, IdempotencyKeySchema, ListingIdSchema, SettlementIdSchema, UserIdSchema, WantIdSchema } from "../ids.js";

export const ClaimStatusSchema = z.enum([
  "PROPOSED",
  "AWAITING_APPROVAL",
  "RESERVED",
  "CONTACTING",
  "FULFILLED",
  "RELEASED",
  "FAILED",
  "DISPUTED"
]);
export type ClaimStatus = z.infer<typeof ClaimStatusSchema>;

export const ClaimSchema = z.object({
  id: ClaimIdSchema,
  listingId: ListingIdSchema,
  claimantUserId: UserIdSchema,
  wantId: WantIdSchema.optional(),
  settlementId: SettlementIdSchema.optional(),
  status: ClaimStatusSchema,
  quantity: z.number().int().positive().default(1),
  leaseExpiresAt: z.iso.datetime().optional(),
  approvedAt: z.iso.datetime().optional(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime()
});
export type Claim = z.infer<typeof ClaimSchema>;

export const SettlementSchema = z.object({
  id: SettlementIdSchema,
  claimId: ClaimIdSchema,
  amountCents: z.number().int().nonnegative().default(0),
  currency: z.literal("USD").default("USD"),
  status: z.enum(["pending", "authorized", "captured", "released", "failed"]),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime()
});
export type Settlement = z.infer<typeof SettlementSchema>;

export const ExchangeTurnTextSchema = z.object({
  type: z.literal("text"),
  text: z.string().min(1).max(4_000)
});
export const ExchangeTurnProposalSchema = z.object({
  type: z.literal("proposal"),
  priceCents: z.number().int().nonnegative(),
  quantity: z.number().int().positive().default(1),
  pickupWindow: z.object({ startsAt: z.iso.datetime(), endsAt: z.iso.datetime() }).optional(),
  note: z.string().max(1_000).optional()
});
export const ExchangeTurnCounterSchema = z.object({
  type: z.literal("counter"),
  priceCents: z.number().int().nonnegative(),
  quantity: z.number().int().positive().default(1),
  pickupWindow: z.object({ startsAt: z.iso.datetime(), endsAt: z.iso.datetime() }).optional(),
  note: z.string().max(1_000).optional()
});
export const ExchangeTurnAcceptSchema = z.object({
  type: z.literal("accept"),
  acceptedPriceCents: z.number().int().nonnegative(),
  quantity: z.number().int().positive().default(1)
});
export const ExchangeTurnHandoffConfirmSchema = z.object({
  type: z.literal("handoff_confirm"),
  confirmedAt: z.iso.datetime(),
  confirmationCode: z.string().min(1).optional()
});
export const ExchangeTurnNeedsInputSchema = z.object({
  type: z.literal("needs_input"),
  question: z.string().min(1).max(1_000),
  choices: z.array(z.string().min(1)).default([])
});

export const ExchangeTurnPayloadSchema = z.discriminatedUnion("type", [
  ExchangeTurnTextSchema,
  ExchangeTurnProposalSchema,
  ExchangeTurnCounterSchema,
  ExchangeTurnAcceptSchema,
  ExchangeTurnHandoffConfirmSchema,
  ExchangeTurnNeedsInputSchema
]);
export type ExchangeTurnPayload = z.infer<typeof ExchangeTurnPayloadSchema>;

export const ExchangeTurnSchema = z.object({
  id: z.string().min(1),
  threadId: z.string().min(1),
  claimId: ClaimIdSchema,
  actorId: z.string().min(1),
  payload: ExchangeTurnPayloadSchema,
  createdAt: z.iso.datetime()
});
export type ExchangeTurn = z.infer<typeof ExchangeTurnSchema>;

export const ClaimListingInputSchema = z.object({
  idempotencyKey: IdempotencyKeySchema,
  listingId: ListingIdSchema,
  claimantUserId: UserIdSchema,
  wantId: WantIdSchema.optional(),
  quantity: z.number().int().positive().default(1),
  expectedListingVersion: z.number().int().nonnegative().optional()
});
export type ClaimListingInput = z.infer<typeof ClaimListingInputSchema>;

export const ClaimListingResultSchema = z.object({
  status: z.enum(["accepted", "completed", "failed"]),
  claim: ClaimSchema.optional(),
  leaseExpiresAt: z.iso.datetime().optional(),
  verifiedAt: z.iso.datetime()
});
export type ClaimListingResult = z.infer<typeof ClaimListingResultSchema>;

export const PostExchangeTurnInputSchema = z.object({
  idempotencyKey: IdempotencyKeySchema,
  claimId: ClaimIdSchema,
  payload: ExchangeTurnPayloadSchema
});
export type PostExchangeTurnInput = z.infer<typeof PostExchangeTurnInputSchema>;

export const CampaignSchema = z.object({
  id: CampaignIdSchema,
  buyerUserId: UserIdSchema,
  title: z.string().min(1),
  quantityTotal: z.number().int().positive(),
  quantityRemaining: z.number().int().nonnegative(),
  budgetPoolId: z.string().min(1),
  status: z.enum(["draft", "active", "paused", "completed", "cancelled"]),
  targetingJson: z.record(z.string(), z.unknown()).default({}),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime()
});
export type Campaign = z.infer<typeof CampaignSchema>;

export const MeteringChargeSchema = z.object({
  id: z.string().min(1),
  campaignId: CampaignIdSchema.optional(),
  actorId: z.string().min(1),
  chargeKind: z.enum(["api_query", "campaign_distribution", "judge escalation", "redemption"]),
  amountCents: z.number().int().nonnegative(),
  idempotencyKey: IdempotencyKeySchema,
  createdAt: z.iso.datetime()
});
export type MeteringCharge = z.infer<typeof MeteringChargeSchema>;

export const RedeemVoucherInputSchema = z.object({
  idempotencyKey: IdempotencyKeySchema,
  campaignId: CampaignIdSchema,
  claimantUserId: UserIdSchema,
  voucherCode: z.string().min(1)
});
export type RedeemVoucherInput = z.infer<typeof RedeemVoucherInputSchema>;
