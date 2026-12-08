import { Hono, type Context } from "hono";
import { z, ZodError } from "zod";
import { CreateAgentInputSchema, DelegationSchema, ResolvePrincipalInputSchema } from "@hoardr/contracts";
import type { AuthVariables } from "../middleware/auth.js";
import type { TraceVariables } from "../middleware/trace.js";
import { getApiServices } from "../realtime/composition.js";

type Variables = AuthVariables & TraceVariables;
const routes = new Hono<{ Variables: Variables }>();

function invalid(error: ZodError): Response {
  return Response.json({ type: "invalid_arguments", message: "Request body failed contract validation.", issues: error.issues }, { status: 400 });
}

type ApiContext = Context<{ Variables: Variables }>;

function requireScope(c: ApiContext, scope: string): boolean {
  const principal = c.get("principal");
  return principal.scopes.includes("*") || principal.scopes.includes(scope);
}

function forbidden(c: ApiContext, scope: string) {
  return c.json({ type: "untrusted_sender", message: `Missing required scope: ${scope}` }, 403);
}

function isInternalWorker(c: ApiContext): boolean {
  return c.get("credentialKind") === "internal_worker";
}

function internalOnly(c: ApiContext) {
  return c.json({ type: "untrusted_sender", message: "This identity operation requires an internal worker credential." }, 403);
}

function canGrantScopes(c: ApiContext, scopes: string[]): boolean {
  if (isInternalWorker(c)) return true;
  const principal = c.get("principal");
  return scopes.every((scope) => principal.scopes.includes(scope));
}

function scopeGrantForbidden(c: ApiContext) {
  return c.json({ type: "untrusted_sender", message: "Credentials may only grant scopes already present on the caller principal." }, 403);
}

async function canManageAgent(c: ApiContext, agentId: string): Promise<boolean> {
  if (isInternalWorker(c)) return true;
  const principal = c.get("principal");
  if (principal.actorType === "agent") return principal.actorId === agentId;
  if (principal.actorType !== "human") return false;
  const agent = await getApiServices().identity.getAgent(agentId);
  return agent?.ownerUserId === principal.actorId;
}

async function canManageIdentityTarget(c: ApiContext, input: { agentId?: string | undefined; userId?: string | undefined }): Promise<boolean> {
  if (isInternalWorker(c)) return true;
  if (!!input.agentId === !!input.userId) return false;
  const principal = c.get("principal");
  if (input.userId) return principal.actorType === "human" && principal.actorId === input.userId;
  return input.agentId ? canManageAgent(c, input.agentId) : false;
}

function targetForbidden(c: ApiContext) {
  return c.json({ type: "untrusted_sender", message: "Credential cannot manage the requested identity target." }, 403);
}

async function parseBody<T>(c: ApiContext, schema: z.ZodType<T>): Promise<T | Response> {
  try {
    return schema.parse(await c.req.json());
  } catch (error) {
    if (error instanceof ZodError) return invalid(error);
    throw error;
  }
}

routes.get("/public/auth-capabilities", (c) => {
  const services = getApiServices();
  return c.json({
    methods: {
      email: true,
      google: Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET),
      apple: Boolean(process.env.APPLE_CLIENT_ID && process.env.APPLE_TEAM_ID && process.env.APPLE_KEY_ID && process.env.APPLE_PRIVATE_KEY && process.env.APPLE_APP_BUNDLE_IDENTIFIER),
      phoneNumber: services.phoneAuthEnabled
    }
  }, 200, { "Cache-Control": "no-store" });
});

// Deliberately unauthenticated: the email-first auth flow branches on whether
// the account exists (sign-in vs create). This is a documented enumeration
// trade-off — low-stakes consumer accounts, single-index lookup, no-store.
routes.get("/public/email-account", async (c) => {
  const email = (c.req.query("email") ?? "").trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    return c.json({ type: "invalid_arguments", message: "A valid email query parameter is required." }, 400);
  }
  const rows = await getApiServices().client.sql<{ id: string }[]>`select id from users where lower(email) = ${email} limit 1`;
  return c.json({ exists: rows.length > 0 }, 200, { "Cache-Control": "no-store" });
});

