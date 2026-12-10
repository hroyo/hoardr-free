import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { createDbClient, type HoardrDbClient } from "@hoardr/db/client";
import type { Listing, Match, Want } from "@hoardr/contracts";
import { DemandService, type DemandRepository, type MatchWithContext } from "../domains/demand/service.js";
import { searchMatchCandidates } from "./match-search.js";
import type { SqlExecutor } from "./sql-executor.js";
import type { EmbeddingPort } from "../domains/demand/embedding.js";

const RUN_CONTRACT = process.env.RUN_DEMAND_CONTRACT_TESTS === "1";
const root = process.cwd();
const statePath = join("/tmp", `hoardr-demand-neon-${process.pid}.json`);

function laneEnv(): Record<string, string> {
  const output: Record<string, string> = {};
  try {
    for (const line of readFileSync(join(root, "env/dev.env"), "utf8").split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const equals = trimmed.indexOf("=");
      if (equals < 1) continue;
      const key = trimmed.slice(0, equals).replace(/^export\s+/, "");
      let value = trimmed.slice(equals + 1);
      if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
      output[key] = value;
    }
  } catch {
    // The explicit skip below keeps normal unit runs hermetic.
  }
  return output;
}

function isoFuture(hours: number): string {
  return new Date(Date.now() + hours * 60 * 60 * 1000).toISOString();
}

