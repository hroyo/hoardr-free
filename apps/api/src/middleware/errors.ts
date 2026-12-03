import type { Context } from "hono";
import { HoardrDomainError, type DomainErrorCode } from "@hoardr/contracts";

const statusByCode: Record<DomainErrorCode, number> = {
  LISTING_GONE: 410,
  LISTING_STALE: 409,
  ALREADY_CLAIMED: 409,
  CAP_EXCEEDED: 402,
  TRUST_TIER_REQUIRED: 403,
  IDEMPOTENCY_CONFLICT: 409,
  POLICY_BLOCKED: 403,
  LEASE_EXPIRED: 410
};

export function errorToHttp(error: unknown, c: Context): Response {
  if (error instanceof HoardrDomainError) {
    return c.json({
      type: "domain",
      code: error.code,
      message: error.message,
      ...(error.details ? { details: error.details } : {})
    }, statusByCode[error.code] as never);
  }

  const traceId = c.get("traceId") ?? "unknown";
  console.error(JSON.stringify({ level: "error", traceId, message: error instanceof Error ? error.message : String(error) }));
  return c.json({
    type: "handler_failure",
    message: "Internal server error",
    traceId
  }, 500);
}
