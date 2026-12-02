# FACTORY — Hoardr Company Factory Plan (`eve` + Vercel Board + Connect)

Blueprint for the **separate company-operations repository (`hroyo/hoardr-factory`)** that builds Hoardr, runs GTM/marketing loops, and monitors live marketplace health for both cofounders.

Related docs:
- Product & eval contract: [`../PRODUCT.md`](../PRODUCT.md)
- System architecture & ADRs: [`../ARCHITECTURE.md`](../ARCHITECTURE.md)
- Stack & CI verification hub: [`../BUILD_PLAN.md`](../BUILD_PLAN.md)
- Go-to-market playbook: [`./GTM.md`](./GTM.md)
- Wave 0–2 build plans: [`../plans/README.md`](../plans/README.md)

---

## 1. Core Boundary Principle: Separate Repo, Zero Self-Modification

**`hroyo/hoardr-factory` lives in its own GitHub repository and Vercel project — never inside `hroyo/hoardr-free`.**

1. **Governance air-gap:** Coding agents have write access to `hroyo/hoardr-free` (`factory/*` branches). Keeping `eve` instructions, approval policies, and GTM connectors in a humans-only repo prevents any buggy or prompt-injected run from altering its own guardrails.
2. **Vercel Connect & Board isolation:** GitHub, Slack, and ad-account connectors attach per Vercel project. Product PR preview deployments on `hoardr-free` never inherit factory connectors or Board `sync` permissions.
3. **Clean CI & independent uptime:** `hoardr-free` stays focused on Expo + Next.js + Hono + Drizzle with a frozen `pnpm-lock.yaml` during Wave 1; if a product branch breaks, the factory stays online to diagnose and fix it.
4. **Daily MCP dogfooding:** GTM and Ops Brain agents connect to Hoardr via `eve`'s `defineMcpClientConnection` against Hoardr's own Streamable HTTP MCP server (`/api/mcp`) and `/openapi.json` — testing the external agent surface continuously.

### Asymmetric Repo Awareness (Zero Spec Drift)

The two repos are aware of each other **asymmetrically** so specs never drift and product code never depends on factory infra:

- **`hoardr-factory` → `hoardr-free` (live read awareness):**
  - Foreman reads `ARCHITECTURE.md`, `BUILD_PLAN.md`, `AGENTS.md`, and `plans/*` straight from `hroyo/hoardr-free`'s `main` branch at task start (never copy-pasting specs into `hoardr-factory`).
  - GTM and Company Brain discover Hoardr's tools and schemas dynamically via Hoardr's live Streamable HTTP MCP server (`/api/mcp`) and `/openapi.json`.
  - Board syncs PRs, issues, and CI check statuses from `hroyo/hoardr-free` via Vercel Connect.
- **`hoardr-free` → `hoardr-factory` (standard surface only, zero runtime coupling):**
  - Exposes `AGENTS.md` (added in Wave 0), `plans/*`, deterministic CI commands, `/api/mcp`, and `/openapi.json` — usable by Foreman *or* any local agent (Devin, Claude Code, Codex).
  - Optional GitHub Actions CI step posts `factory/*` PR check results to Board using the `--github hroyo/hoardr-free` OIDC grant (no factory secrets stored in `hoardr-free`).
  - `hoardr-free` builds, tests, and deploys 100% independently if `hoardr-factory` is paused or retired.

