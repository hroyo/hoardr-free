# Hoardr lane provisioning runbook

This runbook records the Wave 0 lane state and the account-level steps that still require a human owner. It is operational documentation, not a second architecture source; `AGENTS.md`, `ARCHITECTURE.md`, and `plans/00-foundation-spine.md` remain canonical.

## Current implementation snapshot (2026-12-04)

- Wave 0 foundation, Wave 1 identity/ledger/OAuth/outbox foundation, and the first listing/claim walking skeleton are merged to `main` through PRs #18 and #22.
- Wave 1 completion/hardening slice implemented and hosted-proven: first-party photo upload now resizes/compresses client-side, uploads JPEG bytes through `POST /v1/supply/commands/upload-photo`, processes them server-side with sharp into private WebP thumb/card/full variants in R2, strips metadata by re-encoding, stores thumbhash/dominant-color/perceptual-hash metadata in `listing_photos`, attaches photos transactionally at listing creation, and returns 7-day signed read URLs in feed/detail responses. The hosted proof fetched a signed `image/webp` variant successfully.
- A deterministic first judge/filter slice is live behind listing creation/ingestion: versioned policy rows, verdicts, and immutable receipts are persisted; deterministic scam/hazard/junk/prompt-injection vetoes reject unsafe listings, while missing/insufficient evidence resolves to `needs_review` and well-evidenced listings can become `keeper`. This is deliberately not the full Plan 03 LLM/eval system yet — model calls are zero-cost deterministic typed answers, policy promotion/eval regression automation remains incomplete, and rejected listings are hidden only for newly judged rows.
- Matching lifecycle and notifications now have a first hardening slice: strictness tiers affect minimum match scores, new matches are marked alerted and create in-app notification rows, matches can be passed, wants can be paused/resumed, claims can reference matches and move them to `CLAIM_PENDING`, and claimant/giver exchange turns create notification rows. Push notification delivery is still not implemented; notifications are currently in-app/web-visible foundation state.
- Claims now have cancellation and lease-release foundations: claimants can cancel reservations, inventory is restored transactionally, listing status becomes ACTIVE again when appropriate, and an internal-worker sweep endpoint can release expired RESERVED/CONTACTING leases. The sweeper endpoint exists but is not yet wired to a cron/workflow trigger.
- Hosted wave proof passed against `https://hoardr-api-dev.vercel.app`: signup → photo upload → signed WebP variant fetch (`image/webp`) → first-party listing creation with photo attachment → keeper verdict plus four deterministic receipt checks → want match → in-app match notification → claim reservation with owner notification → cancellation → claim `RELEASED` and inventory restored to `ACTIVE`/quantity 1.

