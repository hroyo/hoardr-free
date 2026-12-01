# Plan 07 — Thin Web Surface & GTM Domain (Wave 1)

- **Wave:** 1 (Parallel — runs after Wave 0 merges)
- **Depends on:** `00-foundation-spine.md`
- **References:** `docs/GTM.md`, `PRODUCT.md` (§2), `ARCHITECTURE.md` (§7, §9)

---

## Objective

Build the `gtm` domain (city launch zones, neighborhood waitlists, leads, metered outreach/ad runs), the aggregate demand SEO read model, and the thin Next.js web app on Vercel (`apps/web`) covering landing, programmatic city×category SEO pages, public receipt links, giver reply links, and self-serve "Connect Your Agent" docs.

---

## Exclusive Write Ownership

- `apps/web/**`
- `packages/core/src/domains/gtm/**`
- `packages/core/src/read-models/seo-heatmaps.ts`
- `packages/db/src/schema/gtm.ts`
- `apps/api/src/routes/gtm.ts`
- `apps/worker/src/tasks/gtm/**`

## Read-Only Dependencies

- `packages/contracts/**` (frozen — do not modify)
- `packages/db/src/schema/demand.ts` *(read-only aggregate counts exclusively inside `read-models/seo-heatmaps.ts`, never inside `domains/gtm/`)*
- `packages/db/src/client.ts`, `packages/core/src/tx.ts`, `packages/core/src/ports/interfaces.ts`

## Do Not Touch

- Any other domain folder, `apps/mobile/**`, `packages/db/src/schema/index.ts`, `apps/api/src/routes/index.ts`, root `package.json`, or SQL migration files.

---

## Deliverables

1. **GTM Domain (`domains/gtm`, `schema/gtm.ts`)**
   - Tables: `city_zones` (`SEEDING | THRESHOLD_MET | ACTIVE | PAUSED`, wants-per-km² threshold), `waitlist_entries`, `leads`, `outreach_runs`.
   - Enforces city-density gating: signups outside seeded zones enter the per-neighborhood waitlist instead of landing on an empty feed.
   - Authority bounds enforced in code: any ad-spend launch, new public zone activation, or bulk outreach run requires explicit human approval token; research and funnel reporting run unattended.
   - Strict compliance guardrail: zero automated cold outreach to scraped givers without channel consent.
2. **Aggregate SEO Read Model (`read-models/seo-heatmaps.ts`)**
   - Pure read-only SQL aggregation over `wants` and `city_zones` returning **strictly aggregate counts** (e.g., `{ city: "San Francisco", category: "cribs", activeWantCount: 14 }`).
   - Enforces zero PII leakage (no user names, addresses, phone numbers, or raw scraped text).
3. **Thin Next.js Web App (`apps/web/**`)**
   - Consumes exclusively the typed API client from `packages/contracts` (zero domain/DB imports).
   - Pages:
     - **Landing & SF Waitlist:** Live keeper-receipt showcase + neighborhood waitlist check.
     - **Programmatic City × Category SEO Pages (`/free/[city]/[category]`):** Live aggregate demand proof (*"14 people in San Francisco are waiting for a crib"*) + giver fast-post CTA.
     - **Public Receipt Links (`/r/[verdictId]`):** Shareable, auditable keeper receipt card (no scraped PII).
     - **Consented Giver Reply Pages (`/g/[claimToken]`):** Zero-app-install web page where a first-party or opted-in giver confirms availability and coordinates pickup.
     - **Connect Your Agent (`/agents`):** Self-serve REST OpenAPI docs, MCP server URL + one-snippet setup instructions, and metered API key onboarding.
     - **Listing Takedown / Opt-Out Page (`/takedown`):** Public self-service form calling `supply.requestTakedown`.
4. **Analytics & GTM Workflows (`apps/worker/src/tasks/gtm/**`)**
   - PostHog event instrumentation (visit → signup → first want → first claim) and Trigger.dev city-zone threshold monitor task.

---

## Definition of Done

- [ ] Schema pushes cleanly to Docker Postgres (`drizzle-kit push`).
- [ ] Unit & contract tests prove:
  - Out-of-zone signups route to `waitlist_entries`; threshold crossing transitions zone to `THRESHOLD_MET` and awaits human approval before `ACTIVE`.
  - `seo-heatmaps.ts` returns aggregate counts only and never exposes individual PII fields.
  - Bulk outreach or spend commands reject unapproved calls with `POLICY_BLOCKED`.
- [ ] `pnpm verify:web` (Playwright) passes against mocked/local API with screenshots of landing, `/free/san-francisco/cribs`, `/r/[id]`, `/agents`, and `/takedown`.
- [ ] `pnpm check:types && pnpm check:boundaries` pass offline.
