# Archived Plans — Wave 0 / Wave 1 / Wave 2

Archived 2026-12-06. These plans are merged reality or formally closed. They remain for
historical spec value — git history plus these files. Active forward plans live one level up.

## Disposition table — what was incomplete at archive time and where it went

| Plan | State at archive | Leftovers and their disposition |
|---|---|---|
| 00-foundation-spine | Complete | — |
| 01-identity-ledger-realtime | Core complete | Auth, keys, principals, ledger, outbox all live. Session hardening (rotation, secure-store) → deferred-items list, future hardening pass. |
| 02-supply-actors | Core complete | Only Craigslist SF free is live. Freecycle/curb-alerts/other sources → supply expansion is a future wave item, not a leftover bug. |
| 03-judge-evals | Core complete | Tier-2 escalation, policy-promotion CLI, drift backcheck → judge governance tooling, future wave. The judge is live and effective; its governance is manual. |
| 04-demand-matching | Complete for MVP | Wants, semantic+geo matching, inbox all live. |
| 05-transactions-billing | Transactions complete; billing formally postponed | Exchange/claims live. Stripe/metering/campaigns/vouchers postponed per founder free-MVP decision (DECISIONS.md 2026-12-06) — returns as its own wave when monetization does. |
| 06-mobile-expo | Web client complete; native pending | Expo web is the live product client. Native pass (Apple sign-in, secure-store, reverse-domain callbacks, EAS device testing) → future native wave, gated on the beta shape decision. |
| 07-web-gtm | Complete | Marketing surfaces live including /agents; marketing iteration is continuous maintainer work, not plan scope. |
| 08-integration-e2e | CLOSED — never ran as written | Full absorption ledger at the top of `10-agent-harness-wave.md`: workflow orchestration absorbed reshaped, suite tasks 1–3 became MCP verification, 4–5 deferred with billing, unified-migration artifact obsolete, Sandbox harness dropped. |

## Disposition table — post-wave-3 plans archived 2026-12-15

| Plan | State at archive | Leftovers and their disposition |
|---|---|---|
| 13-judge-catalog-machinery | Complete, merged, dev-deployed | Judge governance/tooling continues in `docs/TASTE_MATCH_ENGINE.md` §8 live queue. |
| 14-deterministic-write-pass | Landed | `buildListingState`/`listingStateForPrompt` live in `domains/judge/listing-state.ts`. |
| 17-jev-renderer | Landed, diverged by human decision | Sole Tier-1 renderer shipped; superseded the `renderer` policy-field path + TypedJudgeAnswers v2. Remaining items live in §8. |
| 19-mobile-tabs-projects-scout | Landed | 4-tab structure, Scout/OpenUI intake, photo-to-draft, taste-profile endpoints all live. |
| 20-mobile-thonk-structure | Landed | Route-pointer + `components/pages/` convention is the live mobile structure — still the reference for how the tree is organized. |

## Reading these files

They describe the system as PLANNED, not as built. For as-built truth: `DECISIONS.md`,
`docs/PROVISIONING.md`, `AGENTS.md` lane inventory, and the code itself. Where these plans
and reality disagree, reality already won — that's why they're here.
