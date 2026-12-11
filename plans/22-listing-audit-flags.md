# Plan 22 — Listing audit flags: the reportable, persistent "this classification looks wrong" loop

**Status:** LANDED — 2026-12-15 · built interactively (not via factory dispatch), live-verified on dev end-to-end. Owned by `docs/TASTE_MATCH_ENGINE.md` §8 queue item "Audit-and-flag review queue" (closed).
**Single source of truth:** this file + `docs/TASTE_MATCH_ENGINE.md` §8 (queue position, calibration context). Where silent: `ARCHITECTURE.md`, `BUILD_PLAN.md`, `AGENTS.md`.
**Ownership:** `packages/db/src/schema/judge.ts` (additive — the `listing_flags` table only) · `apps/api/src/routes/supply.ts` (one route addition) · `apps/api/src/routes/judge.ts` (queue endpoints + resolve machinery) · `packages/core/src/domains/judge/**` (additive helpers only — re-judge/diff code; existing exports are read-only) · `apps/mobile/src/components/pages/listing/ListingInspector.tsx` + `ListingDetailPage.tsx` (flag affordance wiring) · `apps/mobile/src/lib/api.ts` (client call — `lib/api.ts` IS the API client; `listing-source.ts` is label helpers only) · `scripts/lane/flag-queue.ts` (new) · `scripts/lane/` conventions per `script-lane.js`.
**Coordination:** `domains/judge` service functions (`judgeListing` / `judgeListingUnderPolicy` — reuse, do not fork a re-judge path) · auth middleware `apps/api/src/middleware/auth.ts` (read-only) · `packages/contracts/src/principal.ts` (`trustTier` 0–5, read-only) · `packages/db/src/schema/identity.ts` (`users.trust_tier`, `trust_tiers` event table — read-only).
**Frozen — do NOT touch:** `packages/contracts/**`, `packages/db/src/schema/index.ts`, `apps/api/src/routes/index.ts`, `pnpm-lock.yaml`, and no SQL migration files in the PR. Every file this plan needs is an *existing* file receiving an *additive* edit — that is deliberate: zero frozen barrels move. `pnpm db:push:dev` (drizzle push, TTY-gated) is the one founder step after merge.

---

## 1. Thesis & motivating bug

Today when a developer spots a misclassification, the only instrument is a hand-edit against the database — unlogged, unrepeatable, unauditable. We need the durable version: a flag, a review queue, and a recorded outcome.

**Motivating bug (2026-12):** `lst_cc66cc4a…` — "Free 2006 Triumph Speed Triple; mechanic's special" — was double-mislabeled: raw category `baby-kids` (an ingest regex matched the phrase "the bike" in the description) and canonical `outdoor.bike` (the taxonomy has no motorcycle bucket). Fixed by hand; nothing prevents the next one or teaches the system from it.

The flag→resolve→diff loop is not just hygiene — **the diff between the flag-time snapshot and the post-fix re-judgment is labeled calibration evidence**, the scarcest resource in the engine (§8 "calibration floor" is the stated blocker). Every resolved flag is a free labeled example.

## 2. Schema — `listing_flags` (in `schema/judge.ts`, additive)

Follow the existing `judge.ts` table style (pgTable, snake_case columns, indexes, FK to `listings.id`).

```text
listing_flags
  id               text pk            — flag_<cuid>
  listing_id       text fk listings.id not null
  flagger_id       text fk users.id not null        — the Better Auth users table; there is
                     no principals table. Trust tier lives at users.trust_tier (int 0–5,
                     enforced ≥ 4 at the route per the auth-middleware pattern)
  reason           text enum not null — wrong_category | missing_canonical | needs_audit | other
  note             text               — free-text, nullable
  snapshot_json    jsonb not null     — FROZEN AT FLAG TIME:
                     { rawCategory, canonicalCategory, catalogProjection,
                       verdict, confidence, policyVersionId, flaggedAt }
  status           text enum not null — open | resolved | dismissed   (default open)
  resolution_json  jsonb              — written at resolve:
                     { resolvedBy, resolvedAt, newVerdict, newConfidence, newPolicyVersionId,
                       verdictChanged, projectionChanged, diffSummary }
  created_at       timestamptz not null default now()
  resolved_at      timestamptz
  indexes: (status, created_at desc) · (listing_id)
```

The snapshot is the audit contract: it freezes what the pipeline believed *when a human said it was wrong*. Resolving without it would erase the evidence.

## 3. API (all three gated `trustTier ≥ 4` — read `users.trust_tier` through the existing auth-middleware pattern; do not invent a gate)

