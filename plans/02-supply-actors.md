# Plan 02 — Supply Ingestion, Deduplication & Scrapers (Wave 1)

- **Wave:** 1 (Parallel — runs after Wave 0 merges)
- **Depends on:** `00-foundation-spine.md`
- **References:** `PLAN_REBUILD.md` (§2), `ARCHITECTURE.md` (§7–§9), `BUILD_PLAN.md` (§2)

---

## Objective

Build the `supply` domain (normalized listings, 3-tier cross-source deduplication, freshness TTLs, point revalidation, listing takedown/opt-out, and ingest cost circuit breakers), the R2 blob storage port, and disposable Tier-1 scrapers in `apps/actors`.

---

## Exclusive Write Ownership

- `packages/core/src/domains/supply/**`
- `packages/core/src/ports/storage/**`
- `packages/db/src/schema/supply.ts`
- `apps/api/src/routes/supply.ts`
- `apps/actors/**`
- `apps/worker/src/tasks/supply/**`

## Read-Only Dependencies

- `packages/contracts/**` (frozen — do not modify)
- `packages/db/src/client.ts`, `packages/core/src/tx.ts`, `packages/core/src/ports/interfaces.ts`

## Do Not Touch

- Any other domain folder, `packages/db/src/schema/index.ts`, `apps/api/src/routes/index.ts`, root `package.json`, or SQL migration files.

---

## Deliverables

1. **Supply Schema & State Machine (`schema/supply.ts`, `domains/supply`)**
   - Tables: `sources`, `raw_captures` (metadata + R2 object key), `listing_clusters`, `listings` (with `version` for CAS, `kind: physical | digital`, `tier: scraped | first_party`, `status`, `lastSeenAt`, `freshUntil`, `verifiedAt`, PostGIS `location` point, photo hashes, and `takedown_requested_at`).
   - Enforced state transitions: `INGESTED → PREFILTERED_OUT | JUDGING → ACTIVE | REJECTED → STALE | GONE | CLAIMED | EXPIRED`.
   - Commands:
     - `supply.ingest` (batch/delta candidate intake, emits `supply.listing_ingested` outbox event)
     - `supply.revalidateListing` (single live check via source adapter → updates `verifiedAt` or marks `GONE`)
     - `supply.createFirstPartyListing` (structured giver upload for Phase 4 Expo composer)
     - `supply.requestTakedown` (compliance opt-out/removal endpoint that hides listing immediately and records audit trail)
2. **Three-Tier Deduplication Pipeline (`domains/supply/dedupe.ts`)**
   - Tier 1: Exact `(source_id, external_id)` lookup.
   - Tier 2: Primary photo perceptual hash (`pHash/dHash`) + geohash bucket + normalized title/category similarity (thresholds read from versioned config, not hardcoded constants — see `[OPEN-1]`).
   - Tier 3: Attach cross-source duplicates to a canonical `listing_clusters` record.
3. **Freshness & Cost Circuit Breakers**
   - Index-polling diff logic (fetch detail pages only for unseen or changed IDs).
   - Hard ingest rate breaker: max ingests/hour/source (halts runaway/broken-dedupe scrapers and emits ops alert event).
   - PII hygiene helper: strips raw phone numbers/emails from scraped descriptions before exposing listings on public/MCP read responses.
4. **Storage Port (`ports/storage`)**
   - Cloudflare R2 S3-compatible adapter (`put`, `get`, `presign`) + local filesystem fallback for offline dev.
5. **Disposable Tier-1 Scrapers (`apps/actors/**`, `apps/worker/src/tasks/supply/**`)**
   - Strictly isolated from Postgres and `packages/core` — writes raw payloads to R2 and submits normalized items exclusively via `apps/api`'s `supply.ingest` command.
   - Tier-1 public HTTP/`impit` adapters: **Craigslist SF free** + **Trash Nothing / Freecycle** + **r/SFlist** (with recorded HTML/JSON fixture snapshots for deterministic offline tests).
   - Pluggable browser-worker runner scaffold (Patchright) behind async start/poll contract for future JS-walled sources (with proxy bandwidth breaker).
   - Trigger.dev cron tasks for adaptive source polling and stale TTL sweeps (`apps/worker/src/tasks/supply/**`).

---

## Definition of Done

- [ ] Schema pushes cleanly to Docker Postgres (`drizzle-kit push`).
- [ ] Replayed Tier-1 HTML/JSON fixtures ingest end-to-end → R2 raw archive → normalized `listings` with zero live network calls.
- [ ] Unit & contract tests prove:
  - All 3 dedupe tiers collapse exact and near-duplicate listings into one `listing_cluster`.
  - Simulated runaway ingest trips the hourly cost circuit breaker and halts cleanly.
  - `supply.revalidateListing` stamps `verifiedAt` on live items and transitions missing items to `GONE`.
  - `supply.requestTakedown` removes listing from active queries immediately; raw scraped phone/email PII is redacted from public outputs.
- [ ] `pnpm check:types && pnpm check:boundaries` pass offline.
