# AGENTS.md — Hoardr Coding Agent Guide

## What this repo is

**Hoardr** is a three-sided exchange for free stuff, monetized like an ad network. A personal agent watches free-stuff feeds (Craigslist free, Freecycle, curb alerts, first-party posts), filters out junk through an auditable judge, and alerts recipients only to verified gems — *"94 scanned · 3 worth your time."* Recipients get curated free goods; givers get items gone fast; buyers (brands, promoters, agents) pay for targeted giveaway distribution and metered API access. Read [`PRODUCT.md`](./PRODUCT.md) §1 for the full definition before your first task.

This repository (`hroyo/hoardr-free`) **IS the product** — the monorepo containing the API, mobile app, web app, workers, and all product documentation. It is built by cofounders **Hadrien and Rod**, working both directly and through coding agents.

## What this repo is NOT: the factory

The company-operations machinery that helps build Hoardr — Devin worker orchestration, GTM/marketing loops, cloud `eve` agents, Vercel Board topology — lives in a **separate repository, `hroyo/hoardr-factory`**, documented in [`docs/FACTORY.md`](./docs/FACTORY.md). The separation is a deliberate security boundary (governance air-gap): agents with write access here must never be able to modify their own guardrails. This repo builds, tests, and deploys 100% independently of the factory. If you are an agent working here, you are building *the product* — factory instructions, approval policies, and ops connectors are out of scope and mostly out of reach by design.

This file is an operational summary only — when anything conflicts, the canonical sources win.

## Source of Truth

Read these before changing code:

1. [`ARCHITECTURE.md`](./ARCHITECTURE.md) — system topology, module boundaries, data ownership, security/compliance guardrails, and ADRs.
2. [`BUILD_PLAN.md`](./BUILD_PLAN.md) — pinned v0 stack, cost/verification contract, and execution workstreams.
3. [`docs/TASTE_MATCH_ENGINE.md`](./docs/TASTE_MATCH_ENGINE.md) — **the working spec for the judge → match pipeline**; §8 is the live execution queue. Keep it honest — when code and doc disagree, fix the doc.
4. [`plans/README.md`](./plans/README.md) — **historical spec index** — wave ordering, ownership matrix, and landed-status dispositions. Plan files record how we got here; they are not current marching orders.
5. [`UI_GUIDELINES.md`](./UI_GUIDELINES.md) — **required for any task touching `apps/web`, `apps/mobile`, or `assets/`**: brand tokens, approved contrast pairings, typography, mascot rules, and the PR review checklist.

## Documentation Layout

Three tiers: root = canonical contract (normative, enforced — win on conflict); `docs/` = narrative & strategy, with `docs/TASTE_MATCH_ENGINE.md` carrying the working spec for the active engine work; `plans/` = historical execution tracks. See [`README.md`](./README.md) for the full map. Never place new docs outside this system.

## Plan Ownership Rules

- Stay strictly inside the assigned plan's **Exclusive Write Ownership** globs.
- Never edit files outside those globs, especially root `package.json`, `pnpm-lock.yaml`, `packages/db/src/schema/index.ts`, or `apps/api/src/routes/index.ts`.
- During Wave 1, never edit frozen `packages/contracts/**` or generate SQL migrations in a feature PR. If a contract change is required, stop and escalate for a standalone contract PR.
- Treat `packages/contracts/**` as read-only dependencies unless the task explicitly belongs to Wave 0 foundation work.

## Git Rules

- Human maintainers decide when `main` is updated.
- Interactive product-development agents may update `main` when a human maintainer explicitly instructs them in the current session. Direct fast-forward pushes to `main` are allowed after verification; PRs are optional review/visibility checkpoints rather than a required transport mechanism. Never force-push or delete `main`.
- Factory automation must never push to `main` or merge PRs. Factory agents work only on `factory/*` branches and open draft PRs for human review.
- Interactive agents should normally use `feature/*`, `fix/*`, or `agent/*` branches for isolation even when the final publication path is a direct fast-forward push to `main`; `factory/*` is reserved for factory automation.
- Implementation branches, PRs, and direct pushes should include real verification command output.

## Mobile / Expo Rule

All Expo and mobile builds run exclusively on **EAS Cloud**. Never run local Xcode builds, `simctl`, `adb`, local simulator verification, or local Expo dev builds. Mobile verification must use EAS Build/EAS Simulator artifacts.

