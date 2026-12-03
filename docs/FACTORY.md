# FACTORY — Hoardr Company Factory Plan (Local Devin Workers + Cloud `eve` + Vercel Board)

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

1. **Governance air-gap:** Coding agents have write access to `hroyo/hoardr-free` (`factory/*` branches). Keeping factory instructions, approval policies, and GTM connectors in a humans-only repo prevents any buggy or prompt-injected run from altering its own guardrails.
2. **Vercel Connect & Board isolation:** GitHub, Slack, and ad-account connectors attach per Vercel project. Product PR preview deployments on `hoardr-free` never inherit factory connectors or Board `sync` permissions.
3. **Clean CI & independent uptime:** `hoardr-free` stays focused on Expo + Next.js + Hono + Drizzle with a frozen `pnpm-lock.yaml` during Wave 1; if a product branch breaks, the factory stays online to diagnose and fix it.
4. **Daily MCP dogfooding:** GTM and Ops Brain agents connect to Hoardr via `eve`'s `defineMcpClientConnection` against Hoardr's own Streamable HTTP MCP server (`/api/mcp`) and `/openapi.json` — testing the external agent surface continuously.

### Asymmetric Repo Awareness (Zero Spec Drift)

The two repos are aware of each other **asymmetrically** so specs never drift and product code never depends on factory infra:

- **`hoardr-factory` → `hoardr-free` (live read awareness):**
  - Engineering workers read `ARCHITECTURE.md`, `BUILD_PLAN.md`, `AGENTS.md`, and `plans/*` straight from `hroyo/hoardr-free`'s `main` branch at task start (never copy-pasting specs into `hoardr-factory`).
  - GTM and Company Brain discover Hoardr's tools and schemas dynamically via Hoardr's live Streamable HTTP MCP server (`/api/mcp`) and `/openapi.json`.
  - Board syncs PRs, issues, and CI check statuses from `hroyo/hoardr-free` via Vercel Connect.
- **`hoardr-free` → `hoardr-factory` (standard surface only, zero runtime coupling):**
  - Exposes `AGENTS.md` (added in Wave 0), `plans/*`, deterministic CI commands, `/api/mcp`, and `/openapi.json` — usable by any local or cloud agent.
  - Optional GitHub Actions CI step posts `factory/*` PR check results to Board using the `--github hroyo/hoardr-free` OIDC grant (no factory secrets stored in `hoardr-free`).
  - `hoardr-free` builds, tests, and deploys 100% independently if `hoardr-factory` is paused or retired.

### Lane Awareness: Factory Agents Are Dev-Lane Only

`hoardr-free` runs a dev/prod lane architecture (ADR-2 in `ARCHITECTURE.md`): two complete duplicate deployments — separate Vercel projects, Neon projects, workflow runtime instances, R2 namespaces, env files, and data. The factory must respect and enforce this:

1. **Factory workers receive dev-lane credentials only.** Worker task environments carry `hoardr-dev` Vercel project access, dev Neon branch URLs, and dev env files. **Prod-lane credentials never enter any worker environment** — not in task env vars, not in `eve` connections, not in CI secrets readable by `factory/*` branches.
2. **Every factory task spec names its lane explicitly.** Engineering tasks default to `:dev`; a task that legitimately needs prod (e.g. a post-deploy verification) must declare it and pass the human merge gate — prod is never ambient.
3. **Prod promotion is a human-gated action.** Workers build, test, and PR against the dev lane. Deploying the same lane-agnostic code to prod targets is a cofounder action (or a separately gated Board approval), never a routine worker step.
4. **GTM/Ops agents connect to the lane matching their purpose.** GTM dogfooding and marketplace-health monitoring hit the deployment they're actually observing — the live MCP server URL comes from lane env, never hardcoded.
5. **Data never migrates between lanes.** No factory workflow copies dev data to prod or vice versa; dev data stays in dev.

---

