import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { createHash, createHmac, randomBytes } from "node:crypto";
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
      where table_schema = 'public' and table_name in ('users', 'agents', 'delegations', 'api_keys', 'outbox_events', 'command_receipts', 'why_memory', 'listings', 'claims', 'contact_threads', 'contact_messages', 'wants', 'matches')
    `;
    expect(new Set(tables.map((row) => row.table_name))).toEqual(new Set(["users", "agents", "delegations", "api_keys", "outbox_events", "command_receipts", "why_memory", "listings", "claims", "contact_threads", "contact_messages", "wants", "matches"]));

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
        scopes: ["ledger:write", "identity:write", "mcp:read", "mcp:write"]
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
      const httpEmail = `better-auth-http-${Date.now()}@example.com`;
      const httpPassword = "contract-password-123";
      const httpSignup = await app.fetch(new Request("http://localhost:8787/v1/identity/auth/sign-up/email", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "http://localhost:8787" },
        body: JSON.stringify({ email: httpEmail, password: httpPassword, name: "Better Auth HTTP" })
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
          client_credentials_scopes: ["mcp:read", "mcp:write"],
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
          scope: "mcp:read mcp:write",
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
      expect(oauthPrincipal).toMatchObject({ actorId: agent.id, actorType: "agent", scopes: ["mcp:read", "mcp:write"] });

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

      const interactiveClient = await services.betterAuth.api.adminCreateOAuthClient({
        headers: new Headers({ cookie: signupCookie! }),
        body: {
          client_name: "Contract Interactive Client",
          redirect_uris: ["http://localhost:9999/callback"],
          token_endpoint_auth_method: "client_secret_basic",
          grant_types: ["authorization_code"],
          application_type: "native",
          scope: "openid profile mcp:smoke",
          resources: ["http://localhost:8787/mcp"]
        }
      });
      const codeVerifier = randomBytes(32).toString("base64url");
      const codeChallenge = createHash("sha256").update(codeVerifier).digest("base64url");
      const authorizeQuery = new URLSearchParams({
        response_type: "code",
        client_id: interactiveClient.client_id,
        redirect_uri: "http://localhost:9999/callback",
        scope: "openid profile mcp:smoke",
        state: "contract-state",
        code_challenge: codeChallenge,
        code_challenge_method: "S256",
        resource: "http://localhost:8787/mcp"
      });
      const authorizeResponse = await app.fetch(new Request(`http://localhost:8787/v1/identity/auth/oauth2/authorize?${authorizeQuery}`));
      expect(authorizeResponse.status).toBe(302);
      const loginLocation = authorizeResponse.headers.get("location");
      expect(loginLocation).toBeTruthy();
      const loginUrl = new URL(loginLocation!, "http://localhost:8787");
      expect(loginUrl.pathname).toBe("/login");

      const loginPageResponse = await app.fetch(new Request(loginUrl));
      expect(loginPageResponse.status).toBe(200);
      await expect(loginPageResponse.text()).resolves.toContain("Sign in to Hoardr");

      const interactiveSignin = await app.fetch(new Request("http://localhost:8787/v1/identity/auth/sign-in/email", {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json", origin: "http://localhost:8787" },
        body: JSON.stringify({ email: httpEmail, password: httpPassword, oauth_query: loginUrl.search.slice(1) })
      }));
      expect(interactiveSignin.status).toBe(200);
      const interactiveSigninBody = await interactiveSignin.json() as { redirect?: boolean; url?: string };
      expect(interactiveSigninBody.redirect).toBe(true);
      expect(interactiveSigninBody.url).toBeTruthy();
      const interactiveCookie = interactiveSignin.headers.get("set-cookie")?.split(";")[0];
      expect(interactiveCookie).toBeTruthy();
      const consentUrl = new URL(interactiveSigninBody.url!, "http://localhost:8787");
      expect(consentUrl.pathname).toBe("/consent");

      const consentPageResponse = await app.fetch(new Request(consentUrl, { headers: { cookie: interactiveCookie! } }));
      expect(consentPageResponse.status).toBe(200);
      await expect(consentPageResponse.text()).resolves.toContain("Authorize access?");

      const consentResponse = await app.fetch(new Request("http://localhost:8787/v1/identity/auth/oauth2/consent", {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json", cookie: interactiveCookie!, origin: "http://localhost:8787" },
        body: JSON.stringify({ accept: true, oauth_query: consentUrl.search.slice(1) })
      }));
      expect(consentResponse.status).toBe(200);
      const consentBody = await consentResponse.json() as { redirect?: boolean; url?: string };
      expect(consentBody.redirect).toBe(true);
      const callbackUrl = new URL(consentBody.url!);
      expect(callbackUrl.origin).toBe("http://localhost:9999");
      expect(callbackUrl.searchParams.get("state")).toBe("contract-state");
      const authorizationCode = callbackUrl.searchParams.get("code");
      expect(authorizationCode).toBeTruthy();

      const interactiveTokenResponse = await app.fetch(new Request("http://localhost:8787/v1/identity/auth/oauth2/token", {
        method: "POST",
        headers: {
          "content-type": "application/x-www-form-urlencoded",
          authorization: `Basic ${Buffer.from(`${interactiveClient.client_id}:${interactiveClient.client_secret}`).toString("base64")}`
        },
        body: new URLSearchParams({
          grant_type: "authorization_code",
          code: authorizationCode!,
          redirect_uri: "http://localhost:9999/callback",
          code_verifier: codeVerifier
        }).toString()
      }));
      expect(interactiveTokenResponse.status).toBe(200);
      const interactiveTokenBody = await interactiveTokenResponse.json() as { access_token: string };
      const interactiveBearerResponse = await app.fetch(new Request("http://test/v1/identity/resolve-principal", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${interactiveTokenBody.access_token}` },
        body: JSON.stringify({ authorizationHeader: `Bearer ${interactiveTokenBody.access_token}` })
      }));
      expect(interactiveBearerResponse.status).toBe(200);

      const posterRows = await client.sql<Array<{ token: string }>>`
        select s.token from sessions s inner join users u on u.id = s.user_id where u.email = ${httpEmail}
      `;
      expect(posterRows.length).toBeGreaterThan(0);
      const posterSessionToken = posterRows[0]!.token;
      const createListingResponse = await app.fetch(new Request("http://test/v1/supply/commands/create-first-party-listing", {
        method: "POST",
        headers: { "content-type": "application/json", "idempotency-key": `contract-listing-${Date.now()}`, "x-hoardr-session-token": posterSessionToken },
        body: JSON.stringify({
          title: "Contract test crib",
          description: "Solid wood crib in good clean condition, fully assembled for contract validation pickup.",
          category: "baby",
          neighborhood: "Mission",
          quantity: 1,
          imageKeys: ["contract-test/crib/photo-full.webp"]
        })
      }));
      expect(createListingResponse.status).toBe(200);
      const createdListingBody = await createListingResponse.json() as { listing: { id: string; status: string; ownerUserId: string; version?: number } };
      expect(createdListingBody.listing.status).toBe("ACTIVE");

      // This evidence is sufficient for Tier-1 to be attempted, but this hermetic
      // contract has no AI Gateway auth. The real port therefore degrades and the
      // unchanged judge policy correctly refuses to mint a keeper deterministically.
      const degradedCribVerdictRows = await client.sql<Array<{ policy_version_id: string; verdict: string; structured_attributes_json: Record<string, unknown> }>>`
        select policy_version_id, verdict, structured_attributes_json
        from verdicts
        where listing_id = ${createdListingBody.listing.id}
        order by created_at desc
        limit 1
      `;
      expect(degradedCribVerdictRows[0]).toMatchObject({
        verdict: "needs_review",
        structured_attributes_json: { hasPhotoEvidence: true }
      });

      // Explicit judged-state fixture: the strict matcher is a consumer of judge
      // output, so seed a complete keeper verdict (and receipt) rather than weakening
      // requireTier1ForKeeper or pretending that a live model call happened here.
      const fixtureVerdictId = `ver_contract_keeper_${Date.now()}`;
      const fixturePolicyVersionId = `pol_contract_keeper_${Date.now()}`;
      await client.sql.begin(async (sql) => {
        await sql`
          insert into policy_versions (id, domain, version, status, config_json, promoted_at)
          values (
            ${fixturePolicyVersionId}, 'judge', 999, 'PROMOTED',
            ${JSON.stringify({ fixture: "explicit_keeper_judged_state", note: "Contract-test row representing already-judged supply; not a live judge policy." })}::jsonb,
            clock_timestamp()
          )
        `;
        await sql`
          insert into verdicts (
            id, listing_id, policy_version_id, verdict, confidence,
            fair_value_low_cents, fair_value_high_cents, condition_grade, scam_risk,
            structured_attributes_json, worth_explanation, model_cost_micros, created_at
          ) values (
            ${fixtureVerdictId}, ${createdListingBody.listing.id}, ${fixturePolicyVersionId}, 'keeper', 0.91,
            8000, 15000, 'good', 0.02,
            ${JSON.stringify({ fixture: "explicit_keeper_judged_state", hasPhotoEvidence: true, evidenceScore: 3.5 })}::jsonb,
            'Contract fixture: explicitly seeded keeper state for strict-matcher integration.', 0, clock_timestamp()
          )
        `;
        await sql`
          insert into judge_receipts (id, verdict_id, typed_answers_json, deterministic_checks_json, veto_reasons, evidence_refs)
          values (
            ${`jrc_contract_keeper_${Date.now()}`}, ${fixtureVerdictId},
            ${JSON.stringify({ fixture: "explicit_keeper_judged_state", note: "No Tier-1 execution is claimed by this contract fixture." })}::jsonb,
            '[]'::jsonb, '[]'::jsonb, ${JSON.stringify(["contract-test/crib/photo-full.webp"])}::jsonb
          )
        `;
      });

      const declareWantResponse = await app.fetch(new Request("http://test/v1/demand/commands/declare-want", {
        method: "POST",
        headers: { "content-type": "application/json", "idempotency-key": `contract-want-${Date.now()}`, "x-hoardr-session-token": sessionToken },
        body: JSON.stringify({ query: "crib", category: "baby" })
      }));
      expect(declareWantResponse.status).toBe(200);
      const declareWantBody = await declareWantResponse.json() as { want: { id: string; query: string }; matches: unknown[] };
      expect(declareWantBody.want).toMatchObject({ query: "crib" });

      const matchesResponse = await app.fetch(new Request("http://test/v1/demand/matches", {
        headers: { "x-hoardr-session-token": sessionToken }
      }));
      expect(matchesResponse.status).toBe(200);
      const matchesBody = await matchesResponse.json() as { matches: Array<{ match: { id: string; wantId: string; listingId: string; score: number; worthExplanation: string }; listing: { id: string; title: string } }> };
      const cribMatch = matchesBody.matches.find((row) => row.match.listingId === createdListingBody.listing.id);
      expect(cribMatch).toBeTruthy();
      expect(cribMatch?.match.wantId).toBe(declareWantBody.want.id);
      expect(cribMatch?.match.score).toBeGreaterThanOrEqual(0.5);
      expect(cribMatch?.match.worthExplanation).toContain("crib");

      const wantsResponse = await app.fetch(new Request("http://test/v1/demand/wants", {
        headers: { "x-hoardr-session-token": sessionToken }
      }));
      expect(wantsResponse.status).toBe(200);
      await expect(wantsResponse.json()).resolves.toMatchObject({ wants: [{ id: declareWantBody.want.id }] });

      const listResponse = await app.fetch(new Request("http://test/v1/supply/listings?query=crib", {
        headers: { "x-hoardr-session-token": posterSessionToken }
      }));
      expect(listResponse.status).toBe(200);
      const listBody = await listResponse.json() as { listings: Array<{ id: string; title: string }> };
      expect(listBody.listings.some((listing) => listing.id === createdListingBody.listing.id)).toBe(true);

      process.env.INTERNAL_WORKER_TOKEN = "contract-internal-token";
      const externalCandidate = {
        idempotencyKey: `contract-external-candidate-${Date.now()}`,
        sourceId: "src_craigslist_sfbay_free",
        externalKey: `contract-post-${Date.now()}`,
        url: "https://www.craigslist.org/view/d/example-contract-post/token123",
        title: "Contract external crib",
        description: "Archived public listing used to prove exact-ID external ingestion.",
        category: "baby",
        pricingMode: "free",
        askPriceCents: 0,
        quantity: 1,
        neighborhood: "Mission",
        imageKeys: ["contract-test/external-crib/photo-full.webp"],
        attributesJson: {
          sourceName: "Craigslist SF Bay free",
          rawCaptureObjectKey: "raw/contract/external-search.html",
          rawCapturePayloadHash: "contract-hash"
        },
        observedAt: new Date().toISOString()
      };
      const ingestBody = {
        source: {
          id: "src_craigslist_sfbay_free",
          kind: "craigslist",
          externalKey: "sfbay-free",
          url: "https://sfbay.craigslist.org/search/zip"
        },
        freshnessHours: 48,
        listings: [externalCandidate]
      };
      const ingestResponse = await app.fetch(new Request("http://test/v1/supply/commands/ingest-external-listings", {
        method: "POST",
        headers: { "content-type": "application/json", "idempotency-key": `contract-ingest-${Date.now()}`, "x-hoardr-internal-token": "contract-internal-token" },
        body: JSON.stringify(ingestBody)
      }));
      expect(ingestResponse.status).toBe(200);
      const ingestResult = await ingestResponse.json() as {
        ingestion: { insertedCount: number; updatedCount: number; newListings: Array<{ id: string; attributesJson: Record<string, unknown> }> };
        matchCount: number;
        judgeResults: Array<{ listingId: string; verdict: string }>;
      };
      expect(ingestResult.ingestion.insertedCount).toBe(1);
      // Even with photo metadata, no live Tier-1 confirmation exists in this hermetic
      // contract; the ingest correctly stops at needs_review and the strict matcher emits no match.
      expect(ingestResult.matchCount).toBe(0);
      const externalListingId = ingestResult.ingestion.newListings[0]!.id;
      expect(ingestResult.judgeResults.find((entry) => entry.listingId === externalListingId)?.verdict).toBe("needs_review");
      expect(ingestResult.ingestion.newListings[0]!.attributesJson).toMatchObject({
        sourceKind: "craigslist",
        verification: "unverified_external"
      });

      const ingestDedupeResponse = await app.fetch(new Request("http://test/v1/supply/commands/ingest-external-listings", {
        method: "POST",
        headers: { "content-type": "application/json", "idempotency-key": `contract-ingest-dedupe-${Date.now()}`, "x-hoardr-internal-token": "contract-internal-token" },
        body: JSON.stringify(ingestBody)
      }));
      expect(ingestDedupeResponse.status).toBe(200);
      const ingestDedupeResult = await ingestDedupeResponse.json() as { ingestion: { insertedCount: number; updatedCount: number } };
      expect(ingestDedupeResult.ingestion).toMatchObject({ insertedCount: 0, updatedCount: 1 });

      const rawCaptureRows = await client.sql<Array<{ count: number }>>`
        select count(*)::int as count from raw_captures where external_key = ${externalCandidate.externalKey}
      `;
      expect(rawCaptureRows[0]?.count).toBeGreaterThanOrEqual(1);

      const externalClaimResponse = await app.fetch(new Request("http://test/v1/transactions/commands/claim-listing", {
        method: "POST",
        headers: { "content-type": "application/json", "idempotency-key": `contract-external-claim-${Date.now()}`, "x-hoardr-session-token": sessionToken },
        body: JSON.stringify({ listingId: externalListingId, quantity: 1 })
      }));
      expect(externalClaimResponse.status).toBe(403);

      const claimIdempotencyKey = `contract-claim-${Date.now()}`;
      const claimResponse = await app.fetch(new Request("http://test/v1/transactions/commands/claim-listing", {
        method: "POST",
        headers: { "content-type": "application/json", "idempotency-key": claimIdempotencyKey, "x-hoardr-session-token": sessionToken },
        body: JSON.stringify({ listingId: createdListingBody.listing.id, quantity: 1 })
      }));
      expect(claimResponse.status).toBe(200);
      const claimBody = await claimResponse.json() as { status: string; claim: { id: string; status: string; listingId: string } };
      expect(claimBody.status).toBe("completed");
      expect(claimBody.claim).toMatchObject({ status: "RESERVED", listingId: createdListingBody.listing.id });

      const replayClaimResponse = await app.fetch(new Request("http://test/v1/transactions/commands/claim-listing", {
        method: "POST",
        headers: { "content-type": "application/json", "idempotency-key": claimIdempotencyKey, "x-hoardr-session-token": sessionToken },
        body: JSON.stringify({ listingId: createdListingBody.listing.id, quantity: 1 })
      }));
      expect(replayClaimResponse.status).toBe(200);
      const replayClaimBody = await replayClaimResponse.json() as { claim: { id: string } };
      expect(replayClaimBody.claim.id).toBe(claimBody.claim.id);

      const conflictingClaimResponse = await app.fetch(new Request("http://test/v1/transactions/commands/claim-listing", {
        method: "POST",
        headers: { "content-type": "application/json", "idempotency-key": `contract-claim-conflict-${Date.now()}`, "x-hoardr-session-token": sessionToken },
        body: JSON.stringify({ listingId: createdListingBody.listing.id, quantity: 1 })
      }));
      expect(conflictingClaimResponse.status).toBe(409);


      const claimantClaimsResponse = await app.fetch(new Request("http://test/v1/transactions/claims", {
        headers: { "x-hoardr-session-token": sessionToken }
      }));
      expect(claimantClaimsResponse.status).toBe(200);
      const claimantClaimsBody = await claimantClaimsResponse.json() as { claims: Array<{ claim: { id: string }; role: string }> };
      expect(claimantClaimsBody.claims.find((entry) => entry.claim.id === claimBody.claim.id)?.role).toBe("claimant");

      const giverClaimsResponse = await app.fetch(new Request("http://test/v1/transactions/claims", {
        headers: { "x-hoardr-session-token": posterSessionToken }
      }));
      expect(giverClaimsResponse.status).toBe(200);
      const giverClaimsBody = await giverClaimsResponse.json() as { claims: Array<{ claim: { id: string }; role: string }> };
      expect(giverClaimsBody.claims.find((entry) => entry.claim.id === claimBody.claim.id)?.role).toBe("giver");

      const exchangeResponse = await app.fetch(new Request(`http://test/v1/transactions/claims/${claimBody.claim.id}/exchange`, {
        headers: { "x-hoardr-session-token": sessionToken }
      }));
      expect(exchangeResponse.status).toBe(200);
      const exchangeBody = await exchangeResponse.json() as { exchange: { thread: { id: string }; turns: unknown[] } };
      expect(exchangeBody.exchange.thread.id).toBeTruthy();

      const proposalPayload = {
        type: "proposal",
        priceCents: 0,
        quantity: 1,
        pickupWindow: {
          startsAt: new Date(Date.now() + 3600000).toISOString(),
          endsAt: new Date(Date.now() + 7200000).toISOString()
        },
        note: "Contract pickup proposal"
      };
      const proposalResponse = await app.fetch(new Request("http://test/v1/transactions/commands/post-exchange-turn", {
        method: "POST",
        headers: { "content-type": "application/json", "idempotency-key": `contract-proposal-${Date.now()}`, "x-hoardr-session-token": sessionToken },
        body: JSON.stringify({ claimId: claimBody.claim.id, payload: proposalPayload })
      }));
      expect(proposalResponse.status).toBe(200);
      const proposalBody = await proposalResponse.json() as { exchange: { claim: { status: string }; turns: Array<{ payload: { type: string } }> } };
      expect(proposalBody.exchange.claim.status).toBe("CONTACTING");
      expect(proposalBody.exchange.turns.some((turn) => turn.payload.type === "proposal")).toBe(true);

      const acceptResponse = await app.fetch(new Request("http://test/v1/transactions/commands/post-exchange-turn", {
        method: "POST",
        headers: { "content-type": "application/json", "idempotency-key": `contract-accept-${Date.now()}`, "x-hoardr-session-token": posterSessionToken },
        body: JSON.stringify({ claimId: claimBody.claim.id, payload: { type: "accept", acceptedPriceCents: 0, quantity: 1 } })
      }));
      expect(acceptResponse.status).toBe(200);

      const claimantHandoffResponse = await app.fetch(new Request("http://test/v1/transactions/commands/post-exchange-turn", {
        method: "POST",
        headers: { "content-type": "application/json", "idempotency-key": `contract-handoff-claimant-${Date.now()}`, "x-hoardr-session-token": sessionToken },
        body: JSON.stringify({ claimId: claimBody.claim.id, payload: { type: "handoff_confirm", confirmedAt: new Date().toISOString() } })
      }));
      expect(claimantHandoffResponse.status).toBe(200);
      const claimantHandoffBody = await claimantHandoffResponse.json() as { exchange: { claim: { status: string }; waitingForOtherHandoffConfirmation: boolean } };
      expect(claimantHandoffBody.exchange.claim.status).not.toBe("FULFILLED");
      expect(claimantHandoffBody.exchange.waitingForOtherHandoffConfirmation).toBe(true);

      const giverHandoffResponse = await app.fetch(new Request("http://test/v1/transactions/commands/post-exchange-turn", {
        method: "POST",
        headers: { "content-type": "application/json", "idempotency-key": `contract-handoff-giver-${Date.now()}`, "x-hoardr-session-token": posterSessionToken },
        body: JSON.stringify({ claimId: claimBody.claim.id, payload: { type: "handoff_confirm", confirmedAt: new Date().toISOString() } })
      }));
      expect(giverHandoffResponse.status).toBe(200);
      const giverHandoffBody = await giverHandoffResponse.json() as { exchange: { claim: { status: string }; thread: { status: string }; handoffComplete: boolean } };
      expect(giverHandoffBody.exchange.claim.status).toBe("FULFILLED");
      expect(giverHandoffBody.exchange.thread.status).toBe("HANDOFF_CONFIRMED");
      expect(giverHandoffBody.exchange.handoffComplete).toBe(true);

      const messageRows = await client.sql<Array<{ count: number }>>`
        select count(*)::int as count from contact_messages where claim_id = ${claimBody.claim.id}
      `;
      expect(messageRows[0]?.count).toBeGreaterThanOrEqual(4);

      // The listing is now CLAIMED. A merely candidate/alerted match must not keep
      // surfacing dead inventory while the asynchronous stale-match sweep is pending.
      const deadInventoryMatchesResponse = await app.fetch(new Request("http://test/v1/demand/matches", {
        headers: { "x-hoardr-session-token": sessionToken }
      }));
      expect(deadInventoryMatchesResponse.status).toBe(200);
      const deadInventoryMatchesBody = await deadInventoryMatchesResponse.json() as { matches: Array<{ match: { id: string; status: string } }> };
      expect(deadInventoryMatchesBody.matches.some((entry) => entry.match.id === cribMatch!.match.id)).toBe(false);

      // CLAIM_PENDING is user-actioned claim history, not fresh inventory. Mirror the
      // state the claim command writes when it is given a matchId and prove it remains visible.
      await client.sql`
        update matches set status = 'CLAIM_PENDING', updated_at = now()
        where id = ${cribMatch!.match.id}
      `;
      const historicalMatchesResponse = await app.fetch(new Request("http://test/v1/demand/matches", {
        headers: { "x-hoardr-session-token": sessionToken }
      }));
      expect(historicalMatchesResponse.status).toBe(200);
      const historicalMatchesBody = await historicalMatchesResponse.json() as { matches: Array<{ match: { id: string; status: string } }> };
      expect(historicalMatchesBody.matches.find((entry) => entry.match.id === cribMatch!.match.id)?.match.status).toBe("CLAIM_PENDING");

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
  }, 120_000);

});
