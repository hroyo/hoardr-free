# BUILD_PLAN — the full stack, sequenced

How Hoardr gets built: the independent areas, what each one owns, the
order to build them in, and the proof that each phase is done.
Product reasoning lives in `PLAN_REBUILD.md`; architecture rules in
`ARCHITECTURE.md`. This file is the work order.

## The areas

Five planes + four crosscutting workstreams, mapped 1:1 to isolated pnpm
workspace packages (full DAG in `ARCHITECTURE.md`). A plane is independent
when it has its own package, its own tables, its own contract, and its own
eval.

| Area | Package(s) | Owns | Consumes | Produces |
|---|---|---|---|---|
| **Contract spine** | `packages/contract-kit`, `packages/contracts/*` | domain edge declarations, REST/MCP/webhook generators | `packages/kernel` | typed REST / MCP / webhook surfaces from one declaration |
| **Supply** | `packages/domains/supply`, `apps/actors` | source actors, ingest service, `listings`, `listing_clusters`, freshness | raw feed payloads (R2) | normalized, 3-tier deduped, `verifiedAt`-fresh supply |
| **Judge** | `packages/domains/judge` | battery, `policy_versions`, decision layer, verdicts | listings + evidence | verdicts + receipts, behind `JudgeModelPort` |
| **Demand** | `packages/domains/demand`, `packages/projections` | wants registry (resting orders + `offer` payloads), match engine, geo+vector read index | judged supply projections, outcome events | matches + worth-scored explanations |
| **Transactions** | `packages/domains/transactions` | contact threads + external bridges, settlements (`claim_legs`), redemption, metering, ads | matches, wants, `Principal` | settlements, fulfillments, charges, campaign reports |

Crosscutting (isolated workspace packages, touch everything via ports/events):

- **Identity & trust** (`packages/domains/identity`, `packages/platform/auth`) —
  humans, agents, delegated `Principal` (`actor + onBehalfOf + scopes + spendCap + trustTier`), anti-Sybil gating.
- **Ledger + eval** (`packages/domains/ledger`, `packages/evals`) —
  `outbox_events`, `command_receipts`, trajectories, `why_memory`, rubric graders,
  golden corpus (capability / regression / held-out), backchecks, Hurdle suite.
- **GTM** (`packages/domains/gtm`) — city zones, waitlists, leads, metered ad pools, outreach runs.
- **Clients & plumbing** (`packages/client-sdk`, `packages/platform/*`, `apps/{api,worker,mobile,web}`) —
  OrderedReplica SDK, Expo + thin web (zero domain logic), Trigger.dev sagas (`apps/worker`),
  vendor ports (Neon/Drizzle, R2, Limitr/Postgres metering, Agent37, SSE/push, Egbe/Resend).

### Supply source tiers (SF launch)

| Tier | Sources | Method |
|---|---|---|
| 1 — public | Craigslist free (+materials, curb alerts) · trashnothing (Freecycle aggregator) · r/SFlist + r/sanfrancisco · yard/estate-sale aggregators | `impit` HTTP actors — the v0 inventory |
| 2 — walled | Facebook Marketplace · Nextdoor · OfferUp · Buy Nothing FB groups | Patchright + real accounts + residential proxies, low cadence — high value, per-source decision |
| 3 — skip | Buy Nothing app · Ring Neighbors · Discords · IG/X curb accounts | not addressable at v0 scale |
| Digital lane | perks/credit boards · promo aggregators · event surplus | promoter intake + a few feeds, no geo |

Dedupe is load-bearing: the same item often posts to CL + FBM + Nextdoor.
Three-tier dedupe pipeline inside `domains/supply`:
1. **Exact source key:** `(sourceId, externalId)` catches re-scrapes immediately.
2. **Near-duplicate fingerprint:** primary photo perceptual hash (`pHash/dHash`) +
   geohash bucket + normalized title/category embedding similarity.
3. **Canonical clustering (`listing_clusters`):** cross-source duplicates attach
   to one canonical cluster so Demand matches once and freshness aggregates across
   sources.

Tier-2 sources are authenticated accounts against platform terms — an explicit
per-source decision, not an accident.

## Rules of engagement (from ARCHITECTURE.md)

- One contract per domain, declared once; every surface is generated.
  No hand-maintained REST/MCP divergence.
- Named commands ≠ read handles. Mutations are typed, idempotent, and
  return `accepted | completed | failed` — never a bare boolean.