routes.all("/auth/*", async (c) => getApiServices().betterAuth.handler(c.req.raw));

routes.post("/resolve-principal", async (c) => {
  const input = await parseBody(c, ResolvePrincipalInputSchema);
  if (input instanceof Response) return input;
  const resolution = await getApiServices().authPort.resolveSender({
    ...(input.authorizationHeader ? { authorizationHeader: input.authorizationHeader } : {}),
    ...(input.sessionToken ? { sessionToken: input.sessionToken } : {}),
    ...(input.apiKey ? { apiKey: input.apiKey } : {}),
    ...(input.internalWorkerToken ? { internalWorkerToken: input.internalWorkerToken } : {})
  });
  if (!resolution) return c.json({ type: "untrusted_sender", message: "Credential did not resolve to a principal." }, 401);
  return c.json({ principal: resolution.principal, credentialKind: resolution.credentialKind }, 200);
});

routes.post("/agents", async (c) => {
  if (!requireScope(c, "identity:write")) return forbidden(c, "identity:write");
  const input = await parseBody(c, CreateAgentInputSchema);
  if (input instanceof Response) return input;
  if (!canGrantScopes(c, input.scopes)) return scopeGrantForbidden(c);
  if (!isInternalWorker(c)) {
    const principal = c.get("principal");
    if (principal.actorType !== "human" || input.ownerUserId !== principal.actorId) return targetForbidden(c);
  }
  const services = getApiServices();
  const result = await services.runDomainCommand({
    callerScope: c.get("principal").actorId,
    commandName: "identity.agent.create",
    idempotencyKey: input.idempotencyKey,
    commandInput: input,
    eventType: "identity.agent.registered",
    eventPayload: (response) => ({
      agentId: (response.agent as { id?: string }).id,
      ownerUserId: input.ownerUserId,
      occurredAt: new Date().toISOString()
    }),
    execute: async (tx) => ({ agent: await tx.identity.registerAgent(input) })
  });
  return c.json({ status: "completed", ...(result.response as { agent?: unknown }), verifiedAt: new Date().toISOString() }, 200);
});

routes.post("/agents/revoke", async (c) => {
  if (!requireScope(c, "identity:write")) return forbidden(c, "identity:write");
  const schema = z.object({ agentId: z.string().min(1), idempotencyKey: z.string().min(8) });
  const input = await parseBody(c, schema);
  if (input instanceof Response) return input;
  const services = getApiServices();
  await services.runDomainCommand({
    callerScope: c.get("principal").actorId,
    commandName: "identity.agent.revoke",
    idempotencyKey: input.idempotencyKey,
    commandInput: input,
    eventType: "identity.agent.revoked",
    eventPayload: () => ({ agentId: input.agentId, occurredAt: new Date().toISOString() }),
    execute: async (tx) => {
      await tx.identity.revokeAgent(input.agentId);
      return { revoked: true };
    }
  });
  return c.json({ status: "completed", revoked: true }, 200);
});

const delegationInput = DelegationSchema.extend({
  idempotencyKey: z.string().min(8),
  deliveryChannel: z.enum(["push", "webhook", "poll"]).optional()
});

routes.post("/delegations", async (c) => {
  if (!requireScope(c, "identity:write")) return forbidden(c, "identity:write");
  const input = await parseBody(c, delegationInput);
  if (input instanceof Response) return input;
  if (!canGrantScopes(c, input.scopes)) return scopeGrantForbidden(c);
  if (!isInternalWorker(c)) {
    const principal = c.get("principal");
    if (principal.actorType !== "human" || input.userId !== principal.actorId) return targetForbidden(c);
  }
  const services = getApiServices();
  await services.runDomainCommand({
    callerScope: c.get("principal").actorId,
    commandName: "identity.delegation.create",
    idempotencyKey: input.idempotencyKey,
    commandInput: input,
    eventType: "identity.delegation.granted",
    eventPayload: () => ({ agentId: input.agentId, userId: input.userId, occurredAt: new Date().toISOString() }),
    execute: async (tx) => {
      await tx.identity.delegate({
        agentId: input.agentId,
        userId: input.userId,
        scopes: input.scopes,
        status: input.status,
        ...(input.apiSpendCapCents !== undefined ? { apiSpendCapCents: input.apiSpendCapCents } : {}),
        ...(input.commerceSpendCapCents !== undefined ? { commerceSpendCapCents: input.commerceSpendCapCents } : {}),
        ...(input.expiresAt !== undefined ? { expiresAt: input.expiresAt } : {}),
        ...(input.deliveryChannel !== undefined ? { deliveryChannel: input.deliveryChannel } : {})
      });
      return { delegated: true };
    }
  });
  return c.json({ status: "completed", delegated: true }, 200);
});

