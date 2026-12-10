#!/usr/bin/env tsx
/**
 * Backfill Tier-1.5 desire profiles (SERENDIPITY_DESIRE_PIPELINE_PLAN_V2 §6)
 * by repeatedly invoking the hosted `/v1/judge/internal/desire-batch-sweep`
 * endpoint until no unscored non-curb keepers remain. The sweep itself is
 * idempotent and cost-capped per day; this script just keeps the drain going
 * past the per-invocation limit. Dev-lane default; --prod requires an
 * explicit flag like every other admin script.
 *
 *   pnpm exec tsx scripts/lane/backfill-desire-profiles.ts --dev [--limit=120] [--rounds=20]
 */
import postgres from "postgres";
import { resolveAdminScriptLane } from "./script-lane.js";

const { lane, values, args } = resolveAdminScriptLane();
const limitArg = args.find((arg) => arg.startsWith("--limit="));
const limit = Math.max(1, Math.min(120, Number(limitArg?.slice("--limit=".length) ?? 120)));
const roundsArg = args.find((arg) => arg.startsWith("--rounds="));
const maxRounds = Math.max(1, Math.min(100, Number(roundsArg?.slice("--rounds=".length) ?? 20)));

const connectionString = values.DATABASE_URL_DIRECT;
// BACKFILL_API_BASE_URL override: the hosted function caps at ~60s, which
// kills multi-batch runs mid-drain (partial progress persists per batch, but
// rounds waste selection work). Pointing at a local dev-lane API server
// (same dev Neon/R2) drains without a duration cap.
const apiBaseUrl = (process.env.BACKFILL_API_BASE_URL ?? values.API_BASE_URL)?.replace(/\/$/, "");
const workerToken = values.CRON_SECRET ?? values.INTERNAL_WORKER_TOKEN;
if (!connectionString || connectionString.includes("replace-")) throw new Error(`DATABASE_URL_DIRECT is required in env/${lane}.env.`);
if (!apiBaseUrl || apiBaseUrl.includes("replace-")) throw new Error(`API_BASE_URL is required in env/${lane}.env.`);
if (!workerToken || workerToken.includes("replace-")) throw new Error(`CRON_SECRET or INTERNAL_WORKER_TOKEN is required in env/${lane}.env.`);

const sql = postgres(connectionString, { prepare: false, max: 1 });
try {
  const pendingBefore = await sql<{ count: string | number }[]>`
    select count(*) as count
    from listings l
    inner join lateral (
      select verdict from verdicts where listing_id = l.id order by created_at desc limit 1
    ) v on true
    where l.status = 'ACTIVE'
      and v.verdict = 'keeper'
      and l.desire_scored_at is null
      and coalesce(l.attrs->>'curbAlert', 'false') != 'true'
  `;
  const before = Number(pendingBefore[0]?.count ?? 0);
  console.log(JSON.stringify({ lane, pendingBefore: before, limit, maxRounds }, null, 2));
  if (before === 0) {
    console.log("Nothing to backfill.");
    process.exit(0);
  }

  let totalProcessed = 0;
  let totalCostMicros = 0;
  const allErrors: Array<Record<string, unknown>> = [];
  for (let round = 1; round <= maxRounds; round += 1) {
    const response = await fetch(`${apiBaseUrl}/v1/judge/internal/desire-batch-sweep?limit=${limit}`, {
      method: "POST",
      headers: { authorization: `Bearer ${workerToken}`, "content-type": "application/json" },
      body: "{}"
    });
    const payload = await response.json().catch(() => ({})) as Record<string, unknown>;
    if (!response.ok) {
      console.error(JSON.stringify({ round, status: response.status, payload }, null, 2));
      throw new Error(`Sweep round ${round} failed with HTTP ${response.status}.`);
    }
    const processed = Number(payload.processedCount ?? 0);
    const cost = Number(payload.runCostMicros ?? 0);
    totalProcessed += processed;
    totalCostMicros += cost;
    if (Array.isArray(payload.errors)) allErrors.push(...payload.errors as Array<Record<string, unknown>>);
    console.log(JSON.stringify({
      round,
      status: payload.status,
      selected: payload.selectedCount,
      processed,
      costMicros: cost,
      errors: Array.isArray(payload.errors) ? payload.errors.length : 0,
      ...(payload.costYield ? { costYield: payload.costYield } : {})
    }));
    if (processed === 0 || payload.costYield) break;
  }

  const pendingAfterRows = await sql<{ count: string | number }[]>`
    select count(*) as count
    from listings l
    inner join lateral (
      select verdict from verdicts where listing_id = l.id order by created_at desc limit 1
    ) v on true
    where l.status = 'ACTIVE'
      and v.verdict = 'keeper'
      and l.desire_scored_at is null
      and coalesce(l.attrs->>'curbAlert', 'false') != 'true'
  `;
  console.log(JSON.stringify({
    done: true,
    lane,
    totalProcessed,
    totalCostMicros,
    totalCostUsd: totalCostMicros / 1_000_000,
    pendingBefore: before,
    pendingAfter: Number(pendingAfterRows[0]?.count ?? 0),
    errorCount: allErrors.length,
    errors: allErrors.slice(0, 10)
  }, null, 2));
} finally {
  await sql.end();
}