| Endpoint | File | Behavior |
|---|---|---|
| `POST /v1/supply/listings/:id/flag` | `supply.ts` | Body `{reason, note?}` — inline zod (no contracts edit). Loads the listing + latest verdict, builds the snapshot from live row state, inserts `listing_flags` row, returns the created flag. 404 unknown listing; 409 if the same **user** already has an `open` flag on that listing (one open flag per flagger per listing — duplicates are noise; a second opinion updates `note`). |
| `GET /v1/judge/listing-flags?status=open` | `judge.ts` | Audit queue, newest first. Joins listing title + flagger id. `status` filter optional, default `open`. |
| `POST /v1/judge/listing-flags/:id/resolve` | `judge.ts` | Body `{status: resolved \| dismissed, note?}`. On `resolved`: re-judge via **`judgeListing(listing, { recompute: true })` — REQUIRED**: a plain `judgeListing` call returns the cached verdict with `replayed: true` and the diff would always show no change (`service.ts:987`). Then write `resolution_json` with the new verdict/projection and `verdictChanged`/`projectionChanged` vs `snapshot_json`. **`diffSummary` must name BOTH `policyVersionId`s (flag-time vs resolve-time)** — the diff is only meaningful across a policy change; a same-policy resolve legitimately yields no change and the summary must say so, not pretend a lesson was learned. On `dismissed`: no re-judge, minimal resolution row. |

Error style, logging, and idempotency conventions follow neighboring routes in the same files. Responses are inline zod shapes — this is a dev-lane audit surface, not a public contract; if it graduates, a standalone contracts PR follows per the frozen-file rules.

## 4. UI — dev-only flag affordance

Inside `ListingInspector.tsx` — the `__DEV__`-gated classification card already wired on `ListingDetailPage.tsx` (route `(guest)/listing/[id].tsx` is a one-line pointer to it post-plan-20): a `🚩 flag` row under the verdict section. Tap → reason picker (the four enum values, plain-text list — reuse the strip/chip patterns already in the file family, no new component library) → optional note → POST via a `flagListing` call in `lib/api.ts`. Success state renders the flag's `reason` + `status` inline; failure surfaces the server error verbatim (trustTier denial is honest feedback, not a bug).

No client-side trustTier check and no dev-lane flag plumbing: the inspector is dev-only by construction, and **the server's `trustTier ≥ 4` gate is the security boundary**, not the render condition. Regular users never see the inspector, so they never see the flag.

## 5. Headless consumer — `scripts/lane/flag-queue.ts`

Admin script per `script-lane.js` conventions (dev-lane default, `--prod` explicit). `list` (default): open flags newest-first — id, listingId+title, reason, note, flagger, age; `--json` for machine consumption. `show <flagId>`: full snapshot vs current row state. This is the handle a headless agent uses to work the queue; keep stdout boring and parseable.

## 6. Queue recipe — the shorthand for "review flagged listings"

A factory worker (or any agent) asked to **"review flagged listings"** / **"work the flag queue"** executes this recipe. It is deliberately self-contained: the Slack intake text only needs the phrase.

**Setup:** copy `~/factory/hoardr-free/env/dev.env` → `env/dev.env` in your worktree (never print its values; `~/Documents` paths are TCC-blocked for headless workers — the `~/factory` copy is the credential handoff). Run `pnpm install --frozen-lockfile`.

**Loop:**

1. `pnpm exec tsx scripts/lane/flag-queue.ts --dev list --json` — open flags, newest first.
2. Per flag: `pnpm exec tsx scripts/lane/flag-queue.ts --dev show <flagId>` — frozen snapshot vs current row state.
3. Diagnose the root cause (ingest regex in `craigslist-poll.ts` / taxonomy gap / judge policy) and fix it on your `factory/*` branch.
4. Resolve: `POST https://api.dev.hoardr.free/v1/judge/listing-flags/<flagId>/resolve` with `Authorization: Bearer $CRON_SECRET` (from `env/dev.env` — the internal worker token does NOT work as Bearer; use it only via the `x-hoardr-internal-token` header) and body `{"status":"resolved"}`. The response's `resolution_json.diffSummary` is the calibration receipt. Unfixable → `{"status":"dismissed","note":"why"}`.
5. A regex/taxonomy fix does NOT backfill the stored row — if the diff needs the listing's `category`/`canonical_category` corrected, update it via the dev DB creds and say so explicitly in the summary.
6. Flag **creation** is human-gated (`flagger_id` fk→`users.id`): you can read and resolve only. That asymmetry is correct — flags are human eyeballs, resolves are machinery.

## 7. Verification contract (paste real output in the PR)

- `pnpm check:types` (or scoped `tsc --noEmit` on api + mobile + db packages)
- Unit tests beside the touched route/domain files at minimum for: snapshot construction, 409 dedupe, and the resolve-diff computation (`verdictChanged`/`projectionChanged`, `diffSummary` naming both policy versions) — **including the `replayed`-vs-`recompute` distinction**: a test must prove the resolve path calls `judgeListing` with `recompute: true`, not that it merely calls it
- `pnpm check:boundaries` — no new violations
- Mobile: `npx tsc --noEmit` + `npx @expo/agent-cli lint` in `apps/mobile`
- **Not in scope for the PR:** `pnpm db:push:dev` (TTY-gated, founder-run), any EAS build, contract changes. The PR body lists these under `needs_input`.
