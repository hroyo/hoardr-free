# Plan 07 — Thin Web Surface, MCP Apps & GTM Domain (Wave 1)

- **Wave:** 1 (Parallel — runs after Wave 0 merges)
- **Depends on:** `00-foundation-spine.md`
- **References:** `docs/GTM.md`, `docs/LANDING.md` (landing page UI/UX spec — canonical for marketing pages), `UI_GUIDELINES.md` (canonical tokens/voice/mascot), `PRODUCT.md` (§2), `ARCHITECTURE.md` (§4, §7, §9)

---

## Objective

Build the `gtm` domain (city launch zones, neighborhood waitlists, leads, metered outreach/ad runs), the aggregate demand SEO read model, and the thin Next.js web app on Vercel (`apps/web`) covering landing, programmatic city×category SEO pages, public receipt links, giver reply links, interactive MCP App card views (`ui://` for Claude/ChatGPT), and self-serve "Connect Your Agent" OAuth + API key onboarding.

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
   - Consumes exclusively the typed API client from `packages/contracts` (zero domain/DB imports). `packages/brand` is the only additional package import (tokens, fonts, mascot assets).
   - **Route-group split from day one — two skins, one app:**
     - `app/(marketing)/**` — the collage/blue/brutalist treatment per `docs/LANDING.md`: `#0B35F1` canvas, Onest display + body, VT323 hit-counters (subsetted, marketing routes only), photoreal raccoon collage, functional side rails. Implements the section spec in `docs/LANDING.md` exactly (hero with product visual above the fold, no dead scroll zones, benefit-titled feature cards, strictness tier card).
     - `app/(product)/**` — compact task-oriented dark-token surfaces per `UI_GUIDELINES.md` (public receipts, giver replies, takedown, agent connect). Onest body + Geist Mono facts; no VT323, no collage.
   - **Font loading:** Onest variable + Geist Mono self-hosted via `next/font` from `packages/brand` files; VT323 subsetted to needed glyphs and loaded only inside `(marketing)`. Total custom font payload target < 100KB on marketing routes.
   - Pages:
     - **Landing & SF Waitlist:** Implements `docs/LANDING.md` section-by-section (hero `94 scanned · 3 worth your time`, problem beats, Watch→Judge→Alert, keeper-alert anatomy, Chill/Picky/Full Raccoon tier card, benefit feature cards, agent band, footer) + neighborhood waitlist check.
     - **Programmatic City × Category SEO Pages (`/free/[city]/[category]`):** Live aggregate demand proof (*"14 people in San Francisco are waiting for a crib"*) + giver fast-post CTA *(keep underlying data/routes price-agnostic so `/market/[city]/[category]` extends cleanly post-v0)*.
     - **Public Receipt Links (`/r/[verdictId]`):** Shareable, auditable keeper receipt card (no scraped PII).
     - **Consented Giver Reply Pages (`/g/[claimToken]`):** Zero-app-install web page where a first-party or opted-in giver confirms availability and responds to typed pickup-window proposals.
     - **Connect Your Agent (`/agents`):** Self-serve REST OpenAPI docs, Streamable HTTP MCP URL + one-click OAuth 2.1 connect instructions for Claude.ai / ChatGPT / Grok, and metered API key onboarding for headless bots.
     - **MCP App Embed View (`/mcp-app/keeper`):** Sandboxed `text/html;profile=mcp-app` UI view (`@modelcontextprotocol/ext-apps`) rendering an interactive Keeper Card + Receipt + One-Tap Claim/Approve widget inside Claude and ChatGPT conversations.
     - **Generative UI Assistant (`/assistant` in `(product)` + `app/api/assistant/route.ts`):** OpenUI-powered assistant surface — the model streams **OpenUI Lang** via Vercel AI SDK `streamText` + `toUIMessageStreamResponse` (invoke the locked `openui-forge` + `openui-forge-vercel` skills before coding), rendered progressively by `@openuidev/react-lang` `<Renderer />`. Component library is Hoardr-scoped (keeper card, receipt summary, want/claim actions) defined with Zod schemas; any mutating action delegates to the existing typed contracts client — generated UI never bypasses claim/approve/pass flows. Inference routes through Vercel AI Gateway per ADR-1 on our own provider keys — **no OpenUI Cloud, no thesys.dev keys**. Route handler lives in `apps/web` (this plan's ownership), so `apps/mobile` can consume the same OpenUI Lang stream — see plan 06.
     - **Listing Takedown / Opt-Out Page (`/takedown`):** Public self-service form calling `supply.requestTakedown`.
4. **Analytics & GTM Workflows (`apps/worker/src/tasks/gtm/**`)**
   - PostHog event instrumentation (visit → signup → first want → first claim) and Vercel Workflows / Cron city-zone threshold monitor task.

---

## Definition of Done

- [ ] Schema pushes cleanly to the dev-lane Neon database (`pnpm db:push:dev`).
- [ ] Unit & contract tests prove:
  - Out-of-zone signups route to `waitlist_entries`; threshold crossing transitions zone to `THRESHOLD_MET` and awaits human approval before `ACTIVE`.
  - `seo-heatmaps.ts` returns aggregate counts only and never exposes individual PII fields.
  - Bulk outreach or spend commands reject unapproved calls with `POLICY_BLOCKED`.
- [ ] `pnpm verify:web` (Playwright) passes against mocked/local API with screenshots of landing, `/free/san-francisco/cribs`, `/r/[id]`, `/agents`, `/mcp-app/keeper`, `/assistant` (rendering a recorded OpenUI Lang fixture stream — no live model call in CI), and `/takedown` — plus axe accessibility pass and the `UI_GUIDELINES.md` §14 checklist reviewed against screenshots (approved contrast pairings, no full-viewport dead zones, reduced-motion renders complete).
- [ ] `pnpm check:types && pnpm check:boundaries` pass offline.
