# Plan 10 — Agent Harness Wave (Wave 3) — FULL HANDOFF DOCUMENT

> **STATUS: COMPLETED — verified in the dev lane on 2026-12-05; implementation pushed to `main` at `b35da72`.**
>
> Completion evidence: live MCP loop with the real client SDK; durable in-app conversation surviving an API redeploy; fresh-user interview → database want → later canonical match URLs; headless browser proofs for `/agent-keys` and `/chat`; fresh-Devin-agent MCP reality check; substrate parity locked by test; root gates green (types 11/11, boundaries 0 errors, unit 148 passed / 1 skipped). Approximate onboarding cost measured at 8,045 tokens / 1,246 costMicros using the repo's static observational cost table.
>
> This file is now the completed handoff and verification record, not an active work order. The remaining forward plan is `09-scan-sift-scene.md`. Hadrien's manual product checklist lives in [`docs/WAVE3_HUMAN_TEST.md`](../docs/WAVE3_HUMAN_TEST.md).

**This document is self-contained. It is designed to be handed to an orchestrating agent with zero prior context, which may spawn subagents for parallel workstreams. Everything needed is either in this file or at the exact paths referenced inside the repo.**

- **Wave:** 3 — completed. Wave 2 is CLOSED (see absorption ledger, §3).
- **Depends on:** merged Wave 1 reality — demand/identity/judge/match pipeline is LIVE in dev. Nothing in this wave builds pipeline capability; it exposes and orchestrates what exists.
- **Canonical reading order before writing any code:** `AGENTS.md` (lane rules + engineering principles — non-negotiable), then this file, then the specific files referenced per workstream.

---

## 1. Objective

Ship the complete agent harness — two entry paths, one substrate:

```text
agent people  →  paste instruction block → THEIR agent → MCP tools ──┐
                                                                      ├─→ ONE substrate: wants → judge → match
normals       →  sign up → HOARDR's in-app chat agent ────────────────┘   → matches inbox → human-approved claim
```

Three workstreams:

1. **WS1 — BYO-agent access:** per-user revocable keys + write-capable MCP tools
2. **WS2 — Workflow SDK introduction:** durable execution runtime, introduced FOR the conversational agent
3. **WS3 — First-party conversational agent:** in-app Hoardr chat agent as a durable `WorkflowAgent`, client of the same substrate

**The architectural invariant (enforce in review): the in-app agent is a client of the same substrate external agents use.** Any capability asymmetry must be deliberate and documented, never accidental.

---

## 2. Orchestration — how to run this wave with subagents

### Dependency graph

```text
WS1a: MCP write tools (apps/api)          ──┐
WS1b: personal key screen (apps/mobile)   ──┤  all parallel — disjoint paths,
WS2:  Workflow SDK integration (apps/api) ──┘  EXCEPT dependency installation
                                                (see merge order below)
WS3a: conversation schema + chat UI shell ──── parallel with everything
WS3b: agent orchestration (WorkflowAgent) ──── BLOCKED until WS2 merges
```

**WS1b is NOT blocked on WS1a**: the key-management screen consumes the already-live REST endpoints (`POST/DELETE /v1/identity/api-keys`), which exist independent of MCP tool work.
**WS3a is NOT blocked on WS2**: the schema migration and the chat UI shell have no workflow dependency; only the agent runtime wiring (WS3b) does.

### Merge order (mandatory — dependency conflicts)

Multiple workstreams need `package.json`/`pnpm-lock.yaml` changes in `apps/api` and root lockfile impact. To avoid lockfile conflicts:

1. **Merge WS2 FIRST** (it carries the heaviest new dependencies: `workflow`, `@ai-sdk/workflow`, `@workflow/vitest`)
2. Then WS1a, WS1b, WS3a in any order (small or no dependency changes)
3. WS3b last — it integrates everything

