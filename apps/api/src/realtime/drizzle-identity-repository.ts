import { randomUUID } from "node:crypto";
import type { Agent, CreateAgentInput, Delegation, User } from "@hoardr/contracts";
import type { HoardrDbClient } from "@hoardr/db/client";
import type { ApiKeyRecord, IdentityRepository, OAuthClientRecord, OAuthTokenRecord } from "@hoardr/core/domains/identity/service";

type UserRow = {
  id: string; email: string; handle: string | null; display_name: string | null; trust_tier: number; created_at: Date; updated_at: Date;
};
type AgentRow = {
  id: string; owner_user_id: string | null; name: string; scopes: string[] | string; api_spend_cap_cents: number | null;
  commerce_spend_cap_cents: number | null; trust_tier: number; status: Agent["status"]; created_at: Date;
};
type DelegationRow = {
  agent_id: string; user_id: string; scopes: string[] | string; api_spend_cap_cents: number | null;
  commerce_spend_cap_cents: number | null; delivery_channel: "push" | "webhook" | "poll"; expires_at: Date | null; status: Delegation["status"];
};
type ApiKeyRow = {
  id: string; agent_id: string | null; user_id: string | null; scopes: string[] | string; expires_at: Date | null; status: ApiKeyRecord["status"];
};
type OAuthTokenRow = {
  id: string; client_id: string; user_id: string | null; agent_id: string | null; scopes: string[] | string; expires_at: Date; status: OAuthTokenRecord["status"];
};

function iso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function dateValue(value: Date | string): Date {
  return value instanceof Date ? value : new Date(value);
}

function jsonArray<T>(value: T[] | string): T[] {
  return typeof value === "string" ? JSON.parse(value) as T[] : value;
}

function asUser(row: UserRow): User {
  return {
    id: row.id,
    email: row.email,
    ...(row.handle ? { handle: row.handle } : {}),
    ...(row.display_name ? { displayName: row.display_name } : {}),
    trustTier: row.trust_tier,
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at)
  } as User;
}

function asAgent(row: AgentRow): Agent {
  return {
    id: row.id,
    ...(row.owner_user_id ? { ownerUserId: row.owner_user_id } : {}),
    name: row.name,
    actorType: "agent",
    scopes: jsonArray<string>(row.scopes),
    ...(row.api_spend_cap_cents !== null ? { apiSpendCapCents: row.api_spend_cap_cents } : {}),
    ...(row.commerce_spend_cap_cents !== null ? { commerceSpendCapCents: row.commerce_spend_cap_cents } : {}),
    trustTier: row.trust_tier,
    status: row.status,
    createdAt: iso(row.created_at)
  } as Agent;
}

function asDelegation(row: DelegationRow): Delegation & { deliveryChannel?: "push" | "webhook" | "poll" } {
  return {
    agentId: row.agent_id,
    userId: row.user_id,
    scopes: jsonArray<string>(row.scopes),
    ...(row.api_spend_cap_cents !== null ? { apiSpendCapCents: row.api_spend_cap_cents } : {}),
    ...(row.commerce_spend_cap_cents !== null ? { commerceSpendCapCents: row.commerce_spend_cap_cents } : {}),
    ...(row.expires_at ? { expiresAt: iso(row.expires_at) } : {}),
    status: row.status,
    deliveryChannel: row.delivery_channel
  } as Delegation & { deliveryChannel?: "push" | "webhook" | "poll" };
}

export class SqlIdentityRepository implements IdentityRepository {
  private readonly sql: HoardrDbClient["sql"];

  constructor(client: HoardrDbClient) {
    this.sql = client.sql;
  }

  async insertUser(input: { email: string; displayName?: string; trustTier?: number }): Promise<User> {
    const rows = await this.sql<UserRow[]>`
      insert into users (id, email, name, display_name, trust_tier)
      values (${`user_${randomUUID()}`}, ${input.email}, ${input.displayName ?? input.email}, ${input.displayName ?? null}, ${input.trustTier ?? 0})
      returning id, email, handle, display_name, trust_tier, created_at, updated_at
    `;
    const row = rows[0];
    if (!row) throw new Error("User insert returned no row.");
    return asUser(row);
  }

  async findUser(id: string): Promise<User | undefined> {
    const rows = await this.sql<UserRow[]>`
      select id, email, handle, display_name, trust_tier, created_at, updated_at from users where id = ${id} limit 1
    `;
    return rows[0] ? asUser(rows[0]) : undefined;
  }

  async findUserBySessionToken(sessionToken: string): Promise<User | undefined> {
    const rows = await this.sql<UserRow[]>`
      select u.id, u.email, u.handle, u.display_name, u.trust_tier, u.created_at, u.updated_at
      from sessions s inner join users u on u.id = s.user_id
      where s.token = ${sessionToken} and s.expires_at > now()
      limit 1
    `;
    return rows[0] ? asUser(rows[0]) : undefined;
  }

