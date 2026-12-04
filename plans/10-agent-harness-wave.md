# Plan 10 — Agent Harness Wave (Wave 3, consolidated)

- **Wave:** 3 — the single active forward wave
- **Depends on:** merged Wave 1 reality (demand/identity/judge/match pipeline live), the pitch-path agent access MVP (2026-12-05)
- **Absorbs:** `11-first-party-agent.md` (deleted — content folded in here), and the remaining open items of Wave 2 (`08-integration-e2e.md`): durable workflow orchestration and the canonical agent-suite subset. Wave 2 is thereby closed; see the absorption ledger below.
- **References:** `PRODUCT.md` (§1 — the personal agent IS the product), `ARCHITECTURE.md` (ADR-1, ADR-2, ADR-7), `DECISIONS.md` 2026-12-05/06 entries (demo credential model, public read path, free-MVP postponement)

---

## Objective

Ship the complete agent harness — both entry paths, one substrate:

```text
agent people  →  paste block → THEIR agent → MCP tools ──┐
                                                          ├─→ ONE substrate: wants → judge → match
normals       →  sign up → HOARDR's in-app agent ────────┘      → matches inbox → human-approved claim
```

Three coherent workstreams, ordered by dependency:

1. **BYO-agent access**: per-user revocable keys + write-capable MCP tools (the original plan-10 scope)
2. **Workflow SDK introduction**: durable execution runtime, introduced *for* the conversational agent — not as a pipeline migration
3. **First-party conversational agent**: the in-app Hoardr agent for users without their own, running as a durable `WorkflowAgent` and consuming the same domain substrate as the MCP tools

The deliberate architectural invariant: **the in-app agent is a client of the same substrate external agents use.** Anything it can do, a bring-your-own agent can do — asymmetries must be deliberate and documented, never accidental.

---

## Wave 2 absorption ledger (closing `08-integration-e2e.md`)

| Wave-2 item | Disposition |
|---|---|
| Vercel Workflows master sagas | **Absorbed, reshaped** — the Workflow SDK (successor to the beta Vercel Workflows the plan assumed) is introduced in workstream 2, scoped to the agent/session layer. Migrating the ingestion/judge pipeline off cron+queue is explicitly NOT in this wave — the current runtime works, and migration risk buys nothing yet. Revisit as its own wave when pipeline throughput or orchestration pain justifies it. |
| Canonical agent suite tasks 1–3 (declare want, query supply, claim-in-cap) | **Absorbed** — tasks 1–2 become the MCP tool verification gate (claim initiation stays behind human approval, so task 3 reduces to its negative guards) |
| Canonical suite tasks 4–5 (voucher redemption, metering/attribution) | **Deferred with the billing substrate** per the 2026-12-06 free-MVP decision — they return when monetization does |
| Canonical suite tasks 6–8 (two-sided exchange, injection defense, unattended redemption) | **Deferred** — require transactional agent operations this wave deliberately excludes |
| Unified SQL migration generation | **Decided differently, recorded** — reality uses drizzle push through the lane pipeline and it has held; no unified-migration artifact is needed. This closes the item as obsolete rather than done. |
| Vercel Sandbox harness | **Dropped** — the real MCP client SDK verification against the live dev lane (already proven for the read-only tools) is the higher-fidelity harness |

---

## Workstream 1 — BYO-agent access (keys + write tools)

### Scope model

- [ ] `mcp:read` — search, scan stats, matches read, wants read. The publishable demo key keeps exactly this scope.
- [ ] `mcp:write` — declare/update/withdraw wants. Never claims, never payments.
- [ ] Claims, exchange turns, and any physical-world commitment are **architecturally absent** from the MCP surface — not merely unscoped. This is a marketing promise enforced in structure.
- [ ] Verify human sessions can self-mint `mcp:*` scopes through `canGrantScopes` or add the minimal adjustment inside the identity domain. Fail closed if ambiguous.

### Personal credentials

- [ ] Self-service mint: one active personal agent key per user via existing `/v1/identity/api-keys` machinery — no new auth concepts
- [ ] Revoke + rotate; revocation fails closed at the sender gate (verify)
- [ ] App screen: personal copy-paste instruction block carrying the user's own key, one-tap copy, key status, revoke/rotate. Key material shown once; rotation is the recovery path
- [ ] OAuth interactive consent for MCP clients stays deferred — personal keys work in every client today

### Write-capable MCP tools

- [ ] `declare_want` — query text, optional category, optional maxValueCents, optional lat/lng/radiusMeters. **No geocoding dependency** — agents know city coordinates; no geo = matches everywhere
- [ ] `list_wants`, `update_want`/`withdraw_want` — lifecycle through existing domain paths
- [ ] `check_matches` — matches with verdict, worth explanation, fair value, canonical public listing URLs, sorted by worth
- [ ] All writes through existing demand services — zero new write paths; idempotency where the domain expects it
- [ ] Agent-legible responses: short structured summaries + presentation instructions, matching the read-only tools' convention