Rule for subagents: **if your workstream needs a new dependency, note it in your output but let the orchestrator perform installation serially at merge time**, OR coordinate so only WS2's branch touches lockfiles. Never have two parallel branches both editing `pnpm-lock.yaml`.

### Subagent spawn briefs

Each subagent brief below is self-contained — paste it verbatim plus the shared context (§6) into the subagent's prompt. Subagents must NOT read this whole plan; they get their brief + §6.

| Subagent | Brief | Write ownership | Parallel-safe? |
|---|---|---|---|
| A | §4.1 (MCP write tools) | `apps/api/src/mcp/**` | yes, except no lockfile edits |
| B | §4.2 (personal key screen) | `apps/mobile/src/app/agent-keys*.tsx` + `apps/mobile/src/lib/agent-keys*` | yes |
| C | §5 (Workflow SDK integration) | `apps/api/src/workflows/**` + `apps/api` workflow wiring + lockfiles | yes for code; ORCHESTRATOR does dependency install serially |
| D | §7.1–7.2 (schema + chat UI shell) | `packages/db` conversation tables + one `apps/mobile` chat surface | yes |
| E | §7.3 (agent orchestration) | `apps/api/src/agent-chat/**` | NO — starts only after C merges |

---

## 3. Wave 2 absorption ledger (CLOSED — do not reopen)

| Wave-2 item | Disposition |
|---|---|
| Vercel Workflows master sagas | Absorbed, reshaped → WS2. The Workflow SDK is introduced for the agent/session layer only. **The cron+queue ingestion pipeline is NOT migrated in this wave** — it works; migration risk buys nothing yet. |
| Canonical agent suite tasks 1–3 | Absorbed → WS1a verification gate. Claim initiation stays behind human approval. |
| Tasks 4–5 (vouchers, metering) | Deferred with billing — free-MVP founder decision 2026-12-06. |
| Tasks 6–8 (two-sided exchange, injection defense) | Deferred — require transactional agent ops this wave excludes. |
| Unified SQL migration artifact | Obsolete — drizzle push through lane pipeline held. Closed, not done. |
| Vercel Sandbox harness | Dropped — live-lane real-MCP-client verification is higher fidelity. |

---

## 4. WS1 — BYO-agent access

### 4.1 Subagent A brief: write-capable MCP tools

**Write ownership:** `apps/api/src/mcp/**` only. No lockfile edits (no new deps needed).

**Context you need:**
- Read `apps/api/src/mcp/registry.ts` FIRST — it is the working pattern: two live read-only tools (`search_free_stuff`, `get_scan_stats`) with per-tool `requiredScopes` enforcement, agent-legible responses, zod input schemas. Mimic exactly.
- Domain services (read-only for you): `packages/core/src/domains/demand/service.ts` — `declareWant(userId, input)`, `listWantsForUser(userId)`, `listMatchesForUser(userId, limit)`, `updateWantStatus(userId, wantId, status)`. These are the ONLY write paths — never write to the db directly.
- `apps/api/src/realtime/agent-reads.ts` — how reads are projected for agents.
- Scope model to implement: `mcp:read` (existing — read tools + matches/wants read) and `mcp:write` (want lifecycle only). Per-tool `requiredScopes` array, same pattern as existing.
- MCP SDK gotchas already discovered (do not rediscover): use `registerTool` with RAW shape objects (not zod-object-wrapped) for input schemas; content items need literal type narrowing (`type: "text" as const` or satisfy the content union) or typecheck fails; `registerAppTool` is for UI-backed tools — NOT applicable here.
- Public listing URL format: `{webAppUrl}/listing/{id}` — already public-no-auth (decision 2026-12-05). How the existing tools compose URLs: copy that.