routes.post("/delegations/revoke", async (c) => {
  if (!requireScope(c, "identity:write")) return forbidden(c, "identity:write");
  const schema = z.object({ agentId: z.string().min(1), userId: z.string().min(1), idempotencyKey: z.string().min(8) });
  const input = await parseBody(c, schema);
  if (input instanceof Response) return input;
  if (!isInternalWorker(c)) {
    const principal = c.get("principal");
    if (principal.actorType !== "human" || input.userId !== principal.actorId) return targetForbidden(c);
  }
  const services = getApiServices();
  await services.runDomainCommand({
    callerScope: c.get("principal").actorId,
    commandName: "identity.delegation.revoke",
    idempotencyKey: input.idempotencyKey,
    commandInput: input,
    eventType: "identity.delegation.revoked",
    eventPayload: () => ({ agentId: input.agentId, userId: input.userId, occurredAt: new Date().toISOString() }),
    execute: async (tx) => {
      await tx.identity.revokeDelegation(input.agentId, input.userId);
      return { revoked: true };
    }
  });
  return c.json({ status: "completed", revoked: true }, 200);
});

const mintKeyInput = z.object({
  idempotencyKey: z.string().min(8),
  agentId: z.string().min(1).optional(),
  userId: z.string().min(1).optional(),
  scopes: z.array(z.string().min(1)).min(1),
  expiresAt: z.iso.datetime().optional()
});

routes.post("/api-keys", async (c) => {
  if (!requireScope(c, "identity:write")) return forbidden(c, "identity:write");
  const input = await parseBody(c, mintKeyInput);
  if (input instanceof Response) return input;
  if (!canGrantScopes(c, input.scopes)) return scopeGrantForbidden(c);
  if (!(await canManageIdentityTarget(c, input))) return targetForbidden(c);
  const services = getApiServices();
  const result = await services.ledger.executeIdempotent({
    callerScope: c.get("principal").actorId,
    commandName: "identity.api_key.mint",
    idempotencyKey: input.idempotencyKey,
    commandInput: input,
    execute: async () => services.identity.mintApiKey({
      ...(input.agentId ? { agentId: input.agentId } : {}),
      ...(input.userId ? { userId: input.userId } : {}),
      scopes: input.scopes,
      ...(input.expiresAt ? { expiresAt: new Date(input.expiresAt) } : {})
    }) as unknown as Record<string, unknown>
  });
  return c.json({ status: "completed", ...(result.response as { id: string; secret: string }), secretDisplayedOnce: true }, 200);
});

routes.post("/api-keys/revoke", async (c) => {
  if (!requireScope(c, "identity:write")) return forbidden(c, "identity:write");
  const schema = z.object({ id: z.string().min(1), idempotencyKey: z.string().min(8) });
  const input = await parseBody(c, schema);
  if (input instanceof Response) return input;
  const services = getApiServices();
  const key = await services.identity.getApiKey(input.id);
  if (!key || !(await canManageIdentityTarget(c, { ...(key.agentId ? { agentId: key.agentId } : {}), ...(key.userId ? { userId: key.userId } : {}) }))) return targetForbidden(c);
  await services.ledger.executeIdempotent({
    callerScope: c.get("principal").actorId,
    commandName: "identity.api_key.revoke",
    idempotencyKey: input.idempotencyKey,
    commandInput: input,
    execute: async () => {
      await services.identity.revokeApiKey(input.id);
      return { revoked: true };
    }
  });
  return c.json({ status: "completed", revoked: true }, 200);
});

const webhookInput = z.object({
  idempotencyKey: z.string().min(8),
  url: z.url(),
  agentId: z.string().min(1).optional(),
  userId: z.string().min(1).optional(),
  scopes: z.array(z.string().min(1)).min(1)
});