  async insertAgent(input: CreateAgentInput & { id: string }): Promise<Agent> {
    const rows = await this.sql<AgentRow[]>`
      insert into agents (id, owner_user_id, name, scopes, api_spend_cap_cents, commerce_spend_cap_cents, trust_tier)
      values (${input.id}, ${input.ownerUserId}, ${input.name}, ${JSON.stringify(input.scopes)}::jsonb,
        ${input.apiSpendCapCents ?? null}, ${input.commerceSpendCapCents ?? null}, 0)
      returning id, owner_user_id, name, scopes, api_spend_cap_cents, commerce_spend_cap_cents, trust_tier, status, created_at
    `;
    const row = rows[0];
    if (!row) throw new Error("Agent insert returned no row.");
    return asAgent(row);
  }

  async findAgent(id: string): Promise<Agent | undefined> {
    const rows = await this.sql<AgentRow[]>`
      select id, owner_user_id, name, scopes, api_spend_cap_cents, commerce_spend_cap_cents, trust_tier, status, created_at
      from agents where id = ${id} limit 1
    `;
    return rows[0] ? asAgent(rows[0]) : undefined;
  }

  async updateAgentStatus(id: string, status: Agent["status"]): Promise<void> {
    await this.sql`update agents set status = ${status}, updated_at = now() where id = ${id}`;
  }

  async updateAgentTrustTier(id: string, tier: number): Promise<void> {
    await this.sql`update agents set trust_tier = ${tier}, updated_at = now() where id = ${id}`;
  }

  async updateUserTrustTier(id: string, tier: number): Promise<void> {
    await this.sql`update users set trust_tier = ${tier}, updated_at = now() where id = ${id}`;
  }

  async upsertDelegation(input: Delegation & { deliveryChannel?: "push" | "webhook" | "poll" }): Promise<void> {
    await this.sql`
      insert into delegations (agent_id, user_id, scopes, api_spend_cap_cents, commerce_spend_cap_cents, delivery_channel, expires_at, status)
      values (${input.agentId}, ${input.userId}, ${JSON.stringify(input.scopes)}::jsonb, ${input.apiSpendCapCents ?? null},
        ${input.commerceSpendCapCents ?? null}, ${input.deliveryChannel ?? "poll"}, ${input.expiresAt ? new Date(input.expiresAt).toISOString() : null}, ${input.status})
      on conflict (agent_id, user_id) do update set
        scopes = excluded.scopes,
        api_spend_cap_cents = excluded.api_spend_cap_cents,
        commerce_spend_cap_cents = excluded.commerce_spend_cap_cents,
        delivery_channel = excluded.delivery_channel,
        expires_at = excluded.expires_at,
        status = excluded.status,
        updated_at = now()
    `;
  }

  async findDelegation(agentId: string, userId: string) {
    const rows = await this.sql<DelegationRow[]>`
      select agent_id, user_id, scopes, api_spend_cap_cents, commerce_spend_cap_cents, delivery_channel, expires_at, status
      from delegations where agent_id = ${agentId} and user_id = ${userId} limit 1
    `;
    return rows[0] ? asDelegation(rows[0]) : undefined;
  }

  async updateDelegationStatus(agentId: string, userId: string, status: Delegation["status"]): Promise<void> {
    await this.sql`update delegations set status = ${status}, updated_at = now() where agent_id = ${agentId} and user_id = ${userId}`;
  }

  async insertApiKey(input: { id: string; keyHash: string; agentId?: string; userId?: string; scopes: string[]; expiresAt?: Date }): Promise<void> {
    await this.sql`
      insert into api_keys (id, agent_id, user_id, key_hash, scopes, expires_at)
      values (${input.id}, ${input.agentId ?? null}, ${input.userId ?? null}, ${input.keyHash}, ${JSON.stringify(input.scopes)}::jsonb, ${input.expiresAt ? input.expiresAt.toISOString() : null})
    `;
  }

  async findApiKeyByHash(keyHash: string): Promise<ApiKeyRecord | undefined> {
    const rows = await this.sql<ApiKeyRow[]>`
      select id, agent_id, user_id, scopes, expires_at, status from api_keys where key_hash = ${keyHash} limit 1
    `;
    const row = rows[0];
    if (!row) return undefined;
    return {
      id: row.id,
      ...(row.agent_id ? { agentId: row.agent_id } : {}),
      ...(row.user_id ? { userId: row.user_id } : {}),
      scopes: jsonArray<string>(row.scopes),
      ...(row.expires_at ? { expiresAt: dateValue(row.expires_at) } : {}),
      status: row.status
    };
  }

  async findApiKeyById(id: string): Promise<ApiKeyRecord | undefined> {
    const rows = await this.sql<ApiKeyRow[]>`
      select id, agent_id, user_id, scopes, expires_at, status from api_keys where id = ${id} limit 1
    `;
    const row = rows[0];
    if (!row) return undefined;
    return {
      id: row.id,
      ...(row.agent_id ? { agentId: row.agent_id } : {}),
      ...(row.user_id ? { userId: row.user_id } : {}),
      scopes: jsonArray<string>(row.scopes),
      ...(row.expires_at ? { expiresAt: dateValue(row.expires_at) } : {}),
      status: row.status
    };
  }

