import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import type { Agent, CreateAgentInput, Delegation, Principal, User } from "@hoardr/contracts";

export type ApiKeyRecord = {
  id: string;
  agentId?: string;
  userId?: string;
  scopes: string[];
  expiresAt?: Date;
  status: "ACTIVE" | "REVOKED" | "EXPIRED";
};

export type IdentityRepository = {
  insertUser(input: { email: string; displayName?: string; trustTier?: number }): Promise<User>;
  findUser(id: string): Promise<User | undefined>;
  findUserBySessionToken(sessionToken: string): Promise<User | undefined>;
  insertAgent(input: CreateAgentInput & { id: string }): Promise<Agent>;
  findAgent(id: string): Promise<Agent | undefined>;
  updateAgentStatus(id: string, status: Agent["status"]): Promise<void>;
  updateAgentTrustTier(id: string, tier: number): Promise<void>;
  updateUserTrustTier(id: string, tier: number): Promise<void>;
  upsertDelegation(input: Delegation & { deliveryChannel?: "push" | "webhook" | "poll" }): Promise<void>;
  findDelegation(agentId: string, userId: string): Promise<(Delegation & { deliveryChannel?: "push" | "webhook" | "poll" }) | undefined>;
  updateDelegationStatus(agentId: string, userId: string, status: Delegation["status"]): Promise<void>;
  insertApiKey(input: { id: string; keyHash: string; agentId?: string; userId?: string; scopes: string[]; expiresAt?: Date }): Promise<void>;
  findApiKeyByHash(keyHash: string): Promise<ApiKeyRecord | undefined>;
  findApiKeyById(id: string): Promise<ApiKeyRecord | undefined>;
  revokeApiKey(id: string): Promise<void>;
  insertWebhookEndpoint(input: { id: string; url: string; secretHash: string; userId?: string; agentId?: string; scopes: string[] }): Promise<void>;
  listActiveWebhookEndpoints(): Promise<Array<{ id: string; url: string; scopes: string[] }>>;
  upsertPushToken(input: { id: string; userId: string; token: string; platform: "ios" | "android" | "web" }): Promise<void>;
  listActivePushTokens(userId: string): Promise<string[]>;
  revokePushToken(token: string): Promise<void>;
  findOAuthClientRegistration(clientId: string): Promise<{ clientId: string; disabled: boolean; metadata?: Record<string, unknown> } | undefined>;
  recordTrustTier(input: { subjectType: "user" | "agent"; subjectId: string; tier: number; reason: string; actorId: string }): Promise<void>;
};

const HUMAN_SESSION_SCOPES = ["identity:write", "user:default", "supply:read", "supply:write", "transactions:read", "transactions:write", "demand:read", "demand:write", "mcp:read", "mcp:write"];

export function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function expirationStatus(expiresAt: Date | undefined, now = new Date()): "ACTIVE" | "EXPIRED" {
  return expiresAt && expiresAt.getTime() <= now.getTime() ? "EXPIRED" : "ACTIVE";
}

function lowerCap(left: number | undefined, right: number | undefined): number | undefined {
  if (left === undefined) return right;
  if (right === undefined) return left;
  return Math.min(left, right);
}

export class IdentityService {
  constructor(
    private readonly repository: IdentityRepository,
    private readonly webhookSigningSecret?: string
  ) {}

  async getAgent(id: string): Promise<Agent | undefined> {
    return this.repository.findAgent(id);
  }

  async registerAgent(input: CreateAgentInput): Promise<Agent> {
    const id = `agent_${randomUUID()}`;
    return this.repository.insertAgent({ ...input, id });
  }

  async revokeAgent(agentId: string): Promise<void> {
    await this.repository.updateAgentStatus(agentId, "REVOKED");
  }

  async delegate(input: Delegation & { deliveryChannel?: "push" | "webhook" | "poll" }): Promise<void> {
    const agent = await this.repository.findAgent(input.agentId);
    if (!agent || agent.status !== "ACTIVE") throw new Error("Cannot delegate to a missing or inactive agent.");
    await this.repository.upsertDelegation(input);
  }

  async revokeDelegation(agentId: string, userId: string): Promise<void> {
    await this.repository.updateDelegationStatus(agentId, userId, "REVOKED");
  }