## 2. Optimal Hybrid Compute Split (Lowest Cost, Full Control)

| Workload | Where It Runs | Token / Compute Cost |
|---|---|---|
| **Heavy engineering** (Wave 0, Wave 1 `01`–`07`, Wave 2 `08`, PR reviews) | **Cofounder Macs** pulling from Vercel Board (`vercel board tasks run --ready eng/build`) and running headless **`devin -p --sandbox --permission-mode smart`** inside isolated `git worktree`s | **$0 Vercel AI Gateway & $0 Sandbox compute** (uses existing Devin plans) |
| **Expo Mobile Builds & Simulator Verification** | **EAS Cloud exclusively** (`eas build --profile simulator`, EAS Simulators, EAS Workflows — **never** local Xcode/`simctl`/`adb` dev builds) | Included in Expo EAS budget |
| **Board Slack & GitHub Sync Route** | Thin `@vercel/board` + Vercel Connect route in `hoardr-factory` | **$0 LLM calls** (pure webhook/sync mirroring) |
| **24/7 Background Ops & GTM** (`ops/brain` daily digest, `gtm/research`, `gtm/campaigns`) | **Cloud `eve`** on Vercel Workflows (Phases 2–3) | Low, bounded AI Gateway spend only when laptops are asleep |

```mermaid
flowchart LR
    subgraph HUMANS["Cofounders"]
        SLK["Slack (#hoardr-decisions, #hoardr-metrics,<br/>#gtm-research, #gtm-campaigns, #hoardr-inbox)"]
        GH["GitHub (hroyo/hoardr-free — human merge only)"]
    end

    subgraph MACS["Cofounder Macs (Pull-Based Local Engineering Workers — $0 AI Gateway)"]
        DEV["vercel board tasks run → git worktree<br/>devin -p --sandbox --permission-mode smart"]
    end

    subgraph CLOUD["hroyo/hoardr-factory (Vercel Project — Board Sync + Cloud eve)"]
        BRD[("Vercel Board (Hosted)<br/>eng/build · eng/prs · gtm/research<br/>gtm/campaigns · ops/brain · decisions")]
        GTM["Squad 2 (Cloud eve): GTM & Marketing<br/>Researcher · Content/SEO · Campaign Operator"]
        OPS["Squad 3 (Cloud eve): Company Brain<br/>Read-only Analytics & Eval Monitor"]
    end

    subgraph PRODUCT["hroyo/hoardr-free + EAS Cloud"]
        API["Hoardr API & Streamable HTTP MCP"]
        EAS["Expo EAS Build & EAS Simulators (Exclusive Mobile Runner)"]
        PH["PostHog + Neon Read-Only Views"]
    end

    SLK <-->|"Vercel Connect (Slack)"| BRD
    GH <-->|"Vercel Connect (GitHub)"| BRD
    BRD <-->|"Outbound HTTPS pull"| DEV
    DEV -- "factory/* draft PRs only" --> GH
    DEV -- "remote mobile build/verify" --> EAS
    BRD <--> GTM
    BRD <--> OPS
    GTM -- "scoped Principal + MeterPort" --> API
    OPS -- "read-only queries" --> API & PH
```

---

## 3. Shared Vercel Board Topology (6 Channels)

Use **Vercel's hosted Board**, synced to Slack and GitHub via **Vercel Connect**:

