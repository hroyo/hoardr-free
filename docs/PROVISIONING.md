# Hoardr lane provisioning runbook

This runbook records the lane state and the account-level steps that still require a human owner. It is operational documentation, not a second architecture source; `AGENTS.md`, `ARCHITECTURE.md`, and `BUILD_PLAN.md` remain canonical, while archived plan files are historical context.

## Current implementation snapshot (2026-12-07 — post Wave 3 + Plan 13)

Wave 3 is complete in the dev lane; its implementation was pushed to `main` at `b35da72`. Plan 13 judge/catalog machinery is also complete, merged, pushed, and dev-deployed at `main` revision `f11ae676fafd95167453472d7c889ade935dec67` (`f11ae67`). The dev API, Next.js marketing surface, and Expo product web surface were all redeployed from that revision; immutable deployment URLs were verified before aliases per lane discipline.

### Agent access — live

- Personal agent keys are user-owned revocable credentials with `mcp:read`/`mcp:write` scope separation. The Expo `/agent-keys` screen mints a key once, renders the copyable MCP connection block, and revokes the key.
- The MCP surface exposes exactly seven substrate tools: `search_free_stuff`, `get_scan_stats`, `declare_want`, `list_wants`, `update_want`, `withdraw_want`, and `check_matches`. Claims, payments, exchange mutation, metering, billing, and geocoding remain absent by design.
- Live proof with the real `@modelcontextprotocol/client`: fresh user → mint read/write and read-only keys → declare want → list wants → check matches → read-only key rejected on write tools → revoke → initialize returns 401.
- Fresh-agent reality check: a fresh Devin agent connected to `https://api.dev.hoardr.free/mcp` using the personal block, called scan/search tools, returned canonical Hoardr listing links, did not leak the secret in output, and the key was revoked afterward (dead-key 401).

### First-party agent chat — live

- Expo `/chat` streams from `POST /v1/agent/chat/stream`; native uses incremental XHR and web uses `ReadableStream`, both parsing the same narrow SSE contract.
- Conversation state persists in `agent_threads`/`agent_messages`; client messages are idempotent, while each execution attempt has a server-generated attempt id.
- One durable `WorkflowAgent` run per thread uses hook-resumed follow-up turns and step-backed domain tools. The in-app agent has exactly the same seven domain capabilities as MCP; streaming/history/presentation are transport surfaces, not extra authority.
- Hosted prerequisites verified in `hoardr-api-dev`: `WORKFLOW_VM=quickjs`, independent `AGENT_CHAT_HOOK_SECRET`, `AGENT_CHAT_MODEL`/`AGENT_PROJECT_INTAKE_MODEL`, and `AI_GATEWAY_API_KEY`.
- Money shot: a conversation survived an API redeploy mid-thread. The follow-up emitted three canonical match cards and the thread persisted two user plus two assistant messages.
- Failure behavior: missing gateway config returns 503 before workflow admission; gateway/model/runtime failures map to retryable saved-message SSE states rather than broken chat.
- Cost measurement for the successful onboarding conversation: 8,045 tokens and 1,246 estimated costMicros (about $0.001246) using the repo's observational static cost table, not billing-grade metering.

### Wave 3 verification state

- Final root gates: `pnpm check:types` 11/11, `pnpm check:boundaries` 0 errors, `pnpm test:unit` 148 passed / 1 skipped.
- Browser proof: sign-up → key instruction block → revoke → dead key 401; chat prompt → real assistant response in the deployed Expo web lane.
- Repeatable lane proofs live in `scripts/lane/prove-mcp-loop.mjs`, `scripts/lane/prove-agent-chat.mjs`, and `scripts/lane/prove-wave3-browser.mjs`.

### Judge/catalog machinery — live (2026-12-07)

Plan 13 turned the judge from a hardcoded one-policy filter into versioned, evidence-gated machinery and shipped the catalog substrate through that machinery:

