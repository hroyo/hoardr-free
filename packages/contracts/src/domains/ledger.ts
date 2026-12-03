import { z } from "zod";
import { IdempotencyKeySchema } from "../ids.js";

export const CommandReceiptStatusSchema = z.enum(["accepted", "completed", "failed"]);
export type CommandReceiptStatus = z.infer<typeof CommandReceiptStatusSchema>;

export const CommandReceiptSchema = z.object({
  callerScope: z.string().min(1),
  commandName: z.string().min(1),
  idempotencyKey: IdempotencyKeySchema,
  inputHash: z.string().min(1),
  status: CommandReceiptStatusSchema,
  responseJson: z.record(z.string(), z.unknown()).optional(),
  traceId: z.string().min(1),
  createdAt: z.iso.datetime(),
  completedAt: z.iso.datetime().optional()
});
export type CommandReceipt = z.infer<typeof CommandReceiptSchema>;

export const OutboxEventSchema = z.object({
  id: z.string().min(1),
  eventType: z.string().min(1),
  status: z.enum(["PENDING", "PUBLISHED", "DEAD_LETTER"]),
  traceId: z.string().min(1),
  payload: z.record(z.string(), z.unknown()),
  createdAt: z.iso.datetime(),
  publishedAt: z.iso.datetime().optional(),
  attempts: z.number().int().nonnegative()
});
export type OutboxEvent = z.infer<typeof OutboxEventSchema>;

export const WhyMemorySchema = z.object({
  id: z.string().min(1),
  actorId: z.string().min(1),
  subjectType: z.string().min(1),
  subjectId: z.string().min(1),
  explanation: z.string().min(1),
  evidenceJson: z.record(z.string(), z.unknown()),
  createdAt: z.iso.datetime()
});
export type WhyMemory = z.infer<typeof WhyMemorySchema>;

export const AppendOutboxInputSchema = z.object({
  idempotencyKey: IdempotencyKeySchema,
  eventType: z.string().min(1),
  traceId: z.string().min(1),
  payload: z.record(z.string(), z.unknown())
});
export type AppendOutboxInput = z.infer<typeof AppendOutboxInputSchema>;
