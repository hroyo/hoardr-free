import { z } from "zod";
import { IdempotencyKeySchema, ListingIdSchema, PolicyVersionIdSchema } from "../ids.js";

export * from "./catalog.js";

export const ConditionGradeSchema = z.enum(["new", "like_new", "good", "fair", "poor", "unknown"]);
export type ConditionGrade = z.infer<typeof ConditionGradeSchema>;

export const JudgeVerdictSchema = z.object({
  listingId: ListingIdSchema,
  policyVersionId: PolicyVersionIdSchema,
  verdict: z.enum(["keeper", "reject", "needs_review"]),
  fairValueLowCents: z.number().int().nonnegative(),
  fairValueHighCents: z.number().int().nonnegative(),
  conditionGrade: ConditionGradeSchema,
  structuredAttributesJson: z.record(z.string(), z.unknown()).default({}),
  worthExplanation: z.string().min(1),
  confidence: z.number().min(0).max(1),
  createdAt: z.iso.datetime()
});
export type JudgeVerdict = z.infer<typeof JudgeVerdictSchema>;

export const JudgeReceiptSchema = z.object({
  id: z.string().min(1),
  listingId: ListingIdSchema,
  verdict: JudgeVerdictSchema,
  deterministicChecks: z.array(z.object({
    key: z.string().min(1),
    passed: z.boolean(),
    detail: z.string().min(1)
  })),
  modelCalls: z.array(z.object({
    model: z.string().min(1),
    costCents: z.number().int().nonnegative().optional(),
    traceId: z.string().min(1)
  })).default([]),
  createdAt: z.iso.datetime()
});
export type JudgeReceipt = z.infer<typeof JudgeReceiptSchema>;

export const PolicyVersionSchema = z.object({
  id: PolicyVersionIdSchema,
  domain: z.string().min(1),
  status: z.enum(["DRAFT", "EVALUATING", "PROMOTED", "REJECTED", "ROLLED_BACK"]),
  configJson: z.record(z.string(), z.unknown()),
  createdAt: z.iso.datetime(),
  promotedAt: z.iso.datetime().optional()
});
export type PolicyVersion = z.infer<typeof PolicyVersionSchema>;

export const JudgeListingInputSchema = z.object({
  idempotencyKey: IdempotencyKeySchema,
  listingId: ListingIdSchema,
  policyVersionId: PolicyVersionIdSchema.optional()
});
export type JudgeListingInput = z.infer<typeof JudgeListingInputSchema>;

export const JudgeListingResultSchema = z.object({
  status: z.enum(["accepted", "completed", "failed"]),
  receipt: JudgeReceiptSchema.optional(),
  verifiedAt: z.iso.datetime()
});
export type JudgeListingResult = z.infer<typeof JudgeListingResultSchema>;
