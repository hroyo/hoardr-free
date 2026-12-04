# Plan 02 — Supply Ingestion, Deduplication & Scrapers (Wave 1)

- **Wave:** 1 (Parallel — runs after Wave 0 merges)
- **Depends on:** `00-foundation-spine.md`
- **References:** `PRODUCT.md` (§2), `ARCHITECTURE.md` (§7–§9, ADR-3, ADR-5), `BUILD_PLAN.md` (§2)

---

## Objective

Build the price- and quantity-ready `supply` domain (normalized listings, 3-tier cross-source deduplication, freshness TTLs, point revalidation, listing takedown/opt-out, and ingest cost circuit breakers), the Cloudflare R2 blob storage port ($0 egress), and transitional disposable Tier-1 scrapers in `apps/actors`.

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
   - Tables: `sources`, `raw_captures` (metadata + R2 object key), `listing_clusters`, `listings` with:
     - Concurrency & inventory: `version` (CAS), `quantity_total` (default `1`), `quantity_remaining` (default `1`)
     - Classification & ownership: `kind: physical | digital`, `tier: scraped | first_party`, `owner_user_id` (nullable — populated for first-party Expo & external-agent listings)
     - Forward-compatible pricing: `pricing_mode: free | fixed | obo | auction | barter` (default `'free'`), `ask_price_cents` (default `0`), `currency` (default `'USD'`)
     - Freshness & compliance: `status`, `lastSeenAt`, `freshUntil`, `verifiedAt`, PostGIS `location` point, photo hashes, and `takedown_requested_at`.
   - Enforced state transitions: `INGESTED → PREFILTERED_OUT | JUDGING → ACTIVE | REJECTED → STALE | GONE | CLAIMED | EXPIRED`.
   - Commands:
     - `supply.ingest` (batch/delta candidate intake, emits `supply.listing_ingested` outbox event)
     - `supply.revalidateListing` (single live check via source adapter → updates `verifiedAt` or marks `GONE`)
     - `supply.createFirstPartyListing` (structured giver upload for Expo composer and external agents posting via MCP — 100% push-driven and exclusive)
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
   - Cloudflare R2 S3-compatible adapter (`put`, `get`, `presign`) — kept over Vercel Blob for **$0 egress** — plus local filesystem fallback for offline dev.
   - Public/private split: processed listing-photo variants live under a public-read prefix/bucket served behind a Cloudflare custom domain (free edge caching; no per-request transformation service — no ImageKit-class vendor). Raw scrape originals stay private, presigned-URL only.
5. **Image Processing Pipeline (`domains/supply/images`)**
   - One decode pass per photo at ingest (scraped or first-party): strip EXIF (GPS/privacy), then emit in the same pass — WebP variants `thumb` (~400w) / `card` (~800w) / `full` (~1600w, q≈80) written to R2, `pHash/dHash` for Tier-2 dedupe (never decode twice), plus width/height, dominant color, and a **thumbhash** placeholder string.
   - Postgres stores only compact metadata per photo: variant key template, width/height, thumbhash (~30 bytes), dominant hex, pHash — consistent with ARCHITECTURE.md §285 (no blobs).
   - API feed/detail responses embed variant URLs + thumbhash + aspect ratio inline so clients (Expo `expo-image`, web) never construct URLs, never need a second round trip for placeholders, and render with zero layout shift. Client-side contract: `expo-image` placeholders + FlashList recycling + prefetch of next-page card variants.
   - Giver upload path: client-side compression (`expo-image-manipulator` at capture) → presigned R2 upload → same ingest pipeline — never ship multi-MP originals upstream on cellular.
6. **Transitional Disposable Scrapers (`apps/actors/**`, `apps/worker/src/tasks/supply/**`)**
   - Strictly isolated from Postgres and `packages/core` — writes raw payloads to R2 and submits normalized items exclusively via `apps/api`'s `supply.ingest` command so scraping can be throttled or retired as exclusive supply grows.
   - **Tier-1 HTTP (`impit`) adapters:** **Craigslist SF free** + **Trash Nothing / Freecycle** + **r/SFlist** (with recorded HTML/JSON fixture snapshots for deterministic offline tests). Run as **batched Vercel Cron/Function jobs** (every 10–15 min for fast SF feeds, 4×/day for slower feeds — **never** 1 Workflow per raw scraped listing).
   - **Bursty browser runner scaffold (Patchright in Vercel Sandbox):** Isolated microVM runner with snapshot support, Active CPU billing, and proxy bandwidth breaker for future JS-walled sources (portable to a raw container if ever needed 24/7).
   - Scheduled Vercel Cron jobs for adaptive source polling and stale TTL sweeps (`apps/worker/src/tasks/supply/**`).

---

## Definition of Done

- [ ] Schema pushes cleanly to the dev-lane Neon database (`pnpm db:push:dev`).
- [ ] Replayed Tier-1 HTML/JSON fixtures ingest end-to-end → R2 raw archive → normalized `listings` (with `pricing_mode = 'free'`, `ask_price_cents = 0`, `quantity_remaining >= 1`) with zero live network calls.
- [ ] Unit & contract tests prove:
  - All 3 dedupe tiers collapse exact and near-duplicate listings into one `listing_cluster`.
  - Simulated runaway ingest trips the hourly cost circuit breaker and halts cleanly.
  - `supply.revalidateListing` stamps `verifiedAt` on live items and transitions missing items to `GONE`.
  - `supply.createFirstPartyListing` works for both human Expo uploads and delegated external agents via MCP.
  - `supply.requestTakedown` removes listing from active queries immediately; raw scraped phone/email PII is redacted from public outputs.
  - The image pipeline produces `thumb`/`card`/`full` WebP variants + thumbhash + EXIF-stripped metadata from one fixture photo in a single decode pass, and feed responses carry variant URLs/thumbhash/aspect ratio inline.
- [ ] `pnpm check:types && pnpm check:boundaries` pass offline.
