# Hoardr lane provisioning runbook

This runbook records the Wave 0 dev-lane state and the account-level steps that still require a human owner. It is operational documentation, not a second architecture source; `AGENTS.md`, `ARCHITECTURE.md`, and `plans/00-foundation-spine.md` remain canonical.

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

A PostgreSQL 17 project originally named `hoardr-dev` was created before discovering Neon Realtime requires PostgreSQL 18. It was empty and was renamed `hoardr-dev-pg17-retained-empty` (`soft-rice-75450475`) rather than deleted unattended. A human should inspect and delete it if no longer needed.

### Vercel

- Team scope: `hroyos-projects`
- Project: `hoardr-dev`
- Project ID: `prj_MfMfMJk1RXrb6EynRY0LoKQDOvo9`
- Region policy: `iad1` in committed `vercel.json`
- Git repository: intentionally not connected during Wave 0; deployment commands pass explicit project/scope targets.

### Env and secrets

- Committed template: `env/dev.env` (placeholders only for secrets)
- Local secret-bearing file: `env/dev.local.env` (gitignored)
- CI-only file pattern: `env/*.ci.env` (gitignored; normally injected as CI environment rather than written)
- GitHub secrets currently configured: `DATABASE_URL`, `DATABASE_URL_DIRECT`, `NEON_API_KEY`, `NEON_DEV_PROJECT_ID`

## Human-only remaining provisioning

1. **Cloudflare R2**: create dev/prod buckets or strict namespaces, API tokens, and account-level access policy. Put values into `env/dev.local.env` and later the prod secret store. Do not commit tokens.
2. **Expo/EAS token**: the EAS project `@hroyo/hoardr` has now been created (`11b99478-6c81-4ad1-87c6-4e6ab51ef16a`) and is injected through `EAS_PROJECT_ID`; a human still needs to create an Expo access token in the Expo dashboard and store it as `EXPO_TOKEN` for CI if mobile builds are needed.
3. **Production lane**: create the parallel prod Neon project, prod Vercel project, prod workflow/queue runtime, and prod R2 namespace after Wave 0 review. Do not reuse dev resources.
4. **Retained PG17 Neon project**: inspect/delete `soft-rice-75450475` (`hoardr-dev-pg17-retained-empty`).
5. **Vercel Git connection**: decide whether `hoardr-dev` should connect to GitHub after reviewing the draft PR. Keep explicit CLI targets regardless.

## Command discipline

Use explicit lane commands only:

```sh
pnpm start:dev
pnpm build:dev
pnpm deploy:dev
pnpm db:push:dev
```

Bare `pnpm start`, `pnpm build`, and `pnpm db:push` refuse with the lane matrix. `pnpm deploy` is not defined as a script, so pnpm itself refuses it as an unknown deploy target; use only `pnpm deploy:dev` or `pnpm deploy:prod`. Deploy wrappers build before deploying.