**Agents never start EAS builds.** The human maintainer starts every build personally from their own terminal (e.g. `pnpm build:mobile:dev` / `node scripts/lane/run.js dev build:mobile --profile development --platform ios`). This applies to interactive and non-interactive builds alike — credentials prompts, capability regeneration, and build spend are founder decisions, never agent-initiated side effects. An agent's job ends at preparing the build: dependencies installed, config plugins written, typecheck/lint green, and the exact command handed to the maintainer. If a build fails with credential/capability errors, the agent diagnoses and reports — it does not retry, regenerate credentials, or drive interactive credential prompts.

## Lane Architecture (Non-Negotiable)

Dev and prod are **parallel deployment lanes of the same system** — complete duplicate infrastructure, not different architectures (ADR-2). Rules for every agent:

- **Never run ambiguous commands.** `pnpm start`, `pnpm build`, `pnpm deploy`, bare `export` etc. deliberately refuse. Always use the explicit `:dev` or `:prod` variant (e.g. `pnpm start:dev`, `pnpm deploy:prod`).
- **Default to the dev lane.** Dev work targets dev-lane infrastructure (`hoardr-dev` Vercel project, dev Neon project, dev workflow runtime, dev R2). Prod commands are for promotion only and should effectively never appear in a routine feature PR.
- **Lane ≠ execution mode.** A local dev server pointed at prod infrastructure is a valid-but-dangerous mode; `--prod` deploys into the *dev* Vercel project are normal. Lane is chosen by which env/credentials are loaded, not by deploy flags.
- **The environment is never ambient.** Lane scripts explicitly load the lane env file and disable implicit dotenv loading. Never rely on shell env state, `.env.local`, or "whatever the CLI was last linked to" — deploy CLIs must always be passed explicit project targets. Raw `vercel deploy`, `eas build`, `drizzle-kit push`, package-level `dev`/`build`/`start`, and other platform commands bypass the lane guards and are forbidden for lane-dependent work unless a root lane wrapper invoked them. The sole hosted exception is a Vercel project build whose project settings explicitly prove lane authority (`HOARDR_LANE`, `HOARDR_LANE_AUTHORITY=vercel-project`, and `VERCEL_PROJECT_NAME=hoardr-<lane>`); that project itself is the lane boundary, not ambient shell state.
- **Never hardcode lane-specific values.** Endpoints, project IDs, database URLs, and bucket names arrive exclusively via the lane env. Code must be lane-agnostic: the same build promotes unchanged to prod.
- **Data never migrates between lanes.** Dev data stays in dev. There is no dev→prod data path.
- **Every runtime role exists twice.** Separate Vercel projects, Neon projects, workflow runtime instances, and R2 namespaces per lane — workflows/queues/crons share zero state across lanes. Never assume a singleton instance.
- **Exactly one active env file per lane.** `env/dev.env` and `env/prod.env` are the real gitignored lane files. `env/dev.example.env` and `env/prod.example.env` are committed templates only. Lane commands load exactly one real file; no `.local.env` or `.ci.env` merging. Because there is no mode-specific override file, localhost API values are valid for `start`/`build` development mode but make `deploy` refuse; a deployable lane file must point at that lane's hosted HTTPS API.
- **Mobile lane config is public config; server lane secrets are server-only.** The app may know `EXPO_PUBLIC_API_BASE_URL` and related public values, but `DATABASE_URL` and every other database/server credential must never appear in `apps/mobile`, EAS app variables, `EXPO_PUBLIC_*`, or client bundles.
- **Two lane-native profiles, one per lane.** `development` = dev lane + inner-loop dev client, `production` = prod lane + release artifact. There is deliberately no `preview` profile: lanes map 1:1 onto those profiles so no third quasi-lane can exist. `development-simulator` is the sole permitted target-variant profile: it is not a lane or release shape, only a dev-lane iOS simulator artifact for Expo Simulators/UI verification, and it must reuse the exact `development` native profile, bundle ID, environment, channel, and public lane config with only `ios.simulator: true` added. Lane ≠ mode still applies locally: an explicit `start:prod` may run the development native shell against prod infrastructure, but the EAS `development` build profile remains dev-lane-only. If release-shaped dev-lane testing is ever needed, reintroduce a preview profile as an explicit documented decision.
- **Lane labels are cross-checks, not authority.** Use actual configured endpoint/credential values for behavior. Labels such as `HOARDR_LANE` are for display, telemetry, and build-time consistency checks; mismatches must fail closed.
- **Partial lane isolation is worse than no isolation.** Before a resource is used, it must appear in the lane resource inventory below with either a lane-specific counterpart or an explicit documented exception. A forgotten third-party resource usually defaults to prod, not to nothing.
- **Admin and one-off scripts default to dev.** Future seed/inspection/fix scripts must use `scripts/lane/script-lane.js`, resolve dev credentials when invoked normally, and require an explicit `--prod` flag for prod. Never make prod the implicit default for a hurried operator.
- **Auth sessions do not transfer across lanes.** Dev and prod auth are separate account/session universes backed by separate lane state and secrets. Re-sign in after switching lanes; never trust or propagate a session that appears to cross lanes.
- **Verify the deployment-specific URL before any alias.** Post-deploy checks must use the immutable deployment URL first. Aliases/custom domains can lag or still point at a previous build; alias verification is a second step, never the proof of the fresh deploy.
- **CI pull-request jobs must not reach prod.** PR workflows may use dev-lane secrets at most. Prod deploy credentials require a protected branch, manual trigger, or similarly explicit approval boundary.

