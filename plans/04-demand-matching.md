# Plan 04 — Demand Graph & Matching Engine (Wave 1)

- **Wave:** 1 (Parallel — runs after Wave 0 merges)
- **Depends on:** `00-foundation-spine.md`
- **References:** `PRODUCT.md` (§2), `ARCHITECTURE.md` (§6–§7)

---

## Objective

Implement the `demand` domain (standing resting-order wants with `max_price_cents`, typed `mandate_json`, and nullable `bundle_id`, revealed taste profiles, per-recipient strictness behind `policy_versions`, and match lifecycle) plus the PostGIS + pgvector read-only matching query module (`read-models/match-search.ts`) with structured worth explanations.

---

## Exclusive Write Ownership

- `packages/core/src/domains/demand/**`
- `packages/core/src/read-models/match-search.ts`
- `packages/db/src/schema/demand.ts`
- `apps/api/src/routes/demand.ts`
- `apps/worker/src/tasks/demand/**`

## Read-Only Dependencies

- `packages/contracts/**` (frozen — do not modify)
- `packages/db/src/schema/supply.ts`, `packages/db/src/schema/judge.ts` *(read-only imports exclusively inside `read-models/match-search.ts`, never inside `domains/demand/`)*
- `packages/db/src/client.ts`, `packages/core/src/tx.ts`, `packages/core/src/ports/interfaces.ts`

## Do Not Touch

- Any other domain folder, `packages/db/src/schema/index.ts`, `apps/api/src/routes/index.ts`, root `package.json`, or SQL migration files.

---

## Deliverables

1. **Demand Schema (`schema/demand.ts`)**
   - Tables:
     - `wants` (`id`, `owner_user_id`, `authored_by_actor_id`, `bundle_id` nullable for future project-scale wants, `status: ACTIVE | PAUSED | FILLED | WITHDRAWN`, `query_text`, `category`, `kind: physical | digital | any`, `location` PostGIS point, `radius_km`, `min_value_cents`, `max_price_cents` default `0`, `mandate_json` storing pickup windows, condition floor, auto-commit threshold, and escalation channel `push | webhook | poll`, `embedding` pgvector column, `created_at`) — standing until filled or withdrawn, never silently decayed.
     - `taste_profiles` (`user_id`, `strictness_policy_id`, `category_weights_json`, `updated_at`).
     - `matches` (`id`, `want_id`, `listing_id`, `cluster_id`, `status: CANDIDATE | REVALIDATING | ALERTED | DROPPED_STALE | CLAIM_PENDING | PASSED | EXPIRED`, `fit_score`, `deal_margin_cents`, `worth_explanation`, `worth_components_json`, `alerted_at`).
2. **PostGIS + pgvector Match Read Model (`read-models/match-search.ts`)**
   - Pure read-only SQL query over Postgres joining `listings`, `verdicts`, and `wants` (no async CQRS projection lag):
     - Filters strictly on `listings.status = 'ACTIVE'`, `listings.quantity_remaining > 0`, `listings.fresh_until > NOW()`, `listings.ask_price_cents <= wants.max_price_cents`, `verdicts.verdict = 'KEEPER'`, and `listings.takedown_requested_at IS NULL`.
     - Prioritizes `tier = 'first_party'` (exclusive, 100% fresh) over `scraped` on equal fit.
     - Physical listings: PostGIS `ST_DWithin(listing.location, want.location, want.radius_km * 1000)` + pgvector cosine similarity + category/attribute/condition filters.
     - Digital listings: instant eligibility without geo restriction.
     - Excludes listings/clusters the user already passed or claimed.
   - Deduplicates at the `listing_cluster` level so a user is never alerted twice for the same cross-posted item.
3. **Worth Explanation & Deal-Relative Scoring (`domains/demand/worth.ts`)**
   - Deterministic scoring combining semantic fit, intrinsic fair value vs. `ask_price_cents` (`deal_margin_cents`), distance, and recipient strictness threshold (loaded from versioned policy config).
   - Emits a structured `worth_components_json` object and a crisp one-sentence human/agent explanation (e.g., *"Matches your nursery want (0.91 fit), 1.4 mi away, ~$140 comp value, free."*).
4. **Commands, Outcomes & Strictness Tuning (`domains/demand`)**
   - Commands: `demand.declareWant` (human or delegated external agent with resting mandate), `demand.updateWantStatus`, `demand.evaluateListingAgainstWants`, `demand.recordMatchOutcome` (`passed` / `claimed` / `dropped_stale`).
   - Strictness retuning scheduled job (`apps/worker/src/tasks/demand/retune-strictness.ts`) proposes policy updates from `claimed`/`passed` ratios through the policy-version gate — never mutating weights inline.
5. **Routes & MCP (`routes/demand.ts`)**
   - Mount `demand.declareWant`, `demand.listWants`, `demand.searchJudgedSupply`, `demand.listMatches`, `demand.explainMatch`, `demand.passMatch`.

---

## Definition of Done

- [ ] Schema pushes cleanly to the dev-lane Neon database (`pnpm db:push:dev`) with PostGIS and pgvector indexes verified.
- [ ] Unit & contract tests prove:
  - A declared want matches a fresh `ACTIVE` + `KEEPER` + `quantity_remaining > 0` listing within radius and price ceiling (`ask_price_cents <= max_price_cents`), and skips `STALE`, `GONE`, `REJECTED`, sold-out, over-budget, and out-of-radius listings.
  - Cross-source duplicate listings in the same cluster produce at most one match per want; `first_party` outranks `scraped` on tie.
  - Every match carries structured `worth_components_json`, `deal_margin_cents`, and a one-sentence explanation.
  - Delegated agent can call `demand.declareWant` (including `mandate_json` and `max_price_cents`) on behalf of a human (`onBehalfOfUserId`) and `demand.searchJudgedSupply` via both REST and MCP.
- [ ] `pnpm check:types && pnpm check:boundaries` pass offline.