describe.skipIf(!RUN_CONTRACT)("demand matching ephemeral Neon contract", () => {
  let client: HoardrDbClient;
  let branchCreated = false;

  beforeAll(async () => {
    const env = { ...process.env, ...laneEnv() } as NodeJS.ProcessEnv;
    if (!env.NEON_PROJECT_ID || env.NEON_PROJECT_ID.includes("replace-")) {
      throw new Error("NEON_PROJECT_ID is required for RUN_DEMAND_CONTRACT_TESTS=1.");
    }
    execFileSync(process.execPath, ["scripts/lane/neon-ci-branch.mjs", "create", "--output", statePath], {
      cwd: root,
      env,
      stdio: ["ignore", "pipe", "pipe"]
    });
    branchCreated = true;
    const state = JSON.parse(readFileSync(statePath, "utf8")) as { databaseUrl: string };
    client = createDbClient(state.databaseUrl);
    // Extension creation intentionally precedes drizzle-kit push: pgvector and
    // PostGIS types/indexes must exist before the schema is materialized.
    await client.sql`create extension if not exists vector`;
    await client.sql`create extension if not exists postgis`;
    execFileSync("pnpm", ["--dir", "packages/db", "exec", "drizzle-kit", "push", "--force"], {
      cwd: root,
      env: { ...env, DATABASE_URL: state.databaseUrl, DATABASE_URL_DIRECT: state.databaseUrl },
      stdio: ["ignore", "pipe", "pipe"]
    });
  }, 120_000);

  afterAll(async () => {
    if (client) await client.sql.end({ timeout: 5 });
    if (branchCreated && existsSync(statePath)) {
      try {
        execFileSync(process.execPath, ["scripts/lane/neon-ci-branch.mjs", "delete", "--output", statePath], {
          cwd: root,
          env: { ...process.env, ...laneEnv() } as NodeJS.ProcessEnv,
          stdio: ["ignore", "pipe", "pipe"]
        });
      } finally {
        rmSync(statePath, { force: true });
      }
    }
  }, 60_000);

  it("uses SQL radius, pgvector, strict verdicts, first-party cluster dedupe, worth data, and lifecycle sweep", async () => {
    const sql = client.sql;
    const schemaColumns = await sql<{ column_name: string }[]>`
      select column_name from information_schema.columns
      where table_schema = 'public' and table_name in ('wants', 'listing_embeddings') and column_name in ('embedding', 'kind', 'min_value_cents', 'content_hash', 'model')
    `;
    expect(new Set(schemaColumns.map((row) => row.column_name))).toEqual(new Set(["embedding", "kind", "min_value_cents", "content_hash", "model"]));
    const vectorIndexes = await sql<{ indexname: string; indexdef: string }[]>`
      select indexname, indexdef from pg_indexes
      where schemaname = 'public' and indexname in ('wants_embedding_hnsw_idx', 'listing_embeddings_embedding_hnsw_idx')
    `;
    expect(vectorIndexes).toHaveLength(2);
    expect(vectorIndexes.every((row) => row.indexdef.includes("hnsw") && row.indexdef.includes("vector_cosine_ops"))).toBe(true);

    const suffix = `${Date.now()}`;
    const userId = `usr_demand_contract_${suffix}`;
    await sql`insert into users (id, email, name) values (${userId}, ${`demand-${suffix}@example.com`}, 'Demand Contract')`;
    await sql`
      insert into sources (id, kind, external_key, enabled)
      values ('src_first_party', 'first_party', 'first_party', true)
      on conflict (id) do nothing
    `;
    await sql`
      insert into sources (id, kind, external_key, enabled)
      values ('src_craigslist_contract', 'craigslist', ${`contract-${suffix}`}, true)
      on conflict (id) do nothing
    `;
    await sql`
      insert into policy_versions (id, domain, version, status, config_json)
      values (${`pol_demand_contract_${suffix}`}, 'judge', 1, 'PROMOTED', '{}'::jsonb)
    `;

    async function insertListing(input: {
      id: string;
      clusterId: string;
      sourceId: string;
      title: string;
      description?: string;
      latitude?: number;
      longitude?: number;
      attributes?: Record<string, unknown>;
      verdict?: "keeper" | "reject" | "needs_review" | undefined;
    }): Promise<void> {
      await sql`insert into listing_clusters (id) values (${input.clusterId}) on conflict (id) do nothing`;
      await sql`
        insert into listings (
          id, cluster_id, source_id, title, description, category, pricing_mode, ask_price_cents,
          quantity_total, quantity_remaining, status, neighborhood, latitude, longitude,
          attributes_json, fresh_until, created_at, updated_at
        ) values (
          ${input.id}, ${input.clusterId}, ${input.sourceId}, ${input.title}, ${input.description ?? ""}, 'furniture', 'free', 0,
          1, 1, 'ACTIVE', 'Mission', ${input.latitude ?? null}, ${input.longitude ?? null},
          ${JSON.stringify(input.attributes ?? {})}::jsonb, ${isoFuture(48)}, now(), now()
        )
      `;
      if (input.verdict) {
        await sql`
          insert into verdicts (
            id, listing_id, policy_version_id, verdict, confidence,
            fair_value_low_cents, fair_value_high_cents, condition_grade, scam_risk, worth_explanation
          ) values (
            ${`ver_${input.id}`}, ${input.id}, ${`pol_demand_contract_${suffix}`}, ${input.verdict}, 0.96,
            10000, 14000, 'good', 0.01, 'contract verdict'
          )
        `;
      }
    }

    await insertListing({
      id: `lst_fp_${suffix}`, clusterId: `clu_dup_${suffix}`, sourceId: "src_first_party",
      title: "Oak bookshelf", description: "Solid wood bookshelf", latitude: 37.7755, longitude: -122.4185, verdict: "keeper"
    });
    await insertListing({
      id: `lst_scraped_${suffix}`, clusterId: `clu_dup_${suffix}`, sourceId: "src_craigslist_contract",
      title: "Oak bookshelf", description: "Solid wood bookshelf", latitude: 37.7755, longitude: -122.4185, verdict: "keeper"
    });
    await insertListing({
      id: `lst_far_${suffix}`, clusterId: `clu_far_${suffix}`, sourceId: "src_craigslist_contract",
      title: "Oak bookshelf", description: "Solid wood bookshelf", latitude: 37.8044, longitude: -122.2711, verdict: "keeper"
    });
    await insertListing({
      id: `lst_digital_${suffix}`, clusterId: `clu_digital_${suffix}`, sourceId: "src_craigslist_contract",
      title: "Digital bookshelf plans", description: "Bookshelf woodworking plans", latitude: 40.7128, longitude: -74.006,
      attributes: { kind: "digital" }, verdict: "keeper"
    });
    await insertListing({
      id: `lst_reject_${suffix}`, clusterId: `clu_reject_${suffix}`, sourceId: "src_craigslist_contract",
      title: "Oak bookshelf", description: "Solid wood bookshelf", latitude: 37.7755, longitude: -122.4185, verdict: "reject"
    });
    await insertListing({
      id: `lst_unjudged_${suffix}`, clusterId: `clu_unjudged_${suffix}`, sourceId: "src_craigslist_contract",
      title: "Oak bookshelf", description: "Solid wood bookshelf", latitude: 37.7755, longitude: -122.4185
    });
    await insertListing({
      id: `lst_claimed_${suffix}`, clusterId: `clu_claimed_${suffix}`, sourceId: "src_craigslist_contract",
      title: "Oak bookshelf", description: "Solid wood bookshelf", latitude: 37.7755, longitude: -122.4185, verdict: "keeper"
    });
    await insertListing({
      id: `lst_passed_${suffix}`, clusterId: `clu_passed_${suffix}`, sourceId: "src_craigslist_contract",
      title: "Oak bookshelf", description: "Solid wood bookshelf", latitude: 37.7755, longitude: -122.4185, verdict: "keeper"
    });

    const repository = {
      sql,
      async insertWant(want: Want) {
        await sql`
          insert into wants (id, user_id, query, category, status, strictness_tier, max_price_cents, mandate_json, bundle_id, created_at, updated_at)
          values (${want.id}, ${want.userId}, ${want.query}, ${want.category ?? null}, ${want.status}, ${want.strictnessTier}, ${want.maxPriceCents},
            ${JSON.stringify(want.mandateJson)}::jsonb, ${want.bundleId ?? null}, ${want.createdAt}, ${want.updatedAt})
        `;
      },
      async findWant() { return undefined; },
      async listWantsForUser() { return [] as Want[]; },
      async listActiveWants() { return [] as Want[]; },
      async listActiveListings() { return [] as Listing[]; },
      async insertMatchIgnore() { return false; },
      async findMatch() { return undefined as MatchWithContext | undefined; },
      async updateWantStatus() { undefined; },
      async updateMatchStatus(matchId: string, status: Match["status"], updatedAt: string) {
        await sql`update matches set status = ${status}, updated_at = ${updatedAt} where id = ${matchId}`;
      },
      async listMatchesForUser() { return [] as MatchWithContext[]; },
      async getTasteProfile() { return undefined; },
      async upsertTasteProfile() { /* contract path — profile writes inert */ },
      async insertWantBundle() { /* contract path — projects inert */ },
      async findWantBundle() { return undefined; },
      async listWantBundlesForUser() { return []; },
      async updateWantBundle() { undefined; },
      async listWantsForBundle() { return []; },
      async listMatchesForBundle() { return []; },
      async getUserListingState() { return undefined; },
      async upsertUserListingState() { /* contract path — feed state inert */ },
      async listUserListingStatesForUser() { return []; }
    } satisfies DemandRepository & { sql: typeof sql };

    const embeddingPort: EmbeddingPort = {
      model: "contract/bookshelf-embedding",
      dimensions: 1536,
      async embedText(text: string) {
        const vector = new Array<number>(1536).fill(0);
        vector[text.toLowerCase().includes("bookshelf") ? 0 : 1] = 1;
        return vector;
      }
    };
    const service = new DemandService(repository, { embeddingPort });
    const declared = await service.declareWant(userId, {
      query: "bookshelf",
      category: "furniture",
      latitude: 37.7749,
      longitude: -122.4194,
      radiusKm: 2,
      minValueCents: 12_000
    });
    expect((declared as Want & { embedding?: number[] }).embedding).toHaveLength(1536);

    await sql`
      insert into claims (id, listing_id, claimant_user_id, status)
      values (${`clm_contract_${suffix}`}, ${`lst_claimed_${suffix}`}, ${userId}, 'RESERVED')
    `;
    await sql`
      insert into matches (id, want_id, listing_id, status, cluster_id, score, worth_explanation, created_at, updated_at)
      values (${`mtc_prior_pass_${suffix}`}, ${declared.id}, ${`lst_passed_${suffix}`}, 'PASSED', ${`clu_passed_${suffix}`}, 0.8, 'prior pass', now(), now())
    `;
    const exclusionProbe = await searchMatchCandidates(sql as unknown as SqlExecutor, {
      id: declared.id,
      userId,
      query: "bookshelf",
      category: "furniture",
      kind: "any",
      maxPriceCents: 0,
      minValueCents: 12_000,
      latitude: 37.7749,
      longitude: -122.4194,
      radiusKm: 2,
      embedding: (declared as Want & { embedding?: number[] }).embedding
    });
    const probedIds = new Set(exclusionProbe.map((candidate) => candidate.listingId));
    expect(probedIds.has(`lst_claimed_${suffix}`)).toBe(false);
    expect(probedIds.has(`lst_passed_${suffix}`)).toBe(false);
    expect(probedIds.has(`lst_far_${suffix}`)).toBe(false);
    expect(probedIds.has(`lst_reject_${suffix}`)).toBe(false);
    expect(probedIds.has(`lst_unjudged_${suffix}`)).toBe(false);

    const created = await service.matchWantAgainstActiveListings(declared);
    const byListing = new Map(created.map((match) => [match.listingId as string, match]));
    expect(byListing.has(`lst_fp_${suffix}`)).toBe(true);
    expect(byListing.has(`lst_scraped_${suffix}`)).toBe(false);
    expect(created.filter((match) => (match as Match & { clusterId?: string }).clusterId === `clu_dup_${suffix}`)).toHaveLength(1);
    expect(byListing.has(`lst_far_${suffix}`)).toBe(false);
    expect(byListing.has(`lst_digital_${suffix}`)).toBe(true);
    expect(byListing.has(`lst_reject_${suffix}`)).toBe(false);
    expect(byListing.has(`lst_unjudged_${suffix}`)).toBe(false);
    expect(created).toHaveLength(2);

    const physical = byListing.get(`lst_fp_${suffix}`)! as Match & {
      clusterId: string;
      dealMarginCents: number;
      worthComponentsJson: Record<string, unknown>;
    };
    expect(physical.distanceMeters).toBeGreaterThan(0);
    expect(physical.distanceMeters).toBeLessThan(2_000);
    expect(physical.dealMarginCents).toBe(12_000);
    expect(physical.worthComponentsJson).toMatchObject({
      scoringMode: "semantic",
      semanticSimilarity: 1,
      compValueCents: 12_000,
      firstParty: true
    });
    expect(physical.worthExplanation).toContain("fit");
    expect(physical.worthExplanation).toContain("mi away");
    expect(physical.worthExplanation).toContain("comp value");

    const embeddingRows = await sql<{ count: number }[]>`select count(*)::integer as count from listing_embeddings`;
    expect(embeddingRows[0]?.count).toBeGreaterThanOrEqual(2);
    const wantEmbeddingRows = await sql<{ count: number }[]>`select count(*)::integer as count from wants where id = ${declared.id} and embedding is not null`;
    expect(wantEmbeddingRows[0]?.count).toBe(1);

    await sql`update listings set status = 'GONE' where id = ${`lst_fp_${suffix}`}`;
    await sql`update listings set fresh_until = now() - interval '1 minute' where id = ${`lst_digital_${suffix}`}`;
    expect(await service.sweepStaleMatches()).toBe(2);
    const statuses = await sql<{ listing_id: string; status: string }[]>`
      select m.listing_id, m.status
      from matches m
      where m.want_id = ${declared.id}
      order by m.listing_id
    `;
    expect(Object.fromEntries(statuses.map((row) => [row.listing_id, row.status]))).toEqual({
      [`lst_digital_${suffix}`]: "EXPIRED",
      [`lst_fp_${suffix}`]: "DROPPED_STALE",
      [`lst_passed_${suffix}`]: "PASSED"
    });
  }, 60_000);
});