- The wants/matches thin product slice is merged to `main` through PR #24 / direct fast-forward push and has been deployed to the dev lane for verification: users can declare wants, new listings are matched against active wants, new wants are matched against active listings, and the Expo web client has a “Wants & matches” inbox.
- The first external-supply thin slice is merged to `main` and proven against the dev lane: a lane-guarded Craigslist SF free actor fetches public search/detail HTML, archives raw captures in the dev R2 bucket, submits normalized candidates only through `POST /v1/supply/commands/ingest-external-listings`, and exact `(source_id, external_key)` dedupe turns repeat polls into updates rather than duplicates. This is still a thin slice, not the full Plan 02 supply system: there is no scheduled cron, external-image archiving pipeline, cross-source cluster dedupe, LLM judge gate, revalidation/takedown loop, or PII redaction layer yet.
- Live dev ingestion proof: first poll inserted 10 real Craigslist listings and archived 11 raw objects; second poll inserted 0 and updated the same 10. A sampled R2 raw capture was read back successfully (18,070 bytes of HTML). Hosted API proof showed 10 Craigslist listings visible in the feed with source metadata, and an attempt to claim an external listing correctly returned 403 because pickup/availability remain controlled by the original source.
- The dev database now includes the additive `sources`, `raw_captures`, `listing_clusters`, `listings`, `claims`, `contact_threads`, `contact_messages`, `wants`, and `matches` tables plus `listings.external_key` and the exact-source dedupe index. These pushes were additive; normal future schema evolution still needs the deliberate migration workflow rather than ad hoc force pushes.
- The Expo product web client is live at `https://hoardr-free--dev.expo.app/` with real API-backed product screens. External listings are labeled `External · Craigslist SF Bay free · unverified` and detail pages deep-link to the original listing instead of offering a Hoardr claim. It is intentionally still a skeleton, not the full marketplace: push notification delivery, payments, LLM/eval-gated judging, dispute flow, scheduled lease sweeping, and production polish are still incomplete.
- The Next.js marketing shell is live at `https://hoardr-dev.vercel.app/`. Separately, marketing/landing-page work is isolated in open PR #23; local uncommitted copies of that work remain in `apps/web` and should not be mixed into product-skeleton PRs.
- `hoardr-api-dev` is live at `https://hoardr-api-dev.vercel.app/health`. The pickup-coordination deployment proof passed at commit `930f02673119` in lane `dev` through immutable deployment `https://hoardr-api-c01i46mp1-hroyos-projects.vercel.app`; subsequent documentation-only commits do not require another runtime deploy.
- `WEB_APP_ORIGINS` is configured on `hoardr-api-dev` for `http://localhost:8081` and `https://hoardr-free--dev.expo.app`; browser CORS preflight passed with the session-token header. Immutable EAS deployment URLs are used first for static artifact/lane proof, but interactive browser proofs must use the stable dev alias because each immutable EAS preview host is a distinct origin and is not in the explicit trusted-origin list.
- Pickup coordination is now part of the dev-lane walking skeleton: every successful first-party claim creates a participant-only `contact_threads` room, the API exposes participant claims and typed exchange turns, and the Expo web client has Pickups plus `/exchange/[claimId]` screens. The thin slice supports text notes, pickup-window proposals, acceptance, and two-sided handoff confirmation; claim rows move `RESERVED → CONTACTING → FULFILLED` only after both claimant and giver confirm. It deliberately does not yet include exact-address/PII disclosure, reminders/notifications, disputes, payments, or lease-expiry release automation.
- Hosted two-account API proof passed against `https://hoardr-api-dev.vercel.app`: separate giver/claimant/outsider signups, first-party listing creation, claim reservation with thread creation, correct claimant/giver inbox roles, outsider exchange access denied with 403, pickup proposal moving the claim to `CONTACTING`, note + acceptance turns, first handoff confirmation remaining unfulfilled, second handoff confirmation reaching `FULFILLED`/`HANDOFF_CONFIRMED`.
- Expo web deployment proof passed at immutable deployment `https://hoardr-free--t1mww1elkx.expo.app` and stable alias `https://hoardr-free--dev.expo.app`; recursive bundle inspection found the new Pickups, pickup-coordination, proposal, and handoff UI. No fresh visual browser screenshot was captured because this machine still lacks a supported local browser automation runtime.
- Hosted API smoke passed for both matching directions: a new listing matched an already-active want, a newly declared want matched an already-active listing, match rows were hydrated with want/listing context, and transparent explanations/scores were returned.
- Headless Chromium browser proof passed with no browser errors: create account → open Wants & matches → declare a want → see the matching listing and explanation → open the listing → claim it → Reserved state visible. The deployed Expo web proof used immutable deployment `https://hoardr-free--3njvxygynh.expo.app` for artifact verification and alias `https://hoardr-free--dev.expo.app` for the interactive CORS-proof flow.
- The deployment packaging blocker is resolved for the current API shape: workspace TypeScript sources are bundled into `apps/api/dist`, the root `index.js` Hono entrypoint points at that bundle, and the lane wrapper performs serialized root-level `vercel pull/build/deploy --prebuilt` runs for `hoardr-dev` then `hoardr-api-dev`. There is also an explicit `pnpm deploy:api:dev` path that builds/audits/deploys/proves only the API project, allowing product backend deploys while marketing files in `apps/web` are being edited in parallel.
- `env/dev.env` currently points public API config at `https://hoardr-api-dev.vercel.app`. Local-start ergonomics still need a deliberate way to choose local API versus hosted dev API rather than depending on whichever happens to be in the single lane file.

