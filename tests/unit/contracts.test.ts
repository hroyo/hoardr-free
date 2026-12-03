import { describe, expect, it } from "vitest";
import {
  BoundaryErrorSchema,
  HoardrDomainError,
  IdempotencyKeySchema,
  PrincipalSchema,
  UserIdSchema,
  Wave0SmokeInputSchema,
  type UserId
} from "@hoardr/contracts";

describe("frozen contracts", () => {
  it("validates branded ids and the unified Principal", () => {
    const userId = UserIdSchema.parse("user_123") satisfies UserId;
    const principal = PrincipalSchema.parse({
      actorId: "agent_123",
      actorType: "agent",
      onBehalfOfUserId: userId,
      scopes: ["want:write"],
      apiSpendCapCents: 500,
      commerceSpendCapCents: 0,
      trustTier: 3
    });
    expect(principal.scopes).toEqual(["want:write"]);
    expect(IdempotencyKeySchema.safeParse("short").success).toBe(false);
  });

  it("round-trips boundary errors and typed domain errors", () => {
    const error = new HoardrDomainError("IDEMPOTENCY_CONFLICT", "same key, different input", { command: "smoke" });
    expect(error.code).toBe("IDEMPOTENCY_CONFLICT");
    expect(BoundaryErrorSchema.parse({ type: "domain", code: error.code, message: error.message, details: error.details }).type).toBe("domain");
  });

  it("keeps the Wave 0 smoke command forward-compatible but strict", () => {
    expect(Wave0SmokeInputSchema.parse({ idempotencyKey: "smoke-key-1", text: "hello" }).text).toBe("hello");
    expect(Wave0SmokeInputSchema.safeParse({ idempotencyKey: "smoke-key-1", text: "" }).success).toBe(false);
  });
});
