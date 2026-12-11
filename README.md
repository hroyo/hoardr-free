# Hoardr

A three-sided exchange for free stuff, monetized like an ad network. Recipients get curated verified gems (*"94 scanned · 3 worth your time"*), givers get items gone fast, buyers pay for targeted giveaway distribution and metered access to judged supply and demand signals.

## Documentation Map

This repository uses a three-tier documentation system. Placement is deliberate — put new docs where they belong:

| Tier | Location | Role | Docs |
|---|---|---|---|
| **Canonical contract** | repo root | Normative, enforced in CI/review. When conflict exists, these win. | [`PRODUCT.md`](./PRODUCT.md) — product & eval spec · [`ARCHITECTURE.md`](./ARCHITECTURE.md) — system design, boundaries, ADRs · [`BUILD_PLAN.md`](./BUILD_PLAN.md) — pinned v0 stack, cost & verification contract · [`UI_GUIDELINES.md`](./UI_GUIDELINES.md) — brand tokens, voice, mascot, UI review checklist · [`AGENTS.md`](./AGENTS.md) — coding-agent operating rules |
| **Narrative & strategy** | `docs/` | Directional context. Informative, not enforced. | [`docs/VISION.md`](./docs/VISION.md) — long-term roadmap · [`docs/GTM.md`](./docs/GTM.md) — go-to-market playbook · [`docs/PITCH.md`](./docs/PITCH.md) — investor narrative · [`docs/FACTORY.md`](./docs/FACTORY.md) — company software & agent factory · [`docs/LANDING.md`](./docs/LANDING.md) — landing page UI/UX spec · [`docs/MOTION.md`](./docs/MOTION.md) — motion rationale, examples, and implementation reference · [`docs/TASTE_MATCH_ENGINE.md`](./docs/TASTE_MATCH_ENGINE.md) — first-principles subjective taste ledger, closed-spine + open-descriptors metadata, and agent-harness reranker design · [`docs/FULFILLMENT_ENGINE.md`](./docs/FULFILLMENT_ENGINE.md) — separated fulfillment engine: self-pickup, giver delivery, third-party services/at-home handyman, direction-aware PII disclosure, and delivery anti-scam rules · [`docs/METERING.md`](./docs/METERING.md) — model usage & cost receipt contract: receipt shape, price table, per-domain landing sites, and the every-call-aggregates rule · [`docs/archive/LEGACY_AUDIT.md`](./docs/archive/LEGACY_AUDIT.md) — dead-channel & stale-reference audit of the judge → match pipeline (2026-12-10, archived 2026-12-15): live attr vocabulary vs consumers, dormant queued fields |
| **Execution** | `plans/` | Owned, verifiable implementation tracks handed to agents. | [`plans/README.md`](./plans/README.md) — current wave status, ownership history, and forward execution |

Rules:

- **Canonical beats narrative beats execution** on conflict; fix the lower tier or escalate, never let them disagree silently.
- New docs: root only if normative and enforced; `docs/` if directional; `plans/` only via the wave structure.
- Coding agents start at [`AGENTS.md`](./AGENTS.md).

## Build

v0 stack: pnpm + Turborepo monorepo — Next.js (`apps/web`), Expo (`apps/mobile`), Hono API on Vercel Functions (`apps/api`), Vercel Workflows/Queues (`apps/worker`), Neon Postgres + Drizzle, Cloudflare R2, Better Auth. See [`BUILD_PLAN.md`](./BUILD_PLAN.md) for the pinned stack and the CI verification contract.
