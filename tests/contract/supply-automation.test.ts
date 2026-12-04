import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import postgres from "postgres";
import type { IngestListingInput } from "@hoardr/contracts";
import { createDbClient } from "../../packages/db/src/client";
import { SupplyService, supplyAutomationConfigFromEnv, type ExternalListingCandidate } from "../../packages/core/src/domains/supply/service";
import { SqlSupplyRepository } from "../../apps/api/src/realtime/sql-supply-repository";
import { controlledInheritedEnv, loadLaneEnv } from "../../scripts/lane/env.js";

const root = process.cwd();
const { values: laneEnv } = loadLaneEnv(root, "dev");
const env = { ...controlledInheritedEnv(), ...laneEnv };
const statePath = join(root, ".neon-ci-supply-contract-state.json");
let createdBranch = false;
let sql: postgres.Sql | undefined;
let databaseUrl = "";

function candidate(externalKey: string, observedAt: string): ExternalListingCandidate {
  return {
    idempotencyKey: `contract-${externalKey}` as IngestListingInput["idempotencyKey"],
    sourceId: "src_craigslist_sfbay_free",
    externalKey,
    url: `https://sfbay.craigslist.org/${externalKey}.html` as IngestListingInput["url"],
    title: "Contract oak table",
    description: "Solid oak table. Call (415) 555-0199.",
    category: "furniture",
    pricingMode: "free",
    askPriceCents: 0,
    quantity: 1,
    neighborhood: "Capitola",
    latitude: 36.9741,
    longitude: -121.9533,
    imageKeys: [],
    attributesJson: { externalImageUrls: [], imagePhash: "ffffffffffffffff" },
    observedAt
  };
}

beforeAll(async () => {
  if (!env.NEON_PROJECT_ID || env.NEON_PROJECT_ID.includes("replace-")) {
    throw new Error("NEON_PROJECT_ID is required for the supply contract test; run with dev lane env or CI secrets.");
  }
  execFileSync(process.execPath, ["scripts/lane/neon-ci-branch.mjs", "create", "--output", statePath], {
    cwd: root,
    env: env as NodeJS.ProcessEnv,
    stdio: ["ignore", "pipe", "pipe"]
  });
  createdBranch = true;
  const state = JSON.parse(readFileSync(statePath, "utf8"));
  databaseUrl = state.databaseUrl;
  sql = postgres(databaseUrl, { prepare: false, max: 1 });
  execFileSync("pnpm", ["--dir", "packages/db", "exec", "drizzle-kit", "push", "--force"], {
    cwd: root,
    env: { ...env, DATABASE_URL_DIRECT: databaseUrl, DATABASE_URL: databaseUrl } as NodeJS.ProcessEnv,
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

describe("supply automation schema and repository contract", () => {
  it("pushes circuit-breaker source state columns", async () => {
    const columns = await sql!<{ column_name: string }[]>`
      select column_name from information_schema.columns
      where table_schema = 'public' and table_name = 'sources'
        and column_name in ('ingest_window_started_at', 'ingest_count_in_window', 'ingest_circuit_opened_at')
      order by column_name
    `;
    expect(columns.map((column) => column.column_name)).toEqual(["ingest_circuit_opened_at", "ingest_count_in_window", "ingest_window_started_at"]);
  });

  it("persists source TTL freshness, exact dedupe, revalidation, stale state, and immediate takedown exclusion", async () => {
    const client = createDbClient(databaseUrl);
    try {
      const repository = new SqlSupplyRepository(client);
      const service = new SupplyService(repository, {
        config: supplyAutomationConfigFromEnv({} as NodeJS.ProcessEnv),
        revalidator: async (listing) => listing.title.includes("gone")
          ? { outcome: "gone", checkedAt: new Date().toISOString(), httpStatus: 404, reason: "fixture 404" }
          : { outcome: "live", checkedAt: new Date().toISOString(), httpStatus: 200 }
      });
      const input = {
        source: { id: "src_craigslist_sfbay_free", kind: "craigslist" as const, externalKey: "sfbay-free", url: "https://sfbay.craigslist.org/search/zip" },
        listings: [candidate("contract-live", new Date().toISOString())]
      };
      const first = await service.ingestExternalListings(input);
      expect(first.insertedCount).toBe(1);
      const inserted = first.newListings[0]!;
      expect(inserted.verifiedAt).toBeUndefined();
      expect((new Date(inserted.freshUntil).getTime() - new Date(inserted.lastSeenAt).getTime()) / 3_600_000).toBeCloseTo(48, 1);

      const nearDuplicate = await service.ingestExternalListings({
        ...input,
        listings: [{
          ...candidate("contract-live-near-duplicate", new Date().toISOString()),
          attributesJson: { externalImageUrls: [], imagePhash: "fffffffffffffffe", imageDhash: "fffffffffffffffe" }
        }]
      });
      expect(nearDuplicate.insertedCount).toBe(1);
      const attachedCopy = nearDuplicate.newListings[0]!;
      expect(attachedCopy.clusterId).toBe(inserted.clusterId);
      expect(attachedCopy.attributesJson.dedupe).toMatchObject({
        tier: 2,
        duplicateOfListingId: inserted.id,
        canonicalClusterId: inserted.clusterId,
        clusterAttachDeferred: false
      });
      const clusterRows = await client.sql<Array<{ count: number }>>`
        select count(*)::int as count from listings where cluster_id = ${inserted.clusterId}
      `;
      expect(clusterRows[0]?.count).toBe(2);

      const second = await service.ingestExternalListings(input);
      expect(second.insertedCount).toBe(0);
      expect(second.updatedCount).toBe(1);

      const revalidated = await service.revalidateListing(inserted.id);
      expect(revalidated.status).toBe("ACTIVE");
      expect(revalidated.verifiedAt).toBeTruthy();
      expect(new Date(revalidated.freshUntil).getTime()).toBeGreaterThan(Date.now() + 40 * 60 * 60 * 1000);

      expect((await service.requestTakedown(inserted.id)).status).toBe("GONE");
      const audit = await client.sql<Array<{ takedown_requested_at: Date | null }>>`select takedown_requested_at from listings where id = ${inserted.id}`;
      expect(audit[0]?.takedown_requested_at).toBeTruthy();
      expect((await repository.searchListings({ limit: 20 })).some((listing) => listing.id === inserted.id)).toBe(false);

      const oldObserved = new Date(Date.now() - 49 * 60 * 60 * 1000).toISOString();
      const staleIngest = await service.ingestExternalListings({ ...input, listings: [candidate("contract-stale", oldObserved)] });
      const staleId = staleIngest.newListings[0]!.id;
      expect((await service.markListingStaleIfExpired(staleId))?.status).toBe("STALE");

      const goneIngest = await service.ingestExternalListings({ ...input, listings: [{ ...candidate("contract-gone", new Date().toISOString()), title: "Contract gone chair" }] });
      expect((await service.revalidateListing(goneIngest.newListings[0]!.id)).status).toBe("GONE");
    } finally {
      await client.sql.end({ timeout: 5 });
    }
  }, 30_000);
});
