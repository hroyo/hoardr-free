import { z } from "zod";
import { IdempotencyKeySchema, UserIdSchema } from "../ids.js";

export const CityZoneSchema = z.object({
  id: z.string().min(1),
  city: z.string().min(1),
  region: z.string().min(1),
  country: z.string().min(2).max(2),
  status: z.enum(["SEEDING", "THRESHOLD_MET", "ACTIVE", "PAUSED"]),
  centerLatitude: z.number().min(-90).max(90).optional(),
  centerLongitude: z.number().min(-180).max(180).optional(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime()
});
export type CityZone = z.infer<typeof CityZoneSchema>;

export const WaitlistEntrySchema = z.object({
  id: z.string().min(1),
  cityZoneId: z.string().min(1),
  userId: UserIdSchema.optional(),
  email: z.email(),
  role: z.enum(["recipient", "giver", "buyer", "agent_developer"]),
  createdAt: z.iso.datetime()
});
export type WaitlistEntry = z.infer<typeof WaitlistEntrySchema>;

export const JoinWaitlistInputSchema = z.object({
  idempotencyKey: IdempotencyKeySchema,
  cityZoneId: z.string().min(1),
  email: z.email(),
  role: z.enum(["recipient", "giver", "buyer", "agent_developer"]).default("recipient")
});
export type JoinWaitlistInput = z.infer<typeof JoinWaitlistInputSchema>;

export const JoinWaitlistResultSchema = z.object({
  status: z.enum(["accepted", "completed", "failed"]),
  entry: WaitlistEntrySchema.optional(),
  verifiedAt: z.iso.datetime()
});
export type JoinWaitlistResult = z.infer<typeof JoinWaitlistResultSchema>;
