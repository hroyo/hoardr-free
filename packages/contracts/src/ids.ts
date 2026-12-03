import { z } from "zod";

export const UserIdSchema = z.string().min(1).brand<"UserId">();
export type UserId = z.infer<typeof UserIdSchema>;
export const AgentIdSchema = z.string().min(1).brand<"AgentId">();
export type AgentId = z.infer<typeof AgentIdSchema>;
export const ListingIdSchema = z.string().min(1).brand<"ListingId">();
export type ListingId = z.infer<typeof ListingIdSchema>;
export const ClusterIdSchema = z.string().min(1).brand<"ClusterId">();
export type ClusterId = z.infer<typeof ClusterIdSchema>;
export const WantIdSchema = z.string().min(1).brand<"WantId">();
export type WantId = z.infer<typeof WantIdSchema>;
export const BundleIdSchema = z.string().min(1).brand<"BundleId">();
export type BundleId = z.infer<typeof BundleIdSchema>;
export const MatchIdSchema = z.string().min(1).brand<"MatchId">();
export type MatchId = z.infer<typeof MatchIdSchema>;
export const ClaimIdSchema = z.string().min(1).brand<"ClaimId">();
export type ClaimId = z.infer<typeof ClaimIdSchema>;
export const SettlementIdSchema = z.string().min(1).brand<"SettlementId">();
export type SettlementId = z.infer<typeof SettlementIdSchema>;
export const PolicyVersionIdSchema = z.string().min(1).brand<"PolicyVersionId">();
export type PolicyVersionId = z.infer<typeof PolicyVersionIdSchema>;
export const CampaignIdSchema = z.string().min(1).brand<"CampaignId">();
export type CampaignId = z.infer<typeof CampaignIdSchema>;
export const IdempotencyKeySchema = z.string().min(8).max(255).brand<"IdempotencyKey">();
export type IdempotencyKey = z.infer<typeof IdempotencyKeySchema>;

export const brandedIdSchemas = {
  user: UserIdSchema,
  agent: AgentIdSchema,
  listing: ListingIdSchema,
  cluster: ClusterIdSchema,
  want: WantIdSchema,
  bundle: BundleIdSchema,
  match: MatchIdSchema,
  claim: ClaimIdSchema,
  settlement: SettlementIdSchema,
  policyVersion: PolicyVersionIdSchema,
  campaign: CampaignIdSchema,
  idempotencyKey: IdempotencyKeySchema
} as const;