  async revokeApiKey(id: string): Promise<void> {
    await this.sql`update api_keys set status = 'REVOKED', revoked_at = now() where id = ${id}`;
  }

  async insertOAuthClient(input: { id: string; name: string; redirectUris: string[]; scopes: string[]; clientSecretHash?: string }): Promise<void> {
    await this.sql`
      insert into oauth_clients (id, name, redirect_uris, scopes, client_secret_hash)
      values (${input.id}, ${input.name}, ${JSON.stringify(input.redirectUris)}::jsonb, ${JSON.stringify(input.scopes)}::jsonb, ${input.clientSecretHash ?? null})
    `;
  }

  async findOAuthClient(id: string): Promise<OAuthClientRecord | undefined> {
    const rows = await this.sql<Array<{
      id: string; name: string; redirect_uris: string[] | string; scopes: string[] | string; client_secret_hash: string | null; status: OAuthClientRecord["status"];
    }>>`
      select id, name, redirect_uris, scopes, client_secret_hash, status from oauth_clients where id = ${id} limit 1
    `;
    const row = rows[0];
    if (!row) return undefined;
    return {
      id: row.id,
      name: row.name,
      redirectUris: jsonArray<string>(row.redirect_uris),
      scopes: jsonArray<string>(row.scopes),
      ...(row.client_secret_hash ? { clientSecretHash: row.client_secret_hash } : {}),
      status: row.status
    };
  }

  async insertOAuthAccessToken(input: { id: string; clientId: string; tokenHash: string; userId?: string; agentId?: string; scopes: string[]; expiresAt: Date }): Promise<void> {
    await this.sql`
      insert into oauth_access_tokens (id, client_id, user_id, agent_id, access_token_hash, scopes, expires_at)
      values (${input.id}, ${input.clientId}, ${input.userId ?? null}, ${input.agentId ?? null}, ${input.tokenHash},
        ${JSON.stringify(input.scopes)}::jsonb, ${input.expiresAt.toISOString()})
    `;
  }

  async findOAuthTokenByHash(tokenHash: string): Promise<OAuthTokenRecord | undefined> {
    const rows = await this.sql<OAuthTokenRow[]>`
      select id, client_id, user_id, agent_id, scopes, expires_at, status from oauth_access_tokens where access_token_hash = ${tokenHash} limit 1
    `;
    const row = rows[0];
    if (!row) return undefined;
    return {
      id: row.id,
      clientId: row.client_id,
      ...(row.user_id ? { userId: row.user_id } : {}),
      ...(row.agent_id ? { agentId: row.agent_id } : {}),
      scopes: jsonArray<string>(row.scopes),
      expiresAt: dateValue(row.expires_at),
      status: row.status
    };
  }

  async revokeOAuthAccessToken(id: string): Promise<void> {
    await this.sql`update oauth_access_tokens set status = 'REVOKED' where id = ${id}`;
  }

  async insertWebhookEndpoint(input: { id: string; url: string; secretHash: string; userId?: string; agentId?: string; scopes: string[] }): Promise<void> {
    await this.sql`
      insert into webhook_endpoints (id, agent_id, user_id, url, secret_hash, scopes)
      values (${input.id}, ${input.agentId ?? null}, ${input.userId ?? null}, ${input.url}, ${input.secretHash}, ${JSON.stringify(input.scopes)}::jsonb)
    `;
  }

  async listActiveWebhookEndpoints(): Promise<Array<{ id: string; url: string; scopes: string[] }>> {
    const rows = await this.sql<Array<{ id: string; url: string; scopes: string[] | string }>>`select id, url, scopes from webhook_endpoints where status = 'ACTIVE'`;
    return rows.map((row) => ({ id: row.id, url: row.url, scopes: jsonArray<string>(row.scopes) }));
  }

  async upsertPushToken(input: { id: string; userId: string; token: string; platform: "ios" | "android" | "web" }): Promise<void> {
    await this.sql`
      insert into push_tokens (id, user_id, token, platform)
      values (${input.id}, ${input.userId}, ${input.token}, ${input.platform})
      on conflict (token) do update set user_id = excluded.user_id, platform = excluded.platform, status = 'ACTIVE', revoked_at = null
    `;
  }

  async listActivePushTokens(userId: string): Promise<string[]> {
    const rows = await this.sql<Array<{ token: string }>>`select token from push_tokens where user_id = ${userId} and status = 'ACTIVE'`;
    return rows.map((row) => row.token);
  }

  async revokePushToken(token: string): Promise<void> {
    await this.sql`update push_tokens set status = 'REVOKED', revoked_at = now() where token = ${token}`;
  }

  async recordTrustTier(input: { subjectType: "user" | "agent"; subjectId: string; tier: number; reason: string; actorId: string }): Promise<void> {
    await this.sql`
      insert into trust_tiers (id, subject_type, subject_id, tier, reason, actor_id)
      values (${`tier_${randomUUID()}`}, ${input.subjectType}, ${input.subjectId}, ${input.tier}, ${input.reason}, ${input.actorId})
    `;
  }
}
