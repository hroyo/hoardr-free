#!/usr/bin/env tsx
import postgres from "postgres";
import { parseJudgePolicyConfigJson } from "../../packages/core/src/domains/judge/service.js";
import { resolveAdminScriptLane } from "./script-lane.js";

const { lane, values, args } = resolveAdminScriptLane();
const apply = args.includes("--apply");
const limitArg = args.find((arg) => arg.startsWith("--limit="));
const limit = Math.max(1, Math.min(500, Number(limitArg?.slice("--limit=".length) ?? 100)));
if (!Number.isFinite(limit)) throw new Error("--limit must be a finite number.");

const connectionString = values.DATABASE_URL_DIRECT;
const apiBaseUrl = values.API_BASE_URL?.replace(/\/$/, "");
const workerToken = values.INTERNAL_WORKER_TOKEN ?? values.CRON_SECRET;
if (!connectionString || connectionString.includes("replace-")) throw new Error(`DATABASE_URL_DIRECT is required in env/${lane}.env.`);
if (!apiBaseUrl || apiBaseUrl.includes("replace-")) throw new Error(`API_BASE_URL is required in env/${lane}.env.`);
if (!workerToken || workerToken.includes("replace-")) throw new Error(`INTERNAL_WORKER_TOKEN or CRON_SECRET is required in env/${lane}.env.`);

type ListingRow = { id: string; created_at: Date | string };
type PolicyRow = { id: string; config_json: Record<string, unknown> | string };

function jsonObject(value: Record<string, unknown> | string): Record<string, unknown> {
  return typeof value === "string" ? JSON.parse(value) as Record<string, unknown> : value;
}

const sql = postgres(connectionString, { prepare: false, max: 1 });
try {
  const promoted = await sql<PolicyRow[]>`
    select id, config_json
    from policy_versions
    where domain = 'judge' and status = 'PROMOTED'
  `;
  if (promoted.length !== 1) throw new Error(`Expected exactly one PROMOTED judge policy in ${lane}; found ${promoted.length}.`);
  const policy = promoted[0]!;
  const parsedConfig = parseJudgePolicyConfigJson(jsonObject(policy.config_json));
  if ("error" in parsedConfig) throw new Error(`PROMOTED judge policy config is invalid: ${parsedConfig.error}`);

  const listings = await sql<ListingRow[]>`
    select id, created_at
    from listings
    where status = 'ACTIVE'
    order by created_at asc
    limit ${limit}
  `;

  const plan = {
    lane,
    apply,
    promotedPolicyVersionId: policy.id,
    catalogExtractionEnabled: parsedConfig.config.catalogExtractionEnabled === true,
    activeListingsSelected: listings.length,
    listingIds: listings.map((row) => row.id)
  };
  if (!apply) {
    console.log(JSON.stringify({ ...plan, dryRun: true, hint: "Re-run with --apply to invoke production-policy re-judging. This uses the live judge path and can consume Tier-1 model budget." }, null, 2));
    process.exitCode = 0;
  } else {
    const results: Array<Record<string, unknown>> = [];
    const errors: Array<Record<string, unknown>> = [];
    for (const row of listings) {
      const idempotencyKey = `catalog-projection-backfill-${lane}-${policy.id}-${row.id}`;
      try {
        const response = await fetch(`${apiBaseUrl}/v1/judge/commands/judge-listing`, {
          method: "POST",
          headers: {
            authorization: `Bearer ${workerToken}`,
            "content-type": "application/json",
            "idempotency-key": idempotencyKey
          },
          body: JSON.stringify({ listingId: row.id }),
          signal: AbortSignal.timeout(180_000)
        });
        const body = await response.json().catch(() => ({})) as Record<string, unknown>;
        if (!response.ok) {
          errors.push({ listingId: row.id, status: response.status, body });
          continue;
        }
        const verdict = body.verdict as Record<string, unknown> | undefined;
        results.push({
          listingId: row.id,
          verdict: verdict?.verdict,
          confidence: verdict?.confidence,
          policyVersionId: verdict?.policyVersionId,
          replayed: body.replayed === true
        });
      } catch (error) {
        errors.push({ listingId: row.id, error: error instanceof Error ? error.message : String(error) });
      }
    }

    const projectionRows = listings.length === 0 ? [] : await sql<Array<{
      total: number | string;
      categorized: number | string;
      with_projection: number | string;
      with_attrs: number | string;
    }>>`
      select count(*) as total,
        count(*) filter (where canonical_category is not null) as categorized,
        count(*) filter (where catalog_projection is not null) as with_projection,
        count(*) filter (where attrs <> '{}'::jsonb) as with_attrs
      from listings
      where id = any(${listings.map((row) => row.id)})
    `;

    console.log(JSON.stringify({
      ...plan,
      dryRun: false,
      completed: results.length,
      failed: errors.length,
      results,
      errors: errors.slice(0, 25),
      projectionRows: projectionRows[0]
    }, null, 2));
    if (errors.length > 0) process.exitCode = 1;
  }
} finally {
  await sql.end({ timeout: 5 });
}