## Provisioned dev lane (2026-12-03)

### Neon

- Project: `hoardr-dev`
- Project ID: `old-fog-60112873`
- Region: `aws-us-east-2`
- PostgreSQL: 18
- Default branch: `main` (`br-snowy-truth-bdoetmcg`)
- Database: `hoardr`
- Role: `hoardr_owner`
- Neon Realtime: enabled
- Extensions verified through the live contract test: `postgis` and `vector`

Branch workflow:

1. Feature development uses a branch of the dev project where useful; never prod data.
2. CI uses `scripts/lane/neon-ci-branch.mjs` to create an ephemeral branch per test run, executes `tests/contract/neon-harness.test.ts`, and deletes the branch in `afterAll` teardown.
3. Ephemeral branches receive a two-hour expiry as a second-line cleanup control.

The PostgreSQL 17 project originally named `hoardr-dev` was created before discovering Neon Realtime requires PostgreSQL 18. After explicit human approval, it was verified empty (`logical_size: 0`, zero user tables/materialized views) and deleted. The deleted project was `soft-rice-75450475` / `hoardr-dev-pg17-retained-empty`.

### Vercel

- Team scope: `hroyos-projects`
- Project: `hoardr-dev`
- Project ID: `prj_MfMfMJk1RXrb6EynRY0LoKQDOvo9`
- Region policy: `iad1` in committed `vercel.json`
- Git repository: connected to `hroyo/hoardr-free` after explicit human approval; production branch is `main`
- Monorepo project settings: root directory `apps/web`, framework `nextjs`, build command `cd ../.. && pnpm turbo run build --filter=@hoardr/web`
- Hosted lane authority: `HOARDR_LANE=dev` and `HOARDR_LANE_AUTHORITY=vercel-project` are explicit project config in Production/Preview/Development; package scripts also require `VERCEL_PROJECT_NAME=hoardr-dev` before accepting a Vercel build as lane-proven.
- Deployment commands still pass explicit project/scope targets.

### Vercel API project

- Initial dev schema state: the dev database was verified empty except PostGIS catalog tables, then the Wave 1 schema was applied with `pnpm db:push:dev --force`. The force flag was safe only because this was the first schema creation in an empty dev lane; future schema evolution needs the normal migration workflow, not ad hoc force pushes.

- Project: `hoardr-api-dev`
- Project ID: `prj_JVODLKsfZ1yCh5xqcVLp42KVl787`
- Root directory: `apps/api`
- Framework preset: Hono
- Git repository: connected to `hroyo/hoardr-free`; production branch `main`
- Production-shaped lane alias intended for dev: `https://hoardr-api-dev.vercel.app`
- Lane authority and runtime env/secrets are configured in Production/Preview/Development, including database, auth, worker, cron, webhook, R2, and `WEB_APP_ORIGINS` values. Secret values were written directly to Vercel and never printed.
- The production-shaped dev alias is live for the walking-skeleton implementation. Exact lane/version/revision proof and browser/API smoke evidence are recorded in the snapshot above.

### Expo/EAS

- EAS project: `@hroyo/hoardr`
- EAS project ID: `11b99478-6c81-4ad1-87c6-4e6ab51ef16a`
- Committed app config injects the ID from `EAS_PROJECT_ID` rather than hardcoding the lane-specific value.
- Expo monorepo shape follows the official EAS monorepo rule: `eas.json` lives in `apps/mobile`, and lane wrappers invoke `eas build` with `apps/mobile` as the working directory rather than from the repository root.
- CI robot: `hoardr-ci` (`d9060d94-015f-4f31-aaf4-e667e545ed01`) with `VIEW`, `PUBLISH`, and `RUN` permissions on `hroyo`.
- GitHub secret `EXPO_TOKEN` is configured. The token material was written directly to GitHub and never printed or committed.

## Provisioned prod lane (2026-12-03)

