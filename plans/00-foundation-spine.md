# Plan 00 — Foundation & Contract Spine (Wave 0)

- **Wave:** 0 (Sequential Gate — **must merge to `main` before Wave 1 starts**)
- **Agent count:** 1
- **References:** `ARCHITECTURE.md`, `BUILD_PLAN.md`

---

## Objective

Bootstrap the 4-package modular monolith, freeze all shared contracts (including price/quantity/mandate/typed-turn forward-compatibility) and port interfaces, pre-install core Vercel-consolidated dependencies, and wire empty domain stubs so all 7 Wave 1 agents can work in parallel with zero merge conflicts.

---

## Exclusive Write Ownership

- Root workspace & tooling: `package.json`, `pnpm-workspace.yaml`, `pnpm-lock.yaml`, `skills-lock.json`, `.devin/skills/**`, `turbo.json`, `tsconfig.base.json`, `scripts/lane/**`, `env/dev.env`, `vercel.json`, `eslint.config.*`, `.dependency-cruiser.*`, `.github/workflows/**`
- Frozen shared contracts: `packages/contracts/**`
- DB harness & stubbed barrels: `packages/db/package.json`, `packages/db/drizzle.config.ts`, `packages/db/src/client.ts`, `packages/db/src/schema/index.ts`, plus empty stub files for `packages/db/src/schema/{identity,ledger,supply,judge,demand,transactions,gtm}.ts`
- Core ports & test doubles: `packages/core/package.json`, `packages/core/src/ports/interfaces.ts`, `packages/core/src/ports/test-doubles.ts`, `packages/core/src/tx.ts`
- Brand tokens & assets package: `packages/brand/**` (design tokens, font files, mascot asset pipeline — see deliverable 1b)
- API shell & middleware gates: `apps/api/package.json`, `apps/api/src/index.ts`, `apps/api/src/app.ts`, `apps/api/src/middleware/{auth,trace,idempotency,errors}.ts`, `apps/api/src/mcp/registry.ts`, `apps/api/src/routes/index.ts`, plus empty stub route modules for all 7 domains
- App skeletons (official CLI scaffold only — no feature screens/business logic): `apps/mobile/**` (initial `create-expo-app` shell only), `apps/web/**` (initial `create-next-app` shell only), `apps/{worker,actors}/package.json`, `packages/evals/package.json`

## Explicitly Out of Scope

- Implementing business logic inside any domain (`identity`, `ledger`, `supply`, `judge`, `demand`, `transactions`, `gtm`) — leave clean typed stubs only.
- Implementing real vendor adapters (R2, Stripe, Resend, AI SDK, Better Auth, Vercel Queues) — provide port interfaces and in-memory test doubles only.

---

## Deliverables