```mermaid
flowchart LR
    subgraph HUMANS["Cofounders"]
        SLK["Slack (#hoardr-decisions, #hoardr-metrics,<br/>#gtm-research, #gtm-campaigns, #hoardr-inbox)"]
        GH["GitHub (hroyo/hoardr-free — human merge only)"]
    end

    subgraph FACTORY["hroyo/hoardr-factory (Separate Vercel Project — eve + Board + Connect)"]
        BRD[("Vercel Board (Hosted)<br/>eng/build · eng/prs · gtm/research<br/>gtm/campaigns · ops/brain · decisions")]
        ENG["Squad 1: Foreman (Engineering)<br/>Classifier → Analyst → Implementer (Sandbox) → Reviewer"]
        GTM["Squad 2: GTM & Marketing<br/>Researcher · Content/SEO · Campaign Operator"]
        OPS["Squad 3: Company Brain<br/>Read-only Analytics & Eval Monitor"]
    end

    subgraph PRODUCT["hroyo/hoardr-free (Product Surfaces)"]
        API["Hoardr API & Streamable HTTP MCP"]
        PH["PostHog + Neon Read-Only Views"]
    end

    SLK <-->|"Vercel Connect (Slack)"| BRD
    GH <-->|"Vercel Connect (GitHub)"| BRD
    BRD <--> ENG
    BRD <--> GTM
    BRD <--> OPS
    ENG -- "factory/* draft PRs only" --> GH
    GTM -- "scoped Principal + MeterPort" --> API
    OPS -- "read-only queries" --> API & PH
```

---

## 2. Shared Vercel Board Topology (6 Channels)

Use **Vercel's hosted Board** (no BYO Postgres infra to maintain), synced to Slack and GitHub via **Vercel Connect**:

| Board Channel | Synced Via Vercel Connect | Permitted Writers | Purpose |
|---|---|---|---|
| `eng/build` | — | Foreman + cofounders + CI + GTM (`post` only) | Wave 1–2 task DAG (`plans/01`–`08`), bugs, SEO/feature requests |
| `eng/prs` | GitHub `hroyo/hoardr-free` (PRs & issues) | Foreman Reviewer + Vercel Agent + CI + cofounders | Diff reviews, CI command outputs, security findings |
| `gtm/research` | Slack `#gtm-research` | GTM Researcher + cofounders | SF neighborhood gaps, Meta Ad Library intel, Reddit/Buy Nothing trends |
| `gtm/campaigns` | Slack `#gtm-campaigns` | GTM Strategist + Operator + cofounders | Keeper-receipt creatives, SEO specs, promoter outreach drafts, waitlist nurtures |
| `ops/brain` | Slack `#hoardr-metrics` | Company Brain (read-only) + cofounders | Daily SF health digest + interactive Slack metrics Q&A |
| `decisions` | Slack `#hoardr-decisions` | **All agents `post` (`needs_input`); ONLY cofounders approve** | Single approval inbox for contracts, ad spend, zone launches, bulk sends |

### Day-One Board Access Control (`vercel board grants`)
1. **Restrict default `g2`:** By default, every preview deployment on the team gets `read, post, react, label, sync`. Narrow `g2` immediately so **only `hoardr-factory` production** has `sync`.
2. **Scope Sandbox workers via `sandboxPolicy()`:** Engineering sandboxes get `eng/build: [read, post, label]`, `eng/prs: [read, post]`, `decisions: [post]` — never `gtm/*`, `manage`, or `sync`.
3. **Direct GitHub Actions reporting:** Grant `--github hroyo/hoardr-free` (`post` on `eng/build` and `eng/prs`) so CI posts check results straight into task threads with no Vercel login token.
4. **Two-cofounder queue rule:** When running local workers against tasks created by the other cofounder or lead actor, pass `--from <lead-actor-id>` (from `vercel board actors`) and unique `BOARD_PROFILE` names.

---

## 3. Three `eve` Agent Squads

Suggested layout inside `hroyo/hoardr-factory`:

```text
hoardr-factory/
├── agent/
│   ├── instructions.md               # Global identity, safety rules, escalation to #hoardr-decisions
│   ├── channels/slack.ts             # Slack channel binding via Vercel Connect
│   ├── connections/
│   │   ├── hoardr-mcp.ts             # defineMcpClientConnection → Hoardr Streamable HTTP MCP
│   │   └── posthog.ts                # Read-only analytics connection
│   ├── extensions/github.ts          # @github-tools/eve-extension (hroyo/hoardr-free, factory/*, draft PRs only)
│   ├── subagents/
│   │   ├── foreman/                  # Classifier, Analyst, Implementer (Sandbox), Reviewer
│   │   ├── gtm/                      # Researcher, Content/SEO Strategist, Campaign Operator
│   │   └── brain/                    # Read-only Company Brain analyst
│   └── schedules/
│       ├── daily-sf-digest.md        # 08:00 PT ops/brain digest → #hoardr-metrics
│       └── weekly-gtm-research.md    # Competitor & neighborhood density scan → #gtm-research
└── app/api/board/[[...path]]/route.ts # Board sync (Slack + GitHub Connect) + watchers
```

