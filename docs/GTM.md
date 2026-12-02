# GTM — Go-To-Market Stack & City Launch Playbook

Run on Hoardr's own substrate: **GTM is just more workflows.** Vercel Workflows
orchestrates, the ledger receipts every action, `MeterPort` (Postgres budget
pools + Stripe) caps spend, and authority bounds decide what needs a human.

## Rent the commodity, build the moat

- **Rent (behind `ports/channels`):** ad accounts (Google/Meta/Reddit),
  transactional/outbound email deliverability, and research tooling. Where
  managed GTM tool layers (e.g. Egbe or direct ad APIs) save weeks of account
  setup toil, wrap them behind a channel port so swapping providers later is a
  config change, never a rebuild.
- **Build:** everything that *is* the product — demand-graph SEO pages (with
  scraped PII stripped), consented giver-reply flows, ledger-native
  attribution, metered ad budgets, and the self-serve "connect your agent"
  surface for buyers.

## The loop

research → surfaces → channels → measure → repeat

Four repeatable steps, aimed at one thing: **liquidity**. An exchange
doesn't have "users," it has local density — standing wants per km².
Every GTM metric rolls up to fill latency per city.

## Stack

| Function | Pick | Notes |
|---|---|---|
| Research | agent-run deep research + ad libraries | Meta Ad Library API, Reddit, source-landscape mapping (where free stuff actually moves per city); competitor spend intel |
| Surfaces | Next.js programmatic SEO | **city × category pages generated from aggregate demand counts** — "14 people in SF want a crib" is the landing page, social proof, and SEO (strictly aggregate demand; raw scraped PII is never published). |
| Agent-facing GTM | "connect your agent" flow | Docs + MCP server + one-prompt install for buyers' agents. The API *is* the GTM surface for the buyer side — self-serve keys, no sales call. |
| Channels — recipients | Meta / Reddit / Google ad APIs | Where free-stuff people already live; creative = real keeper receipts ("94 scanned · 3 worth your time"). |
| Channels — supply | **demand-backed giver conversion** | Convert givers with concrete demand proof ("14 people nearby want a crib") via consented channels: first-party giver-reply links, community posts, and opt-in promoter portals — **never** automated unsolicited scraping-derived spam or ToS-violating DM bots. |
| Channels — community | seeding, not ads | Buy Nothing groups, local subreddits, Freecycle — presence where feeds already are; the watcher agent sells itself to people drowning in those feeds. |
| Analytics | PostHog (API-queryable) | Funnel: visit → signup → first want → first claim; agent-queryable so growth analysis reads real numbers. |
| Unit economics | the ledger, not a separate dashboard | Cost per activated recipient per city; claimed-value per dollar. GTM actions record trajectories and receipts on the same substrate as product loops. |
| Spend control | `MeterPort` budget pools (Postgres + Stripe) | Ad budgets use the same approval-gated pool caps as promoter campaigns; human approval required to raise any cap. |
| Email / outreach | Resend (transactional) + sequence tasks in Vercel Workflows | promoter/buyer outreach, city waitlist nurtures; leads table in Postgres — no separate CRM until one earns its place |
| Attribution | first-party events → ledger | signup source, claim source, channel per want. No third-party attribution tool — the ledger already records outcomes with inputs. |

## What makes this different from a normal GTM stack

- **The demand graph is the creative.** Public want-counts per city
  are SEO pages, ad copy, and scarcity proof at once.
- **Giveaway supply is an ad channel.** Promoter campaigns (the
  Coinbase-wallet pattern) fund recipient acquisition — buyers pay to
  acquire *our* users, not the reverse.
- **The watcher demos itself.** "Connect your agent, tell it what you
  need" is a one-message onboarding via MCP or REST.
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
match latency target) → turn on spend. The playbook is a Vercel Workflow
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

1. **Resellers/flippers** — already refreshing CL-free hourly; the 95%-junk
   pain is money to them. "94 scanned · 3 worth your time" sells itself to
   this crowd, they post receipts unprompted, and they're the future
   commercial/surplus priority-window buyers (kept scoped to salvage/bulk
   categories so regular consumer gems stay fair). A few hundred of them in
   the Mission/Sunset/Richmond is a live market.
2. **Moving churn** — end-of-month move cycles are SF's heartbeat:
   "furnishing a studio," "emptying my apartment Friday." Both sides
   of the transaction in one want-cluster.
3. **New-parent clusters** — nursery as the canonical project-want;
   Buy Nothing SF groups skew exactly here.

**The sequence:**

- **0–1k activated — manual.** Seed wants ourselves (agent waitlist
  counts as wants). Ingest Tier-1 public SF feeds hard (Craigslist free,
  Trash Nothing / Freecycle, r/SFlist, r/sanfrancisco; Tier-2 walled
  sources only on explicit legal/ToS review). Hand-recruit: r/sanfrancisco,
  r/bayarea, r/SFlist, Buy Nothing groups, neighborhood Discords,
  UCSF/SFSU/USF channels (Berkeley is a separate city later).
  Content = receipts: keeper-alert screenshots posted where the pain
  lives.
- **1–10k — playbook locks.** Demand-graph SEO pages
  ("free crib · SF · 14 wants waiting"), consented giver-reply onboarding
  for first-party posting, giveaway drops (promoter-funded freebies = paid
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
