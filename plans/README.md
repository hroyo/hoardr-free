# Hoardr Agent Execution Plans

Independent, zero-overlap implementation plans derived from `PRODUCT.md`, `ARCHITECTURE.md`, and `BUILD_PLAN.md`.

**All plan files are historical specs, not current marching orders.** Forward work on the judge → match pipeline tracks `docs/TASTE_MATCH_ENGINE.md` (§8 live queue). For as-built truth use the code, `DECISIONS.md`, `AGENTS.md`, and `docs/PROVISIONING.md`.

---

## Execution Status (2026-12-07)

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

           13-judge-catalog-machinery.md — COMPLETE, merged to main, and deployed
          in dev at f11ae67: policy lifecycle machinery (data-driven resolution,
          promotion CLI, async shadow evaluation, drift backcheck, corpus growth)
          plus the catalog substrate (taxonomy, five-dimension extraction,
          queryable projections) shipped as the machinery's first policy evolution.

           14-deterministic-write-pass.md — LANDED: listing-state write-pass
          shipped (buildListingState / listingStateForPrompt, plan-14 doc);
          the three-sink fact routing is live and feeds the Jev renderer
          as `state` verbatim — the producer→verifier hand-off exists.

           15-hoardr-listing-document.md — DRAFT: the canonical listing
          document — one contract produced by external parsers (scraped,
          hostile) and the future giver declaration form (first-party,
          cooperative), feeding a source-agnostic question battery.
          Provenance classes (system_observed / parser_verified /
          author_declared) are a first-class axis: declared ≠ verified.
          The schema is the product's data model — the claims vocabulary
          is simultaneously the parser target, the form's field list, and
          the model's evidence paths.

           16-judge-confidence-honesty.md — PARTIALLY LANDED, now the blocker:
          calibration.ts + live-replay harness exist, but the labeled-corpus
          floor (~100 listings → accuracy/Brier/ECE) is still open — and it is
          now the gate on keepers: the Jev composite confidence measures
          ~0.30–0.42 against minKeeperConfidence 0.68 tuned on the removed
          chat battery's written confidence. Tracked in
          docs/TASTE_MATCH_ENGINE.md §8.

           17-jev-renderer.md — LANDED, diverged by human decision:
          JevJudgeModelPort is the ONLY Tier-1 renderer (the Gemini chat
          battery was ripped out, not shadow-promoted through the plan-13
          lifecycle). Hierarchical itemType, noul signal vocabulary, and
          composite measured confidence shipped as designed. Superseded:
          the `renderer` policy-field adoption path (renderer is now
          unconditional) and the TypedJudgeAnswers-v2 distribution contract
          (mapped-boolean bridge in place instead). Remaining work — image
          slice, closed-spine taste questions, producer descriptors —
          tracked in docs/TASTE_MATCH_ENGINE.md §8.

           18-taste-profile-match-engine.md — MVP SPINE LANDED (2026-12-08):
          persisted account-scoped taste_profiles (Physics + Countable Taste
          Ledger + Constitution), pile-signal flush + reasoned-pass routing,
          FulfillmentPort deterministic stub consumed by the scorer
          (feasibility gate + effort penalty), ledger-affinity shadow ranking
          (rankScore = baseScore + α·affinity), and the full Agent Harness
          reranker surface (search enrichment, browse_local_inventory,
          get/update_taste_profile, record_match_feedback) in /chat + MCP.
          Evidence: M-e3 facet ablation +3.1pt precision, M-e4 embedding-text
          ablation negative result. Remaining: M-e5 curation eval, M-e6
          north-star. Resolves TODO_TASTE_PROFILE_MATCHING.md.

           19-mobile-tabs-projects-scout.md — LANDED: mobile 4-tab
          rethink (Finds + docked Scout/Give, Projects via want_bundles,
          unified Inbox Pickups|Alerts, native Settings for Taste/Physics +
          Agent keys + Account) — the tab structure, Scout/OpenUI intake,
          photo-to-draft (`draft-listing-from-photos`), and taste-profile
          endpoints (GET/PATCH `/taste-profile`) are all live. JS-only on
          mobile (zero new native modules) held as designed.

           21-serendipity-feed.md — LANDED (2026-12-15): the Finds homepage
          workstream — `domains/feed` personal ranking over `user_listing_state`
          (`for_you-2026-12-15.v1` ranker, real not placebo), P0 universal
          ordering, desire-rendered cards, wired interaction vocabulary
          (seen/interact/undo incl. deferred silent pass + reason chips +
          claim fold), shelves layout (5 shelves live on hosted dev).
          Slice 5 metro edition still open; P2 projection / P3 model
          scoring deferred until instrumentation proves a deterministic
          plateau. Derived from `docs/SERENDIPITY_FEED.md`.

           22-listing-audit-flags.md — LANDED (2026-12-15): dev/founder
          listing_flags review queue — flag a wrong classification from the
          dev inspector, frozen flag-time snapshot, trustTier≥4 endpoints,
          resolve re-judges with `recompute:true` and diffs vs snapshot →
          labeled calibration evidence for the §8 floor. Live-verified on
          dev (flag→queue→resolve-diff); `scripts/lane/flag-queue.ts` is the
          headless-consumer handle. Owned by TASTE_MATCH_ENGINE §8.

           20-mobile-thonk-structure.md — LANDED (2026-12-09): apps/mobile-only
          structural refactor to the thonk convention — src/app routes become
          one-line pointers to components/pages/*Page.tsx, flat components/
          rehomes into pages/ui/layout/<feature> layers with PascalCase names,
          platform divergence via .ios/.android/.web extension variants only
          (Platform.OS stays at zero). Zero behavior change; lib/ stays flat.
```

Historical wave ordering (0→1→2) is preserved in `archive/`. Do not reopen archived Wave 2 master-saga/migration items unless a human explicitly starts a new wave.

---

## Current Implementation Baseline — post Wave 3 + Plan 13

`main` contains working thin-to-real slices for the whole free-MVP loop. Do not re-scaffold or replace them without an explicit human decision; extend them inside the ownership and lane rules in `AGENTS.md`.

### Plan 13 judge/catalog machinery now live in dev

- **Policy is data, not compiled constants:** production judging resolves the single `PROMOTED` row from `policy_versions`; the original v1 config is a frozen immutable anchor, and missing/ambiguous/corrupt policy state fails closed instead of silently inventing or rewriting policy.
- **Catalog extraction is live:** the promoted policy `pol_1450ae171fec699d` extracts typed item type, physical, logistics, and provenance evidence; write-back populates `canonical_category`, `subcategory`, sparse `attrs`, and versioned `catalog_projection` on listings while deterministic code remains the verdict authority.
- **Promotion machinery is real:** `scripts/lane/eval-policy.ts` supports create/evaluate/compare/promote/rollback plus shadow activation/rejection. Promotion recomputes golden evidence, enforces core-verdict and extraction gates separately, and atomically demotes/promotes; rollback is repromotion of versioned policy data.
- **Shadow evaluation is isolated:** one `EVALUATING` candidate at a time, deterministic 15% real-listing sampling, candidate-only verdict/receipt writes, zero user-visible effects, and production-first cost yielding.
- **Continuous backchecks exist:** the hourly `/v1/judge/internal/regression-backcheck` cron replays the immutable 46-fixture golden corpus, runs bounded needs-review rescue before candidate spend, and computes world-drift distributions with windowed SQL. Detections write durable ops evidence, return visible failure, and optionally POST to `OPS_ALARM_WEBHOOK_URL`; they never auto-roll back.
- **Corpus growth is human-gated:** divergence mining writes draft cases only; a human must label them before corpus ingestion so the system never labels its own homework.
- **Final merged-revision proof:** `main`/`f11ae67` dev health passes on API and web; the live regression backcheck returned `passed` for 46/46 fixtures with zero mismatches. Verification before merge: `pnpm check:types` 11/11, `pnpm test:unit` 229 passed / 1 skipped, `pnpm eval:regression` 28 passed, `pnpm check:boundaries` exit 0, and `pnpm build:dev` with artifact lane audit passing.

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
- Judge: deterministic vetoes plus Tier-1 typed battery through Vercel AI Gateway, deterministic decision authority, cost breaker, graceful degradation, and an offline golden harness with prompt-injection proof. Plan 13 later expanded the corpus to 46 fixtures and made policy lifecycle/catalog extraction operational as described above.
- Demand: geo/semantic wants, strict SQL match read model, pgvector HNSW embeddings with keyword fallback, structured worth explanations, and match lifecycle sweep.
- Transactions: claims/cancellation, lease-expiry sweep, participant-only exchange threads, typed turns, progressive pickup disclosure, report/no-show flow, and two-sided handoff completion.
- Product clients: Expo web sign-in/sign-up, feed, posting, detail, wants, matches, pickups, exchange room, notification center, and the Wave 3 chat/key surfaces; Next.js remains marketing-only.
- Automation: seven Vercel cron entries for outbox, ingest, stale, revalidation, expired-claim, stale-match, and judge regression-backcheck sweeps, authenticated by platform-injected `CRON_SECRET`. Rescue, world-drift, and shadow work ride the judge cron invocation.

---

## Remaining Honest Gaps

| Area | Gap |
|---|---|
| Production lane | Dev is live and verified; prod remains deliberately deferred until real-user readiness reopens the explicit prod-lane decision. |
| Eval/policy depth | Lifecycle/promotion/shadow/backcheck machinery is live, but Tier-2 vision/stronger-judge escalation, strictness auto-retune, and a thicker human-labeled capability corpus remain future work. Mined corpus drafts still require human labels. |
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