### Squad 1 — Engineering Factory (Foreman)
- **Pipeline:** `Classifier → Analyst → Implementer (Vercel Sandbox) → Reviewer → Draft PR`.
- **GitHub guardrails (`agent/extensions/github.ts`):**
  - `guardrails: { repositories: ['hroyo/hoardr-free'], branches: ['factory/*'] }`
  - `include` omits merge tools — **a human cofounder always merges in GitHub**.
  - Start with `dryRun: true` on the first run to verify behavior before enabling writes.
- **Hoardr rules encoded in Foreman's instructions:**
  - Respect each Wave 1 plan's `Exclusive Write Ownership` globs; never touch `pnpm-lock.yaml`, `schema/index.ts`, `routes/index.ts`, or `packages/contracts/**` inside a feature PR.
  - Reviewer inspects the **actual diff and real command output** (`pnpm check:types`, `pnpm check:boundaries`, `pnpm test:unit`, `pnpm test:contract`, `pnpm eval:regression`).
  - **Max 2 implement→review iterations** before escalating via `vercel board tasks block <id> "..." --kind needs_input` into `#hoardr-decisions`.
- **Mobile caveat:** Linux Vercel Sandboxes validate Expo TypeScript (`pnpm check:types`) and mobile unit/component tests; visual iOS simulator capture (`pnpm verify:mobile`) runs via EAS Simulator or a cofounder's Mac.

### Squad 2 — GTM & Marketing Squad (Implements `docs/GTM.md`)
- **Subagents:**
  1. **Researcher (unattended, read-only):** Scans Meta Ad Library, r/sanfrancisco / r/SFlist / Buy Nothing trends, and PostHog funnel drop-offs → posts structured findings to `gtm/research`.
  2. **Content & SEO Strategist (draft-only):** Queries zero-PII aggregate demand counts (*"14 people in SF want a crib"*) and real keeper receipts (*"94 scanned · 3 worth your time"*) via `hoardr-mcp` → drafts ad creatives, promoter giveaway pitches, and programmatic SEO proposals. Files code-change tasks directly to `eng/build` for Foreman.
  3. **Campaign Operator (approval-gated):** Invokes Hoardr's `gtm` API commands + Vercel Connect connectors (Meta/Reddit/Google Ads, Resend).
- **Double-locked authority bounds** (enforced by **both** `eve`'s `always()` approval policy **and** Hoardr's `gtm` domain `POLICY_BLOCKED` guard):
  - **Unattended:** research, draft generation, funnel reporting, reallocations *inside* an already-approved `budget_pool`.
  - **Cofounder approval required (`#hoardr-decisions`):** any spend > `$0`, raising a pool cap, activating a `THRESHOLD_MET` city zone, publishing new public pages, or any bulk outbound sequence.
  - **Hard-forbidden:** automated unsolicited cold outreach to scraped givers.
- **Board grants:** `gtm/*` (`read, post, label`), `eng/build` (`post` only), `decisions` (`post` only). **Zero GitHub write access.**

### Squad 3 — Company Brain (Read-Only Analytics & Eval Monitor)
- **Tools:** Read-only queries to Hoardr's ledger/metrics endpoints, PostHog API, and Vercel `Agent Runs` cost metrics. **Zero mutating tools.**
- **Daily digest (`#hoardr-metrics`, 08:00 PT):**
  - Supply & judge health: ingests/source, judge $/day, keeper precision (`claimed` vs. `passed` outcomes)
  - Liquidity: wants/km² per SF neighborhood, scrape→claim fill latency, zones near `THRESHOLD_MET`
  - Unit economics & burn: activated users, CAC, promoter giveaway redemption rate, Vercel + LLM + factory token spend