### Lane Resource Isolation Inventory

Update this table whenever a new resource class is introduced. "Verified" means the actual dev/prod values were inspected or intentionally provisioned, not merely assumed.

| Resource class | Dev lane | Prod lane | Status / exception |
|---|---|---|---|
| Neon Postgres | `hoardr-dev` PG18 project, scale-to-zero after 5 min (intentional cost saving) | `hoardr-prod` PG18 project, **scale-to-zero disabled** (verified `suspend_timeout_seconds=-1` after Launch upgrade; weekly manual compute restart needed for image updates) | **Verified** — separate projects, not branches of one project; ephemeral branches are dev-lane-only |
| Vercel web hosting | `hoardr-dev` Next.js project rooted at `apps/web` — **live/verified** at **`dev.hoardr.free`** (custom domain, 2026-12-04) + generated aliases | `hoardr-prod` Next.js project — custom domains decided: **`hoardr.free`** (apex) + **`www.hoardr.free`** for the content/marketing surface | **Web verified; prod pending** — explicit project target required for every deploy; prod domains pending DNS attachment after prod Git/deployment policy decision |
| Vercel API hosting | `hoardr-api-dev` Hono project rooted at `apps/api` — **live/verified** at **`api.dev.hoardr.free`** (custom domain, 2026-12-04); generated `*.vercel.app` alias remains attached | `hoardr-api-prod` planned, not created | **Dev verified; prod pending** — immutable `/health` proof passed with exact lane/version/revision; explicit project target required for every deploy |
| EAS build control plane | one Expo project, `development` env/profile + dev bundle ID; `development-simulator` is the permitted iOS simulator target variant of the same dev lane/profile for agent UI verification | same Expo project, `production` env/profile + prod bundle ID | **Deliberate exception** — EAS project is build control-plane, not runtime data; lanes are separated by environments, channels, public config, and bundle IDs |
| Expo Simulators | dev-lane-only cloud iOS simulator sessions for agent UI verification; sessions install only `development-simulator` artifacts and hold no persistent runtime data. **Hard $0 budget:** the 60 included min/month is a ceiling — metered usage is never approved; agents must check monthly usage (`simulator:list`) before every `simulator:start` and refuse a session that would exceed it | not used | **Verification tool exception** — same EAS control plane, not a lane runtime; ephemeral `.env.eas-simulator` session tokens are gitignored and are the only dotenv-file exception |
| EAS Hosting web runtime | dev lane: `development` EAS env + stable alias **`https://hoardr-free--dev.expo.app`** — **live/verified** (2026-12-04); **`dev.app.hoardr.free`** live/verified (2026-12-04) via EAS alias-matched subdomain routing | prod lane: `production` EAS env + production URL + custom domain **`app.hoardr.free`** live (2026-12-04) — backed by a dev-lane artifact promoted to EAS production as domain-machinery placeholder (documented exception; replaced by the real prod-lane artifact when it ships) | **Dev lane verified** — client-only static export of the Expo product UI (ADR-7) via `deploy:web:dev`; permanent preview subdomain is **`hoardr-free`** (`hoardr` was taken). API routes/server functions in `apps/mobile` are forbidden — `apps/api` on Vercel is the only backend (ADR-1). Verify immutable deployment URLs before aliases — alias propagation lags (observed: alias 404 for ~1 min while immutable URL served 200) |
| Auth/session state | dev Neon DB + dev `BETTER_AUTH_SECRET`; hosted issuer `https://api.dev.hoardr.free` — **live/verified** | prod Neon DB + prod `BETTER_AUTH_SECRET`/URL | **Dev verified; prod pending** — sessions are lane-local; hosted signup/OAuth smoke proof passed in dev |
| Twilio Verify phone OTP | lane-specific Verify service + API key; not yet provisioned | lane-specific Verify service + API key; not yet provisioned | **Introduced, unprovisioned** — optional phone auth remains disabled until all four `TWILIO_*` lane keys exist; Twilio account/subaccount control plane may be shared only as an explicit exception, while Verify services and API secrets must be lane-distinct |
| Google Cloud / social sign-in | `hoardr-dev` GCP project (id `39532364919`): OAuth brand "Hoardr Dev" (consent screen External + in production since 2026-12-04 — sign-in open to any Google account; no app logo uploaded, since logos trigger mandatory verification), Web application client `39532364919-8idvfde2iq1dii1pjbdja3dkvb8pohmb` with redirect `https://api.dev.hoardr.free/v1/identity/auth/callback/google` — **live/verified** end-to-end (2026-12-05) | `hoardr-prod-9x2` GCP project created (plain `hoardr-prod` was globally taken); no OAuth client/brand yet | **Dev verified; prod pending** — a stale IAP-created client (`...-qt3h...`) exists in the dev project but is locked/unusable; do not configure against it. Apple sign-in deferred to the native pass (needs paid Apple Developer account) |
| Apple Sign in with Apple | team `M3P834CUG2`; key `X44LTZLSU3` (.p8, one-time download — source file must be kept durable); `com.hoardr.app.dev` grouped under `com.hoardr.app` as primary App ID; five `APPLE_*` vars set in `hoardr-api-dev` Vercel env (Secret prod/preview, Config dev) + `env/dev.env`; client-secret probe vs `appleid.apple.com/auth/token` returned `invalid_grant` (credentials accepted) | same team; prod needs `APPLE_CLIENT_ID=com.hoardr.app` + `APPLE_APP_BUNDLE_IDENTIFIER=com.hoardr.app` in future `hoardr-api-prod` env — the same key already covers prod via the grouping | **Dev verified end-to-end (2026-12-09)** — native sheet → idToken sign-in proven on-device; App Store Connect record `hoardr.free` created (bundle `com.hoardr.app`); name needs a build upload within ~4 months; SIWA web sign-in would need a Services ID + return URLs (not configured). Build note: `EXPO_NO_KEYCHAIN=1` lives in `env/dev.env` — local eas-cli keychain path crashes on missing Apple-ID items |
| Cloudflare R2 object storage | `hoardr-dev` bucket + account-level API token scoped to only this bucket | `hoardr-prod` bucket + separate account-level API token scoped to only this bucket | **Verified** — write/read roundtrip proven per lane; cross-lane access actively refused in both directions (2026-12-04 probe). Buckets are the lane boundary; no key-prefix namespacing needed |
| Workflow/queue/cron runtime | dev outbox queue topic/private consumer/cron plus project-scoped Vercel Workflow world inside `hoardr-api-dev` — durable agent-chat execution **invoked/verified** across a redeploy (2026-12-05); `WORKFLOW_VM=quickjs` is configured | same runtime shape inside future `hoardr-api-prod`; not created | **Dev verified; prod pending** — legacy outbox remains the supply pipeline (not migrated in Wave 3); Workflow SDK is introduced only for durable conversational agent sessions. Project/environment-scoped Vercel World isolation is documented in `docs/WORKFLOWS.md`; never share workflow state across lanes or set external `WORKFLOW_VERCEL_*` overrides in deployments |
| Stripe | test mode | live mode | **Not introduced** — when added, test mode is the dev lane and live keys must never appear in PR CI |
| Email provider | dev sender/domain/project | prod sender/domain/project | **Not introduced** — no shared default account may be assumed |
| Analytics | dev project/key | prod project/key | **Not introduced** — no shared default project may be assumed |
| Error tracking | dev project/key | prod project/key | **Not introduced** — no shared default project may be assumed |
| Third-party APIs | lane-specific test/sandbox credentials | lane-specific prod credentials | **Not introduced** — each integration must extend this table before first use |
| Vercel AI Gateway | dev usage can use deployment OIDC and now has `AI_GATEWAY_API_KEY` provisioned in `hoardr-api-dev` for Wave 3 agent chat/gateway coverage; judge Tier-1 and embeddings still degrade gracefully if auth is insufficient | prod project OIDC or per-lane key, not yet verified | **Dev verified** — Tier-1 judge calls and embeddings were already live; Wave 3 verified the hosted agent-chat gateway path with `AGENT_CHAT_MODEL=google/gemini-2.5-flash` and the lane key provisioned. Cost remains observational, not billing-grade |
| External supply sources | dev: manual lane-guarded Craigslist SF free ingestion into dev API/R2 | prod: not introduced | **Thin dev slice verified** — public unauthenticated source, no cron yet; actors write raw captures only to R2 and normalized candidates only through `apps/api` |