| Board Channel | Synced Via Vercel Connect | Permitted Writers | Purpose |
|---|---|---|---|
| `eng/build` | — | Local Devin workers + cofounders + CI + GTM (`post` only) | Full Wave 0 → Wave 2 task DAG (`plans/wave0-wave2-plan.json`), bugs, SEO/feature requests |
| `eng/prs` | GitHub `hroyo/hoardr-free` (PRs & issues) | Reviewer workers + Vercel Agent + CI + cofounders | Diff reviews, CI command outputs, security findings |
| `gtm/research` | Slack `#gtm-research` | GTM Researcher + cofounders | SF neighborhood gaps, Meta Ad Library intel, Reddit/Buy Nothing trends |
| `gtm/campaigns` | Slack `#gtm-campaigns` | GTM Strategist + Operator + cofounders | Keeper-receipt creatives, SEO specs, promoter outreach drafts, waitlist nurtures |
| `ops/brain` | Slack `#hoardr-metrics` | Company Brain (read-only) + cofounders | Daily SF health digest + interactive Slack metrics Q&A |
| `decisions` | Slack `#hoardr-decisions` | **All agents `post` (`needs_input`); ONLY cofounders approve** | Single approval inbox for merge gates, contracts, ad spend, zone launches, bulk sends |

### Day-One Board Access Control (`vercel board grants`)
1. **Restrict default `g2`:** Narrow `g2` immediately so **only `hoardr-factory` production** has `sync` — preview deployments never get `sync`.
2. **Direct GitHub Actions reporting:** Grant `--github hroyo/hoardr-free` (`post` on `eng/build` and `eng/prs`) so CI posts check results straight into task threads with no Vercel login token.
3. **Two-cofounder queue rule:** Local workers claiming tasks created by the other cofounder or lead actor pass `--from <lead-actor-id>` (from `vercel board actors`) and unique `BOARD_PROFILE` names (`mac-hadrien-1`, `mac-cofounder-1`).

---

## 4. Three Squads & Security Guardrails

