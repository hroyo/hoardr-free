# Plan 10 — Agent Relationship Wave (Wave 3)

- **Wave:** 3 (post Wave-2 integration; sequencing-independent — no frozen-surface changes required)
- **Depends on:** Wave 1 merged reality (demand domain, identity/API keys, MCP transport), the pitch-path agent access MVP (2026-12-05)
- **References:** `PRODUCT.md` (§1 — the personal agent IS the product), `ARCHITECTURE.md` (ADR-1 API single write authority, ADR-7), `plans/08-integration-e2e.md` (canonical agent tasks 1–3 — this wave implements their production-shaped subset), `DECISIONS.md` 2026-12-05 entries (demo credential model, public read path)

---

## Objective

Convert the pitch-path read-only demo into the standing agent relationship: a user's own agent (ChatGPT, Claude, Devin, any MCP host) acts **as that user** — declaring and managing standing wants, checking judged matches — through per-user revocable credentials and write-capable MCP tools. The conversational loop this enables: chat with agent → agent declares/updates wants → Hoardr pipeline scans 24/7 → agent checks back → "3 new verified gems since Tuesday" with URLs.

The memory of what the user wants lives in the user's agent (ChatGPT/Claude already know it from conversation). Hoardr does not interrogate users; it exposes the tools agents act on. Claims and anything physical remain behind explicit human approval — already a marketing promise on `/agents` and a hard requirement, not a feature.

---

## Exclusive Write Ownership

- `apps/api/src/mcp/**`
- `apps/mobile/src/app/agent*.tsx`, `apps/mobile/src/app/(settings)/**` (whichever the agent-key surface lands as — one screen only)
- `apps/mobile/src/lib/agent-keys.ts` (+ platform variants if needed)
- `plans/10-agent-relationship.md` (this file)

## Read-Only Dependencies

- `packages/core/src/domains/demand/service.ts` — `declareWant`, `listWantsForUser`, `listMatchesForUser`, `updateWantStatus` all exist and are the sole write path
- `packages/core/src/domains/identity/service.ts` — `mintApiKey` supports user-owned keys with arbitrary scopes
- `apps/api/src/routes/identity.ts` — `/v1/identity/api-keys` mint + revoke routes
- `apps/api/src/realtime/agent-reads.ts` — scan stats / verdict batch reads
- `packages/contracts/**` — frozen; existing want/match shapes are sufficient

## Do Not Touch

- `packages/contracts/**` — frozen; MCP tool input schemas are MCP-local adaptations, never contract edits
- `apps/web/**` marketing machine files — actively edited by the maintainer; the `/agents` page copy may be updated ONLY in the final docs pass and only where it describes capability status
- Payment/metering/billing surfaces — enforcement hooks only (see scope design)
- Native (iOS/Android) auth transport — the personal-key flow is web-first; native uses the same screen via the already-working web build

---

## Deliverables

### A. Scope model (the design decision everything hangs on)

- [ ] `mcp:read` — search, scan stats, matches read, wants read. The existing publishable demo key keeps exactly this scope.
- [ ] `mcp:write` — declare/update/withdraw wants. Never claims, never payments, never user-data writes outside the demand domain.
- [ ] Claims, exchange turns, and any physical-world commitment are **architecturally absent** from the MCP surface — not merely unscoped. Documented as a boundary in code comments and docs.
- [ ] `canGrantScopes` already restricts users to minting keys with scopes they themselves hold — verify human sessions can self-mint `mcp:*` scopes or add the minimal scope-granting adjustment inside the identity domain. Fail closed if the grant path is ambiguous.

### B. Personal agent credentials (per-user key surface)

- [ ] Self-service mint: signed-in user creates at most one active personal agent key (`mcp:read` + `mcp:write`) via existing `/v1/identity/api-keys` machinery — no new auth concepts.
- [ ] Revoke + rotate: revoking renders the pasted block dead immediately (verify fail-closed behavior at the sender gate).
- [ ] App screen: "your agent" surface in the product app showing the personal copy-paste instruction block (same shape as the `/agents` demo block but carrying the user's own key), one-tap copy, key status, revoke/rotate action.
- [ ] Key material is shown once at mint time in the block; the app never stores it retrievably — rotation is the recovery path. (Matches how API keys already work in the identity domain.)

### C. Write-capable MCP tools

- [ ] `declare_want` — input: query text, optional category, optional maxValueCents, optional geo. **Geo design decision:** accept optional `latitude`/`longitude`/`radiusMeters` directly — agents reliably know approximate coordinates of cities their users mention, and a geocoding dependency is deliberately rejected for this wave. No geo = matches everywhere.
- [ ] `list_wants` — active wants with status, so agents don't duplicate declarations.
- [ ] `update_want` / `withdraw_want` — lifecycle management through existing `updateWantStatus` path.
- [ ] `check_matches` — the user's current matches with verdict, worth explanation, fair value, and canonical public listing URLs (`/listing/:id` — public read path already live). Optional result cap. Sorted by worth.
- [ ] Tool responses are agent-legible: short structured summaries + instructions ("present the best items with their hoardr URLs"), same convention as the read-only tools.
- [ ] Every write tool validates through the existing domain services — zero new write paths. Idempotency where the domain expects it.

### D. Verification gate

- [ ] `pnpm check:types`, `pnpm check:boundaries`, `pnpm test:unit` green.
- [ ] Real `@modelcontextprotocol/client` SDK script proves the full loop against the live dev lane: mint personal key → declare want → list wants → check matches → revoke key → confirm 401.
- [ ] Negative proofs: demo read-only key is 403/401 on every write tool; revoked key fails closed; write tools absent from read-only principal's effective surface.
- [ ] Headless browser proof of the app key surface: sign in → open agent screen → block renders with key → revoke → block dead.
- [ ] Copy-paste reality check: paste the personal block into a fresh agent session and have it declare a want unprompted except by the block's own instructions.

### E. Docs pass (final step, small)

- [ ] DECISIONS.md: scope model, personal-key-over-OAuth rationale, geocoding rejection, claims boundary.
- [ ] `/agents` page: update capability status lines only (write tools live; personal keys in-app).
- [ ] `docs/PROVISIONING.md` snapshot: agent relationship state.

---

## Explicitly out of scope

- **OAuth interactive consent for MCP clients** — the elegant per-user future, but client support is uneven and untested. Personal keys work in every client today. Revisit when Claude/ChatGPT connector OAuth is proven.
- **Metering, billing, vouchers** — enforcement of existing spend-cap fields where they already exist in the ledger, nothing new. (Limitr-style payment-is-auth evaluated and rejected: VM overhead kills conversational latency, and it's unnecessary for the relationship layer.)
- **Agent-initiated claims or pickup coordination** — human approval boundary is permanent.
- **Notifications** — already cut from MVP by founder decision; agents poll `check_matches` instead, which is arguably the better agent-native model anyway.
- **The plan-09 sift theater** — unrelated visual track.
- **Geocoding / place-name resolution** — agents supply coordinates.

## Honest sizing

The domain operations all exist; this wave is thin adapters (MCP tools), one small self-service surface, and verification. No schema changes, no contract changes, no new infrastructure. The care items are scope discipline, fail-closed behavior on revocation, and keeping the claims boundary architectural rather than conventional.
