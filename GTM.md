# GTM — the go-to-market stack

Modeled on Egbe's shape — the agent runs research → build → launch →
grow, skills and tools behind one key, humans approve spend and
anything public. But run on Hoardr's own substrate: **GTM is just more
loops.** Trigger.dev orchestrates, the ledger receipts every action,
Limitr meters the spend, authority bounds decide what needs a human.

## Rent the commodity, build the moat

- **Rent:** ad accounts (Google/Meta/Reddit/LinkedIn), email outreach +
  deliverability, lead discovery, research playbooks. **Egbe (or
  equivalent) is the v0 tools layer** — working accounts and tested
  skills exist today; building ad-account access + sender reputation
  ourselves is weeks of toil that buys nothing differentiated. 15% on
  paid usage is fine at this scale. Rule: every rented channel sits
  behind a `channel` port in the contract layer — swapping Egbe for
  direct API access later is a config change, not a rebuild (their
  accounts, their reputation — assume neither ports).
- **Build:** everything that *is* the product. Demand-graph-generated
  surfaces, demand-backed giver outreach through the contact plane,
  ledger-native attribution, metered spend via Limitr, the
  agent-facing "connect your agent" surface for buyers. Egbe is a
  *customer* of that pattern, not a substitute for it.

## The loop

research → surfaces → channels → measure → repeat

Same four Egbe steps, aimed at one thing: **liquidity**. An exchange
doesn't have "users," it has local density — resting wants per km².
Every GTM metric rolls up to fill latency per city.

## Stack

| Function | Pick | Notes |
|---|---|---|
| Research | agent-run deep research + ad libraries | Meta Ad Library API, Reddit, source-landscape mapping (where free stuff actually moves per city); competitor spend intel |
| Surfaces | Next.js programmatic SEO | **city × category pages generated from the demand graph itself** — "14 people in Austin want a crib" is the landing page, the social proof, and the SEO. Giver reply pages + receipt links already exist. |
| Agent-facing GTM | "connect your agent" flow | Egbe-style: docs + MCP server + one-prompt install for buyers' agents. The API *is* the GTM surface for the buyer side — self-serve keys, no sales call. |
| Channels — recipients | Meta / Reddit / Google ad APIs | where free-stuff people already live; creative = real keeper receipts ("94 scanned · 3 worth your time") |
| Channels — supply | **demand-backed outreach** | the pitch no competitor has: we scrape a giver's listing → demand graph already has takers → tell the giver *"someone wants yours"* via the external contact bridge (channel-specific — e.g. CL relay / TrashNothing API / giver reply link; exact v0 bridge `[OPEN]`, always human-approved for bulk outbound and respectful of platform terms). Scraped supply becomes the acquisition channel. |
| Channels — community | seeding, not ads | Buy Nothing groups, local subreddits, Freecycle — presence where feeds already are; the watcher agent sells itself to people drowning in those feeds |
| Analytics | PostHog (API/MCP-readable) | funnel: visit → signup → first want → first claim; must be agent-queryable so the growth loop reads its own numbers |
| Unit economics | the ledger, not a dashboard | cost per activated recipient per city; claimed-value per dollar. GTM actions are trajectories with receipts — same substrate as product loops. |
| Spend control | Limitr wallet | ad budgets are approval-gated pools — literally the same mechanism as promoter campaigns; governor + hard cap + human approval to raise |
| Email / outreach | Resend (transactional) + sequence tasks in Trigger.dev | promoter/buyer outreach, city waitlist nurtures; leads table in Postgres — no separate CRM until one earns its place |
| Attribution | first-party events → ledger | signup source, claim source, channel per want. No third-party attribution tool — the ledger already records outcomes with inputs. |

## What makes this different from a normal GTM stack

- **The demand graph is the creative.** Public want-counts per city
  are SEO pages, ad copy, and scarcity proof at once.
- **Giveaway supply is an ad channel.** Promoter campaigns (the
  Coinbase-wallet pattern) fund recipient acquisition — buyers pay to
  acquire *our* users, not the reverse.
