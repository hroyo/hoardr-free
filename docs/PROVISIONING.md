# Hoardr lane provisioning runbook

This runbook records the Wave 0 lane state and the account-level steps that still require a human owner. It is operational documentation, not a second architecture source; `AGENTS.md`, `ARCHITECTURE.md`, and `plans/00-foundation-spine.md` remain canonical.

## Current implementation snapshot (2026-12-05 — post "Real Loop" wave, domains+auth updated)

The "Real Loop" wave (merged to `main` at `80a5718`, deployed and live-proven) completed the four remaining Wave 1 tracks plus mobile UX. State of the system now:

### Judge — real LLM tier live
- Real spend-ladder judge: Tier-0 deterministic vetoes → cost breaker → Tier-1 typed battery through Vercel AI Gateway (`generateObject`, zero tools, untrusted-data delimiters, default `google/gemini-2.5-flash-lite`) → deterministic decision layer as sole authority. `requireTier1ForKeeper` caps unjudged-evidence listings at `needs_review`; gateway failure degrades gracefully rather than erroring or waving inventory through.
- **Live proof**: dev-lane verdicts show real completed Tier-1 calls via Vercel deployment OIDC (no API key needed) — e.g. 659+131 tokens, ~1.1s latency, 119 micros (~$0.0001) per judgment, full typed receipt with category/condition/fair-value/injection-flag. AI Gateway auth resolution: `AI_GATEWAY_API_KEY` env first, Vercel OIDC fallback.
- Offline eval harness: 35 golden fixtures (scam/hazard/junk/keeper/insufficient-evidence/prompt-injection), `pnpm eval:regression` passes at 100% agreement with differential injection proof — a fully compromised model cannot improve an injection payload's outcome. Policy promotion remains deliberately manual; no Tier-2 escalation, promotion CLI, or drift backcheck yet.

### Supply — automation live on cron
- Six Vercel cron entries wired in `apps/api/vercel.json`, all verified live with the exact platform invocation (GET + `Authorization: Bearer CRON_SECRET`): outbox sweep (5min), **ingest poll** (10min), **stale sweep** (15min), **revalidation sweep** (hourly), **expired-claims sweep** (10min), **stale-match sweep** (20min). Unauthenticated calls fail closed 401/403.
- Live ingest proof: poll searched 30 Craigslist SF free listings, diff logic avoided all detail refetches for unchanged summaries, 28 updated. Behind it: per-source freshness TTLs, takedown endpoint (immediate hide + audit), read-time phone/email PII redaction, external photo fetching through the sharp pipeline (bounded, CDN-allowlisted, failure-tolerant), Tier-2 near-duplicate cluster attachment (transactional, `FOR UPDATE` cluster lock), per-source hourly ingest circuit breaker.

### Demand — geo + semantic matching live
- Strict SQL match read model: ACTIVE + quantity remaining + fresh + untaken-down + latest verdict `keeper` + price ceiling + self/passed/claimed exclusion + cluster-level `DISTINCT ON` dedupe + first-party-priority ordering + strictness thresholds from versioned policy config.
- PostGIS radius filtering via `ST_DWithin` on existing lat/lng columns; pgvector HNSW embedding columns on `wants` and a demand-owned `listing_embeddings` projection with lazy content-hash-keyed regeneration. Worth scoring emits structured components + one-sentence explanations ("0.91 fit, 1.4 mi away, ~$120 comp value, free").
- **Embeddings are live** (fixed 2026-12-04): the root cause was a premature auth guard in the embedding port — it checked `VERCEL_OIDC_TOKEN` as a static env var, but Vercel injects OIDC dynamically at request time through `@vercel/oidc`, so the guard silently skipped every embed attempt. Embeddings now generate via `google/gemini-embedding-001` at 1536 dimensions (~1.2s per call), proven end-to-end: want declared through the hosted API persists a real vector. An internal diagnostic (`GET /v1/demand/internal/embed-probe`, system-actor-only) now surfaces gateway embedding health in-band. First-party posts also capture optional lat/lng, so geo filtering applies to user-posted inventory too.

### Transactions — exchange completion live
- Lease-expiry sweep: idempotent, transactional inventory restoration, notifies both parties, minute-bucket idempotency keys safe for cron.
- Pickup disclosure enforced in the read path: exact pickup details never serialize before proposal acceptance or to non-participants; giver-only writes as auditable turns. Report flow (`no_show`/`item_gone`/`item_not_as_described`/`other`) → terminal `DISPUTED`, thread closure, counterparty notification, inventory released only while actually reserved.
- Hosted proof wave: full two-account flow (claim → proposal → accept → dual handoff → FULFILLED) plus cancellation → RELEASED → inventory restored → ACTIVE.

