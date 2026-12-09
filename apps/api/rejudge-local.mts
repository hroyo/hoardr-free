// Local rejudge — runs the exact judge-listing command path (minus HTTP) against
// the dev lane. Used when the hosted dev API build predates the battery.
import postgres from "postgres";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL(".", import.meta.url)), "../..");
const envText = readFileSync(resolve(root, "env/dev.env"), "utf8");
for (const line of envText.split("\n")) {
  const m = /^([A-Z_]+)=(.*)$/.exec(line.trim());
  if (m) process.env[m[1]] = m[2].replace(/^"|"$/g, "");
}

const limit = Math.max(1, Number(process.argv[2] ?? 1));

const { getApiServices } = await import("./src/realtime/composition.js");
const { catalogProjectionFromVerdict } = await import("@hoardr/core");
const services = getApiServices();

const sql = postgres(process.env.DATABASE_URL!, { prepare: false, max: 2 });
const listings = await sql<Array<{ id: string }>>`
  select id from listings where status = 'ACTIVE' order by created_at asc limit ${limit}`;
console.log(`rejudging ${listings.length} listings`);
await sql.end();

const results: Array<{ listingId: string; verdict: string; confidence: number }> = [];
const errors: Array<{ listingId: string; error: string }> = [];
const queue = [...listings];
async function worker() {
  for (;;) {
    const row = queue.shift();
    if (!row) return;
    try {
      const result = await services.runDomainCommand({
        callerScope: "script:rejudge-local",
        commandName: "judge.judgeListing",
        idempotencyKey: `local-rejudge-dev-${row.id}`,
        commandInput: { listingId: row.id },
        eventType: "judge.listing_judged",
        eventPayload: (response) => ({
          listingId: row.id,
          verdictId: (response.verdict as { id: string }).id,
          verdict: (response.verdict as { verdict: string }).verdict,
          confidence: (response.verdict as { confidence: number }).confidence,
          occurredAt: new Date().toISOString()
        }),
        execute: async (tx) => {
          const listing = await tx.supply.getListing(row.id);
          if (!listing) throw new Error("Listing not found.");
          const judged = await tx.judge.judgeListing(listing, { recompute: true });
          await tx.supply.writeCatalogProjection(listing.id, catalogProjectionFromVerdict({ verdict: judged.verdict, listing }));
          if (judged.verdict.verdict === "reject") {
            await tx.supply.setListingStatus(listing.id, "REJECTED", { verifiedAt: new Date().toISOString() });
          }
          return judged;
        }
      });
      const v = result.response.verdict as { verdict: string; confidence: number };
      results.push({ listingId: row.id, verdict: v.verdict, confidence: v.confidence });
    } catch (e) {
      errors.push({ listingId: row.id, error: String(e).slice(0, 300) });
    }
  }
}
await Promise.all(Array.from({ length: 4 }, worker));
const counts: Record<string, number> = {};
for (const r of results) counts[r.verdict] = (counts[r.verdict] ?? 0) + 1;
console.log(JSON.stringify({ completed: results.length, failed: errors.length, verdictCounts: counts, errors: errors.slice(0, 5), sample: results.slice(0, 10) }, null, 1));
process.exit(0);