### Neon

- Project: `hoardr-prod`
- Project ID: `restless-breeze-47832201`
- Region: `aws-us-east-2`
- PostgreSQL: 18
- Default branch: `main` (`br-delicate-fog-bem0xlig`)
- Database: `hoardr`
- Role: `hoardr_owner`
- Neon Realtime: enabled
- Extensions enabled: `postgis` 3.6.4 and `vector` 0.8.7
- Connectivity proof: `pnpm db:push:prod` reached the prod database and reported `No changes detected` for the intentionally empty Wave 0 schema.

Neon is on the Launch plan. Prod scale-to-zero is disabled (`suspend_timeout_seconds=-1`); dev intentionally keeps 5-minute autosuspend for cost. Operational caveat: always-on prod compute needs a roughly weekly manual restart to pick up Neon compute-image updates.

### Vercel

- Team scope: `hroyos-projects`
- Project: `hoardr-prod`
- Project ID: `prj_B19F0IYg7o1EDLCKFVVWLUxwmA1V`
- Region policy: `iad1` in committed `vercel.json`
- Git repository: intentionally not connected yet; prod deployment linkage should be reviewed separately.
- No production deployment has been performed.

Vercel Workflows, Queues, and Cron do not have separate manually provisioned projects; their lane isolation boundary is the separate Vercel project plus lane-specific env/secrets. In the dev lane, the outbox queue topic, private queue-triggered consumer, and legacy cron job have now been invoked once as part of the Wave 1 smoke proof. Vercel Workflows have not been introduced yet.

## Env and secrets

- Committed templates are `env/dev.example.env` and `env/prod.example.env`; real secret-bearing lane files are exactly `env/dev.env` and `env/prod.env`, both gitignored. Lane commands load exactly one real lane file — there is no `.local.env`/`.ci.env` precedence chain.
- Mobile public config is limited to `EXPO_PUBLIC_*` values. Database URLs and server secrets must never appear in mobile/EAS public config.
- GitHub secrets currently configured: `DATABASE_URL`, `DATABASE_URL_DIRECT`, `NEON_API_KEY`, `NEON_DEV_PROJECT_ID`, `EXPO_TOKEN`
- Prod Neon credentials currently exist only in the gitignored local prod lane file on this machine. They were not added to GitHub Actions because production secret protection/environments should be reviewed before prod CI or deployment use.
- Cloudflare R2 is provisioned and verified: `hoardr-dev` and `hoardr-prod` buckets use separate bucket-scoped account-level API tokens. Write/read roundtrips passed in both lanes and cross-lane access was actively refused in both directions. Token values live only in the gitignored lane env files/secret stores; do not commit them.

## Remaining human-only provisioning

1. ~~Neon paid-plan decision~~ — **DONE** (2026-12-04): org upgraded to Launch; prod scale-to-zero disabled (`suspend_timeout_seconds=-1`), dev intentionally keeps 5-minute autosuspend. Weekly manual prod compute restart required for Neon image updates.
2. ~~API deployment proof~~ — **DONE** (2026-12-04): `pnpm deploy:dev` completed the serialized web+API prebuilt deploys and immutable `/health` lane/version/revision proofs. Create `hoardr-api-prod` only after the prod Git/deployment policy is decided.
3. **Prod Git connection/deployment policy**: decide whether `hoardr-prod` connects to GitHub, which branch/settings it uses, and how production secrets are protected.
4. **Production secrets**: create protected production-lane secret storage before any prod deployment or CI use. `CRON_SECRET` is required for the API outbox cron in addition to the existing auth/worker/webhook secrets.

## Command discipline

Use explicit lane commands only:

```sh
pnpm start:dev
pnpm build:dev
pnpm deploy:dev
pnpm db:push:dev
```

Bare `pnpm start`, `pnpm build`, and `pnpm db:push` refuse with the lane matrix. `pnpm deploy` is intercepted by pnpm's built-in experimental deploy command before repo scripts run; use only `pnpm deploy:dev` or `pnpm deploy:prod`. Deploy wrappers build before deploying.