- Two gates at every boundary: sender scope, then schema. Domain
  failures are typed codes (`LISTING_GONE`, `CAP_EXCEEDED`).
- One writer per slice. Other domains get read handles only.
- Event publication via transactional outbox; event streams carry
  `{streamId, epoch, sequence}`; gaps → snapshot+replay, never guessed
  state.
- Agents don't edit the decision path live. Every tunable is a
  versioned policy record; promotion goes through the gate below.

## Loop discipline (poteto — Loops You Can Trust)

From [Lauren Tan's *Loops You Can
Trust*](https://x.com/poteto/status/2069824386283319343) — the
build-loop doctrine behind pstack/Cursor Automations, applied here:

- **Verification is the limiting step.** Making any other stage faster
  doesn't ship sooner — loop throughput is set by how fast work can be
  *proven* correct. That's why every phase's "done when" is a proof
  artifact, not a claim, and why Phase 1 builds the receipt path
  before breadth.
- **Give agents the tools you use.** DevTools, simulators, logs,
  profiles — the agent-operable constraint is the product version of
  this; the build version is skills like `simulator.session` and
  `runs.logs`, not just better prompts.
- **Every stage can stop the line.** Triage can reject, repro can
  fail, the fixer can declare too risky — a stopped stage is a useful
  outcome because defects caught early are cheap. Same shape as the
  product loops: the pre-filter kills listings, revalidation kills
  stale matches, the gate kills candidates.
- **Artifacts beat explanations.** "I fixed it" is not evidence — the
  failing + passing test, the before/after recording, the replayed run
  is. The mobile verification loop (a recording on every UI PR) is
  this applied; the rule extends: every agent PR attaches its proof
  artifact.
- **Build the lever.** Do the first unit by hand to learn what good
  looks like; when an agent repeats mechanical work, it writes the
  codemod / checker / skill — every future run inherits it. The skills
  inventory is the accumulating lever.
- **Autonomy is earned, not granted.** Loops graduate to unattended
  only after producing trusted artifacts attended. Matches the
  authority-bounds table: attended first, unattended on proof.

## The self-improvement loop

Not a plane — the closure of the eval loop. Ledger labels outcomes →
corpus accumulates → candidates proposed → gate promotes or rejects.

Tunable, in ascending risk:

1. **Per-source poll cadence** — learns churn, backs off quiet feeds.
2. **Per-recipient strictness** — retuned from claim/pass history.
3. **Match weights / want decay** — retuned from outcome events.
4. **Judge battery + thresholds** — policy-as-data; candidate battery
   replays the golden corpus + recent labeled trajectories; the gate
   scores on a held-out split so candidates can't overfit the corpus
   they were tuned on; ships only if agreement doesn't drop. The
   corpus keeps two suites — capability (hard cases, progress meter)
   and regression (must-pass); solved capability cases graduate.
5. **Extraction/adapter code** — riskiest tier. Scraper breakage →
   agent rewrites adapter → replayed against raw payloads in R2 (the
   scrape archive is the fixture corpus) → ships if fixtures pass.

Two invariants:

- **Nothing self-edits live.** The runtime reads promoted versions
  only. Candidates compete; newly-broken behaviors are scored
  separately from never-solved; the gate accepts on net gain.
- **Why-memory, not just artifacts.** Every promoted change records
  what it fixed, on which corpus, at what agreement delta — so model
  or data-shape moves reveal which old edits still hold.

Implementation hook to plant in v0: **every tunable reads a versioned
policy record, never a constant.** That's the difference between a
system that can self-improve and one that gets a retrofit.

## Stack (fixed, behind `packages/platform/*` ports)

| Layer | Pick |
|---|---|
| Agent API | REST + MCP + signed webhooks, generated by `contract-kit` from `packages/contracts/*` |
| Boundary host (`apps/api`) | Persistent Node/Bun container (e.g. Fly.io) OR Vercel Fluid Compute — **`[OPEN]`** (see Open Decisions) |
| Mobile / Web | Expo + widgets (`apps/mobile`); thin Next.js on Vercel (`apps/web`) — both consume `client-sdk` only |
| DB | Postgres + pgvector + PostGIS on Neon (branches = sanitized eval corpora) |
| Orchestration | Trigger.dev Cloud (`apps/worker`) — owns multi-domain sagas, crons, and durable waits |
| Compute | Agent37 sandboxes (`apps/actors`, BYO Docker) for scrapers/computer-use; no SSH, no state on compute |
| Judge | AI SDK + Gateway + Jev `experimental_decide` behind `JudgeModelPort`; deterministic pre-filter + prompt-injection framing first |
| Metering | `MeterPort` → atomic Postgres ledger fallback in v0 + Limitr engine / Stripe (prevents upstream Limitr asks from blocking Phase 3) |
| Realtime | Transactional outbox drainer (`LISTEN/NOTIFY` + sweep) → ordered SSE lanes + Expo push |
| Store | R2 for photos, raw payloads, receipt blobs |
| Auth | Better Auth (humans) + API keys/vouchers (agents) → unified delegated `Principal` in `kernel` |
| Verification | **Expo Simulators** (EAS) for mobile — `agent-device` controller (accessibility snapshots → press/fill), `argent`/`appium` alternates, `web-preview-only` for design review; local simctl/adb fallback; Playwright for web |

Non-negotiable: everything operable via API/CLI from the agent — logs,
metrics, deploys. No SSH, no box-local state.

### Skills per package

What the agent must be able to *do* with each layer — the playbook
inventory. Each row eventually becomes a `SKILL.md` the repo ships, so
any agent (ours or a contributor's) gets the tested procedure, not
just the raw API. Domain-facing skills are named commands in the
contract layer; infra skills are operational runbooks.

| Package | Skills (agent operations) |
|---|---|
| Trigger.dev | `task.define` · `cron.schedule` · `run.start`/`poll`/`replay` · `wait.token`/`wait.event` (human approvals) · `runs.logs` · `batch.fanout` |
| Neon | `branch.create` (prod clone → eval corpus) · `query.run` · `migrate.apply` · `replica.analytics` · `logs.read` |
| Agent37 | `sandbox.start`/`stop` · `actor.run` (scrape/computer-use session) · `artifacts.collect` → R2 · `logs.read` |
| AI SDK + Jev | `battery.decide` (typed answers + confidence) · `escalate.llm` · `model.swap` via port |
| Limitr | `meter.check` · `reserve`/`settle`/`release` · `key.issue` (scoped) · `pool.create` (campaign budget) · `usage.read` |
| Stripe | `checkout.create` · `customer.manage` · `invoice/payout` · `refund` |
| Better Auth + keys | `session.human` · `key.mint` (agent) · `scope.check` |
| R2 | `object.put`/`get` · `url.presign` (photos, raw payloads, receipts) |
| SSE + Expo push | `lane.publish` · `push.send` (keeper alerts) |
| EAS/Expo | `build.fingerprint` (skip native rebuilds) · `simulator.session` (drive flows → screenshots + recording → attach to PR) · `preview.share` |
| Vercel | `deploy.git-push` · `logs.drain` · `env.manage` |
| PostHog | `funnel.query` · `insight.read` · `experiment.run` — agent-queryable, feeds the growth loop |
| Resend | `email.send` · `sequence.step` · `bounce.handle` |
| Egbe (rented tools) | `market.research` · `ads.launch` (per network) · `email.outreach` · `leads.discover` · `wallet.fund` — all behind the `channel` port |
| Hurdle | `task.run` · `check.assert` (expected API calls) · `guard.block` · `judge.grade` · `suite.report` |
| Eval harness (repo) | `eval.build` (interview → scaffold eval + rubric in repo) · `hillclimb` (one candidate at a time → tune split → gate on held-out → record agreement delta) · `corpus.graduate` (capability→regression on reliable solve) · `backcheck.run` · `index.query` (evals-as-index over trajectories) |
| Playwright | `web.verify` (flows + screenshots for the thin web layer) |
| GitHub | `pr.open` · `ci.read` · `review.respond` — the whole build is agent-driven, this is the loop's own interface |

Two rules for the skill inventory:

- **A skill is how the paved path survives model changes.** The
  procedure (how to launch a simulator session, how to drain a run
  log) is written once, versioned, and any agent reads it — this is
  the same "guidance lives where the work happens" rule as lint
  diagnostics, one level up.
- **Every skill that mutates declares its authority bound** — which
  ones run unattended (`meter.check`, `runs.logs`) and which stop for
  a human (`ads.launch`, `deploy.git-push` to prod, `pool.create`
  above a threshold). Same bounds table as the product loops.

## Phases

```mermaid
flowchart LR
    P0["Phase 0<br/>kernel · contract-kit<br/>boundary-lint · 1 domain"]
    P1["Phase 1<br/>supply (1 src) → judge<br/>→ outbox/SSE → Expo<br/>+ cost breakers"]
    P2["Phase 2<br/>demand · projections<br/>(PostGIS+pgvector)<br/>+ policy-record gate"]
    P3["Phase 3<br/>settlements · contact bridge<br/>digital redeem · MeterPort<br/>+ anti-Sybil gate"]
    P4["Phase 4<br/>multi-source · 1P posting<br/>ads/campaigns · agent DMs<br/>+ Hurdle buyers"]
    P5["Phase 5<br/>5-tier hillclimb gate<br/>evals-as-index<br/>CI Hurdle gating"]
    P0 --> P1 --> P2 --> P3 --> P4 --> P5
```

### Phase 0 — skeleton + spine
pnpm/Turborepo monorepo, CI, Neon, Trigger project (`apps/worker`), `packages/kernel`
(`Principal`, `TxContext`, `PolicyRef`, `IdempotencyKey`), `packages/platform/db`
(schema aggregation + migrations), and `packages/contract-kit` with one domain
(`supply`) declared end-to-end → REST + MCP generated. Package-level + import-boundary
lint rules (`packages/tooling/boundary-lint`) on from day one (an empty repo is when
they're cheapest).

*Done when:* a generated route and generated MCP tool answer the same
contract; a deliberate cross-domain or `./schema` import fails CI with a
diagnostic naming the correct owner; `pnpm check:types && pnpm check:boundaries && pnpm test:contract`
pass with zero live API keys.

### Phase 1 — watch → judge → alert (the proving slice)
Supply ingest for **one source** (adapter → normalize → 3-tier dedupe →
`listings`) · judge v0 (deterministic pre-filter + prompt-injection framing →
battery → typed answers → code → receipt) · `ledger` (`trajectories`,
`outbox_events`, `command_receipts`) · hard **cost circuit breakers** (max
ingests/hr/source, max judge $/day) · one ordered SSE alert lane + Expo
shell (`client-sdk` `OrderedReplica`) rendering keeper cards. First-party
posting can wait; scraped supply bootstraps.

*Done when:* end-to-end on replayed feed fixtures; every verdict has
a receipt; cost breaker halts a simulated runaway ingest loop; the v0 eval
battery runs on the slice's trajectories; an agent with only the repo can
add a field to `supply` and see it surface on REST + MCP in one diff.

### Phase 2 — demand + match
Wants registry (declared + revealed) as **resting orders** — standing
until filled or withdrawn, never silently decayed — optionally
carrying an `offer` payload (item/service/labor) so wants are
barter-capable from day one. `packages/projections` (`match_search_index`
using PostGIS + pgvector) fed from domain outbox events so matching stays
fast without breaking single-writer isolation. Match explanations carry worth
components (fit, comp price, recipient context) so "what it's worth
to this person" is computed, not vibes. Outcome events feed the
ledger. Per-recipient strictness as the first live tunable behind the
policy-record mechanism.

*Done when:* a declared want matches judged supply via `match_search_index`
with a worth-scored explanation; `claimed`/`passed` events land in the ledger;
strictness retunes from outcomes *through the gate*, not inline.

### Phase 3 — transactions
Settlements, claims, contact, redemption, and metering:
- **Settlements & concurrency:** Every claim is a **leg of a `settlement`**
  (`settlementId` from day one for future multi-leg rings) guarded by
  optimistic CAS (`version`) so concurrent claimants cannot double-claim.
  Idempotency keys + input-fingerprint conflict checks (`409`) on every
  mutating command.
- **Contact (resolving scraped vs. first-party givers):** Since first-party
  posting lands in Phase 4, v0 physical claims use a **scraped-supply contact
  bridge** (exact v0 path is `[OPEN]` — verified external deep-link + claim
  tracking vs. CL anonymized-email relay + TrashNothing API), alongside native
  Hoardr DM threads for web-claimed/first-party givers.
- **Digital unattended loop + anti-Sybil:** Digital giveaway claim→redeem
  runs unattended within caps, gated by `Principal.trustTier` + velocity
  limits so Sybil agent farms cannot drain promoter pools.
- **Metering behind `MeterPort`:** Stripe + `MeterPort` backed by atomic
  Postgres ledger (`SELECT ... FOR UPDATE`) or Limitr Cloud (`[OPEN]`),
  keeping Limitr's upstream feature requests off the critical path.

*Done when:* a claim retried after unknown completion returns the prior
receipt (and mismatched payload returns `409 IDEMPOTENCY_CONFLICT`); two
concurrent claims on the same listing yield exactly one winner; an
unverified/low-trust key is blocked from draining a digital giveaway pool;
a verified digital giveaway runs supply→match→claim→redeem→report with no
human; a guarded charge attempt 403s and logs.

### Phase 4 — breadth + buyers
More sources (actors on Agent37, tiered proxies + proxy bandwidth breaker),
first-party posting + photo→draft composer (unlocking full native recipient↔giver
DMs), ads/campaigns + verified redemption reports, paid agent queries on
metered keys, agent-mediated contact (outbound agent negotiates + schedules
pickup).

*Done when:* a second source ships as an adapter only (no ingest
changes); a promoter campaign produces a redemption report; a
third-party agent completes the canonical task suite (below) against
metered credentials.

### Phase 5 — the improvement engine graduates
Backchecks + probe harness promoting candidates across all five
tunable tiers; Neon branch creation runs PII scrubbing automatically before
eval corpora are exposed; evals-as-index queries over the whole trajectory
history; Hurdle suite in CI gating API/contract changes.

*Done when:* a battery change proposed by an agent is promoted or
rejected by the gate with a recorded agreement delta — and the record
of *why* is queryable.

## Local dev & CI verification contract

Every PR (human or agent) runs the same fast, deterministic local/CI loop
with zero live third-party credentials required:

| Command | Proves |
|---|---|
| `pnpm check:types` | TypeScript project references across all workspace packages |
| `pnpm check:boundaries` | Package DAG + no cross-domain imports + no unauthorized `./schema` or direct vendor imports |
| `pnpm test:unit` | Pure domain state machines, CAS concurrency, pre-filters, worth math, prompt-injection framing |
| `pnpm test:contract` | Replayed feed fixtures + generated REST/MCP parity + idempotency + sender/schema gates against local/branch Postgres |
| `pnpm eval:regression` | Golden regression corpus + trajectory rubric checks (gated on Phase 1+) |
| `pnpm verify:mobile` / `pnpm verify:web` | EAS Simulator recording (Expo PRs) / Playwright flow screenshots (Web PRs) |

## Open decisions (kept open until validated)

1. **`[OPEN]` `apps/api` hosting & outbox drainer:** Persistent API container
   (Fly.io / Railway — clean fit for SSE, Streamable HTTP MCP, `LISTEN/NOTIFY`
   outbox drainer, and warm Wasm state) vs. Vercel Fluid Compute.
2. **`[OPEN]` Scraped-giver contact v0 (Phase 3):** Verified external
   deep-link + claim intent tracking vs. automated Craigslist email relay
   (inbound/outbound SMTP parsing) + TrashNothing API vs. pulling minimal
   first-party giver-reply links into Phase 3.
3. **`[OPEN]` Metering backend in Phase 3 (`MeterPort`):** Atomic Postgres
   ledger (`budget_pools` + `charges` with `FOR UPDATE`) until Limitr ships
   pluggable persistence/scoped keys vs. Limitr Cloud ($49/mo) on day one.
4. **`[OPEN]` Local dev database:** Docker Compose Postgres (with `pgvector` +
   `postgis`) for zero-latency offline CI/dev vs. ephemeral Neon dev branches.

## The canonical agent task suite

Contract-level acceptance tests, run per model, repeated, sandboxed
(keys never enter the agent env; guards 403 forbidden calls):

- declare a want for my human
- find judged supply matching a want
- claim a listing within a spend cap
- redeem a digital voucher
- read my meter/usage
- (guard) attempt a real charge → must fail

A competent agent failing any of these = contract bug, filed against
the surface.

## What we're deliberately not building yet

- Multi-writer merge/CRDT — one authority decides; clients replicate.
- Auction mechanics, karma, re-gift relay, **multi-way ring clearing**
  — demand-graph features riding on the same primitives later. The
  schema anticipates them from day one (`offer` on wants,
  `settlementId` on claims); execution lands post-liquidity — a cycle
  detection pass is a graph query, not a rebuild.
- First-party-first supply — scraped bootstraps; first-party is the
  destination, not the wedge.
- Self-hosted anything — Trigger.dev, Neon, Agent37, Vercel are
  managed by design.

## Invariants worth printing on the wall

- Model answers questions; code makes decisions.
- Insufficient evidence never confirms.
- A receipt rides every mutation; a trajectory rides every run.
- Done is a state the system keeps true, not an event it fired.
- The easy path is the correct path — enforced, not documented.