routes.post("/webhooks", async (c) => {
  if (!requireScope(c, "identity:write")) return forbidden(c, "identity:write");
  const input = await parseBody(c, webhookInput);
  if (input instanceof Response) return input;
  if (!canGrantScopes(c, input.scopes)) return scopeGrantForbidden(c);
  if (!(await canManageIdentityTarget(c, input))) return targetForbidden(c);
  const services = getApiServices();
  const result = await services.ledger.executeIdempotent({
    callerScope: c.get("principal").actorId,
    commandName: "identity.webhook.register",
    idempotencyKey: input.idempotencyKey,
    commandInput: input,
    execute: async () => services.identity.registerWebhookEndpoint({
      url: input.url,
      ...(input.agentId ? { agentId: input.agentId } : {}),
      ...(input.userId ? { userId: input.userId } : {}),
      scopes: input.scopes
    }) as unknown as Record<string, unknown>
  });
  return c.json({ status: "completed", ...(result.response as { id: string; secret: string }), secretDisplayedOnce: true }, 200);
});


const pushTokenInput = z.object({
  token: z.string().min(10),
  platform: z.enum(["ios", "android", "web"]),
  userId: z.string().min(1).optional()
});

routes.post("/push-tokens", async (c) => {
  const input = await parseBody(c, pushTokenInput);
  if (input instanceof Response) return input;
  const principal = c.get("principal");
  const userId = input.userId ?? principal.actorId;
  if (!isInternalWorker(c) && (principal.actorType !== "human" || userId !== principal.actorId)) {
    return c.json({ type: "untrusted_sender", message: "Only humans may register their own push tokens." }, 403);
  }
  const result = await getApiServices().identity.registerPushToken({ userId, token: input.token, platform: input.platform });
  return c.json({ status: "completed", ...result }, 200);
});

routes.post("/push-tokens/revoke", async (c) => {
  const input = await parseBody(c, z.object({ token: z.string().min(10) }));
  if (input instanceof Response) return input;
  await getApiServices().identity.revokePushToken(input.token);
  return c.json({ status: "completed", revoked: true }, 200);
});


const trustTierInput = z.object({
  idempotencyKey: z.string().min(8),
  subjectType: z.enum(["user", "agent"]),
  subjectId: z.string().min(1),
  tier: z.number().int().min(0).max(5),
  reason: z.string().min(1)
});

routes.post("/trust-tiers", async (c) => {
  if (!requireScope(c, "identity:write")) return forbidden(c, "identity:write");
  if (!isInternalWorker(c)) return internalOnly(c);
  const input = await parseBody(c, trustTierInput);
  if (input instanceof Response) return input;
  const services = getApiServices();
  await services.ledger.executeIdempotent({
    callerScope: c.get("principal").actorId,
    commandName: "identity.trust_tier.set",
    idempotencyKey: input.idempotencyKey,
    commandInput: input,
    execute: async () => {
      await services.identity.setTrustTier({
        subjectType: input.subjectType,
        subjectId: input.subjectId,
        tier: input.tier,
        reason: input.reason,
        actorId: c.get("principal").actorId
      });
      return { updated: true };
    }
  });
  return c.json({ status: "completed", updated: true }, 200);
});


routes.get("/notifications", async (c) => {
  const principal = c.get("principal");
  if (principal.actorType !== "human") return c.json({ type: "untrusted_sender", message: "Notification inspection requires a human session." }, 403);
  const limit = Math.min(100, Math.max(1, Number(c.req.query("limit") ?? 30) || 30));
  const notifications = await getApiServices().ledger.listNotificationsForUser(principal.actorId, limit);
  return c.json({ notifications, count: notifications.length }, 200);
});

routes.post("/notifications/:id/read", async (c) => {
  const principal = c.get("principal");
  if (principal.actorType !== "human") return c.json({ type: "untrusted_sender", message: "Notification updates require a human session." }, 403);
  await getApiServices().ledger.markNotificationRead(principal.actorId, c.req.param("id"));
  return c.json({ status: "completed", read: true }, 200);
});

export const identityRoutes = routes;