## Non-Negotiable Engineering Principles

These apply to every task in every wave, independent of lane rules:

- **One canonical authority per piece of state.** Every entity has exactly one writer (ARCHITECTURE.md §7). `apps/api` is the single write authority and composition root; never write to shared state from scrapers, workers, or UI bypassing it. If two components both need to mutate something, stop — the ownership model is wrong or you are in the wrong place.
- **Fail closed at trust boundaries.** Webhooks, ingest endpoints, MCP tools, and authz checks must reject on any doubt: missing signature, unknown sender, unparseable payload, missing env config. Never default-to-allow, never swallow-and-continue across a trust boundary. A configuration error must be a loud crash at startup, not a silent open door at runtime.
- **Deploy scripts always build first.** No deploy path may ship stale artifacts. `deploy:dev`/`deploy:prod` must build as part of the deploy flow — never deploy-then-build, never assume a prior build ran. The Vercel lane pipeline is: local lane build → artifact lane audit → explicit-project `vercel pull`/`vercel build` → prebuilt artifact audit → `vercel deploy --prebuilt` → immutable-deployment-URL web/API `/health` proof of lane, version, and exact git revision.
- **Platform variants instead of `Platform.OS` branching.** In `apps/mobile`, platform-specific behavior lives in `.ios.tsx` / `.android.tsx` / `.web.tsx` / `.native.tsx` file variants. `Platform.OS ===` conditionals in shared components are a lint failure, not a style choice.
- **Expo dependencies installed through `npx @expo/agent-cli install`.** Never raw `pnpm add`/`npm install` inside `apps/mobile` — SDK-compatible version resolution is mandatory (see `apps/mobile/AGENTS.md`).
- **Environment config is validated, not assumed.** Lane scripts and service entrypoints validate required env vars at startup and refuse with a clear message when they are missing or still placeholder values (`replace-with-*`). Never silently fall back to a default for infrastructure endpoints or secrets.