0. **Install Official Stack Skills (Prerequisite — Run Before Scaffolding)**
   Install all official first-party skills into the repo and commit `skills-lock.json` so Wave 0 and every Wave 1 agent follow canonical SDK patterns. **Note: since `.agents/skills/` and `skills-lock.json` are committed, cloning the repo already includes everything — the commands below are only needed for a fresh reproduction outside this repo or when re-auditing upstream changes:**
   - **Expo & EAS:** `npx skills add expo/skills -s expo-overview expo-project-structure expo-router expo-data-fetching expo-native-ui expo-ui expo-dev-client eas-simulator eas-app-stores eas-workflows -y`
   - **React / Next.js / Vercel Platform:**
     - `npx skills add vercel-labs/agent-skills -s vercel-react-best-practices vercel-react-native-skills vercel-composition-patterns deploy-to-vercel vercel-optimize -y`
     - `npx skills add vercel-labs/openreview -s next-best-practices -y`
     - `npx skills add vercel/turborepo -s turborepo -y`
     - `npx skills add vercel/vercel -s vercel-cli -y`
     - `npx skills add vercel/vercel-plugin -s create-a-backend queues vercel-schedules vercel-tracing access-protected-vercel-deployment -y`
   - **Vercel AI SDK & Sandbox:** `npx skills add vercel/ai -s ai-sdk -y` and `npx skills add vercel/sandbox -s sandbox -y`
   - **Vercel plugin — extended platform coverage (expanded 2026-12 after repo audit; the `vercel/vercel-plugin` repo ships ~40 skills):**
     - `npx skills add vercel/vercel-plugin -s vercel-functions ai-gateway vercel-sandbox offload-to-sandbox botid cdn-caching runtime-cache env-vars deployments-cicd vercel-agent build-agents is-agentic workflow eve -y`
     - Rationale per skill: `vercel-functions` (core compute), `ai-gateway` (judge routing), `vercel-sandbox`+`offload-to-sandbox` (browser scraping ADR), `botid` (anti-Sybil + public endpoint protection), `cdn-caching` (programmatic SEO), `runtime-cache` (index-diff/freshness caching), `env-vars`+`deployments-cicd` (operational plumbing), `vercel-agent`+`build-agents`+`is-agentic` (factory tooling per docs/FACTORY.md), `workflow` (full SDK guidance beyond init), `eve` (**reference/exploratory only** — durable-agent framework knowledge; NOT adopted into product runtime unless a dedicated ADR says so).
     - Deliberately skipped: `microfrontends`, `vercel-storage` (R2 chosen over Vercel Blob per ADR-3 — installing invites drift), `chat-sdk` (exchange rooms are typed/custom), `domains`, `flags-sdk`/`vercel-flags` (policy_versions cover this), `marketplace`, `knowledge-update`, `auth` (better-auth skills are the single auth voice), `custom-metrics`, `daemons`, `vercel-connect`, `vercel-firewall`, `routing-middleware`, `vercel-services`, `verification`, `bootstrap`, `client-side-security`, `react-best-practices` (covered by vercel-labs/agent-skills copy), `access-protected-vercel-deployment`+`create-a-backend`+`queues`+`vercel-schedules`+`vercel-tracing`+`vercel-cli` (already pinned above).
   - **Workflow SDK — init scaffolding:** `npx skills add vercel/workflow -s workflow-init -y` *(install `workflow-init` ONLY from this repo — the full `workflow` skill ships in the vercel-plugin batch above and its copy has richer trigger metadata. Do NOT install `workflow` from both sources: last-install-wins makes the result nondeterministic. The vercel/workflow repo also ships `migrating-to-workflow-sdk`, `migrating-workflow-v4-to-v5`, `migrating-world-v4-to-v5` — skipped: greenfield, no migrations)*
   - **Neon (full suite):** `neon skills -s neon -s neon-postgres -s neon-auth -s neon-realtime -s neon-functions -s neon-object-storage -s neon-ai-gateway -y` *(audited 2026-12: `neon-postgres-branches` no longer exists upstream — branching folded into `neon-postgres`. `neon-realtime` is load-bearing for plan 01 live queries; `neon-auth` covers the managed-vs-self-managed Better Auth decision — Hoardr uses **self-managed** Better Auth in `apps/api` per ARCHITECTURE.md, treat managed-auth guidance as reference-only. `neon-functions`/`neon-object-storage`/`neon-ai-gateway` are reference-only: ADR-1 pins compute to Vercel Functions, storage to Cloudflare R2, and LLM routing to Vercel AI Gateway — do not substitute Neon equivalents without an ADR)*
   - **Neon MCP server:** configured project-wide in `.devin/mcp_config.json` (committed, OAuth URL only, zero secrets); each machine runs `devin mcp login neon` once locally — tokens never enter the repo
   - **Better Auth:** `npx skills add better-auth/skills -s better-auth-best-practices better-auth-security-best-practices -y`
   - **Stripe:** `npx skills add stripe/ai -s stripe-best-practices -y`
   - **Hono:** ~~`npx skills add yusukebe/hono-skill -s hono -y`~~ *(audited 2026-12: `yusukebe/hono-skill` is an empty placeholder repo — no skill content exists. Hono guidance must come from docs/inline expertise until upstream ships.)*
   - **Resend:** `npx skills add resend/resend-skills -s resend -y` and `npx skills add resend/email-best-practices -s email-best-practices -y`
   - **PostHog:** `npx skills add posthog/posthog-for-claude -s posthog-instrumentation -y`
   - **OpenUI (generative UI):** `npx skills add OthmanAdi/openui-forge -s openui-forge openui-forge-vercel -y` *(audited 2026-12: OpenUI ships no official agent skill upstream — this is the community skill. `openui-forge` covers OpenUI Lang + `lang-core`/`react-lang`/`vue-lang`/`svelte-lang`; `openui-forge-vercel` covers the Vercel AI SDK `streamText`/`toUIMessageStreamResponse` path used by `apps/web`. OpenUI is client-side Lang + renderer only — inference stays on our own provider keys via Vercel AI Gateway per ADR-1; do NOT adopt OpenUI Cloud/Gateway hosted services or thesys.dev API keys. Consumed by plans 06 and 07)*