### Product client
- Expo web at `https://hoardr-free--dev.expo.app/`: notification center with unread badges + deep links, full exchange room (pickup disclosure card/locked placeholder, giver details editor, lease countdown, report flow, handoff states), wants geo inputs (manual lat/lng/radius — no device location this wave), match explanation chips, consistent empty/error/loading states. Real Craigslist inventory is flowing in and browsable.
- `deploy:api:dev` remains the marketing-independent API-only deploy path; `deploy:web:dev` deploys the Expo static client.

### Domain topology — live (2026-12-05)

All dev-lane surfaces run on first-party subdomains of `hoardr.free`, so browsers treat app+API as same-site (the precondition for sane cookie auth):

- **dev**: `dev.hoardr.free` marketing, `dev.app.hoardr.free` product, `api.dev.hoardr.free` API — all live/verified
- **prod shape reserved**: `hoardr.free`+`www` marketing, `app.hoardr.free` product, `api.hoardr.free` API — attach when the prod lane ships
- DNS is manually managed in Namecheap by the maintainer (no automation access); records are CNAMEs to `cname.vercel-dns.com` (Vercel) and `origin.expo.app` (EAS, including `dev.app` for alias-matched subdomain routing)
- EAS Hosting constraint: exactly one custom domain per project, pinned to a production deployment. A dev-lane artifact was promoted to EAS "production" purely as domain machinery; `app.hoardr.free` is an inert placeholder nothing links to until the real prod lane replaces it (documented lane-purity exception)
- The generated aliases (`*.vercel.app`, `*.expo.app`) remain attached and working but nothing links to them; social sign-in architecturally cannot work on the cross-site `*.expo.app` alias (third-party cookie blocking)

### Auth surface — full cycle live (2026-12-05)

- Email/password sign-up/sign-in and Google social sign-in both verified end-to-end in a headless browser against the live dev lane, including sign-out. Sign-in screen offers "Continue with Google" with email as fallback.
- Better Auth: Google social provider + bearer plugin. Non-obvious requirements discovered the hard way (see DECISIONS.md 2026-12-05): credentialed social-initiation POST + `Access-Control-Allow-Credentials` for the OAuth state cookie; a one-time cookie→bearer token adoption exchange after the callback redirect; sign-out must end the server session first or adoption silently re-signs the user.
- GCP lane projects: `hoardr-dev` (id `39532364919`, OAuth brand "Hoardr Dev", consent screen External + in production since 2026-12-04 (originally Internal+testing due to alpha IAP provisioning — see DECISIONS.md; the 100-user cap note in the Audience page applies only to unapproved sensitive scopes, not to basic-identity sign-in)) and `hoardr-prod-9x2` (reserved). The working OAuth Web client was console-created manually; a locked IAP-created client also exists in the project — do not use it.
- Deferred: Apple sign-in (native pass + paid Apple Developer account), session hardening (rotation, secure-store native transport), consent-screen verification (app logo upload was deliberately skipped because it triggers the verification requirement; add logo + privacy policy maturity before the real verification pass).

### Verification state at merge
- `pnpm check:types` 11/11, `pnpm test:unit` 116 passed / 1 skipped, contract tests 5/5 + demand matcher contract 1/1 against ephemeral Neon, `pnpm eval:regression` 35/35, boundaries pass.
- Dev schema pushed additively (`db:push:dev --force`): vector columns + HNSW indexes, `listing_embeddings`, circuit-breaker columns, pickup-detail columns, lease index, cluster-unique match constraint. Normal future evolution still needs the deliberate migration workflow.

### Remaining honest gaps (pre-Wave-2)
2. Push/email notification delivery — notifications are durable in-app rows only.
3. Session transport hardening — `x-hoardr-session-token` localStorage model is interim; open founder decisions in DECISIONS.md (session model, link host, callback schemes, API domain).
4. Strictness auto-retune unwired; judge policy promotion manual; no Tier-2 escalation.
5. First-party location capture missing; one scrape source only.
6. Waitlist persistence/analytics unresolved on the marketing surface; payments/buyers entirely out of scope.
7. `main` checkout divergence: the primary working tree carried parallel marketing work on `feature/wave1-completion` while this wave landed; reconcile deliberately.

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