**Deliverables:**
- `declare_want` — input: query (required string), optional category, optional maxValueCents, optional latitude/longitude/radiusMeters. NO geocoding — agents know city coordinates. No geo = matches everywhere. Idempotency: follow the domain service's existing expectations.
- `list_wants` — active wants with status.
- `update_want` / `withdraw_want` — lifecycle via `updateWantStatus`.
- `check_matches` — matches with verdict, worth explanation, fair value, canonical public listing URLs, sorted by worth, optional cap.
- Every response: short structured summary + explicit presentation instructions for the agent ("present top items with their hoardr URLs"), same convention as existing tools.
- Claims/exchange/payment capabilities must NOT exist in the MCP surface — architectural absence, verified in review.

**Verification:** unit tests for tool logic where isolatable; the LIVE end-to-end proof is orchestrator-level (§8). Your deliverable must pass `pnpm check:types` and `pnpm test:unit` from repo root.

### 4.2 Subagent B brief: personal agent-key screen

**Write ownership:** one screen in `apps/mobile` (suggest `app/agent-keys.tsx` or wherever the app's navigation structure puts settings-like surfaces — READ the existing app structure first and follow it) plus `apps/mobile/src/lib/agent-keys*` helpers.

**Context you need:**
- The REST endpoints already exist and are live: `POST /v1/identity/api-keys` (input: idempotencyKey, userId OR agentId, scopes array, optional expiresAt), revoke endpoint in `apps/api/src/routes/identity.ts` — read it for exact shapes.
- Scope model: users mint keys with `["mcp:read", "mcp:write"]`. CRITICAL: verify whether `canGrantScopes` in the identity domain allows human sessions to self-mint these scopes — if the grant path fails closed, that is a BLOCKER to report to the orchestrator (the fix is a small identity-domain adjustment owned by the orchestrator, NOT you).
- Auth: the app uses bearer tokens via `apps/mobile/src/lib/api.ts` helpers — follow existing authenticated-fetch patterns exactly.
- Platform variants rule: `Platform.OS` branching is a lint failure — use `.web.tsx`/`.native.tsx` file variants where behavior diverges (clipboard/copy especially).
- UI_GUIDELINES.md is canonical for all in-product UI. Read it.
- The screen's core content: the personal copy-paste instruction block. Model it on the demo block live at `https://dev.hoardr.free/agents` (view page source or read `apps/web/src/app/(marketing)/agents/agent-connect-panel.tsx` READ-ONLY — the maintainer actively edits marketing files) but parameterized with the user's own key. Server: `https://api.dev.hoardr.free/mcp` must come from lane config (`EXPO_PUBLIC_API_BASE_URL`), never hardcoded.

**Deliverables:**
- Screen: mint (one active key per user), display-once key material inside the copy block, one-tap copy of the full instruction block, key status, revoke/rotate action.
- Key material never persisted retrievably — rotation is recovery. Copy exactly how identity keys already behave.
- UX copy in the product's voice per UI_GUIDELINES.

**Verification:** typecheck green; the headless-browser proof is orchestrator-level (§8).

---

## 5. WS2 — Subagent C brief: Workflow SDK integration

**Write ownership:** `apps/api/src/workflows/**`, workflow wiring in the API entry (`apps/api/src/app.ts` — CAREFUL: shared file, minimal diff), dependency additions coordinated with orchestrator.

**CRITICAL — read the bundled docs, not your memory:** `node_modules/workflow/docs/` is authoritative once the package is installed. Glob `node_modules/workflow/docs/**/*.mdx`, read `getting-started/hono.mdx` (the API is Hono), `foundations/workflows-and-steps.mdx`, and the `ai/` docs. Your training knowledge of this SDK IS outdated.

**Context you need:**
- The API is Hono on Vercel functions (dev lane project `hoardr-dev`). Read `apps/api/src/app.ts` and `apps/api/vercel.json` (if present) for the deploy shape.
- Install (orchestrator does this serially): `workflow`, `@ai-sdk/workflow`, `@workflow/vitest` — pin versions, verify published >7 days ago.
- Key architectural rules you must follow:
  - `"use step"` functions carry ALL Node.js/domain access — domain services are invoked ONLY from steps, never in the sandboxed workflow body.
  - Workflow functions (`"use workflow"`) orchestrate: sleep, hooks, streaming setup.
  - `WORKFLOW_VM=quickjs` must be set in the deploy environment (long-running hook-driven sessions — snapshotting keeps replay flat). On Vercel this is the project's env vars; document exactly what needs setting where — orchestrator applies it to the lane env.
  - Testing: `@workflow/vitest` plugin in a SEPARATE vitest config from unit tests; `waitForHook`/`resumeHook`/`start`/`run.returnValue` patterns are in the bundled docs.
- **Lane isolation question — ANSWER IT EMPIRICALLY:** on the Vercel World, runs live inside the deploying Vercel project, so dev/prod isolation should fall out of the existing project split. Verify this claim against the docs (and document precisely what proves it), then update the lane-inventory workflow row in AGENTS.md from "Pending introduction" — orchestrator reviews this edit since AGENTS.md is a shared file.

**Deliverables:**
- Workflow runtime wired into the Hono app per the hono getting-started docs.
- ONE hello-world-grade durable workflow proving the loop: hook-driven pause/resume + streaming + a step that touches the domain layer read-only (e.g. scan stats). This is WS3's scaffolding — keep it minimal but real.
- Integration test proving hook resume behavior.
- A short `docs/` addition or inline documentation: how workflows are structured in this repo, where the docs live, the step-vs-workflow rule.

**Verification:** typecheck + workflow integration tests green. Deployment wiring proof is orchestrator-level.

---

## 6. Shared context for ALL subagents (include verbatim in every brief)

```text
REPO: /Users/IMOTHEP-BUREAU/Documents/Hoardr — pnpm + turbo monorepo.

NON-NEGOTIABLE RULES (full version in AGENTS.md — read it):
- Lane discipline: NEVER raw `vercel deploy`, `eas build`, `drizzle-kit push`, or bare
  package build/dev/start scripts. Lane work goes through scripts/lane wrappers.
  Default lane = dev. You are NOT deploying — the orchestrator deploys. Your job is
  code + local verification.
- packages/contracts/** is FROZEN — read-only. Tool schemas are local adaptations.
- apps/web/src/components/machine/** and marketing-v2.css are actively edited by the
  human maintainer — never write there.
- Fail closed at trust boundaries. Never default-to-allow.
- apps/api is the single write authority — all mutations through domain services.
- Platform variants (.web.tsx/.native.tsx), never Platform.OS branching in apps/mobile.
- Expo deps via npx @expo/agent-cli install, never raw pnpm add in apps/mobile.

VERIFICATION (run from repo root before reporting done):
- pnpm check:types     — must be green
- pnpm check:boundaries — must be green
- pnpm test:unit        — must be green
Neon scale-to-zero: first DB-touching test may be slow — that's normal, not a failure.

EXISTING MACHINERY YOU'RE BUILDING ON:
- apps/api/src/mcp/registry.ts — live MCP tools + requiredScopes pattern
- packages/core/src/domains/demand/service.ts — want/match operations
- packages/core/src/domains/identity/service.ts — mintApiKey, canGrantScopes
- apps/api/src/routes/identity.ts — REST shapes for key mint/revoke
- apps/mobile/src/lib/api.ts — authenticated fetch patterns
- The judge's AI Gateway config in the judge domain — the ONLY LLM client pattern;
  never create a parallel one

REPORT FORMAT: what you built, verification output (real command output, not claims),
blockers, and anything you deliberately did NOT do.
```

---

## 7. WS3 — First-party conversational agent

### 7.1 Subagent D brief part 1: conversation schema

**Write ownership:** `packages/db` conversation tables only.

- Add `agent_threads` / `agent_messages` — user-owned, minimal: thread id, user id, timestamps; message id, thread ref, role, content, timestamp. Standard db-package migration path (read how existing tables are defined and how migrations flow — drizzle). This IS a post-Wave-1 schema change: allowed, but minimal and through the standard path.
- Structured wants ARE the memory. Do NOT build a memory extraction framework.

### 7.2 Subagent D brief part 2: chat UI shell

**Write ownership:** one chat surface in `apps/mobile` + lib helpers.

- Streaming-capable chat UI per UI_GUIDELINES (tokens, contrast, typography — read it). Empty state for wantless users IS the interview prompt.
- Matches render in the keeper-card visual language, linking to existing listing detail pages (`app/listing/[id].tsx` exists — read it).
- The shell is built against a documented-but-maybe-not-yet-live streaming endpoint contract — the orchestrator defines the exact contract when WS3b lands; use a clean seam (platform variants / typed client) so wiring is a swap.
- Streaming responses are the product feeling: conversational latency discipline (the Limitr lesson — slow interaction kills the loop).

### 7.3 Subagent E brief: agent orchestration (STARTS ONLY AFTER WS2 MERGES)

**Write ownership:** `apps/api/src/agent-chat/**`.

- `WorkflowAgent` from `@ai-sdk/workflow` — read `node_modules/ai/docs/` and the workflow ai/ docs at implementation time. Each conversation = one durable run; user messages arrive via hooks (`createHook` + `resumeHook` from the route layer); model output streams via `getWritable` back to the client.
- AI SDK + AI Gateway: reuse the judge's gateway config. Plain `"provider/model"` strings route through the gateway — do not construct direct provider instances. Model follows judge precedent unless evidence says otherwise.
- Tool set = step-backed tools wrapping the SAME demand/supply domain operations the MCP tools expose (declare/list/update wants, check matches, search, scan stats). Tool execute functions that touch Node/domain use `"use step"`.
- Behavior spec:
  - Onboarding interview: elicit what they're looking for, where, what "worth it" means → declare REAL structured wants. The interview is a means, never a personality showcase.
  - Check-in: on return, open with what changed — `listMatchesForUser` freshness, not notifications (cut).
  - Taste refinement: reactions update wants through domain services — auditable, no shadow state.
  - Raccoon voice per UI_GUIDELINES, restrained; the judge's verdict style is the tone reference.
- Human approval boundary identical to WS1: the agent may prepare a claim, the user always confirms.

---

## 8. Orchestrator-level verification gate (the wave is done when ALL pass)

- [x] `pnpm check:types`, `pnpm check:boundaries`, `pnpm test:unit` green on merged main
- [x] **Live dev-lane MCP proof** with real `@modelcontextprotocol/client`: mint personal key → declare want → list wants → check matches → revoke → confirm 401. Negative: demo read-only key rejected on every write tool
- [x] **Durable-session money shot:** an in-app conversation that survives a redeploy mid-thread
- [x] **In-app end-to-end:** fresh user → interview → want verifiable in DB → matches surface in a later turn with correct URLs
- [x] **Headless browser proof** of both new screens (key screen: sign in → block renders → revoke → dead; chat: interview starts)
- [x] **Cost measurement:** tokens per onboarding conversation, reported honestly
- [x] **Failure modes:** gateway down → fail-closed user-facing state, never broken chat
- [x] **Substrate parity audit:** in-app capabilities either exist in MCP or are documented first-party-only with reasons
- [x] **Paste-into-fresh-agent reality check** with the personal block in a real client
- [x] Lane inventory workflow row updated; DECISIONS.md entries for scope model, workflow introduction, and any parity asymmetries

## Explicitly out of scope (do not expand)

Pipeline migration to workflows, OAuth consent flows for MCP clients, billing/Stripe/metering/vouchers (founder decision 2026-12-06), agent-initiated claims, notifications, voice, freeform memory frameworks, multi-agent orchestration, plan-09 sift theater, geocoding.

## Sequencing summary for the orchestrator

```text
spawn A + B + C + D in parallel (C's dependency install serialized by you)
merge order: C → A/B/D (any order) → then spawn E
E merges last → orchestrator verification gate → deploy through lane pipeline → live proofs
```