## Scars (Hard-Won Lessons — append, never rewrite)

- *Rules without enforcement machinery are worse than no rules.* The lane scripts (`scripts/lane/*`) were declared in `package.json` before they existed — every command failed with confusing module-not-found errors instead of refusing cleanly. When you add a rule, add the mechanism that enforces it in the same change.
- *Verification gates that error teach agents to skip gates.* `check:types`/`check:boundaries`/`test:unit` were declared while `turbo.json`, `.dependency-cruiser.cjs`, and `vitest.config.ts` were missing. A gate must either pass/fail meaningfully or not exist yet — never exist broken.
- *`Platform.OS` branching crept in through scaffold template code.* Demo/boilerplate code is real code the moment it lands — apply the rules to scaffolding or delete the scaffolding.
- *Turborepo does not automatically forward lane env into child tasks.* If a lane key is missing from `globalPassThroughEnv`, package scripts see a different environment than the lane wrapper validated. Keep the lane env key list in `turbo.json` complete when adding infrastructure config.
- *Next 16 Cache Components reject legacy `dynamic = "force-dynamic"` route config.* Request-time health/lane proof must come from actual request-time input (for example the `Request` object or `connection()`), not removed pre-Cache-Components segment config.
- *`.vercel` env files are generated CLI inputs, not lane config.* The deploy pipeline refreshes them through explicit-project `vercel pull` immediately before `vercel build`. Never hand-edit them, never copy them into `env/`, and never treat them as input to any command outside that same deploy pipeline.
- *A policy promotion is a runtime no-op until the API that reads it is redeployed.* The judge fails closed on an unparseable promoted config (unknown keys under the strict schema) to the seed-config emergency anchor — promotions v7–v9 sat inert for a day while the deployed API kept judging under the v5 anchor (receipt `checks` showed the old `photo_policy`/`intrinsic_value_floor` gate names). Whenever a change adds a policy config key, deploy `apps/api` in the same change window — or check the `policyVersionId` on fresh verdicts before trusting a promotion took effect.
- *Scope-gated surfaces require the whole scope chain in one change.* The wave-3 MCP rewrite gated callers on `mcp:read`/`mcp:write` but the issuer vocabulary, OAuth client registration, and test-agent registration were never extended — no principal anywhere could obtain a passing token, so the agent surface was unreachable end-to-end while looking healthy. The chain is: issuer scopes (`better-auth.ts` mcp plugin) → client `client_credentials_scopes` → token claim → agent registration scopes → delegation scopes, intersected in that order. When you add a scope gate, extend every link in the same PR and let the contract test prove it. Separately: back-to-back CI dispatches can collide on Neon root-branch quota because branch deletion is asynchronous — a `root branches limit exceeded` failure minutes after a successful run is usually deletion lag, not a leak; wait or probe creation locally before diagnosing.
- *A `backgroundColor` on a screen's root wrapper View silently kills iOS nav-bar scroll tracking.* UIKit only engages large-title collapse / search-bar roll-up for the ScrollView sitting at index 0 of the screen's native view hierarchy. React Native flattens layout-only wrapper Views away, but a wrapper with `backgroundColor` (or border/shadow/opacity) can never be flattened — it becomes a real native view, the ScrollView is demoted one level, and tracking dies with no error anywhere. We spent a bisect blaming `maintainVisibleContentPosition`, sticky-header indices, padded content containers, and the `headerTransparent` recipe before isolating it. The Stack's `contentStyle` already paints every screen background (`(authed)` and `(guest)` layouts), so a root-level `backgroundColor` is always redundant: never write `<View style={[styles.flex, { backgroundColor: colorTokens.background }]}>` as a screen root. If a wrapper must carry color for a genuine reason, the nav-bar scroll interaction is the price — choose consciously.
- *`listings.category` is an ingest-time keyword guess, never user-facing truth.* `inferCraigslistCategory`/`inferCategory` (duplicated in `packages/core/src/domains/supply/craigslist-poll.ts` and `apps/actors/src/craigslist.ts` — keep both copies in sync) regexes title+description and had `bike|bicycle` inside the baby-kids keyword set, so a motorcycle whose description says "the bike" displayed "baby-kids" on the card. The judge's `catalog_projection.subcategory`/`canonicalCategory` is strictly better and already rides the browse payload — display that, keep the raw column as provenance only. Related gap: the catalog taxonomy has no motorcycle/vehicle itemType, so JEV shoehorns motorbikes into `outdoor.bike` — that's a frozen-contracts fix (standalone contract PR growing `CatalogItemTypeSchema` + the JEV `item_kind` enum), not a feature-PR change.


