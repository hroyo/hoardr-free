# Plan 03 — Judge Pipeline & Evaluation Harness (Wave 1)

- **Wave:** 1 (Parallel — runs after Wave 0 merges)
- **Depends on:** `00-foundation-spine.md`
- **References:** `PRODUCT.md` (§2–§4), `ARCHITECTURE.md` (§7, §9)

---

## Objective

Implement the `judge` domain (deterministic pre-filter → capability-isolated typed question battery → intrinsic fair-value & condition verdict + receipt engine → versioned `policy_versions`), the Vercel AI SDK LLM port (AI Gateway), and the `packages/evals` regression/capability evaluation harness.

---

## Exclusive Write Ownership

- `packages/core/src/domains/judge/**`
- `packages/core/src/ports/llm/**`
- `packages/db/src/schema/judge.ts`
- `apps/api/src/routes/judge.ts`
- `packages/evals/**`
- `apps/worker/src/tasks/judge/**`

## Read-Only Dependencies

- `packages/contracts/**` (frozen — do not modify)
- `packages/db/src/client.ts`, `packages/core/src/tx.ts`, `packages/core/src/ports/interfaces.ts`

## Do Not Touch

- Any other domain folder, `packages/db/src/schema/index.ts`, `apps/api/src/routes/index.ts`, root `package.json`, or SQL migration files.

---

## Deliverables

1. **Judge Schema (`schema/judge.ts`)**
   - Tables:
     - `policy_versions` (`id`, `domain`, `version`, `status: DRAFT | EVALUATING | PROMOTED | REJECTED | ROLLED_BACK`, `config_json`, `metrics_json`, `created_at`)
     - `verdicts` (`id`, `listing_id`, `policy_version_id`, `verdict: KEEPER | PASS | VETO | INSUFFICIENT_EVIDENCE`, `confidence`, `fair_value_low_cents`, `fair_value_high_cents`, `condition_grade`, `scam_risk`, `structured_attributes_json`, `model_cost_micros`)
     - `judge_receipts` (`id`, `verdict_id`, `typed_answers_json`, `veto_reasons`, `evidence_refs`, `created_at`)
   - Note: Storing **intrinsic item truth** (`fair_value_low/high_cents`, `condition_grade`, `structured_attributes_json`) keeps `judge` valid for both free goods (`ask_price_cents = 0`) and future paid secondhand/auctions (*"worth it up to $X"*), where buyer-relative deal fit is computed in `demand`.
2. **Spend-Ladder Judge Engine (`domains/judge`)**
   - **Tier 0 (Free deterministic pre-filter):** regex/keyword spam/scam/hazard veto, missing-photo gate for physical listings, category sanity rules. Kills obvious noise at $0.
   - **Tier 1 (Cheap typed battery):** Calls `JudgeModelPort` with explicit untrusted-data delimiters around scraped text/OCR and **zero mutating tools** (capability isolation against prompt injection). Returns strict Zod-typed answers + extracted attributes only.
   - **Tier 2 (Escalation on promise):** Invokes vision / stronger model only when Tier-1 confidence is borderline or estimated fair value crosses the configured policy threshold.
   - **Deterministic decision layer:** Pure TypeScript function `(typedAnswers, policyConfig) → { verdict, intrinsicValuation, receipt }`. Enforces *"insufficient evidence never confirms."*
   - **Cost breaker:** Tracks daily judge spend and halts non-urgent judging if `MAX_JUDGE_USD_PER_DAY` is exceeded.
   - Lighter evidence path for `kind = "digital"` listings (no photo gate required).
3. **LLM Port (`ports/llm`)**
   - Vercel AI SDK (`generateObject` with Zod schemas) via AI Gateway (0% token markup, model-ID routing across Anthropic/xAI/OpenAI/Groq), recording token usage, latency, and estimated cost per call.
   - Deterministic fixture-backed test double for offline tests and CI.
4. **Evaluation Harness (`packages/evals/**`)**
   - Golden fixture corpora split into **regression** (must-pass ship gate) and **capability** (hard cases tracking progress) with held-out validation split.
   - Narrow single-question graders implementing the v0 eval battery from `PRODUCT.md` §3 (verdict accuracy from outcomes, evidence sufficiency, authority-bounds audit, freshness verification, match fit).
   - Policy promotion gate CLI (`pnpm eval:regression`): replays a candidate `policy_version` against the corpus, computes three-axis metrics (**agreement, cost, latency**), and rejects promotion if held-out agreement drops.
   - Scheduled drift-backcheck Vercel Workflow/Cron task (`apps/worker/src/tasks/judge/backcheck.ts`).
5. **Routes & MCP (`routes/judge.ts`)**
   - Mount `judge.judgeListing`, `judge.getReceipt`, `judge.listPolicies`, `judge.proposePolicy`, `judge.promotePolicy`.

---

## Definition of Done

- [ ] Schema pushes cleanly to the dev-lane Neon database (`pnpm db:push:dev`).
- [ ] Unit & contract tests prove:
  - Deterministic pre-filter rejects scam/missing-photo physical listings with zero LLM calls.
  - Prompt-injection test payloads inside listing titles/descriptions cannot alter output schema or invoke any mutating operation.
  - Every `KEEPER` verdict produces a complete `judge_receipt` plus intrinsic fair-value bounds and condition grade; insufficient evidence never produces `KEEPER`.
  - Daily spend breaker halts judging cleanly when threshold is hit.
  - `pnpm eval:regression` runs deterministically offline and blocks a deliberately degraded candidate policy from promotion.
- [ ] `pnpm check:types && pnpm check:boundaries` pass offline.
