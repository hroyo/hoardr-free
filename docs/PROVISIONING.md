# Hoardr lane provisioning runbook

This runbook records the Wave 0 lane state and the account-level steps that still require a human owner. It is operational documentation, not a second architecture source; `AGENTS.md`, `ARCHITECTURE.md`, and `plans/00-foundation-spine.md` remain canonical.

## Current implementation snapshot (2026-12-04)

- Wave 0 foundation is merged to `main`.
- Wave 1 identity/ledger/outbox work is on draft PR #18 (`feature/01-oauth-outbox-completion`), including real Better Auth OAuth JWT issuance, interactive authorization-code/PKCE coverage, CIMD configuration, transactional outbox writes, private queue-consumer shape, and cron sweep configuration.
- Local verification currently passing on that branch: unit tests, typecheck, boundary checks, and live ephemeral-Neon contract tests.
- The Expo product web shell is live at `https://hoardr-free--dev.expo.app/`, but it is still only the Wave 0 branded shell — no product screens or API-backed flows yet.
- The Next.js marketing shell is live at `https://hoardr-dev.vercel.app/`.
- `hoardr-api-dev` exists and is configured, but the API is **not live yet**; `https://hoardr-api-dev.vercel.app/health` currently returns 404 because the first deployment proof has not succeeded.
- Current deploy blocker: the monorepo prebuilt deploy path is still being corrected. Dependency installation and TypeScript/Next builds are working; the failures are in Vercel root-directory/prebuilt-output packaging, most recently symlinked Next.js serverless output copied into the wrong shape. Do not treat the API as deployed until immutable deployment `/health` proof passes with the expected lane/version/revision.
- `env/dev.env` currently points public API config at `https://hoardr-api-dev.vercel.app` so hosted deployment validation can proceed. Once the API is live, revisit local-start ergonomics so developers can deliberately choose local API versus hosted dev API rather than depending on whichever happens to be in the single lane file.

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

- Project: `hoardr-api-dev`
- Project ID: `prj_JVODLKsfZ1yCh5xqcVLp42KVl787`
- Root directory: `apps/api`
- Framework preset: Hono
- Git repository: connected to `hroyo/hoardr-free`; production branch `main`
- Production-shaped lane alias intended for dev: `https://hoardr-api-dev.vercel.app`
- Lane authority and runtime env/secrets are configured in Production/Preview/Development, including database, auth, worker, cron, webhook, and R2 values. Secret values were written directly to Vercel and never printed.
- First deployment is **not proven**. The project exists, but the API alias still returns 404 until a successful immutable deployment health proof.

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

Important limitation: the current Neon plan is Free. Neon documents scale-to-zero disablement as a paid-plan capability, so the prod lane cannot yet satisfy the ADR-2 “scale-to-zero disabled” requirement. Upgrading Neon or accepting cold starts is a human billing decision.

### Vercel

- Team scope: `hroyos-projects`
- Project: `hoardr-prod`
- Project ID: `prj_B19F0IYg7o1EDLCKFVVWLUxwmA1V`
- Region policy: `iad1` in committed `vercel.json`
- Git repository: intentionally not connected yet; prod deployment linkage should be reviewed separately.
- No production deployment has been performed.

Vercel Workflows, Queues, and Cron do not have separate manually provisioned projects in Wave 0; their lane isolation boundary is the separate Vercel project plus lane-specific env/secrets. No workflow or queue runtime state has been created in either lane yet.

## Env and secrets

- Committed templates are `env/dev.example.env` and `env/prod.example.env`; real secret-bearing lane files are exactly `env/dev.env` and `env/prod.env`, both gitignored. Lane commands load exactly one real lane file — there is no `.local.env`/`.ci.env` precedence chain.
- Mobile public config is limited to `EXPO_PUBLIC_*` values. Database URLs and server secrets must never appear in mobile/EAS public config.
- GitHub secrets currently configured: `DATABASE_URL`, `DATABASE_URL_DIRECT`, `NEON_API_KEY`, `NEON_DEV_PROJECT_ID`, `EXPO_TOKEN`
- Prod Neon credentials currently exist only in the gitignored local prod lane file on this machine. They were not added to GitHub Actions because production secret protection/environments should be reviewed before prod CI or deployment use.
- Cloudflare R2 is provisioned and verified: `hoardr-dev` and `hoardr-prod` buckets use separate bucket-scoped account-level API tokens. Write/read roundtrips passed in both lanes and cross-lane access was actively refused in both directions. Token values live only in the gitignored lane env files/secret stores; do not commit them.

## Remaining human-only provisioning

1. ~~Neon paid-plan decision~~ — **DONE** (2026-12-04): org upgraded to Launch; prod scale-to-zero disabled (`suspend_timeout_seconds=-1`), dev intentionally keeps 5-minute autosuspend. Weekly manual prod compute restart required for Neon image updates.
2. **API deployment proof**: `hoardr-api-dev` now exists with root directory `apps/api`, but the first deployment has not succeeded. Finish the monorepo prebuilt deploy wrapper, prove immutable `/health` lane/version/revision for both web and API, then create `hoardr-api-prod` only after the dev proof is understood. Until then `pnpm deploy:dev` must not be treated as a successful full-lane deploy.
3. **Prod Git connection/deployment policy**: decide whether `hoardr-prod` connects to GitHub, which branch/settings it uses, and how production secrets are protected.
4. **Production secrets**: create protected production-lane secret storage before any prod deployment or CI use. `CRON_SECRET` is now required for the API outbox cron in addition to the existing auth/worker/webhook secrets.

## Command discipline

Use explicit lane commands only:

```sh
pnpm start:dev
pnpm build:dev
pnpm deploy:dev
pnpm db:push:dev
```

Bare `pnpm start`, `pnpm build`, and `pnpm db:push` refuse with the lane matrix. `pnpm deploy` is intercepted by pnpm's built-in experimental deploy command before repo scripts run; use only `pnpm deploy:dev` or `pnpm deploy:prod`. Deploy wrappers build before deploying.
