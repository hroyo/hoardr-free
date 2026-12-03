import { z } from "zod";
import { UserIdSchema } from "./ids.js";

export const ActorTypeSchema = z.enum(["human", "agent", "system"]);
export type ActorType = z.infer<typeof ActorTypeSchema>;

export const PrincipalSchema = z.object({
  actorId: z.string().min(1),
  actorType: ActorTypeSchema,
  onBehalfOfUserId: UserIdSchema.optional(),
  scopes: z.array(z.string().min(1)).readonly(),
  apiSpendCapCents: z.number().int().nonnegative().optional(),
  commerceSpendCapCents: z.number().int().nonnegative().optional(),
  trustTier: z.number().int().min(0).max(5)
});
export type Principal = z.infer<typeof PrincipalSchema>;

export const SenderResolutionSchema = z.object({
  principal: PrincipalSchema,
  credentialKind: z.enum(["better_auth_session", "oauth_bearer", "api_key", "internal_worker", "webhook_hmac"]),
  credentialId: z.string().min(1).optional()
});
export type SenderResolution = z.infer<typeof SenderResolutionSchema>;