<!--
## Verification Discipline

- Ship deterministic, offline proof; do not fabricate test results.
- Use the verification commands required by the assigned plan. Common gates include `pnpm check:types`, `pnpm check:boundaries`, `pnpm test:unit`, and `pnpm test:contract`.
- Paste actual command output in PRs and task updates.
-->

## Progress Pings

If given a Board thread/task (e.g. `BOARD_TASK`): `vercel board post <id>` **immediately when blocked** with the specific question, and **when done** with summary + real verification output + PR link. Milestones only. No thread given — skip this rule.

## Working Rhythm

Default to continuing through a plan's ordered items without pausing. Keep moving while all three hold: work stays inside ownership globs, verification is green, and no open decision changes direction. Stop (and say why) only at:

- **Verification failures** that resist reasonable fixes — report, don't thrash.
- **Ownership boundaries** — frozen contracts, files outside the plan's globs, or a change the plan explicitly delegates to a separate PR. Surface it as a handoff item, not a blocker question.
- **Real decisions** — product/architecture forks with material trade-offs the plan doesn't already answer. Green tests do not settle design judgment.
- **Destructive or credentialed operations** — always founder-run (EAS builds, db pushes, deploys).
- **Explicit checkpoints** — the user asked for a review point or the plan marks one.

Verification checkpoints are reported as one-liners inside the work, not as stopping points — "status: still open" is a label, never a question. Mobile slices end at code+typecheck plus the exact EAS command for the founder; that is a legitimate slice boundary, not a stop-for-permission.
