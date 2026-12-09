# METERING.md — Model Usage & Cost Receipts

How every paid model call in the codebase reports what it spent. This is a
codebase-wide contract: the judge battery, agent-chat turns, and every future
producer (Gemini port, cascade rungs, embeddings) emit the same receipt shape
priced by the same table.

**Status: observational, never billing.** `estimateCostMicros` prices from a
static, approximate table — it exists for spend control, worksheets, and
drift detection, not invoicing. When buyer-facing metered API access
(PRODUCT §monetization) lands, it gets its own billing-grade pipeline; this
receipt may feed it but is not it.

## 1. The receipt shape

`Tier1BatteryUsage` (judge-model-port.ts) is the canonical receipt:

```ts
{ inputTokens, outputTokens, latencyMs, costMicros, model }
```

- `inputTokens`/`outputTokens` — summed across **every** model call in the
  operation (see §3 — this is the rule that matters).
- `latencyMs` — wall-clock for the whole operation, not per-call.
- `costMicros` — USD micros (1 USD = 1,000,000 micros), `estimateCostMicros`.
- `model` — the pinned model id that ran (`typesafe-ai/jev-1.14.0`, never a
  `-latest` alias).

## 2. The price table

`APPROX_PRICE_PER_TOKEN_USD` in `judge-model-port.ts` is the single table —
imported by both the judge domain and `apps/api/src/agent-chat`. Rules:

- One row per renderer model actually used; refresh from
  `https://ai-gateway.vercel.sh/v1/models` when a renderer model changes.
- Unknown models fall back to `DEFAULT_PRICE` (cheap-small-model assumption) —
  acceptable for observability, but add a real row rather than shipping a new
  renderer on the fallback.
- Gemini Decisions, when the port lands: $0.10/1M input, $0 output —
  `{ input: 0.0000001, output: 0 }`.

## 3. The aggregation rule (non-negotiable)

**Every model call an operation makes contributes to that operation's
receipt.** A battery that fans out into N `decide()`/chat calls sums all N
into the one `usage` it returns. Scar: the beam-descent subtype call
(`jev-judge-model.ts`) landed its answers but not its tokens — unmetered
spend, invisible to the cost breaker. When a call's usage can't be captured
(failed call, adapter doesn't report), that's a known gap worth a code
comment, not silence.

## 4. Where receipts land today

| Producer | Shape | Persistence |
|---|---|---|
| Judge Tier-1 battery | `Tier1BatteryUsage` | `verdict.modelCostMicros` + `structuredAttributesJson.model{InputTokens,OutputTokens,LatencyMs,Confidence}` + `receipt.modelCalls[]` (costCents, traceId) + `typedAnswersJson.modelUsage` |
| Agent-chat turn | usage chunk | `turn-complete` control chunk in the workflow stream |
| Spend ladder | accumulated `spentMicros` | `maxModelCostMicrosPerDay` daily cap → `skipped_cost_breaker`; shadow budget → `JudgeShadowCostYieldError` (receipt records `spentMicrosAtSkip`) |
| Worksheets/evals | same | `catalog-review`, `live-replay`, `jev-ablation` print it; never a separate estimate |

## 5. What metering deliberately excludes

- **Platform-billed costs** — Workflow events ($0.02/1K), queue ops, Neon
  compute, R2. Billed by the platform, tracked in lane cost reviews, never in
  `costMicros`.
- **Non-token resources** — Twilio verifications, EAS builds, image-rendition
  CPU. Different unit, different ledger.
- **Deterministic work** — regex passes, verdict logic, repository writes.
  Free by definition; nothing to report.

## 6. Unmetered call sites (known gaps)

| Site | Status |
|---|---|
| ~~Beam subtype call (`jev-judge-model.ts`)~~ | fixed — `second.usage` now aggregates into the battery receipt |
| `demand-embeddings.ts` | embeddings calls report nothing |
| Producer pass (queued, §8) | must meter per-rung: luna produce + Jev verify + sol escalate are three separate receipts — the cascade frontier (§4a) is computed FROM per-rung costs |
| Gemini Decisions port | inherits this contract when built |

## 7. Checklist: metering a new model call site

1. Sum all calls in the operation into one usage object — never drop a call's
   tokens (§3).
2. Price with `estimateCostMicros`; add the model to the price table first.
3. Persist on the domain's receipt record (verdict/receipt, turn-complete,
   or the producer's equivalent) — a receipt that dies in memory is a log
   line, not metering.
4. If the operation is budget-gated, feed accumulated `costMicros` into the
   spend ladder before the call, not after.
5. Failed calls: record what the provider reported if anything; a degraded
   call's partial spend is still spend.