  async mintApiKey(input: { agentId?: string; userId?: string; scopes: string[]; expiresAt?: Date }): Promise<{ id: string; secret: string }> {
    if (!input.agentId && !input.userId) throw new Error("API keys require an agentId or userId owner.");
    const id = `key_${randomUUID()}`;
    const secret = `hoardr_${randomBytes(32).toString("base64url")}`;
    await this.repository.insertApiKey({
      id,
      keyHash: sha256(secret),
      scopes: input.scopes,
      ...(input.agentId ? { agentId: input.agentId } : {}),
      ...(input.userId ? { userId: input.userId } : {}),
      ...(input.expiresAt ? { expiresAt: input.expiresAt } : {})
    });
    return { id, secret };
  }

  async getApiKey(id: string): Promise<ApiKeyRecord | undefined> {
    return this.repository.findApiKeyById(id);
  }

  async revokeApiKey(id: string): Promise<void> {
    await this.repository.revokeApiKey(id);
  }

  async setTrustTier(input: { subjectType: "user" | "agent"; subjectId: string; tier: number; reason: string; actorId: string }): Promise<void> {
    if (!Number.isInteger(input.tier) || input.tier < 0 || input.tier > 5) throw new Error("Trust tier must be an integer between 0 and 5.");
    if (input.subjectType === "agent") {
      const agent = await this.repository.findAgent(input.subjectId);
      if (!agent) throw new Error("Cannot promote a missing agent.");
      await this.repository.updateAgentTrustTier(input.subjectId, input.tier);
    } else {
      const user = await this.repository.findUser(input.subjectId);
      if (!user) throw new Error("Cannot promote a missing user.");
      await this.repository.updateUserTrustTier(input.subjectId, input.tier);
    }
    await this.repository.recordTrustTier(input);
  }

  async registerWebhookEndpoint(input: { url: string; userId?: string; agentId?: string; scopes: string[] }): Promise<{ id: string; secret: string }> {
    if (!input.agentId && !input.userId) throw new Error("Webhook endpoints require an agentId or userId owner.");
    const id = `webhook_${randomUUID()}`;
    const secret = this.webhookEndpointSecret(id);
    await this.repository.insertWebhookEndpoint({
      id,
      url: input.url,
      secretHash: sha256(secret),
      scopes: input.scopes,
      ...(input.agentId ? { agentId: input.agentId } : {}),
      ...(input.userId ? { userId: input.userId } : {})
    });
    return { id, secret };
  }

  webhookEndpointSecret(endpointId: string): string {
    if (!this.webhookSigningSecret) {
      return `whsec_${randomBytes(32).toString("base64url")}`;
    }
    return `whsec_${createHmac("sha256", this.webhookSigningSecret).update(endpointId).digest("base64url")}`;
  }

  async registerPushToken(input: { userId: string; token: string; platform: "ios" | "android" | "web" }): Promise<{ id: string }> {
    const id = `push_${randomUUID()}`;
    await this.repository.upsertPushToken({ id, ...input });
    return { id };
  }

  async activePushTokens(userId: string): Promise<string[]> {
    return this.repository.listActivePushTokens(userId);
  }

  async revokePushToken(token: string): Promise<void> {
    await this.repository.revokePushToken(token);
  }

  async listActiveWebhookEndpoints(eventType?: string): Promise<Array<{ id: string; url: string; secret: string }>> {
    const endpoints = await this.repository.listActiveWebhookEndpoints();
    return endpoints
      .filter((endpoint) => !eventType || endpoint.scopes.includes(eventType) || endpoint.scopes.includes("webhook:*") || endpoint.scopes.includes("*"))
      .map((endpoint) => ({ id: endpoint.id, url: endpoint.url, secret: this.webhookEndpointSecret(endpoint.id) }));
  }

