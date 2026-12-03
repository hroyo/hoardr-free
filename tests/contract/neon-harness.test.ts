import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { createHmac } from "node:crypto";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import postgres from "postgres";
import { createDbClient } from "../../packages/db/src/client";
import { IdentityService } from "../../packages/core/src/domains/identity/service";
import { LedgerService } from "../../packages/core/src/domains/ledger/service";
import { SqlIdentityRepository } from "../../apps/api/src/realtime/drizzle-identity-repository";
import { SqlLedgerRepository } from "../../apps/api/src/realtime/sql-ledger-repository";
import { getApiServices, resetApiServicesForTests } from "../../apps/api/src/realtime/composition";
import { createApp } from "../../apps/api/src/app";
import { controlledInheritedEnv, loadLaneEnv } from "../../scripts/lane/env.js";

const root = process.cwd();
const { values: laneEnv } = loadLaneEnv(root, "dev");
const env = { ...controlledInheritedEnv(), ...laneEnv };

const statePath = join(root, ".neon-ci-contract-state.json");
let createdBranch = false;
let sql: postgres.Sql | undefined;

beforeAll(async () => {
  if (!env.NEON_PROJECT_ID || env.NEON_PROJECT_ID.includes("replace-")) {
    throw new Error("NEON_PROJECT_ID is required for the contract test; run with dev lane env or CI secrets.");
  }

  execFileSync(process.execPath, ["scripts/lane/neon-ci-branch.mjs", "create", "--output", statePath], {
    cwd: root,
    env: env as NodeJS.ProcessEnv,
    stdio: ["ignore", "pipe", "pipe"]
  });
  createdBranch = true;
  const state = JSON.parse(readFileSync(statePath, "utf8"));
  sql = postgres(state.databaseUrl, { prepare: false, max: 1 });
  execFileSync("pnpm", ["--dir", "packages/db", "exec", "drizzle-kit", "push", "--force"], {
    cwd: root,
    env: { ...env, DATABASE_URL_DIRECT: state.databaseUrl, DATABASE_URL: state.databaseUrl } as NodeJS.ProcessEnv,
    stdio: ["ignore", "pipe", "pipe"]
  });
}, 90_000);

afterAll(async () => {
  if (sql) await sql.end({ timeout: 5 });
  if (createdBranch && existsSync(statePath)) {
    try {
      execFileSync(process.execPath, ["scripts/lane/neon-ci-branch.mjs", "delete", "--output", statePath], {
        cwd: root,
        env: env as NodeJS.ProcessEnv,
        stdio: ["ignore", "pipe", "pipe"]
      });
    } finally {
      rmSync(statePath, { force: true });
    }
  }
}, 60_000);