### Squad 1 — Engineering Workers (Local Mac `devin -p --sandbox`)
- **Invocation:** Pull-based loop (`vercel board tasks run --ready eng/build --from <lead-actor-id> --label role=worker --wait 10m -- ./scripts/run-devin-worker.sh`). No open ports or ngrok needed.
- **Local Mac safety guardrails:**
  1. **Always pass `--sandbox`** (macOS Seatbelt restricts writes strictly to the task's worktree) + **`--permission-mode smart`** (never `dangerous`).
  2. **One isolated `git worktree` per worker** — background workers never touch your main working checkout.
  3. **Branch & merge discipline:** Push `factory/*` branches and open draft PRs only; **humans always merge to `main`**.
  4. **Sleep resilience:** If a Mac sleeps mid-task, Board's 5-minute lease expires cleanly and returns the task to the queue (use `caffeinate -i` when running plugged-in batches).
- **Hoardr engineering rules:**
  - Respect each Wave 1 plan's `Exclusive Write Ownership` globs; never touch `pnpm-lock.yaml`, `schema/index.ts`, `routes/index.ts`, or `packages/contracts/**` inside a feature PR.
  - All Expo dev builds & visual simulator checks run **exclusively on EAS Cloud** (`eas build --profile simulator` / EAS Simulators — never local `simctl`/`adb`).
  - Reviewer inspects the **actual diff and real command output** (`pnpm check:types`, `pnpm check:boundaries`, `pnpm test:unit`, `pnpm test:contract`, `pnpm eval:regression`); max 2 review cycles before blocking to `#hoardr-decisions`.

### Squad 2 — GTM & Marketing Squad (Cloud `eve`, Phase 3 — Implements `docs/GTM.md`)
- **Subagents:**
  1. **Researcher (unattended, read-only):** Scans Meta Ad Library, r/sanfrancisco / r/SFlist / Buy Nothing trends, and PostHog funnel drop-offs → posts structured findings to `gtm/research`.
  2. **Content & SEO Strategist (draft-only):** Queries zero-PII aggregate demand counts (*"14 people in SF want a crib"*) and real keeper receipts (*"94 scanned · 3 worth your time"*) via `hoardr-mcp` → drafts ad creatives, promoter giveaway pitches, and SEO proposals; files code tasks to `eng/build` for local Devin workers.
  3. **Campaign Operator (approval-gated):** Invokes Hoardr's `gtm` API commands + Vercel Connect connectors (Meta/Reddit/Google Ads, Resend).
- **Double-locked authority bounds** (enforced in BOTH `eve`'s `always()` policy AND Hoardr's `gtm` `POLICY_BLOCKED` guard):
  - **Unattended:** research, draft generation, funnel reporting, reallocations *inside* an already-approved `budget_pool`.
  - **Cofounder approval required (`#hoardr-decisions`):** any spend > `$0`, raising a pool cap, activating a `THRESHOLD_MET` city zone, publishing new public pages, or any bulk outbound sequence.
  - **Hard-forbidden:** automated unsolicited cold outreach to scraped givers.
- **Board grants:** `gtm/*` (`read, post, label`), `eng/build` (`post` only), `decisions` (`post` only). **Zero GitHub write access.**

### Squad 3 — Company Brain (Cloud `eve`, Phase 2 — Read-Only)
- **Tools:** Read-only queries to Hoardr's ledger/metrics endpoints, PostHog API, and Vercel `Agent Runs`. **Zero mutating tools.**
- **Daily digest (`#hoardr-metrics`, 08:00 PT):** wants/km² per SF neighborhood, scrape→claim fill latency, keeper precision (`claimed` vs. `passed`), judge $/day, promoter giveaway redemption rate, and Vercel/LLM burn.
- **Interactive Slack Q&A:** Either cofounder can ask `@hoardr-brain` ad-hoc funnel, cost, or supply-density questions.

---

## 5. Full Wave 0 → Wave 2 Board Task DAG (With Human Merge Gates)

Seed `eng/build` from `hoardr-factory/plans/wave0-wave2-plan.json`:

1. **Wave 0:** `w0-00` (`00-foundation-spine`) → `rev-00` → **`gate-w0-merge`** (`role=owner` — cofounder merges Wave 0 PR to `main`, runs one-time `eas init` + Vercel project link, and completes the gate task).
2. **Wave 1 (unblocks automatically once `gate-w0-merge` completes):** `w1-01`..`w1-07` → `rev-01`..`rev-07` → **`gate-w1-merge`** (`role=owner` — cofounder merges all 7 Wave 1 PRs to `main` and completes the gate task).
3. **Wave 2 (unblocks automatically once `gate-w1-merge` completes):** `w2-08` (`08-integration-e2e`) → `rev-08`.

---

## 6. Phased Rollout & Guardrails

| Phase | Trigger | Scope |
|---|---|---|
| **Phase 1** | Ready to start Wave 0 | Deploy `hoardr-factory`'s zero-LLM Board Slack/GitHub sync route (Vercel Connect), tighten `g2`, load `wave0-wave2-plan.json`, and run **local Devin workers (`devin -p --sandbox`)** on Wave 0 → `gate-w0-merge` → Wave 1 → `gate-w1-merge` → Wave 2. |
| **Phase 2** | SF Pilot live | Enable cloud **`eve` `ops/brain`** (daily `#hoardr-metrics` digest + Slack Q&A over PostHog & Hoardr ledger). |
| **Phase 3** | 0 → 1k → 10k SF ramp | Enable cloud **`eve` `gtm/research` + `gtm/campaigns`** wired to Hoardr's `gtm` API + approval-gated ad & Resend connectors. |

### Cost & Safety Guardrails
- **Zero coding token bleed:** Keep heavy build/review loops on local Devin workers; reserve cloud `eve` AI Gateway spend for lightweight 24/7 `ops/brain` and `gtm` loops.
- **Loop caps:** Max 2 implement→review cycles per task before blocking to `#hoardr-decisions`.
- **Spend visibility:** Enable Vercel Spend Management alerts and include daily cloud `eve` + Vercel compute burn in `ops/brain`'s morning digest.
- **Factory skills (install inside `hroyo/hoardr-factory` when scaffolding):** `vercel/board@board`, `vercel/board@configure-factory-board`, `vercel/eve@eve`, `vercel/vercel-plugin@build-agents`.
