import { z } from "zod";

export const DomainErrorCodeSchema = z.enum([
  "LISTING_GONE",
  "LISTING_STALE",
  "ALREADY_CLAIMED",
  "CAP_EXCEEDED",
  "TRUST_TIER_REQUIRED",
  "IDEMPOTENCY_CONFLICT",
  "POLICY_BLOCKED",
  "LEASE_EXPIRED"
]);
export type DomainErrorCode = z.infer<typeof DomainErrorCodeSchema>;

export const DomainErrorSchema = z.object({
  type: z.literal("domain"),
  code: DomainErrorCodeSchema,
  message: z.string().min(1),
  details: z.record(z.string(), z.unknown()).optional()
});
export type DomainError = z.infer<typeof DomainErrorSchema>;

export const BoundaryErrorSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("untrusted_sender"),
    message: z.string().min(1)
  }),
  z.object({
    type: z.literal("invalid_arguments"),
    message: z.string().min(1),
    fieldErrors: z.record(z.string(), z.array(z.string()))
  }),
  DomainErrorSchema,
  z.object({
    type: z.literal("handler_failure"),
    message: z.string().min(1),
    traceId: z.string().min(1)
  }),
  z.object({
    type: z.literal("transport_failure"),
    message: z.string().min(1)
  })
]);
export type BoundaryError = z.infer<typeof BoundaryErrorSchema>;

export class HoardrDomainError extends Error {
  readonly code: DomainErrorCode;
  readonly details?: Record<string, unknown> | undefined;

  constructor(code: DomainErrorCode, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = "HoardrDomainError";
    this.code = code;
    this.details = details;
  }
}