1. **Monorepo, Official App Scaffolding & Local Postgres**
   - pnpm + Turborepo workspace (`packages/{contracts,db,core,evals,brand}`, `apps/{api,worker,actors,mobile,web}`).
   - Vercel region pin in `vercel.json` targeting `pdx1` or `iad1` (not `sfo1`).
   - **Official Expo scaffold (`apps/mobile`):** After `pnpm-workspace.yaml` exists, scaffold using `npx --yes @expo/agent-cli@latest new apps/mobile` and add an `eas.json` scaffold (all dev builds and simulator runs execute exclusively on **EAS Cloud** — no local Xcode/simctl builds; run `npx --yes eas-cli@latest init` as part of the post-merge Wave 0 owner gate if `EXPO_TOKEN` is not present during automated runs).
     - Add Expo/RN packages strictly via `npx --yes @expo/agent-cli@latest install <pkg>` (including `@better-auth/expo`, `expo-secure-store`, `expo-linking`, `expo-notifications`).
     - Invoke EAS operations through `npx --yes eas-cli@latest <command>` (for example `init`, `build`, `submit`, `update`); do not rely on a global `eas` binary.
     - Keep default `expo/metro-config` (SDK 52+ auto-detects `pnpm-workspace.yaml` — **no** custom `watchFolders` or `nodeModulesPaths` hacks).
     - Use SDK 54+/55+ isolated pnpm installs & automatic `autolinkingModuleResolution` (only add `nodeLinker: hoisted` to `pnpm-workspace.yaml` if a specific RN package breaks). Verify single copies of `react`/`react-native` via `pnpm why --depth=10 react-native`.
     - Reference workspace contracts as `"@hoardr/contracts": "workspace:*"`.
   - **Official Next.js scaffold (`apps/web`):** Scaffold separately with `pnpm create next-app apps/web` (App Router). **Do NOT** use `@expo/next-adapter` or `with-nextjs` (unsupported with App Router).
   - **Lane enforcement scripts (`scripts/lane/**`, ADR-2):** every runnable command must explicitly choose `:dev` or `:prod`; bare/ambiguous commands (`start`, `build`, `deploy`, `db:push`) refuse with the valid matrix printed. Lane wrapper responsibilities: explicit env loading (`env/dev.env` vs prod env — `.env.local` never read implicitly), `EXPO_NO_DOTENV=1` and equivalent for other frameworks so no implicit dotenv contamination, required-key validation, explicit project/target names passed to deploy CLIs (Vercel dev/prod projects, Neon dev/prod, EAS profiles), and refusal of unknown lanes. Pattern reference: thonked `devLane.js`/`deployTarget.js` model — dev is prod-shaped infrastructure with different credentials, never a special local harness.
   - **Lane infrastructure provisioning (documentation + scripts; human executes the account-level steps):** every lane is a complete duplicate deployment with distinct env files —
     - **Vercel:** dev project (`hoardr-dev`) vs. prod project — same code, same deploy mechanics (`--prod` into the dev project is correct; lane ≠ deploy mode), separate env vars/seeds in each.
     - **Neon:** dev project vs. prod project (`pdx1`/`iad1`), `pgvector` + `postgis` pre-enabled on both template branches; documented branch-per-machine and ephemeral branch-per-CI-run workflow in dev.
     - **Workflow runtime:** two completely distinct instances (dev-lane workflows/queues/crons share zero state with prod) — enforced by lane env, never by convention.
     - **R2:** separate bucket or strict namespace per lane.
     - **Env files:** `env/dev.env` committed-shape template (no secrets) + documented prod equivalent; `.env.local` never read implicitly; required-key validation in `scripts/lane`.
     - No `docker-compose.yml` — deleted from the architecture entirely.
   - Pre-installed pinned backend/shared dependencies (`hono`, `@hono/zod-openapi`, `mcp-handler@2`, `@modelcontextprotocol/server@2`, `@modelcontextprotocol/ext-apps`, `zod`, `drizzle-orm`, `postgres`, `ai`, `better-auth`, `stripe`, `resend`, `workflow`, `@vercel/queue`, `@vercel/sandbox`, `@aws-sdk/client-s3`, `vitest`, `playwright`) so Wave 1 agents do not collide on `pnpm-lock.yaml`.
1b. **Brand Tokens & Asset Pipeline (`packages/brand`)**
   - Typed design-token module implementing the locked system in `UI_GUIDELINES.md`: product neutrals + status accents, `brand-blue` `#0B35F1`, exact radii, motion tokens, type scale, spacing steps. Exported as TS constants + CSS custom properties (Tailwind theme consumable by `apps/web`; plain JS object consumable by `apps/mobile`).
   - Font files vendored once, shared by both apps: Onest variable (OFL), Geist Mono (OFL), VT323 subset (OFL, marketing-only). `apps/web` loads via `next/font` pointing at these files; `apps/mobile` bundles Onest for brand moments. No second copies drift.
   - Mascot asset pipeline spec + script scaffold: photorealistic character-sheet-first generation workflow → automated edge cleanup → thin white keyline/sticker outline → transparent WebP exports at 1x/2x/3x (see `UI_GUIDELINES.md` §12 and `docs/LANDING.md`). Script implementation may be deferred, but the folder structure and naming convention ship now.
   - Boundary exception: `packages/brand` is importable by `apps/web` and `apps/mobile` despite the no-core/db rule — it contains zero domain logic.