- **Production policy resolution:** ingestion loads the single `PROMOTED` judge policy from Postgres. The frozen v1 anchor is immutable; empty policy storage fails closed through a non-promoted emergency anchor and deterministic-only `needs_review`, while corrupt/ambiguous state requires operator repair rather than rewriting history.
- **Catalog extraction/write-back:** promoted policy `pol_1450ae171fec699d` enables typed catalog extraction. Each judgment can write canonical category, subcategory, sparse attrs, and a versioned projection onto the listing: physical/logistics/provenance evidence, logistics effort, value density, scarcity class, freshness heat, and bundle affinity. Rejected inventory keeps extraction as evidence; only keeper verdicts enter the strict production match read model.
- **Lifecycle tooling:** `scripts/lane/eval-policy.ts` supports create/evaluate/compare/promote/rollback plus shadow activation/rejection. Promotion recomputes fixture-backed golden evidence at promotion time, measures core verdict agreement separately from extraction agreement, refuses unsafe candidates, and atomically demotes/promotes. Rollback/repromotion was proven live.
- **Shadow evaluation:** one `EVALUATING` candidate per judge domain, deterministic 15% listing sampling, async post-commit sweeps, candidate-only verdict/receipt rows, zero status/match/notification/user-visible writes, and production-first cost yielding.
- **Continuous detection:** `/v1/judge/internal/regression-backcheck` runs hourly (schedule `23 * * * *`) and now coordinates three things in order: golden regression replay for the promoted policy, bounded needs-review rescue, and world-drift/windowed distribution checks; the shadow sweep rides the same internal invocation after rescue. Regression/world-drift detections write durable ops evidence and return HTTP 500 rather than false success. `OPS_ALARM_WEBHOOK_URL` is the optional external notification path; it is not currently configured in dev, so dev alarms are durable/visible to cron monitoring but not pushed to an external operator channel.
- **Rescue:** `needs_review` listings are recomputed in small bounded batches when photo evidence changes, gateway/cost-breaker degradation clears, or limbo ages past the retry interval. Rescue uses the normal command receipt/outbox path and preserves exactly one current verdict per listing+policy.
- **Corpus growth:** real divergences can be mined as draft cases, but drafts remain uningested until a human labels them. The machinery deliberately cannot label its own homework.

Final Plan 13 deployment proof:

- API alias `https://api.dev.hoardr.free/health` and web alias `https://dev.hoardr.free/health` report revision `f11ae676fafd95167453472d7c889ade935dec67`; Expo alias `https://hoardr-free--dev.expo.app/` returns 200.
- Internal regression backcheck returned HTTP 200/`passed`: policy `pol_1450ae171fec699d`, corpus `e6b40a5150018f4d`, 46 fixtures, zero mismatches. The same invocation reported rescue completed, world drift `insufficient_evidence` because the seven-day baseline is still empty, and shadow `no_evaluating_candidate` with `userVisibleWrites: false`.
- Better Auth JWKS smoke `https://api.dev.hoardr.free/v1/identity/auth/jwks` returns 200 after the missing dev phone columns/index were applied.
- Root verification before merge/deploy: `pnpm check:types` 11/11, `pnpm test:unit` 229 passed / 1 skipped, `pnpm eval:regression` 28 passed, `pnpm check:boundaries` exit 0, `pnpm build:dev` successful with artifact lane audit passing.

Operational caveats currently recorded:

- World drift is intentionally honest but not yet informative: the current window has rows while the preceding seven-day baseline is still empty, so it reports `insufficient_evidence` rather than manufacturing confidence.
- `pnpm db:push:dev` still prints a default-only diff for `oauth_client.client_credentials_scopes` (`SET DEFAULT '{}'`) even though the database already effectively has that default. Treat this as a suspected Drizzle array-default normalization artifact unless an interactive TTY investigation proves otherwise; do not blindly force-push schema.

## Real-loop implementation snapshot (2026-12-05 — domains+auth updated)

The "Real Loop" wave (merged to `main` at `80a5718`, deployed and live-proven) completed the four remaining Wave 1 tracks plus mobile UX. State of the system now:

