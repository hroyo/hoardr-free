import { createHmac, timingSafeEqual } from "node:crypto";
import { createMiddleware } from "hono/factory";
import type { Principal } from "@hoardr/contracts";
import { getApiServices } from "../realtime/composition.js";

export type AuthVariables = {
  principal: Principal;
  credentialKind: "better_auth_session" | "oauth_bearer" | "api_key" | "internal_worker" | "webhook_hmac";
};

const publicPaths = new Set(["/health", "/openapi.json", "/mcp", "/.well-known/mcp.json", "/.well-known/oauth-protected-resource", "/login", "/consent"]);

function unauthorized(message: string): Response {
  return Response.json({ type: "untrusted_sender", message }, { status: 401 });
}

function unsignedBetterAuthSessionCookie(encodedCookie: string | undefined, secret: string | undefined): string | undefined {
  if (!encodedCookie || !secret) return undefined;
  const decoded = decodeURIComponent(encodedCookie);
  const separator = decoded.lastIndexOf(".");
  if (separator < 1) return undefined;
  const token = decoded.slice(0, separator);
  const signature = decoded.slice(separator + 1);
  const expected = createHmac("sha256", secret).update(token).digest("base64");
  const actualBuffer = Buffer.from(signature);
  const expectedBuffer = Buffer.from(expected);
  if (actualBuffer.length !== expectedBuffer.length || !timingSafeEqual(actualBuffer, expectedBuffer)) return undefined;
  return token;
}

export const senderGateMiddleware = createMiddleware<{ Variables: AuthVariables }>(async (c, next) => {
  if (publicPaths.has(c.req.path) || c.req.path.startsWith("/v1/identity/auth") || c.req.path.startsWith("/v1/identity/public/") || c.req.path.startsWith("/v1/supply/public/")) {
    await next();
    return;
  }

  const authorization = c.req.header("authorization");
  const internalToken = c.req.header("x-hoardr-internal-token");
  const apiKey = c.req.header("x-hoardr-api-key");
  const webhookSignature = c.req.header("x-hoardr-signature");
  const cookieHeader = c.req.header("cookie");
  const sessionToken = cookieHeader?.match(/(?:^|;\s*)(?:__Secure-)?better-auth\.session_token=([^;]+)/)?.[1];
  const sessionTokenHeader = c.req.header("x-hoardr-session-token");

  const bearerToken = authorization?.startsWith("Bearer ") ? authorization.slice("Bearer ".length) : undefined;
  const cronOrInternalBearer = process.env.CRON_SECRET ?? process.env.INTERNAL_WORKER_TOKEN;
  if (bearerToken && cronOrInternalBearer && bearerToken === cronOrInternalBearer) {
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

  if (internalToken) {
    const expected = process.env.INTERNAL_WORKER_TOKEN;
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

  if (authorization?.startsWith("Bearer ") || apiKey || sessionToken || sessionTokenHeader) {
    const unsignedSessionToken = unsignedBetterAuthSessionCookie(sessionToken, process.env.BETTER_AUTH_SECRET) ?? sessionTokenHeader;
    const resolution = await getApiServices().authPort.resolveSender({
      ...(authorization ? { authorizationHeader: authorization } : {}),
      ...(apiKey ? { apiKey } : {}),
      ...(unsignedSessionToken ? { sessionToken: unsignedSessionToken } : {})
    });
    if (!resolution) return unauthorized("Invalid or expired sender credential.");
    c.set("credentialKind", resolution.credentialKind === "bearer" ? "oauth_bearer" : resolution.credentialKind === "apiKey" ? "api_key" : "better_auth_session");
    c.set("principal", resolution.principal);
    await next();
    return;
  }

  if (webhookSignature) {
    return unauthorized("Webhook HMAC verification requires a route-specific raw-body verifier.");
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
