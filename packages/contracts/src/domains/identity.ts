import { z } from "zod";
import { AgentIdSchema, IdempotencyKeySchema, UserIdSchema } from "../ids.js";
import { ActorTypeSchema } from "../principal.js";

export const TrustTierSchema = z.number().int().min(0).max(5);
export type TrustTier = z.infer<typeof TrustTierSchema>;

export const UserSchema = z.object({
  id: UserIdSchema,
  email: z.email(),
  handle: z.string().min(2).max(40).optional(),
  displayName: z.string().min(1).max(120).optional(),
  trustTier: TrustTierSchema,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime()
});
export type User = z.infer<typeof UserSchema>;

export const AgentSchema = z.object({
  id: AgentIdSchema,
  ownerUserId: UserIdSchema.optional(),
  name: z.string().min(1),
  actorType: z.literal("agent"),
  scopes: z.array(z.string().min(1)),
  apiSpendCapCents: z.number().int().nonnegative().optional(),
  commerceSpendCapCents: z.number().int().nonnegative().optional(),
  trustTier: TrustTierSchema,
  status: z.enum(["ACTIVE", "REVOKED", "EXPIRED"]),
  createdAt: z.iso.datetime()
});
export type Agent = z.infer<typeof AgentSchema>;

export const DelegationSchema = z.object({
  agentId: AgentIdSchema,
  userId: UserIdSchema,
  scopes: z.array(z.string().min(1)),
  apiSpendCapCents: z.number().int().nonnegative().optional(),
  commerceSpendCapCents: z.number().int().nonnegative().optional(),
  expiresAt: z.iso.datetime().optional(),
  status: z.enum(["ACTIVE", "REVOKED", "EXPIRED"])
});
export type Delegation = z.infer<typeof DelegationSchema>;

export const CreateAgentInputSchema = z.object({
  idempotencyKey: IdempotencyKeySchema,
  ownerUserId: UserIdSchema,
  name: z.string().min(1),
  scopes: z.array(z.string().min(1)).min(1),
  apiSpendCapCents: z.number().int().nonnegative().optional(),
  commerceSpendCapCents: z.number().int().nonnegative().optional()
});
export type CreateAgentInput = z.infer<typeof CreateAgentInputSchema>;

export const CreateAgentResultSchema = z.object({
  status: z.enum(["accepted", "completed", "failed"]),
  agent: AgentSchema.optional(),
  verifiedAt: z.iso.datetime()
});
export type CreateAgentResult = z.infer<typeof CreateAgentResultSchema>;

export const ResolvePrincipalInputSchema = z.object({
  actorType: ActorTypeSchema.optional(),
  authorizationHeader: z.string().min(1).optional(),
  sessionToken: z.string().min(1).optional(),
  apiKey: z.string().min(1).optional(),
  internalWorkerToken: z.string().min(1).optional()
});
export type ResolvePrincipalInput = z.infer<typeof ResolvePrincipalInputSchema>;