### Judge — real LLM tier live
- Real spend-ladder judge: Tier-0 deterministic vetoes → cost breaker → Tier-1 typed battery through Vercel AI Gateway (Jev `typesafe-ai/jev-1.14.0` decision model via `experimental_decide`, zero tools, untrusted-data delimiters) → deterministic decision layer as sole authority. `requireTier1ForKeeper` caps unjudged-evidence listings at `needs_review`; gateway failure degrades gracefully rather than erroring or waving inventory through.
- **Live proof**: dev-lane verdicts show real completed Tier-1 calls via Vercel deployment OIDC (no API key needed) — e.g. 659+131 tokens, ~1.1s latency, 119 micros (~$0.0001) per judgment, full typed receipt with category/condition/fair-value/injection-flag. AI Gateway auth resolution: `AI_GATEWAY_API_KEY` env first, Vercel OIDC fallback.
- **Cost source of truth = AI Gateway telemetry** (2026-12): every model call captures `providerMetadata.gateway.generationId` + the inline `gatewayCost` stamp — verdict rows write real metered cost, with the static `MODEL_PRICING` table only as fallback + the synchronous breaker input. `SqlJudgeRepository.reconcileModelCosts()` (called at each judge/desire sweep end) rewrites any estimate-seeded `model_cost_micros` via `GET /v1/generation` lookups, and every request carries a `role:*` reporting tag so gateway Logs/Custom Reporting answer spend-per-role. The hard spend cap is a Vercel-side AI Gateway budget, not our breaker: `vercel ai-gateway budgets set project hoardr-api-dev --amount <usd> --refresh-period daily` (founder-run; our `maxModelCostMicrosPerDay` is the graceful early-stop in front of it).
- Offline eval harness: the original 35 golden fixtures proved scam/hazard/junk/keeper/insufficient-evidence/prompt-injection behavior; Plan 13 expanded the corpus to 46 fixtures and made regression replay part of the hourly promoted-policy backcheck. Policy lifecycle/promotion is now operational as described above. Tier-2 vision/stronger-judge escalation remains deferred.

### Supply — automation live on cron
- Seven Vercel cron entries are now wired in `apps/api/vercel.json`: outbox sweep (5min), **ingest poll** (10min), **stale sweep** (15min), **revalidation sweep** (hourly), **expired-claims sweep** (10min), **stale-match sweep** (20min), and **judge regression-backcheck** (hourly at minute 23). Unauthenticated calls fail closed 401/403.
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

### Gaps recorded in that snapshot
1. Push/email notification delivery — notifications were durable in-app rows only.
2. Session transport hardening — `x-hoardr-session-token` localStorage model remained interim; open founder decisions in DECISIONS.md covered the session model, link host, callback schemes, and API domain.
3. Strictness auto-retune remained unwired and Tier-2 vision/stronger-judge escalation remained future work; Plan 13 has since closed the manual-policy-promotion and drift-backcheck gaps.
4. Device location capture was missing; only one scrape source existed.
5. Waitlist persistence/analytics were unresolved on the marketing surface; payments/buyers remained out of scope.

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

Vercel Workflows, Queues, and Cron do not have separate manually provisioned projects; their lane isolation boundary is the separate Vercel project plus lane-specific env/secrets. In the dev lane, the outbox queue topic, private queue-triggered consumer, and legacy cron jobs are invoked and verified. Wave 3 introduced Workflow SDK execution inside `hoardr-api-dev` for durable agent-chat sessions only; the supply cron+queue pipeline was deliberately not migrated.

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
4. **Production secrets**: create protected production-lane secret storage before any prod deployment or CI use. `CRON_SECRET` is required for the API outbox cron in addition to the existing auth/worker/webhook secrets. When `hoardr-api-prod` is created, also provision the Wave 3 workflow/agent settings documented in `docs/WORKFLOWS.md` (`WORKFLOW_VM=quickjs`, independent `AGENT_CHAT_HOOK_SECRET`, agent model, and gateway credential).

## Command discipline

Use explicit lane commands only:

```sh
pnpm start:dev
pnpm build:dev
pnpm deploy:dev
pnpm db:push:dev
```

Bare `pnpm start`, `pnpm build`, and `pnpm db:push` refuse with the lane matrix. `pnpm deploy` is intercepted by pnpm's built-in experimental deploy command before repo scripts run; use only `pnpm deploy:dev` or `pnpm deploy:prod`. Deploy wrappers build before deploying.
