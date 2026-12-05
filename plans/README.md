# Hoardr Agent Execution Plans

Independent, zero-overlap implementation plans derived from `PRODUCT.md`, `ARCHITECTURE.md`, and `BUILD_PLAN.md`.
Completed plans are historical specs, not current marching orders. For as-built truth use the code, `DECISIONS.md`, `AGENTS.md`, and `docs/PROVISIONING.md`.

---

## Execution Status (2026-12-05)

```text
Waves 0–2: ARCHIVED — merged reality or formally closed. See archive/README.md
          for the disposition table.

Wave 3:    COMPLETED and ARCHIVED — see archive/10-agent-harness-wave.md
          for the full handoff/verification record.

Forward:   11-mobile-native-app.md — ACTIVE forward plan: auth hardening collapse
          (better-auth expo client), guest/authed guard restructure, preload
          pipeline, onboarding funnel, NativeTabs completion. Audited 2026-12-06
          against the wave-3-merged tree; executes after the wave-3 merge branch
          lands on main. Wave-3 surfaces chat.tsx/agent-keys.tsx are placed into
          (authed) by this plan — read its §2/§3 before touching apps/mobile.

           09-scan-sift-scene.md — deferred visual track, gated on plan 12.

           12-scan-event-stream.md — DRAFT, ungates 09: append-only scan_events
          journal written in-transaction at every pipeline stage, cursor feed
          endpoint, replay fixture instrument. Backend only, zero mobile overlap.

           13-judge-catalog-machinery.md — DRAFT, SINGLE SOURCE OF TRUTH for the judge
          workstream: policy lifecycle machinery (data-driven resolution, promotion
          CLI, async shadow evaluation, drift backcheck, corpus growth) plus the
          catalog substrate (taxonomy, five-dimension extraction, queryable
          projections) shipped as the machinery's first policy evolution.
```

Historical wave ordering (0→1→2) is preserved in `archive/`. Do not reopen archived Wave 2 master-saga/migration items unless a human explicitly starts a new wave.

---

## Current Implementation Baseline — post Wave 3 agent harness

`main` contains working thin-to-real slices for the whole free-MVP loop. Do not re-scaffold or replace them without an explicit human decision; extend them inside the ownership and lane rules in `AGENTS.md`.

### Wave 3 additions now live in dev

- **Personal BYO-agent access:** user-owned revocable API keys with explicit `mcp:read`/`mcp:write` separation, plus the mobile `/agent-keys` screen that mints a key once, renders the copyable MCP connection block, and revokes it.
- **Write-capable MCP substrate:** exactly seven agent tools — `search_free_stuff`, `get_scan_stats`, `declare_want`, `list_wants`, `update_want`, `withdraw_want`, and `check_matches`. Claims, payments, exchange actions, metering, billing, and geocoding are architecturally absent.
- **First-party conversational agent:** mobile `/chat` surface backed by `POST /v1/agent/chat/stream`, SSE streaming, persistent `agent_threads`/`agent_messages`, idempotent client message IDs, and deterministic server attempt IDs.
- **Durable workflow runtime:** Vercel Workflow SDK runs one durable `WorkflowAgent` conversation per thread, with hook-resumed follow-up turns, step-backed domain tools, encrypted durable stream control chunks, and `WORKFLOW_VM=quickjs` in the dev API project.
- **Substrate parity:** the in-app agent and external MCP agents expose the same seven want/match capabilities. Conversational streaming, thread history, and presentation are first-party transport/product surfaces, not extra domain authority.
- **Failure behavior:** missing gateway configuration fails closed before workflow admission; gateway/model/runtime failures surface as retryable saved-message states rather than leaking internals or breaking chat.
- **Cost observability:** internal workflow control chunks record approximate model token/cost usage (`costMicros`, observational rather than billing-grade) without exposing cost data in the mobile contract.

### Wave 3 verification evidence