  async resolveApiKeyPrincipal(secret: string): Promise<Principal | undefined> {
    const key = await this.repository.findApiKeyByHash(sha256(secret));
    if (!key || key.status !== "ACTIVE" || expirationStatus(key.expiresAt) !== "ACTIVE") return undefined;

    if (key.agentId) {
      const agent = await this.repository.findAgent(key.agentId);
      if (!agent || agent.status !== "ACTIVE") return undefined;
      let onBehalfOfUserId: string | undefined;
      let scopes = key.scopes.filter((scope) => agent.scopes.includes(scope));
      let apiCap = lowerCap(agent.apiSpendCapCents, undefined);
      let commerceCap = lowerCap(agent.commerceSpendCapCents, undefined);
      if (agent.ownerUserId) {
        const delegation = await this.repository.findDelegation(agent.id, agent.ownerUserId);
        if (delegation?.status === "ACTIVE" && expirationStatus(delegation.expiresAt ? new Date(delegation.expiresAt) : undefined) === "ACTIVE") {
          onBehalfOfUserId = delegation.userId;
          scopes = scopes.filter((scope) => delegation.scopes.includes(scope));
          apiCap = lowerCap(apiCap, delegation.apiSpendCapCents);
          commerceCap = lowerCap(commerceCap, delegation.commerceSpendCapCents);
        }
      }
      return {
        actorId: agent.id,
        actorType: "agent",
        scopes,
        trustTier: agent.trustTier,
        ...(onBehalfOfUserId ? { onBehalfOfUserId: onBehalfOfUserId as never } : {}),
        ...(apiCap !== undefined ? { apiSpendCapCents: apiCap } : {}),
        ...(commerceCap !== undefined ? { commerceSpendCapCents: commerceCap } : {})
      };
    }

    if (!key.userId) return undefined;
    const user = await this.repository.findUser(key.userId);
    if (!user) return undefined;
    return {
      actorId: user.id,
      actorType: "human",
      scopes: key.scopes,
      trustTier: user.trustTier
    };
  }

  async resolveSessionPrincipal(sessionToken: string): Promise<Principal | undefined> {
    const user = await this.repository.findUserBySessionToken(sessionToken);
    if (!user) return undefined;
    return {
      actorId: user.id,
      actorType: "human",
      scopes: [...HUMAN_SESSION_SCOPES],
      trustTier: user.trustTier
    };
  }

  async resolveOAuthClaimsPrincipal(claims: Record<string, unknown>): Promise<Principal | undefined> {
    const scopes = typeof claims.scope === "string" ? claims.scope.split(/\s+/).filter(Boolean) : [];
    const clientId = typeof claims.azp === "string" ? claims.azp : undefined;
    if (!clientId) return undefined;
    const client = await this.repository.findOAuthClientRegistration(clientId);
    if (!client || client.disabled) return undefined;

    const metadataAgentId = client.metadata?.hoardrAgentId;
    const claimAgentId = claims["hoardr:agent_id"];
    const agentId = typeof claimAgentId === "string" && claimAgentId.length > 0
      ? claimAgentId
      : typeof metadataAgentId === "string" && metadataAgentId.length > 0
        ? metadataAgentId
        : undefined;

    if (agentId) {
      const agent = await this.repository.findAgent(agentId);
      if (!agent || agent.status !== "ACTIVE") return undefined;
      let effectiveScopes = scopes.filter((scope) => agent.scopes.includes(scope));
      let apiCap = agent.apiSpendCapCents;
      let commerceCap = agent.commerceSpendCapCents;
      let onBehalfOfUserId: string | undefined;
      if (agent.ownerUserId) {
        const delegation = await this.repository.findDelegation(agent.id, agent.ownerUserId);
        if (delegation?.status === "ACTIVE" && expirationStatus(delegation.expiresAt ? new Date(delegation.expiresAt) : undefined) === "ACTIVE") {
          onBehalfOfUserId = delegation.userId;
          effectiveScopes = effectiveScopes.filter((scope) => delegation.scopes.includes(scope));
          apiCap = lowerCap(apiCap, delegation.apiSpendCapCents);
          commerceCap = lowerCap(commerceCap, delegation.commerceSpendCapCents);
        }
      }
      return {
        actorId: agent.id,
        actorType: "agent",
        scopes: effectiveScopes,
        trustTier: agent.trustTier,
        ...(onBehalfOfUserId ? { onBehalfOfUserId: onBehalfOfUserId as never } : {}),
        ...(apiCap !== undefined ? { apiSpendCapCents: apiCap } : {}),
        ...(commerceCap !== undefined ? { commerceSpendCapCents: commerceCap } : {})
      };
    }

    const userId = typeof claims.sub === "string" ? claims.sub : undefined;
    if (!userId) return undefined;
    const user = await this.repository.findUser(userId);
    if (!user) return undefined;
    return { actorId: user.id, actorType: "human", scopes, trustTier: user.trustTier };
  }
}