- **The watcher demos itself.** "Connect your agent, tell it what you
  need" is a one-message onboarding — the same agent-install pattern
  Egbe proved for business tooling.
- **Every spend is a metered command.** Ad launch, email blast,
  campaign budget — named commands with idempotency keys, typed
  failures, receipts. The GTM system obeys ARCHITECTURE.md too.

## Authority bounds

- **Human approves:** any spend, any public page going live, any mass
  outbound contact, any new channel.
- **Agent runs unattended:** research, surface generation, funnel
  measurement, iteration proposals, budget reallocations *inside* an
  approved pool.

## City-by-city, not global

Launch is a density function. Per city: seed wants (agents + waitlist)
→ light supply scrape coverage → threshold crossed (wants per km²,
match latency target) → turn on spend. The playbook is a Trigger.dev
loop with a human gate at the spend step — repeatable per city, not a
marketing department.

## The structural advantage

Supply is *scraped* — day-one inventory exists in any city without
acquiring a single giver. Hoardr is a **demand-side acquisition
problem with a full catalog**: the cheapest marketplace shape to
bootstrap. GTM spends on wants, not on supply.

## City 0: San Francisco

Why SF first: 7×7 miles means "city density" is really neighborhood
density — the threshold is reachable block by block. Craigslist's
birthplace and entrenched curb-alert culture = deep free supply.
Brutal moving churn (small apartments, constant relocation) = life-
event wants at scale. The most agent-native population on earth —
"connect your agent" lands here before anywhere else. And promoter
giveaway supply (startup credits, swag, event surplus) is the densest
in the world.

**The wedges, in order:**

1. **Resellers/flippers** — already refreshing CL-free and FB
   Marketplace hourly; the 95%-junk pain is money to them. "94
   scanned · 3 worth your time" sells itself to this crowd, they post
   receipts unprompted, and they're the future priority-window
   revenue line. A few hundred of them in the Mission/Sunset/Richmond
   is a live market.
2. **Moving churn** — end-of-month move cycles are SF's heartbeat:
   "furnishing a studio," "emptying my apartment Friday." Both sides
   of the transaction in one want-cluster.
3. **New-parent clusters** — nursery as the canonical project-want;
   Buy Nothing SF groups skew exactly here.

**The sequence:**

- **0–1k activated — manual.** Seed wants ourselves (agent waitlist
  counts as wants). Scrape SF hard (CL-free, FB Marketplace, Nextdoor
  free, Buy Nothing, Freecycle). Hand-recruit: r/sanfrancisco,
  r/bayarea, r/SFlist, Buy Nothing groups, neighborhood Discords,
  UCSF/SFSU/USF channels (Berkeley is a separate city later).
  Content = receipts: keeper-alert screenshots posted where the pain
  lives.
- **1–10k — playbook locks.** Demand-graph SEO pages
  ("free crib · SF · 14 wants waiting"), giver-notify outreach through
  the contact plane, giveaway drops (promoter-funded freebies = paid
  acquisition where the buyer pays), reseller word-of-mouth.
- **10–50k — replicate.** SF unit economics proven → copy the
  playbook to 15–25 cities; the agent surface compounds alongside
  (every external agent that finds the MCP surface brings its human's
  wants *and* listings — zero-dollar acquisition only we can offer).

**The thresholds (not dates):**

- Seed: 2–3 neighborhoods; wants per km² crossed → activate.
- Health: match latency (scrape → claim) under ~24h in seed zones.
- Anti-pattern: **refuse users we can't serve.** A signup before
  their zone is seeded sees a ghost town and churns forever — the
  per-neighborhood waitlist measures demand *before* spending on it.
- Milestone = 50k *activated* (want declared + first keeper alert),
  not signups. Every activated user is the demand graph growing — the
  sellable asset and the growth metric are the same number.

## Not yet

- A real CRM (a leads table suffices until promoter pipeline exists)
- Third-party attribution/mixpanel-style tooling beyond PostHog
- Paid acquisition for supply (supply is scraped; attention is what's
  bought)
- App store featuring pushes — deferred until the app exists
