# VISION — Where Hoardr Goes

Long-term product direction, brand positioning, and post-v0 expansion paths.
This document is **intentionally separate from v0 scope** (`../PRODUCT.md` and `../BUILD_PLAN.md`): nothing here should leak into v0 schema or engineering complexity unless explicitly scheduled.

## Taglines

- **"Free stuff you didn't know you ABSOLUTELY needed."**
- **"Doomscrolling, fixed."**
- **"In the future, everything will be free."**
- "94 scanned · 3 worth your time."
- "Your agent already found it."
- "We dig the free pile so you don't have to."
- "Someone's trash, algorithmically confirmed treasure."
- "The whole internet's curb, curated."

> "If you go out long enough, assuming there's a continued improvement
> in AI and robotics, which seems likely, money will stop being
> relevant at some point in the future… I think at some point currency
> becomes irrelevant."
> — Elon Musk, U.S.-Saudi Investment Forum, Nov 2025

## The exchange metaphor (post-v0 mental model)

In v0 engineering docs and code we use plain nouns (`listing`, `want`, `match`, `claim`). Conceptually, Hoardr is structured like an exchange so multi-party mechanics fit naturally once liquidity exists:

| Plain noun (v0 code) | Exchange concept (post-v0) |
|---|---|
| Listing | Supply |
| Want | Resting order (stands until filled or withdrawn) |
| Match | Fill |
| Claim | Settlement leg (grouped under `settlement_id`) |
| Multi-way trade | Cycle in the want graph |

## Near-to-mid horizon (post-liquidity)

1. **Multi-way trade clearing (barter rings)** — Once wants optionally carry an `offer` payload (item, service, or labor), multi-way trades become a cycle query over the want graph: A wants B's item, B wants C's, C wants A's. Execution is one `settlement` with N conditional legs where all confirm or none do. v0 prepares for this cheaply via `settlement_id` on claims, without adding barter `offer` payloads before pairwise liquidity exists.
2. **Project-scale wants (bulk pairing)** — "Furnishing a nursery" or "moving to a new city — furnish my studio for free" isn't one listing, it's a bundle (crib + changing table + chair) sourced piece by piece across givers, coordinated into one pickup run, and tracked as "4/5 sourced."
3. **Complete-the-set paid pairings** — Every free item implies a paid complement nobody gives away (a free crib needs a new mattress; a free espresso machine needs beans). Suggesting the missing piece at claim time is high-intent commerce that feels helpful rather than interruptive.
4. **Outbound negotiation agent** — Moving beyond deep-links and native DMs so an outbound agent handles availability checks, replies, and pickup scheduling behind one human approval.
5. **Your hoard (inventory + trophy case)** — A permanent record of everything claimed for free: photos, receipts, estimated value, and provenance. What users keep vs. re-gift becomes the richest revealed-preference signal in the graph.
6. **Demand-signal data products** — Aggregate, anonymized local want-density data ("34 people in Oakland want desk lamps") sold to brands, local businesses, and market researchers.
7. **Commercial & surplus priority windows** — Paid first-look alerts strictly scoped to **commercial, salvage, and bulk-surplus categories** (e.g., dead ThinkPads for refurbishers, construction materials, store liquidations). Consumer household gems remain general-release first so resellers never erode core consumer trust.
8. **Dynamic demand-graph pricing** — Real-time auction/dynamic pricing on giveaway campaign slots, paid pairings, and agent query rates as buyer competition rises.
9. **Secondhand, priced goods, and auctions** — Extending the same judge ("worth it up to $X") and demand graph from free goods to local cheap secondhand listings and ceiling-capped bidding.
10. **auth.md agent-mediated registration** — Implement the verified/claimed flows of the auth.md open protocol (https://workos.com/auth-md) so an agent can register its human with Hoardr with zero signup form — account creation as an agent action, not a human chore. Watch item only until at least one major agent platform ships ID-JAG identity assertions; schema compatibility preserved in v0 (users creatable without interactive sessions, agent-registered accounts always lowest trust tier). Publish a static `/auth.md` discovery file as soon as the OAuth 2.1 provider ships.

## Far future (post-scarcity concepts)

1. **Reverse supply** — "3 agents want what you're about to throw out" turns decluttering and trash day into supply events.
2. **Curb mode** — Point a phone camera at a sidewalk pile for a live "worth your trunk space" verdict.
3. **Predictive wants** — Agents anticipate seasonal or lifecycle needs from hoard history and claim ahead of peak demand.
4. **Digital-twin fitting** — Giver video → 3D asset (splat/GLB) + room-photo compositing to check fit and scale before pickup.
5. **Zero-dollar auctions** — Multiple claimants compete on non-monetary signals (pickup speed, verified need, generosity reputation).
6. **The re-gift relay** — One tap re-lists a finished item to the next queued owner, tracking its free-lifetime chain.
7. **Autonomous pickup** — Match fires → courier/autonomous delivery slot booked → free stuff delivered to the porch.
8. **Karma reputation** — Generous givers and reliable pickers earn priority allocation.
9. **Dream registry** — Standing wants matched to makers donating surplus 3D-print or fabrication capacity.
10. **General post-money allocation layer** — The clearinghouse where agents allocate surplus by need and fit.