## Workstream 2 — Workflow SDK introduction

- [ ] Integrate the Workflow SDK into `apps/api` (Hono) per the bundled hono setup docs in `node_modules/workflow/docs/`. Pin the SDK version; read those docs at implementation time — they are authoritative over memory
- [ ] **Lane isolation (inventory-table update required):** on the Vercel World, runs live inside the deploying Vercel project — dev/prod isolation therefore falls out of the existing project split. Verify this empirically and update the lane inventory workflow row from "Pending introduction" to verified, or document the exception
- [ ] Set `WORKFLOW_VM=quickjs` in the deploy environment: agent chat sessions are long-running, hook-driven workflows — exactly the case snapshotting exists for
- [ ] Steps carry all Node.js/domain access (`"use step"`); workflow functions orchestrate only. Domain services are invoked from steps, never in the sandboxed workflow body
- [ ] `@workflow/vitest` integration testing for hook/sleep behavior; unit tests for steps directly
- [ ] The cron+queue pipeline runtime is untouched — no migration, no dual-operation of the same business logic

## Workstream 3 — First-party conversational agent

### Substrate

- [ ] Schema addition: `agent_threads` / `agent_messages` — user-owned conversation persistence, minimal. Standard db-package migration path. Structured wants ARE the memory; no freeform memory framework
- [ ] AI SDK + AI Gateway wiring — reuse the judge's proven gateway config, never a parallel LLM client. Model follows judge precedent unless evidence says otherwise
- [ ] `WorkflowAgent` (from `@ai-sdk/workflow`) as the session runtime: each conversation is a durable run; user messages arrive via hooks; model output streams through `getWritable` back to the client. Sessions survive deploys and scale-to-zero — this is WHY the workflow runtime is in this wave

### Behavior

- [ ] Conversational onboarding: elicit what they're looking for, where, what "worth it" means — then declare real structured wants through the demand service. The interview is a means, never a personality showcase
- [ ] Tool set = the same operations as the MCP tools (declare/list/update wants, check matches, search, scan stats), invoked server-side as step-backed tools. If a first-party-only capability emerges, document it with a reason
- [ ] Check-in behavior: on return, open with what changed — new matches via `listMatchesForUser` freshness, not notifications (still cut)
- [ ] Taste refinement: reactions update wants/constraints through domain services — auditable, no shadow state
- [ ] Raccoon voice per UI_GUIDELINES, restrained; the judge's verdict style is the tone reference

### UI

- [ ] One chat surface in the app, UI_GUIDELINES strictly, streaming responses — conversational latency is the product feeling
- [ ] Matches in chat render the keeper-card visual language, linking to the same listing detail pages
- [ ] Empty state for wantless users IS the interview prompt — the funnel's first moment

---

## Exclusive Write Ownership

- `apps/api/src/mcp/**`, `apps/api/src/agent-chat/**`, `apps/api/src/workflows/**`
- `apps/mobile` — one key-management screen, one chat surface, their lib helpers (and platform variants)
- `packages/db` — the conversation schema addition only
- Lane inventory row + this plan + the wave-2 closure notes

## Do Not Touch

- `packages/contracts/**` — frozen; MCP/chat tool schemas are local adaptations
- `apps/web/**` marketing machine files — maintainer-edited; `/agents` capability lines only in the final docs pass
- The cron+queue pipeline runtime — no migration in this wave
- Billing/Stripe/metering — postponed per founder decision

## Verification gate

- [ ] `pnpm check:types`, `pnpm check:boundaries`, `pnpm test:unit` green
- [ ] Real `@modelcontextprotocol/client` proof on the live dev lane: mint personal key → declare want → list wants → check matches → revoke → 401. Negative: demo read-only key rejected on all write tools
- [ ] Workflow proofs: `@workflow/vitest` integration tests for the chat session (hook resume, streaming); a live dev-lane conversation surviving a redeploy mid-thread is the durable-session money shot
- [ ] In-app end-to-end: fresh user → interview → want in DB → matches surface in a later turn with correct URLs — plus headless browser proof of both new screens
- [ ] Cost measurement: tokens per onboarding conversation reported honestly in verification output
- [ ] Failure modes: gateway down → fail-closed user-facing state, never a broken chat surface
- [ ] Substrate parity: in-app capabilities either exist in MCP or are documented first-party-only with reasons
- [ ] Paste-into-fresh-agent reality check with the personal block

## Explicitly out of scope

Pipeline migration to workflows, OAuth consent flows, billing/metering/vouchers, agent-initiated claims, notifications, voice, cross-conversation freeform memory, multi-agent orchestration, the plan-09 sift theater, geocoding.

## Honest sizing

Workstream 1 is thin adapters + one screen. Workstream 2 is one integration done carefully — the lane isolation question is the main unknown and resolves empirically. Workstream 3 is the real mass: schema, streaming plumbing, a UI surface, and conversational tuning against the live pipeline — the risk is conversational quality, not code volume. Sequencing inside the wave: 1 → 2 → 3, since 3 consumes both.
