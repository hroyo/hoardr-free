# Plan 11 — First-Party Conversational Agent (Wave 3)

- **Wave:** 3 (parallel with `10-agent-relationship.md`; shares its substrate)
- **Depends on:** plan 10 write-capable tool surface (or at minimum the same demand-domain operations), live AI Gateway (already verified in dev), the demand/match/judge pipeline (live)
- **References:** `PRODUCT.md` (§1 — the personal agent IS the product), `ARCHITECTURE.md` (ADR-1: `apps/api` sole write authority), `UI_GUIDELINES.md` (all in-product UI), `plans/10-agent-relationship.md` (the BYO-agent counterpart)

---

## Objective

Give users who do **not** have their own agent the same relationship agent-native users get: a conversational Hoardr agent inside the product that interviews them naturally ("what are you looking for? where abouts?"), converts what it learns into structured standing wants, and surfaces verified gems conversationally — "3 new ones since yesterday, the dresser is the real find" — with URLs into the same public listing pages.

The funnel is explicitly two-entry, one-substrate:

```text
agent people  →  paste block → THEIR agent → MCP tools ──┐
                                                          ├─→ same wants/judge/match pipeline
normals       →  sign up → HOARDR's in-app agent ────────┘      → matches inbox → human-approved claim
```

---

## Key architectural decision: one substrate, two clients

The first-party agent is a **client of the same domain operations** the MCP tools expose — not a parallel implementation. It calls the demand/supply domain services directly inside `apps/api` (the composition root), which is exactly what the MCP tool adapters wrap. Dogfooding is therefore automatic at the service layer: anything the in-app agent can do, an external agent can do, and vice versa. If a capability is needed in-app that external agents should not have, that asymmetry must be a deliberate documented decision, never an accident.

---

## Exclusive Write Ownership

- `apps/api/src/agent-chat/**` (new module: conversation orchestration, tool wiring)
- `apps/mobile/src/app/chat*.tsx` or equivalent conversation UI surface (one surface)
- `apps/mobile/src/lib/agent-chat.ts` (+ platform variants if needed)
- `packages/db` additions for conversation persistence — see schema note below
- `plans/11-first-party-agent.md` (this file)

## Do Not Touch

- `packages/contracts/**` additions only where genuinely needed; prefer chat-local types — the conversation protocol is not part of the frozen cross-domain contract surface
- `apps/web/**` marketing machine files — maintainer-edited
- The MCP surface itself (owned by plan 10) — this plan consumes the same services, never edits plan 10's modules

---

## Deliverables

### A. Conversation substrate

- [ ] Schema addition: `agent_threads` / `agent_messages` (user-owned conversation persistence in Neon). This is a post-Wave-1 schema change — allowed, but must go through the standard db-package migration path and stay minimal. No attempt to build a general memory framework — threads + extracted structured state only.
- [ ] AI SDK + AI Gateway wiring in `apps/api` (both already proven live by the judge — reuse the same gateway config, never a parallel LLM client).
- [ ] Model choice follows the existing judge precedent unless a reason emerges; cost per conversation is a verification item, not an afterthought — the scan economics doc's discipline applies here too.

### B. The agent itself

- [ ] Conversational onboarding: given a blank user, the agent naturally elicits what they're looking for, where they are, and what "worth it" means to them — then declares real structured wants through the demand service. The interview is a means, not a feature — never a personality showcase.
- [ ] Tool set = the same operations as plan 10's MCP tools (declare/list/update wants, check matches, search supply, scan stats), invoked server-side. Plus one first-party-only capability if needed: reading the user's own match inbox detail beyond what MCP exposes — document if so.
- [ ] Check-in behavior: when the user returns, the agent opens with what changed — new matches, gems worth acting on — driven by `listMatchesForUser` freshness, not by notifications infrastructure (still cut).
- [ ] Taste refinement: user reactions ("too far", "not into furniture") update wants or constraints — through the domain services, auditable, never shadow state.
- [ ] Raccoon voice per UI_GUIDELINES mascot rules, restrained. The judge's existing verdict style is the tone reference.

### C. Conversation UI

- [ ] One chat surface in the app, following UI_GUIDELINES strictly (tokens, contrast, typography). Streaming responses — conversational latency is the product feeling; the Limitr lesson (VM-backed slowness kills the loop) applies to UX discipline generally.
- [ ] Match surfacing inside chat renders the same keeper-card visual language as the matches inbox, linking to the same listing detail pages.
- [ ] Empty state for users with no wants yet IS the interview prompt — the funnel's first moment.

### D. Verification gate

- [ ] `pnpm check:types`, `pnpm check:boundaries`, `pnpm test:unit` green.
- [ ] Scripted end-to-end proof against dev lane: fresh user → agent interviews → want declared (verified in DB via API) → matches surface in a later turn with correct URLs.
- [ ] Cost measurement: tokens per onboarding conversation reported honestly in the PR.
- [ ] Failure-mode proof: gateway down / model refusal → fail closed with a useful user-facing state, never a broken chat surface.
- [ ] Substrate-parity check: every capability used in-app is either available through MCP tools or explicitly documented as first-party-only with a reason.

---

## Explicitly out of scope

- **Voice input/output** — text only.
- **Proactive outreach** — no notifications, still cut. The agent speaks when spoken to or when the user returns.
- **Multi-agent orchestration, subagents, scheduling** — this is a single conversational loop with tools.
- **Negotiation/claim initiation** — human approval boundary identical to plan 10; the in-app agent may prepare a claim but the user always confirms.
- **Cross-conversation memory framework** — structured wants ARE the memory; freeform memory extraction beyond that is future work.

## Honest sizing

Larger than plan 10: schema addition, streaming chat plumbing, a real UI surface, and the conversational tuning loop. The substrate reuse (services, gateway, judge tone, listing pages) is what keeps this tractable. The risk item is not technical — it is conversational quality, which needs real iteration against the live pipeline, not mocks.