2. **Enforced Boundary Linting (`pnpm check:boundaries`)**
   - `eslint-plugin-boundaries` + `dependency-cruiser` rules with actionable repair diagnostics:
     - No cross-domain imports (`domains/A` cannot import `domains/B`).
     - No direct vendor imports inside `packages/core/src/domains/**` (must go through `ports/`).
     - `apps/worker`, `apps/actors`, `apps/mobile`, and `apps/web` cannot import `packages/core` or `packages/db`. (`packages/brand` is explicitly allowed in `apps/web` and `apps/mobile`.)
3. **Frozen `packages/contracts/**`**
   - Branded IDs (`UserId`, `AgentId`, `ListingId`, `ClusterId`, `WantId`, `BundleId`, `MatchId`, `ClaimId`, `SettlementId`, `PolicyVersionId`, `CampaignId`, `IdempotencyKey`).
   - Unified `Principal` type (`actorId`, `actorType`, `onBehalfOfUserId?`, `scopes`, `apiSpendCapCents?`, `commerceSpendCapCents?`, `trustTier`).
   - Standard typed `DomainError` codes (`LISTING_GONE`, `LISTING_STALE`, `ALREADY_CLAIMED`, `CAP_EXCEEDED`, `TRUST_TIER_REQUIRED`, `IDEMPOTENCY_CONFLICT`, `POLICY_BLOCKED`, `LEASE_EXPIRED`).
   - Forward-compatible Zod schemas for all 7 domains (`identity`, `ledger`, `supply` with `pricingMode`/`askPriceCents`/`quantity`, `judge` with intrinsic `fairValueLowCents`/`fairValueHighCents`/`conditionGrade`, `demand` with `maxPriceCents`/`mandateJson`/`bundleId`, `transactions` with `leaseExpiresAt` and typed `ExchangeTurn` payloads `text | proposal | counter | accept | handoff_confirm | needs_input`, `gtm`) + webhook event schemas.
   - Typed HTTP client generator script (from OpenAPI / Hono RPC) usable by `apps/mobile`, `apps/web`, and `apps/worker`.
4. **API Shell & `mcp-handler@2` Adapter**
   - Portable Web-standard Hono OpenAPI app (`apps/api/src/app.ts`) deployable to Vercel Functions (Fluid Compute), mounting all 7 pre-wired route stubs + `/openapi.json` + `/health`.
   - Sender gate (`Principal` resolver supporting Better Auth sessions, OAuth 2.1 bearer tokens, scoped API keys, internal worker tokens, and webhook HMACs), Zod schema gate, `traceId` OpenTelemetry propagation middleware, and typed error-to-HTTP mapper.
   - Streamable HTTP MCP adapter (`apps/api/src/mcp/registry.ts`) wrapping `mcp-handler@2` (`@modelcontextprotocol/server@2`) with `withMcpAuth` + RFC 9728 Protected Resource Metadata + `ui://` MCP App resource support from the same Zod contracts.
5. **Port Interfaces & Test Doubles**
   - Interfaces + deterministic in-memory test doubles for `StoragePort`, `MeterPort`, `JudgeModelPort`, `AuthPort`, `RealtimePort`, `QueuePort`, `ChannelPort`, and `Clock`.

---

## Definition of Done (Verification Gate)

- [ ] Official stack skills installed and locked in `skills-lock.json` (`npx skills list` shows all pinned official skills).
- [ ] `apps/mobile` scaffolded via `npx --yes @expo/agent-cli@latest new` with zero duplicate `react`/`react-native` copies (`pnpm why --depth=10 react-native`) and zero custom Metro monorepo hacks; `apps/web` scaffolded cleanly as standalone Next.js App Router.
- [ ] `pnpm db:push:dev` reaches the dev-lane Neon database with `pgvector` and `postgis` verified; bare `pnpm db:push` refuses with the lane matrix; ephemeral branch creation/teardown for CI verified end-to-end.
- [ ] `pnpm check:types` passes across all packages and apps.
- [ ] `pnpm check:boundaries` passes — and a unit test confirms deliberate cross-domain, direct-DB-from-worker, and direct-vendor-in-domain imports **fail** with clear repair messages.
- [ ] One smoke route + one smoke `mcp-handler@2` Streamable HTTP tool serve the same Zod contract and reject invalid input and missing scopes.
- [ ] All CI checks pass offline with zero live API keys.
