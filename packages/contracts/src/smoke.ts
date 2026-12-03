import { z } from "zod";
import { IdempotencyKeySchema } from "./ids.js";

export const Wave0SmokeInputSchema = z.object({
  idempotencyKey: IdempotencyKeySchema,
  text: z.string().min(1).max(280)
});
export type Wave0SmokeInput = z.infer<typeof Wave0SmokeInputSchema>;

export const Wave0SmokeResultSchema = z.object({
  status: z.enum(["accepted", "completed", "failed"]),
  echo: z.string().min(1),
  principalActorId: z.string().min(1),
  traceId: z.string().min(1),
  verifiedAt: z.iso.datetime()
});
export type Wave0SmokeResult = z.infer<typeof Wave0SmokeResultSchema>;