- **Interactive Slack Q&A:** Either cofounder can ask `@hoardr-brain` ad-hoc funnel, cost, or supply-density questions.

---

## 4. Cross-Squad Flywheel

1. **`ops/brain`** detects Mission District crossed `THRESHOLD_MET` and flags 22 unmatched wants for desk lamps → posts structured signal (`gtm-signal@1`) to `gtm/research` and an approval card in `#hoardr-decisions`.
2. **Cofounder approves in Slack** → **`gtm/campaigns`** activates the zone via Hoardr's API, drafts a keeper-receipt ad, and files an SEO/landing tweak task in `eng/build`.
3. **Foreman** implements the tweak in Vercel Sandbox, verifies with `pnpm verify:web`, and opens a reviewed draft PR in `eng/prs` for a cofounder to merge.

---

## 5. Wave 1 → Wave 2 Board Task DAG (`plan.json` Shape)

Once Wave 0 (`00-foundation-spine.md`) is merged to `main`, seed `eng/build` with 15 tasks (7 Wave 1 implementer tracks + 7 paired reviewer tasks + 1 Wave 2 integration gate):

- `w1-01` (`01-identity-ledger-realtime`) → `rev-01` (`needs: [w1-01]`)
- `w1-02` (`02-supply-actors`) → `rev-02` (`needs: [w1-02]`)
- `w1-03` (`03-judge-evals`) → `rev-03` (`needs: [w1-03]`)
- `w1-04` (`04-demand-matching`) → `rev-04` (`needs: [w1-04]`)
- `w1-05` (`05-transactions-billing`) → `rev-05` (`needs: [w1-05]`)
- `w1-06` (`06-mobile-expo`) → `rev-06` (`needs: [w1-06]`)
- `w1-07` (`07-web-gtm`) → `rev-07` (`needs: [w1-07]`)
- `w2-08` (`08-integration-e2e`, `needs: [rev-01..rev-07]`) → `rev-08` (`needs: [w2-08]`)

---

## 6. Phased Rollout & Cost Guardrails

Do not build the entire factory before Hoardr has a working baseline:

| Phase | Trigger | Scope |
|---|---|---|
| **Phase 0** | Before factory | Ship `hroyo/hoardr-free` **Wave 0** (`plans/00-foundation-spine.md`) directly so contracts, boundary lint, and offline CI checks exist. |
| **Phase 1** | Wave 0 merged to `main` | Deploy `hroyo/hoardr-factory` from `eve-software-factory` (Foreman) + hosted Board (`eng/*`, `decisions`) + GitHub & Slack Vercel Connect. Validate 1 track with `dryRun: true` → live draft PR, then fan out Wave 1 & Wave 2. |
| **Phase 2** | SF Pilot live | Enable **`ops/brain`** (daily `#hoardr-metrics` digest + Slack Q&A over PostHog & Hoardr ledger). |
| **Phase 3** | 0 → 1k → 10k SF ramp | Enable **`gtm/research` + `gtm/campaigns`** wired to Hoardr's `gtm` API + approval-gated ad & Resend connectors. |

### Factory Cost & Safety Guardrails
- **Loop caps:** Max 2 Implementer↔Reviewer cycles per task before blocking to `decisions`.
- **Spend visibility:** Configure Vercel Spend Management alerts and include daily `eve` Agent Runs + Sandbox token/compute burn in `ops/brain`'s morning digest.
- **Factory skills (install inside `hroyo/hoardr-factory`, not `hoardr-free`):** `vercel/board@board`, `vercel/board@configure-factory-board`, `vercel/eve@eve`, `vercel/sandbox@sandbox`, `vercel/vercel-plugin@build-agents`.
