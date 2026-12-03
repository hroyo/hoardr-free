import { z } from "zod";
import { ClaimSchema } from "./domains/transactions.js";
import { ListingSchema } from "./domains/supply.js";
import { MatchSchema } from "./domains/demand.js";
import { JudgeReceiptSchema } from "./domains/judge.js";

const WebhookEnvelopeBase = z.object({
  id: z.string().min(1),
  traceId: z.string().min(1),
  occurredAt: z.iso.datetime(),
  lane: z.enum(["dev", "prod"]),
  payloadVersion: z.literal(1)
});

export const ListingActivatedWebhookSchema = WebhookEnvelopeBase.extend({
  type: z.literal("listing.activated"),
  payload: z.object({ listing: ListingSchema })
});
export const ListingStaleWebhookSchema = WebhookEnvelopeBase.extend({
  type: z.literal("listing.stale"),
  payload: z.object({ listing: ListingSchema })
});
export const MatchAlertedWebhookSchema = WebhookEnvelopeBase.extend({
  type: z.literal("match.alerted"),
  payload: z.object({ match: MatchSchema, listing: ListingSchema })
});
export const ClaimUpdatedWebhookSchema = WebhookEnvelopeBase.extend({
  type: z.literal("claim.updated"),
  payload: z.object({ claim: ClaimSchema })
});
export const JudgeReceiptCreatedWebhookSchema = WebhookEnvelopeBase.extend({
  type: z.literal("judge.receipt_created"),
  payload: z.object({ receipt: JudgeReceiptSchema })
});

export const WebhookEventSchema = z.discriminatedUnion("type", [
  ListingActivatedWebhookSchema,
  ListingStaleWebhookSchema,
  MatchAlertedWebhookSchema,
  ClaimUpdatedWebhookSchema,
  JudgeReceiptCreatedWebhookSchema
]);
export type WebhookEvent = z.infer<typeof WebhookEventSchema>;

export const SignedWebhookSchema = z.object({
  event: WebhookEventSchema,
  signatureAlgorithm: z.literal("HMAC-SHA256"),
  signature: z.string().min(1)
});
export type SignedWebhook = z.infer<typeof SignedWebhookSchema>;
