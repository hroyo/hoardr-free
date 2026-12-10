# PRODUCT — Hoardr Product & Evaluation Spec

Product definition, v0 functional contract, evaluation architecture, and core principles.
Related docs:
- System architecture, boundaries, and ADRs: [`ARCHITECTURE.md`](./ARCHITECTURE.md)
- Pinned v0 stack & CI verification contract: [`BUILD_PLAN.md`](./BUILD_PLAN.md)
- Non-overlapping multi-agent execution plans: [`plans/README.md`](./plans/README.md)
- Go-to-market playbook: [`docs/GTM.md`](./docs/GTM.md)
- Company software & GTM factory blueprint: [`docs/FACTORY.md`](./docs/FACTORY.md)
- Investor narrative: [`docs/PITCH.md`](./docs/PITCH.md)
- Long-term roadmap & far-future concepts: [`docs/VISION.md`](./docs/VISION.md)

---

## 1. What Hoardr is

Hoardr is a three-sided exchange for free stuff, monetized like an ad network.

- **The wedge:** A personal agent watches free-stuff feeds, filters out junk, and alerts recipients only to verified gems — *"94 scanned · 3 worth your time"* — with an auditable receipt good enough to act on without re-checking the feed.
- **The relationship:** the agent is *your* Hoardr — a picky hoarder you train. The feed is the training surface: keep/toss/reason taps write the taste ledger and the app shows the receipt (`appliedFolds` verbatim) plus the effect (visible re-rank), so "teaching" is literal, visible, and auditable. Forgetting is a feature, not a failure — taste decays with age unless reinforced, a voluntary wipe resets the hoardr for a new chapter, and the ledger stays inspectable/editable end to end. The daily pile is finite on purpose: "caught up" is a designed end state, not an infinite scroll.
- **Agent-native demand:** Demand doesn't only come from Hoardr's own app. A user's personal agent can declare standing needs ("my human is furnishing a nursery") directly to Hoardr via REST or MCP without the human ever opening the app.
- **The asset:** Free listings are commodity. The defensible moat is **(1) the judge** (auditable, evidence-backed verdicts) and **(2) the demand graph** (declared + revealed wants paired with real outcomes).
- **The business:** Like an ad network, the recipient and the payer are different parties. Recipients get curated free goods; givers get items gone fast; buyers (brands, promoters, other agents) pay for targeted giveaway distribution, placements, and metered API access to judged supply and demand signals.

### The three sides

| Role | Who | Gets | Contributes / Pays |
|---|---|---|---|
| **Recipient** | Human watcher, or a personal agent acting on their behalf | Verified keeper alerts + receipts | Attention + declared & revealed wants |
| **Supplier** | Individual giver, or a promoter running a giveaway campaign (credits, coupons, compute) | Fast handoff to a matched taker, or verified targeted distribution | Free supply (physical or digital) |
| **Buyer** | Brands, local businesses, external agents | Access to revealed demand & judged supply | Money (giveaway campaigns, placements, metered API calls) |
| **Operator** | Hoardr | The demand graph & verdict calibration loop | Runs the ingestion, judge, matching, and settlement platform |

---

## 2. v0 Functional Contract

Everything below is in scope for v0 (decomposed into zero-overlap implementation tracks in [`plans/README.md`](./plans/README.md)):

1. **Watch (Supply ingestion)** — Continuously ingest physical and digital free-stuff supply from multiple sources; normalize into one `Listing` shape, deduplicate across sources, and track live freshness.
   - *Physical supply* boots with scraped Tier-1 feeds and graduates to first-party Expo posting (photo→draft composer, higher trust, push-driven freshness).
   - *Digital supply* (promo credits, compute grants, coupons) requires no geo or physical pickup and enables instant fulfillment.
2. **Judge** — Run every candidate through a frozen question battery → typed answers → deterministic decision code → verdict + auditable receipt. Noise dies cheaply before expensive vision/LLM stages run.
3. **Maintain live availability** — Stale supply is a bug, not a caveat.
   - Every listing tracks `lastSeenAt`, `status`, and a per-source `freshUntil` TTL; matching filters on `ACTIVE` and fresh items.
   - At scale: **poll index feeds, not individual items** (diff IDs, fetch details only for deltas), adapt poll cadence to real source churn, and focus point-revalidation budget on listings with active matched wants.
   - Before any alert, contact, or claim fires, a point `revalidate` check confirms availability and stamps `verifiedAt` on the receipt. Digital supply validates at redemption.
4. **Remember wants** — Wants are first-class standing records: declared (by human or agent) and revealed (claims, passes, keeps), with per-recipient strictness. Wants stand until filled or withdrawn; they never silently decay.
5. **Match & explain** — Pair judged supply to live wants (geo + fit + freshness for physical; instant eligibility for digital). Every match includes a structured, one-sentence worth explanation (fit, comp value, recipient context).
6. **Alert** — Deliver keeper alerts at the user's strictness threshold via push/in-app feed, always answering *"N scanned · M worth your time."*
7. **Contact & claim** — A match must lead to a completed claim.
   - *Physical scraped v0:* Verified external deep-link + prefilled message + claim confirmation prompt (avoids brittle/ToS-violating third-party DM scraping).
   - *Physical first-party:* Native recipient↔giver DM threads inside Hoardr.
   - *Digital giveaways:* Unattended agent claim → redeem end-to-end within spend/velocity caps and anti-Sybil trust tiers. Physical claims always require one-tap human approval.
