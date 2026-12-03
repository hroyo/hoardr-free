# Hoardr lane provisioning runbook

This runbook records the Wave 0 lane state and the account-level steps that still require a human owner. It is operational documentation, not a second architecture source; `AGENTS.md`, `ARCHITECTURE.md`, and `plans/00-foundation-spine.md` remain canonical.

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
2. **API deployment topology**: `hoardr-dev` is a Next.js project rooted at `apps/web`; it cannot deploy the Hono API, private queue consumer, or API cron config rooted at `apps/api`. Create explicit per-lane API projects (recommended names `hoardr-api-dev` / `hoardr-api-prod`) with root directory `apps/api`, then decide whether web projects should be renamed/kept as `hoardr-web-*` or the existing `hoardr-dev`/`hoardr-prod` projects remain the marketing/web projects. Update lane env keys and deploy wrappers only after that topology decision. Until then `pnpm deploy:dev` proves only the web project, not the API.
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
