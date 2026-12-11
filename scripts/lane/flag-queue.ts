#!/usr/bin/env tsx
/**
 * Listing audit-flag queue (plan 22) — the headless-consumer handle for the
 * flag → resolve → diff loop. Dev-lane default; --prod is explicit like
 * every other admin script.
 *
 *   pnpm exec tsx scripts/lane/flag-queue.ts --dev list [--status=open] [--json]
 *   pnpm exec tsx scripts/lane/flag-queue.ts --dev show <flagId>
 *
 * `list` prints open flags newest-first (id, listing, reason, note, flagger,
 * age). `show` prints the frozen flag-time snapshot vs the listing's current
 * row state. Stdout stays boring and parseable — an agent consumes this.
 */
import postgres from "postgres";
import { resolveAdminScriptLane } from "./script-lane.js";

const { lane, values, args } = resolveAdminScriptLane();
const command = args[0] ?? "list";
const statusArg = args.find((arg) => arg.startsWith("--status="));
const status = statusArg?.slice("--status=".length) ?? "open";
const asJson = args.includes("--json");

const connectionString = values.DATABASE_URL_DIRECT ?? values.DATABASE_URL;
if (!connectionString || connectionString.includes("replace-")) throw new Error(`DATABASE_URL is required in env/${lane}.env.`);

const sql = postgres(connectionString, { prepare: false, max: 1 });
try {
  if (command === "list") {
    const rows = await sql<Array<{
      id: string; listing_id: string; title: string | null; reason: string; note: string | null;
      flagger_id: string; created_at: string; listing_category: string | null; canonical_category: string | null;
    }>>`
      select f.id, f.listing_id, l.title, f.reason, f.note, f.flagger_id, f.created_at,
        l.category as listing_category, l.canonical_category
      from listing_flags f
      left join listings l on l.id = f.listing_id
      where f.status = ${status}
      order by f.created_at desc
      limit 200
    `;
    if (asJson) {
      console.log(JSON.stringify(rows, null, 2));
    } else {
      console.log(`listing_flags — status=${status} — ${rows.length} row(s) [lane=${lane}]`);
      for (const row of rows) {
        const age = Math.round((Date.now() - new Date(row.created_at).getTime()) / 3600000);
        console.log(`  ${row.id}  ${row.reason.padEnd(18)}  ${row.listing_id} "${row.title ?? "?"}"  flagger=${row.flagger_id}  ${age}h ago`);
        console.log(`      cat: ${row.listing_category ?? "-"} → ${row.canonical_category ?? "-"}${row.note ? `  note: ${row.note}` : ""}`);
      }
    }
  } else if (command === "show") {
    const flagId = args.find((arg, i) => i > 0 && !arg.startsWith("--"));
    if (!flagId) throw new Error("show requires a flag id: flag-queue.ts --dev show <flagId>");
    const rows = await sql<Array<Record<string, unknown>>>`
      select f.*, l.title, l.category as current_raw_category, l.canonical_category as current_canonical,
        l.catalog_projection as current_projection, l.status as listing_status
      from listing_flags f
      left join listings l on l.id = f.listing_id
      where f.id = ${flagId}
      limit 1
    `;
    const row = rows[0];
    if (!row) throw new Error(`No flag ${flagId}`);
    const latest = await sql<Array<Record<string, unknown>>>`
      select verdict, confidence, policy_version_id, created_at
      from verdicts where listing_id = ${row.listing_id as string}
      order by created_at desc limit 1
    `;
    console.log(JSON.stringify({
      flag: row,
      current: { latestVerdict: latest[0] ?? null },
      comparison: {
        snapshotRawCategory: (row.snapshot_json as Record<string, unknown>)?.rawCategory ?? null,
        currentRawCategory: row.current_raw_category ?? null,
        snapshotCanonical: (row.snapshot_json as Record<string, unknown>)?.canonicalCategory ?? null,
        currentCanonical: row.current_canonical ?? null,
        snapshotPolicy: (row.snapshot_json as Record<string, unknown>)?.policyVersionId ?? null,
        currentPolicy: latest[0]?.policy_version_id ?? null
      }
    }, null, 2));
  } else {
    throw new Error(`Unknown command "${command}" — use: list | show <flagId>`);
  }
} finally {
  await sql.end();
}