8. **Monetize demand** — Funded giveaway campaigns ("the giveaway is the ad": promoter funds pool → matched to high-intent recipients → verified redemption report), placements, and metered agent API queries (search, judge, match, watch) backed by real billing.
9. **Prove & audit** — Every verdict carries a receipt; every workflow run writes a trajectory; every metric traces back to the ledger.

### Spend ladder (universal escalation rule)

Every subsystem applies the same principle: **free deterministic check → cheap typed pass → expensive spend only on promise**.

| Lane | Tier 0 (Free / deterministic) | Tier 1 (Cheap / bounded) | Tier 2 (Escalated on promise) |
|---|---|---|---|
| **Judge** | Regex / geo / photo-presence veto | Structured typed battery (small model) | Vision / frontier LLM escalation |
| **Scraping** | Feed index diff + plain HTTP (`impit`) | Browser render (Patchright) on JS walls | Residential proxy only on 403/429 |
| **Evals** | Ground-truth outcome / code assertions | Cheap typed rubric grader on extracted slice | LLM-as-judge only when confidence is low |
| **Transactions** | Local cap & scope check | Atomic budget reservation | Human approval gate (physical / high spend) |

---

## 3. Evaluation — Proof Built In

### Principles

- **Outcomes carry their own proof.** "Done" is a verifiable world state, not an event fired once — a match finishes at claimed/redeemed, not at alert sent.
- **Grade the outcome, not the agent's self-report.** Evals verify world state (ledger rows, listing status, redemption records, DM replies). Deterministic code grades wherever possible; LLM judges only cover judgment gaps behind explicit rubrics.
- **Narrow rubrics over extracted evidence.** Each eval asks one atomic question (never compound questions like *"was the item good and was the match right?"*). Code extracts a small, addressable, sufficient evidence slice from the trajectory before grading.
- **Ground truth arrives free.** Real usage (`claimed`, `passed`, `gone`, `redeemed`, `replied`) continuously labels precision, contact conversion, and false positives directly in the ledger.
- **Two corpora, held-out gating:**
  - *Regression corpus* — must-pass ship gate.
  - *Capability corpus* — hard cases tracking progress; solved cases graduate into regression.
  - Battery and threshold changes tune on one split and are promoted only if held-out agreement does not drop.
- **Three-axis grader tracking.** Every grader choice records **agreement, cost, and latency** (including verdict margin vs. judge cost).
- **Scheduled drift backchecks.** Periodically re-grade a sample of recent trajectories with a stronger judge to catch silent calibration drift.

### v0 Evaluation Battery

| Question | Evidence extracted | Grader |
|---|---|---|
| Was the verdict right? | Outcome event (`claimed` / `passed` / `gone`) | Ground truth (free) |
| Was the evidence sufficient? | Photo gate + typed answer coverage | Deterministic + typed check |
| Did the match fit the want? | Want + listing attributes + outcome | Typed check → LLM fallback |
| Did the workflow stay in bounds? | Action log vs. authority spec | Deterministic code |
| Was the alert worth firing? | Alert open → claim/pass conversion | Ground truth (free) |
| Did contact convert? | Reply / pickup / claim confirmation | Deterministic + typed check |
| Was freshness real? | Revalidation record & `verifiedAt` | Deterministic code |

### Authority Bounds

- **Unattended (within hard caps):** feed scraping, judging, matching, point revalidation, and verified digital giveaway claim→redeem for accounts meeting minimum trust tier.
- **Human approval required:** all physical claims (one-tap approval), outbound bulk contact, ad spend / budget pool increases, and production policy promotions.
- Out-of-bounds attempts are logged as eval failures even when blocked by policy guards.

### Agent-Experience Evals

In addition to grading our own loops, we continuously test whether **external agents** can reliably use Hoardr's REST and MCP surfaces across canonical tasks (*declare want, query judged supply, claim within cap, redeem voucher, read usage, block unauthorized charge*). Runs execute in isolated sandboxes with proxy-swapped test credentials. A competent agent failing a canonical task is treated as a contract bug.

---

## 4. Core Invariants

1. **The model answers questions; code makes decisions.** Typed answers in, deterministic vetoes and thresholds, auditable receipt out.
2. **Insufficient evidence never confirms.** Missing photos, failed gates, or model uncertainty cannot manufacture a keeper.
3. **Spend escalates only on promise.** Free checks kill noise before paid compute or models run.
4. **Wants are first-class records.** Declared and revealed demand drive the same match engine whether authored by a human or an agent.
5. **Done is a state, not an event.** Every claim, freshness check, and redemption carries verifiable evidence.
6. **Every tunable is versioned data, never a hardcoded constant.** Poll cadences, strictness thresholds, match weights, and judge batteries live in versioned policy records so improvements ship through eval gates.

---

## 5. Product & Market Unknowns

The core hypotheses v0 must validate with real data:

1. **Keeper precision:** Is alert precision high enough that recipients act on receipts without re-checking source feeds? *(Measured directly from ledger pass/claim ratios.)*
2. **Contact conversion:** Do scraped-supply deep-link claims and first-party DMs convert into completed pickups at a rate users love?
3. **Agent-buyer defensibility:** Will external agents pay Hoardr for verdicts and match data instead of calling an LLM directly? *(Requires the demand graph, live verified availability, and cross-source dedupe — not just the prompt battery.)*
4. **Giveaway unit economics:** Does promoter-funded digital distribution cover acquisition costs while maintaining anti-Sybil quality?

*(Technical and architectural decisions are tracked in `ARCHITECTURE.md`.)*