- Root gates on final merged `main`: `pnpm check:types` 11/11; `pnpm check:boundaries` zero errors; `pnpm test:unit` 148 passed / 1 skipped.
- Live MCP proof with the real `@modelcontextprotocol/client`: fresh user → mint read/write and read-only keys → seven-tool list → declare/list/check matches → read-only write negatives → revoke → 401.
- Durable-session money shot: an in-app conversation survived an API redeploy mid-thread; the follow-up produced three canonical match cards and persisted two user plus two assistant messages.
- In-app end-to-end proof: fresh user interview declared a real database want, then a later turn surfaced keeper matches with canonical public Hoardr URLs.
- Headless browser proof: sign-up → key block render → revoke → dead key 401; chat prompt → real assistant response in deployed Expo web.
- Fresh-agent reality check: a fresh Devin agent connected using the personal block, called live MCP tools, returned canonical listing links, did not leak the key, and the key was revoked afterward with dead-key 401 proof.
- Cost measured for the successful onboarding conversation: 8,045 total tokens and 1,246 estimated costMicros (about $0.001246, using the repo's approximate static cost table).

### Real-loop baseline already landed before Wave 3

- Identity/auth/ledger foundation: Better Auth email sessions, OAuth/client machinery, principals, idempotent command receipts, transactional outbox rows, queue-consumer shape, durable in-app notification rows, hosted API proof.
- Supply: first-party listings with real photo pipeline; Craigslist SF free ingestion with raw R2 capture, dedupe, freshness TTLs, cron-driven ingest/stale/revalidation sweeps, takedown, read-time PII redaction, and ingest circuit breaker.
- Judge: deterministic vetoes plus Tier-1 typed battery through Vercel AI Gateway, deterministic decision authority, cost breaker, graceful degradation, and a 35-fixture offline eval harness with prompt-injection proof.
- Demand: geo/semantic wants, strict SQL match read model, pgvector HNSW embeddings with keyword fallback, structured worth explanations, and match lifecycle sweep.
- Transactions: claims/cancellation, lease-expiry sweep, participant-only exchange threads, typed turns, progressive pickup disclosure, report/no-show flow, and two-sided handoff completion.
- Product clients: Expo web sign-in/sign-up, feed, posting, detail, wants, matches, pickups, exchange room, notification center, and the Wave 3 chat/key surfaces; Next.js remains marketing-only.
- Automation: six Vercel cron entries for outbox, ingest, stale, revalidation, expired-claim, and stale-match sweeps, authenticated by platform-injected `CRON_SECRET`.

---

## Remaining Honest Gaps

| Area | Gap |
|---|---|
| Production lane | Dev is live and verified; prod API/workflow/runtime resources are still pending the explicit prod-lane decision. |
| Eval/policy machinery | Judge policy promotion is manual; no promotion CLI, drift backcheck cron, Tier-2 escalation, or thick capability corpus. |
| Push/email delivery | Notifications are durable in-app rows only; no Expo push tokens or email channel yet. |
| Session/auth hardening | `x-hoardr-session-token` localStorage transport remains interim and XSS-exposed; secure-store/native hardening is future work. |
| Supply depth | One scrape source only; no browser-runner sources; freshness/revalidation behavior unproven at scale; strictness auto-retune unwired. |
| Scan event stream | Plan 09 remains gated because the scan pipeline does not yet expose the real event stream needed for honest sift theater. |
| GTM | Waitlist persistence/analytics unresolved. |
| Payments/buyers | Formally postponed with the free-MVP decision; no Stripe, metering, campaigns, vouchers, or agent commerce authority. |
| Native mobile | Expo web is live; the native hardening/pass (Apple sign-in, secure-store, reverse-domain callbacks, device testing) is owned by `11-mobile-native-app.md`. |

---

## Archived Ownership Matrix

The strict Wave 1 file-ownership matrix is preserved with the archived specs in `plans/archive/`. Those ownership globs explain how the existing system was built without merge conflicts; they are not a license to treat the archived plans as unfinished work.

If a new wave needs similar parallelism, create a new plan with a fresh ownership matrix rather than resurrecting the archived one.

## Rules for Future Plan Execution

1. Read `AGENTS.md` first; lane discipline and write-authority rules override every plan file.
2. Treat `packages/contracts/**` as frozen unless the assigned task explicitly opens a contract change.
3. Keep dev/prod lane selection explicit; never use raw platform commands for lane-dependent deployment or database work.
4. Ship verification evidence with the change: root gates plus the smallest honest live or deterministic proof for the claimed behavior.