describe("live ephemeral Neon dev branch", () => {
  it("creates an isolated branch with pgvector and postgis, executes SQL, and tears down", async () => {
    expect(sql).toBeDefined();
    const extensions = await sql!<{ extname: string; extversion: string }[]>`
      select extname, extversion from pg_extension where extname in ('vector', 'postgis') order by extname
    `;
    expect(Object.fromEntries(extensions.map((row) => [row.extname, row.extversion]))).toMatchObject({
      postgis: expect.any(String),
      vector: expect.any(String)
    });

    await sql!`create table wave0_contract_smoke (id text primary key, created_at timestamptz not null default now())`;
    await sql!`insert into wave0_contract_smoke (id) values ('contract-smoke')`;
    const rows = await sql!`select id from wave0_contract_smoke where id = 'contract-smoke'`;
    expect(rows).toHaveLength(1);
  }, 30_000);

  it("pushes the Wave 1 schema, resolves scoped principals, and stores idempotent outbox events", async () => {
    expect(sql).toBeDefined();
    const tables = await sql!<{ table_name: string }[]>`
      select table_name from information_schema.tables
      where table_schema = 'public' and table_name in ('users', 'agents', 'delegations', 'api_keys', 'outbox_events', 'command_receipts', 'why_memory')
    `;
    expect(new Set(tables.map((row) => row.table_name))).toEqual(new Set(["users", "agents", "delegations", "api_keys", "outbox_events", "command_receipts", "why_memory"]));

    const state = JSON.parse(readFileSync(statePath, "utf8"));
    const client = createDbClient(state.databaseUrl);
    try {
      const identityRepository = new SqlIdentityRepository(client);
      const identity = new IdentityService(identityRepository, "contract-webhook-secret");
      const user = await identityRepository.insertUser({ email: `contract-${Date.now()}@example.com`, displayName: "Contract User" });
      const agent = await identity.registerAgent({
        idempotencyKey: `contract-agent-${Date.now()}`,
        ownerUserId: user.id,
        name: "Contract Agent",
        scopes: ["ledger:write", "identity:write", "mcp:smoke"]
      });
      const minted = await identity.mintApiKey({ agentId: agent.id, scopes: ["ledger:write"] });
      const principal = await identity.resolveApiKeyPrincipal(minted.secret);
      expect(principal).toMatchObject({ actorId: agent.id, actorType: "agent", scopes: ["ledger:write"] });

      const ledger = new LedgerService(new SqlLedgerRepository(client));
      const input = { idempotencyKey: `contract-outbox-${Date.now()}`, eventType: "contract.test", traceId: "contract-trace", payload: { ok: true } };
      const first = await ledger.appendOutbox(agent.id, input);
      const replay = await ledger.appendOutbox(agent.id, input);
      expect(replay.id).toBe(first.id);
      const pending = await ledger.listPendingOutbox(new Date(), 10);
      expect(pending.some((event) => event.id === first.id)).toBe(true);

      process.env.DATABASE_URL = state.databaseUrl;
      process.env.API_BASE_URL = "http://localhost:8787";
      process.env.BETTER_AUTH_SECRET = "contract-test-secret-with-at-least-32-characters";
      process.env.WEBHOOK_SIGNING_SECRET = "contract-webhook-secret";
      resetApiServicesForTests();
      const services = getApiServices();
      const atomicInput = {
        idempotencyKey: `contract-atomic-agent-${Date.now()}`,
        ownerUserId: user.id,
        name: "Atomic Contract Agent",
        scopes: ["ledger:write"]
      };
      const atomic = await services.runDomainCommand({
        callerScope: "contract-test",
        commandName: "identity.agent.create",
        idempotencyKey: atomicInput.idempotencyKey,
        commandInput: atomicInput,
        eventType: "identity.agent.registered",
        eventPayload: (response) => ({ agentId: (response.agent as { id: string }).id }),
        execute: async (tx) => ({ agent: await tx.identity.registerAgent(atomicInput) })
      });
      expect(atomic.replayed).toBe(false);
      const atomicRows = await client.sql<Array<{ event_type: string; status: string }>>`
        select event_type, status from outbox_events where id = ${atomic.event.id}
      `;
      expect(atomicRows).toEqual([{ event_type: "identity.agent.registered", status: "PENDING" }]);
      const atomicReplay = await services.runDomainCommand({
        callerScope: "contract-test",
        commandName: "identity.agent.create",
        idempotencyKey: atomicInput.idempotencyKey,
        commandInput: atomicInput,
        eventType: "identity.agent.registered",
        eventPayload: (response) => ({ agentId: (response.agent as { id: string }).id }),
        execute: async (tx) => ({ agent: await tx.identity.registerAgent(atomicInput) })
      });
      expect(atomicReplay.replayed).toBe(true);
      expect(atomicReplay.event.id).toBe(atomic.event.id);

      const email = `better-auth-${Date.now()}@example.com`;
      await services.betterAuth.api.signUpEmail({
        body: { email, password: "contract-password-123", name: "Better Auth Contract" }
      });
      const app = createApp();
      const httpSignup = await app.fetch(new Request("http://localhost:8787/v1/identity/auth/sign-up/email", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "http://localhost:8787" },
        body: JSON.stringify({ email: `better-auth-http-${Date.now()}@example.com`, password: "contract-password-123", name: "Better Auth HTTP" })
      }));
      expect(httpSignup.status).toBe(200);
      const sessionRows = await client.sql<Array<{ token: string }>>`
        select s.token from sessions s inner join users u on u.id = s.user_id where u.email = ${email}
      `;
      expect(sessionRows.length).toBeGreaterThan(0);
      const sessionPrincipal = await identity.resolveSessionPrincipal(sessionRows[0]!.token);
      expect(sessionPrincipal).toMatchObject({ actorType: "human" });

      const signupCookie = httpSignup.headers.get("set-cookie")?.split(";")[0];
      expect(signupCookie).toBeTruthy();
      const oauthClient = await services.betterAuth.api.adminCreateOAuthClient({
        headers: new Headers({ cookie: signupCookie! }),
        body: {
          client_name: "Contract OAuth Client",
          token_endpoint_auth_method: "client_secret_basic",
          grant_types: ["client_credentials"],
          client_credentials_scopes: ["mcp:smoke"],
          resources: ["http://localhost:8787/mcp"],
          metadata: { hoardrAgentId: agent.id }
        }
      });
      expect(oauthClient.client_id).toBeTruthy();
      expect(oauthClient.client_secret).toBeTruthy();

      const tokenResponse = await app.fetch(new Request("http://localhost:8787/v1/identity/auth/oauth2/token", {
        method: "POST",
        headers: {
          "content-type": "application/x-www-form-urlencoded",
          authorization: `Basic ${Buffer.from(`${oauthClient.client_id}:${oauthClient.client_secret}`).toString("base64")}`
        },
        body: new URLSearchParams({
          grant_type: "client_credentials",
          scope: "mcp:smoke",
          resource: "http://localhost:8787/mcp"
        }).toString()
      }));
      expect(tokenResponse.status).toBe(200);
      const tokenBody = await tokenResponse.json() as { access_token: string; token_type: string };
      expect(tokenBody.token_type).toBe("Bearer");
      const oauthToken = { accessToken: tokenBody.access_token };
      const tokenPayload = JSON.parse(Buffer.from(tokenBody.access_token.split(".")[1]!, "base64url").toString("utf8")) as Record<string, unknown>;
      expect(tokenPayload).toMatchObject({ aud: "http://localhost:8787/mcp", azp: oauthClient.client_id, "hoardr:agent_id": agent.id });
      const oauthPrincipal = await identity.resolveOAuthClaimsPrincipal(tokenPayload);
      expect(oauthPrincipal).toMatchObject({ actorId: agent.id, actorType: "agent", scopes: ["mcp:smoke"] });

      await identity.registerPushToken({ userId: user.id, token: `ExponentPushToken[contract-${Date.now()}]`, platform: "ios" });
      await expect(identity.activePushTokens(user.id)).resolves.toHaveLength(1);

      const apiKeyResponse = await app.fetch(new Request("http://test/v1/identity/resolve-principal", {
        method: "POST",
        headers: { "content-type": "application/json", "x-hoardr-api-key": minted.secret },
        body: JSON.stringify({ apiKey: minted.secret })
      }));
      expect(apiKeyResponse.status).toBe(200);
      await expect(apiKeyResponse.json()).resolves.toMatchObject({ principal: { actorId: agent.id, actorType: "agent" } });

      const bearerResponse = await app.fetch(new Request("http://test/v1/identity/resolve-principal", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${oauthToken.accessToken}` },
        body: JSON.stringify({ authorizationHeader: `Bearer ${oauthToken.accessToken}` })
      }));
      expect(bearerResponse.status).toBe(200);

      const mcpResponse = await app.fetch(new Request("http://test/mcp", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          authorization: `Bearer ${oauthToken.accessToken}`
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "contract", version: "0" } } })
      }));
      expect(mcpResponse.status).toBe(200);

      const sessionToken = sessionRows[0]!.token;
      const sessionResponse = await app.fetch(new Request("http://test/v1/identity/resolve-principal", {
        method: "POST",
        headers: { "content-type": "application/json", cookie: `better-auth.session_token=${encodeURIComponent(`${sessionToken}.${createHmac("sha256", process.env.BETTER_AUTH_SECRET!).update(sessionToken).digest("base64")}`)}` },
        body: JSON.stringify({ sessionToken })
      }));
      expect(sessionResponse.status).toBe(200);

      const tamperedBearerResponse = await app.fetch(new Request("http://test/v1/identity/resolve-principal", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${oauthToken.accessToken}tampered` },
        body: JSON.stringify({ authorizationHeader: `Bearer ${oauthToken.accessToken}tampered` })
      }));
      expect(tamperedBearerResponse.status).toBe(401);

      await identity.revokeApiKey(minted.id);
      const revokedResponse = await app.fetch(new Request("http://test/v1/identity/resolve-principal", {
        method: "POST",
        headers: { "content-type": "application/json", "x-hoardr-api-key": minted.secret },
        body: JSON.stringify({ apiKey: minted.secret })
      }));
      expect(revokedResponse.status).toBe(401);
    } finally {
      await client.sql.end({ timeout: 5 });
    }
  }, 30_000);

});
