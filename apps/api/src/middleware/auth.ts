import { createMiddleware } from "hono/factory";
import type { Principal } from "@hoardr/contracts";

export type AuthVariables = {
  principal: Principal;
  credentialKind: "better_auth_session" | "oauth_bearer" | "api_key" | "internal_worker" | "webhook_hmac";
};

const publicPaths = new Set(["/health", "/openapi.json", "/mcp", "/.well-known/oauth-protected-resource"]);

function unauthorized(message: string): Response {
  return Response.json({ type: "untrusted_sender", message }, { status: 401 });
}

export const senderGateMiddleware = createMiddleware<{ Variables: AuthVariables }>(async (c, next) => {
  if (publicPaths.has(c.req.path)) {
    await next();
    return;
  }

  const authorization = c.req.header("authorization");
  const internalToken = c.req.header("x-hoardr-internal-token");
  const apiKey = c.req.header("x-hoardr-api-key");
  const webhookSignature = c.req.header("x-hoardr-signature");
  const sessionCookie = c.req.header("cookie")?.includes("better-auth");

  if (internalToken) {
    const expected = process.env.INTERNAL_WORKER_TOKEN ?? (process.env.NODE_ENV === "test" ? "test-internal-token" : undefined);
    if (expected && internalToken === expected) {
      c.set("credentialKind", "internal_worker");
      c.set("principal", {
        actorId: "internal-worker",
        actorType: "system",
        scopes: ["*"],
        trustTier: 5
      });
      await next();
      return;
    }
    return unauthorized("Invalid internal worker token.");
  }

  if (authorization?.startsWith("Bearer ")) {
    return unauthorized("OAuth bearer token verification is wired at the boundary but requires the Wave 1 identity adapter.");
  }

  if (apiKey) {
    return unauthorized("Scoped API key verification is wired at the boundary but requires the Wave 1 identity adapter.");
  }

  if (webhookSignature) {
    return unauthorized("Webhook HMAC verification is wired at the boundary but requires the Wave 1 realtime adapter.");
  }

  if (sessionCookie) {
    return unauthorized("Better Auth session verification is wired at the boundary but requires the Wave 1 identity adapter.");
  }

  return unauthorized("Missing sender credential.");
});

export function requireScope(scope: string) {
  return createMiddleware<{ Variables: AuthVariables }>(async (c, next) => {
    const principal = c.get("principal");
    if (!principal?.scopes.includes("*") && !principal?.scopes.includes(scope)) {
      return c.json({ type: "untrusted_sender", message: `Missing required scope: ${scope}` }, 403);
    }
    await next();
  });
}
