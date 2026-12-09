# Plan 13 — Judge, Eval & Catalog Machinery: the cataloger that stays honest

**Status:** complete, merged, and dev-deployed — 2026-12-07. M1–M5 and C1–C5 are implemented, verified, documented, merged to `main`, pushed, and deployed in the dev lane at revision `f11ae676fafd95167453472d7c889ade935dec67` (`f11ae67`). The final live regression backcheck passed 46/46 fixtures with zero mismatches. **Sequencing (founder): this plan executed FIRST of the backend tracks** — before plan 12's scan stream and long before plan 09's theater. Truth machinery before the presentation of truth.
**Single source of truth:** this file is the complete, self-contained specification for the judge-machinery/catalog workstream. It merges and supersedes the earlier judge-machinery draft (deleted) and absorbs the categorization/catalog track in full. If anything conflicts, this file wins; where this file is silent, `ARCHITECTURE.md`, `PRODUCT.md`, and `AGENTS.md` govern.
**Ownership:** `packages/evals/**`, `packages/core/src/domains/judge/**`, `packages/core/src/ports/llm/**`, `apps/api/src/routes/judge.ts`, `apps/api/src/routes/supply.ts` (write-back call sites only), `packages/db/src/schema/{judge,supply}.ts` (additive), `packages/contracts/src/domains/**` (taxonomy + catalog types — declared contract-opening scope), `scripts/lane/` additions. **Zero overlap with plan 11** (no `apps/mobile/**`) and with plan 12 (scan journal instrumentation — this plan does not touch it; if both run concurrently, `judge/service.ts` coordination per §12).
**Read-only references:** `PRODUCT.md` §1–3 (the exchange, spend ladder, eval principles), `ARCHITECTURE.md` (judge as sole decision authority), `docs/VISION.md` (feed-experience thesis), `plans/archive/03-judge-evals.md` (historical wave-1 brief).

---

## 1. Why this plan exists — the greater goal restated

Hoardr's promise is not merely filtering. The canonical thesis (`docs/VISION.md`, `PRODUCT.md` §1): **"Doomscrolling, fixed."** — **"Free stuff you didn't know you ABSOLUTELY needed."** — **"The whole internet's curb, curated."** That is a *feed experience* promise: serendipity with the junk metabolism removed. And `PRODUCT.md` is explicit that the moat is **the judge** (auditable, evidence-backed verdicts) and the demand graph.

Two structural gaps block that thesis today:

1. **The judge is a bouncer, not a cataloger.** It answers one question — in/out — and throws the rest of what it learns into unqueried JSON blobs. But you cannot build "stuff you didn't know you needed" if the database doesn't know what things *are*. Serendipity, bundles ("4/5 sourced" project wants), collections, facets — all require inventory that is *composable*, and composability requires structured extraction projected into queryable shape.
2. **There is no machinery for changing the judge safely.** `promotedPolicy()` (`packages/core/src/domains/judge/service.ts:312-321`) is a hardcoded fake: every judge run "ensures" a version-1 row with constants compiled into the binary. The `policy_versions` lifecycle (DRAFT → EVALUATING → PROMOTED) exists in schema and is completely unwired. Every judge improvement today is a blind code deploy with no comparison, no shadow evidence, no rollback short of revert.

This plan fixes both as one coherent system: the **judge machinery** — the lifecycle meta-system that keeps the judge honest — and the **catalog substrate** — the extraction/projection layer that makes inventory composable — shipped *through* the machinery as its first real policy evolution. The catalog is the payload; the machinery is what makes shipping it an experiment instead of a gamble.

## 2. The production pipeline today — verified end-to-end trace

Verified in code 2026-12-06. This is what the system actually does; the plan modifies it at marked points.

```
Craigslist post (or first-party post)
   │
   ▼
1. INGEST POLL — cron → GET /internal/ingest-poll
   scrapes sfbay free search HTML, then detail pages per result
   raw HTML capture archived to private R2 (evidence)
   │
   ▼
2. INGEST COMMAND — supply.ingestExternalListings (one big transaction)
   EVERYTHING enters the database — no pre-DB filter exists.
   Junk becomes rows deliberately: rejected listings are evidence.
   Dedupe: exact external-key (update in place, refresh freshness TTL)
   or Tier-2 near-duplicate clustering (title similarity + pHash/dhash;
   image-hash matches are time-unbounded — identical photos are identity
   evidence that does not decay, only title-only matches keep a time guard).
   Attaching to an existing cluster is a giver re-assertion: ACTIVE
   siblings inherit the new observation's fresh_until/last_seen_at window.
   STALE members are untouched — post-level liveness belongs to the
   revalidation sweep, not to association.
   │
   ▼
3. PHOTO PIPELINE (same transaction)
   external images fetched → sharp re-encode → WebP thumb/card/full
   variants in private R2 + thumbhash + perceptual hashes
   │
   ▼
4. JUDGE — inline per listing (same transaction)          ◄── THIS PLAN
   Tier-0: free deterministic pre-filter — five named gates, ALL
           reject-consequence: prompt_injection (regex on text),
           is_supply (WANTED posts), photo_evidence (policy knob:
           missingPhotoAction), location_known (hard input boundary),
           posted_recently (policy knob: maxPostAgeHours — spend-shaping
           on ancient posts). A failed gate kills at zero LLM cost; the
           pre-filter can never hold — HOLD exists only post-model.
           Model-emitted scam/hazard/junk signals never execute: they park the
           listing for human review instead (signal arrays split by origin).
   Cost breaker: daily model spend cap — degrade, never crash
   Tier-1: ONE cheap typed LLM battery (Vercel AI SDK generateObject,
           zero tools, untrusted data wrapped in delimiters)
           — TEXT ONLY. Photos contribute a boolean + count;
             the model never sees the images.
   Decision layer: deterministic code reads typed answers → verdict.
           THE MODEL NEVER DECIDES — it refines category/condition/
           value/confidence; risk signals union, never clear.
   Verdict + full receipt written (every check, every signal)
   │
   ▼
5. CONSEQUENCE (same transaction)
   verdict=reject → status REJECTED, dead, never surfaces
   otherwise      → demand matching runs immediately
   │
   ▼
6. MATCHING — per active want: strict SQL filters (freshness, keeper
   verdict, geo radius, takedown, cluster dedupe) + pgvector semantic
   similarity + strictness threshold → match rows + worth explanations
   │
   ▼
7. UI READ PATHS — clients see OUTCOMES, never process
   feed:    GET /listings (ACTIVE search)
   matches: personal curated inbox (the real product surface)
   public:  /public/listings/:id redacted guest view (signup funnel)
   photos:  signed R2 read URLs
   │
   ▼
8. LIFECYCLE EXITS — crons: fresh_until expiry → STALE;
   revalidation sweep re-fetches source page → GONE if removed
```

**Known holes this trace exposes (each verified):**

- **H1. Extraction trapped in blobs.** `normalizedCategory` and everything else the judge learns lives in `verdicts.structured_attributes_json` / receipt jsonb. Nothing queries it. `listings.category` — the one queryable category column — is untrusted source noise the judge never corrects.
- **H2. No taxonomy.** Category is a free-form string; the model can emit "couch"/"sofa"/"sectional" inconsistently. Flexible presentation is impossible over inconsistent strings regardless of model quality.
- **H3. The judge is blind.** Tier-1 inputs are text-only (`judge/service.ts` battery input: title/description/category/neighborhood/price). Photos — the primary information carrier in free listings — contribute only `hasPhotoEvidence` and a count. Vision is the documented Tier-2 escalation in `PRODUCT.md`'s spend ladder; not this plan, but the schema must not obstruct it.
- **H4. needs_review limbo.** `missingPhotoAction: "needs_review"` + `requireTier1ForKeeper` mean photo-less or unconfirmed listings pile into needs_review — still ACTIVE, still matched — and *nothing ever rescues or re-examines the pile*. Unowned hole; §7-C5 assigns it.
- **H5. Policy is compiled constants.** See §1-2. No lifecycle, no shadow, no rollback.
- **H6. Static thin corpus.** 37 hand-written fixtures, never growing. A frozen corpus fossilizes; the judge drifts past it.

## 3. Target architecture — the spiral around the pipeline

The pipeline is a straight line. The machinery is a spiral around it. It never sits *in* the request path except where marked.

```
                  ┌──────── OFFLINE, ZERO COST ────────┐
                  │  GOLDEN CORPUS (35 → 100+ fixtures) │
                  │  regression backcheck cron          │
                  └───────▲──────────────┬─────────────┘
                          │ hard cases   │ alarm if PROMOTED
                          │ mined up     │ regresses
   PRODUCTION             │              ▼
   ─────────              │      ops notification (durable row)
   ingest → judge ────────┤
   under PROMOTED    ┌────┴─────────────────────────┐
   policy (read      │ policy_versions              │
   from DB, M1)      │  v1 PROMOTED   → production  │
      │              │  v2 EVALUATING → shadow lane │
      │              │  v3 DRAFT      → offline only│
      │              └──────────────────────────────┘
      ├─► verdict → REJECTED / matching / catalog write-back
      │
      └─► SHADOW LANE (post-commit async, deterministic ~15% sample)
          same listings re-judged under EVALUATING candidate
          zero user-visible effect, budget-capped, yields first
                    │
                    ▼
   CONTINUOUS READ-BACK (cron, cheap SQL): drift signals —
   keeper rate, confidence distribution, needs_review pile,
   degraded frequency, category-mix shift
                    │
                    ▼
   HUMAN DECISIONS (the only write access to policy):
   compare golden+shadow evidence → promote / reject / rollback
   label mined cases → corpus grows → evaluations sharpen
```

## 4. The catalog substrate — what the judge must extract

The judge becomes a **cataloger**: every listing emerges as a structured catalog entry where the verdict is one bit of a richer record. Five extraction dimensions:

**D1. Canonical category — taxonomy first.** The deep problem is consistency, not intelligence. Solution is structural: the taxonomy is a **zod enum in the battery output schema**, and because Tier-1 uses validated structured output (`generateText` + `Output.object` in the installed AI SDK 7), the model *physically cannot* answer outside the vocabulary. Shallow two-level taxonomy, shaped by what free stuff actually is:

```
furniture.seating     sofa, chair, sectional, recliner, stool, bench
furniture.sleeping    bed frame, mattress, crib, futon
furniture.storage     dresser, bookshelf, wardrobe, cabinet, shelving
furniture.surface     desk, dining table, coffee table, nightstand
appliance             kitchen, laundry, climate, other
electronics           computer, display, audio, camera, other
baby-kids             gear, toys, clothing-lot
outdoor               bike, garden, sports, patio, tools
home-goods            decor, kitchenware, bedding, lamp, rug
materials             moving boxes, lumber, soil, scrap, fixtures
miscellaneous         ← the honesty valve: the model is REWARDED for
                        using it rather than forcing false precision
```

Taxonomy lives in `packages/contracts` — it is consumer-facing (wants, feeds, filters reference it). Design notes: `miscellaneous` is load-bearing (a taxonomy without an honest exit manufactures confident garbage); `mattress` is deliberately visible because used-mattress hygiene tolerance is a *policy knob* the taxonomy must make expressible.

**D2. Physical attributes.** Condition grade (exists) plus: size-class/dimensions when stated or inferable (**"fits in a car" vs "needs a truck"** — arguably the most decision-relevant fact about free furniture), material (solid wood vs particle board is a quality chasm), completeness (missing parts, disassembled), quantity shape (single item vs lot/bundle/pile — free stuff is often *piles* and a lot is a different product than an item).

**D3. Logistics attributes — the free-stuff-specific dimension nobody models.** Curb alert vs coordinated pickup; "must go by Sunday" urgency deadlines (moving-out is *the* recurring pattern); carry difficulty/stairs. Logistics feasibility is half of "worth it" for a recipient — currently it is not data at all.

**D4. Provenance signals.** Brand detection (IKEA vs Crate & Barrel vs no-name — deterministic dictionary in Tier-0 for free, model refines), era/style (mid-century — the recurring treasure pattern), original-price hints.

**D5. Risk layer** — scam/hazard/junk/injection — unchanged in mechanism, now recorded into the richer record.

Tier division of labor (spend-ladder faithful — `PRODUCT.md` §2):

```
Tier-0 free deterministic              Tier-1 one cheap typed call
  brand dictionary                       canonical category (enum)
  dimension/quantity patterns            attributes + completeness
  "curb alert"/"must go" phrases         logistics extraction
  injection veto                       condition + value + confidence
  photo presence/count                   synthesis across ambiguity
```

Same cost shape: zero or one cheap call per listing — bigger output schema, marginal token increase.

## 5. The projection layer — manipulation-ready inventory

Extraction is worthless until projected. This is what "different ways to manipulate listings in our database" means concretely. Write-truth (listings/verdicts) is untouched; everything feed-facing is derived projections computed once at judge time so queries stay cheap forever:

- **P1. Catalog write-back** — the production verdict's extraction projects onto the listing: `canonical_category`, `subcategory`, `attrs` jsonb (size-class, material, logistics flags, quantity shape), indexed (btree on category, gin on attrs). Which verdict projects? **The promoted policy's** — the catalog says whatever production believes; new verdicts re-project, history is never rewritten.
- **P2. Value projections** — value density (estimated value ÷ logistics effort — the same $650 sofa is a different product 0.8mi-away-fits-in-car vs needs-truck), scarcity class (bikes/mid-century evaporate in minutes; moving boxes are eternal), freshness heat.
- **P3. Composition hooks** — bundle affinity metadata (crib + changing table = nursery kit) so VISION's project-scale wants ("4/5 sourced") become expressible. v1 is the metadata shape only — bundle *assembly* is later product work.
- **P4. Rejected listings keep full extraction** — rejection is a visibility decision, never evidence destruction. Rejected rows are corpus negative examples, drift baselines, shadow comparators.

**Non-goal honesty:** feed experiences themselves (collections, rhythm, serendipity sequencing) are downstream product work, not this plan. This plan makes them *possible*; they are impossible every day the substrate doesn't exist.

## 6. The machinery — five mechanisms

### M1. Data-driven policy resolution (the keystone — do first, alone)

`promotedPolicy()` → `resolveProductionPolicy()`: read the single PROMOTED row for domain `judge`; its validated `configJson` is the decision configuration.

- **Exactly one PROMOTED per domain, enforced structurally**: partial unique index `WHERE status = 'PROMOTED'` on (domain). **Verify early whether drizzle-kit push expresses partial indexes**; if not, raw-SQL migration escape hatch is acceptable for this one index — decide at implementation, record the answer here.
  - **Implementation decision (2026-12-05): drizzle-kit push DOES express partial indexes; no raw-SQL escape hatch is needed.** Evidence: official Drizzle index docs expose ``.where(sql`...`)`` on `index`/`uniqueIndex`; installed `drizzle-orm@0.45.4` types include `IndexBuilder.where(condition: SQL)`. Empirical dev-lane proof with installed `drizzle-kit@0.31.11` against a temporary empty database on an ephemeral dev Neon branch: `push --force` printed and applied `CREATE UNIQUE INDEX "policy_versions_one_promoted_test" ... ("domain") WHERE status = 'PROMOTED'`; `pg_indexes.indexdef` then read `CREATE UNIQUE INDEX policy_versions_one_promoted_test ON public.policy_versions_partial_test USING btree (domain) WHERE (status = 'PROMOTED'::text)`. The temporary database and ephemeral branch were deleted. PostgreSQL's partial-index documentation explicitly supports unique indexes over only rows satisfying a predicate.
- **Seed compatibility**: migration seeds version 1 PROMOTED with today's exact `DEFAULT_JUDGE_POLICY_CONFIG` values — bit-identical behavior at cutover. The constant survives only as seed source + documented emergency shape, never runtime authority.
- **Fail closed**: zero/ambiguous/invalid config → deterministic-only needs_review, never permissive guessing. `configJson` zod-validated at read time with a `configVersion` field for evolution.
- **Verification**: bit-identical proof — same fixture inputs → byte-identical verdicts pre/post cutover.

### M2. Promotion CLI (lifecycle as tooling)

Lane-guarded scripts (default dev per AGENTS.md): `eval:policy create|evaluate|compare|promote|rollback`. Create = DRAFT copied from incumbent with validated key=value patches (never hand-written JSON). Evaluate = offline golden harness against the DRAFT (zero cost), metrics immutably written to `metrics_json`. Compare = per-category deltas, flipped fixtures by id, asymmetric cost highlighted (false keepers waste user time; false rejects silently lose inventory). **Promote hard-requires**: golden agreement ≥ incumbent, zero injection-outcome-improvements, zero schema failures, shadow divergence attached when present — then the atomic demote+promote transaction with audit line. Rollback repromotes a prior version in seconds because policy is data. Plain scripts for one operator — no wizardry.

  - **Implementation decisions (2026-12-06):** the CLI is `scripts/lane/eval-policy.ts` because root `package.json` is outside this plan's ownership. Offline `evaluate` leaves a candidate in DRAFT; EVALUATING remains reserved for shadow activation when M3 lands, while `promote` accepts either DRAFT or EVALUATING golden-clean candidates. The pre-machinery seeded incumbent had no golden artifact, so `evaluate` has a one-time bootstrap exception for the current PROMOTED row only; the artifact is marked `incumbentBootstrap: true` and remains immutable like every other golden artifact. "False reject" comparison cost means expected keeper → any non-keeper outcome, because needs_review inventory is also invisible to the keeper-only production read path.

### M3. Shadow evaluation — async, sampled, expendable

**Design refinement vs. naive inline shadowing:** Tier-1 calls already happen inside long ingest transactions (network calls holding DB transactions — existing pattern, already questionable). Inline shadowing would double that exposure for the *expendable* half of the system. Instead: **post-commit async shadow pass** — a sweep picks up recently-ingested listings, applies the deterministic sample (hash of listing id — same sample computable anywhere, zero coordination), judges sampled listings under the EVALUATING candidate in small separate transactions. Evidence arrives minutes late — irrelevant for policy comparison. Shadow counts against the same daily cost breaker but **yields first**: the breaker check becomes two-tiered, production-first; this is the only genuinely fiddly logic in the plan. Shadow verdicts write under the candidate's `policy_version_id` (schema already keys verdicts by it) with **zero user-visible effect** — no statuses, no matching, no projections. One EVALUATING candidate at a time. Divergence report = candidate-vs-incumbent disagreements on identical real listings — evidence golden fixtures cannot provide.

### M4. Drift backcheck — continuous, never remembered

New cron (same CRON_SECRET internal-worker pattern as the existing six): (a) **regression backcheck** — replay the golden corpus against current PROMOTED offline every tick, catching silent model/dependency drift; failure writes a durable ops notification row, **never auto-rolls-back** — machines alarm, humans decide; (b) **world-drift signals** — windowed SQL over verdict distributions: keeper/reject/needs_review rates, degraded frequency, confidence histograms, category-mix shift, cost/day. Configurable bands, same notification path. (If plan 12's journal exists when this lands, read it; window queries work fine meanwhile.)

  - **Implementation decisions (2026-12-07):** regression backcheck runs hourly at minute 23 as `/v1/judge/internal/regression-backcheck` using the existing legacy `crons` + `CRON_SECRET` internal-worker pattern, matching the six established jobs. The current Vercel Schedules guidance prefers private function triggers for greenfield schedules, but this plan explicitly requires the established worker pattern; migration of all cron paths to private schedule functions is separate platform work. The canonical golden corpus/replay harness moved into `packages/core/src/domains/judge/` because the API dependency DAG cannot import `packages/evals`; `packages/evals` now re-exports the same machinery as its compatibility surface. The backcheck compares deterministic replay results and metrics exactly against the current promoted row's immutable artifact for the current corpus (`metrics_json.goldenByCorpus[hash]`, with legacy `metrics_json.golden` accepted only when its hash matches); missing, malformed, wrong-policy, or wrong-corpus evidence fails closed. Failure writes `ops.judge_regression_detected` through the command-receipt + outbox path and never mutates policy state or rolls back. Alarm idempotency is `judge-regression-alarm-<result-fingerprint>-<utc-day>`: a persistent identical regression produces at most one durable ops row per UTC day, while materially different evidence alarms immediately. Because the replay is fixture-backed and zero-cost, it proves deterministic decision/config/schema/replay drift; it is not a live-model semantic quality probe — shadow/world-drift evidence covers production behavior separately. The founder approved a one-entry additive ownership exception for `apps/api/vercel.json`.

  - **M3 implementation decisions (2026-12-07):** the shadow pass is post-commit and async: `/v1/judge/internal/shadow-sweep` is internal-worker-only and also rides the existing hourly judge maintenance cron invocation rather than adding a second unauthorized `vercel.json` ownership exception. The independent endpoint remains manually invocable with bounded `limit`/`lookbackHours` when denser dev evidence is needed. Workflow is intentionally not introduced: the sweep is a small cron batch, not a multi-step durable execution. Exactly one EVALUATING candidate is enforced structurally by a partial unique index and operationally by `eval-policy activate-shadow`/`reject-shadow`; activation requires valid current-corpus golden evidence first. Sampling is deterministic (`sha256("judge-shadow-v1:<listing-id>")`, default 15%) and coordination-free. Shadow rows write only verdict/receipt rows under the candidate policy id in small separate transactions; the sweep never calls status mutation, matching, projection, notification, or public outbox paths. Candidate metrics gain a regenerable `metrics_json.shadow` aggregate snapshot by atomic `jsonb_set`; immutable golden artifacts are not rewritten. Production-first cost yield uses two tiers: shadow may use at most 20% of the candidate daily cap and also yields when the shared total daily breaker is reached; if the breaker trips mid-race, the candidate throws before writing a degraded shadow verdict. Dev-lane smoke proof: unauthenticated sweep 401, internal sweep 200, candidate `pol_1450ae171fec699d` wrote a real catalog-enabled verdict for `lst_shadow_smoke_1` (`needs_review` incumbent → `keeper` candidate, catalog extraction present, model cost 337 micros), divergence artifact comparedCount=1/divergenceCount=1, while listing status stayed ACTIVE, matches stayed 0, and listing-related outbox rows stayed 0. During smoke a postgres.js v4 `sql.json` parameter object triggered a crypto type error in the API runtime even though the same shape worked in a lane script; the route therefore sends `JSON.stringify(artifact)::jsonb`, which is simpler and version-stable.

  - **M4 world-drift implementation decisions/evidence (2026-12-07):** world drift is a pure core evaluator over two windows of production verdicts for the current PROMOTED policy: the trailing 24 hours versus the preceding seven days. Each window summarizes keeper/reject/needs_review rates, degraded or cost-breaker Tier-1 frequency, confidence histogram buckets, canonical top-level category mix, and model cost in the current day; small windows return `insufficient_evidence` rather than manufacturing either confidence or alarm. The endpoint computes those distributions in Postgres with conditional aggregate/filter queries rather than a row-capped application-side scan; `rowCount` is the exact sum of current-window and baseline-window verdicts. Direct dev SQL smoke of the same aggregate queries succeeded with 1,384 current rows, zero baseline rows, five confidence-bucket rows, and eight category rows. Default bands are sample count 20, verdict-rate shift 0.2, degraded rate 0.05, confidence/category total-variation shift 0.25, and cost 4,000,000 micros/day. The pure evaluator accepts config overrides, and the internal manual endpoint exposes bounded `driftMinSample`, `driftMaxVerdictRateShift`, `driftMaxDegradedRate`, `driftMaxConfidenceHistogramShift`, `driftMaxCategoryMixShift`, and `driftMaxCostMicros` query overrides; the unattended hourly cron intentionally uses the conservative defaults rather than ambient operator input. `/v1/judge/internal/world-drift-check` is internal-worker-only and also rides the existing hourly regression-backcheck invocation after rescue and before shadow spend, so no additional `vercel.json` ownership exception was needed. Failure writes `ops.judge_world_drift_detected` through command-receipt + outbox with `actionRequired: human_review` and `autoRollback: false`; idempotency is `judge-world-drift-alarm-<result-fingerprint>-<utc-day>`. Dev proof on the deployed worker: unauthenticated probe 401, internal probe 200. Because the catalog policy was only hours old, the truthful result was `insufficient_evidence` with 1,370 current rows and a zero-row baseline rather than a fake pass. A synthetic band probe (`driftMaxCostMicros=0`) failed as designed on 374,135 micros of current cost, wrote event `evt_ace62957-81b8-4af2-a0ce-19fb2ea6ffab` and completed receipt `receipt_f1e6608c-afaf-4804-9e0b-6cba6eb479c4` with key `judge-world-drift-alarm-ab849e60b0138ac5-2026-12-06`; an immediate identical probe returned the same event with `alarmReplayed: true`. Integrated cron proof after the transcript: regression backcheck passed 46/46 with zero mismatches while returning rescue, world-drift, and shadow sections in one response. Final API deployment proof passed at revision `33f41ea755d3`; on that exact deployment the world-drift endpoint again returned 401 unauthenticated and 200 internal, with canonical top-level category counts (for example furniture 393, miscellaneous 707) and honest `insufficient_evidence` because the baseline window still had zero rows.

### M5. Corpus growth loop — production mines itself

Mining query surfaces hard cases: low-confidence keepers (within 0.1 of threshold), unrescued needs_review older than N days, expired-unclaimed keepers (weak negative evidence), shadow divergences (strongest signal). `eval:corpus export` → fixture-shaped drafts; **human labeling stays human** — the judge never grades its own homework (twenty minutes of founder labeling beats any auto-label circularity); `eval:corpus ingest` validates into the corpus. Trajectory: 37 → 100+ with per-category minimums so rare categories don't starve. Volume honesty: dev-lane supply is thin — early growth comes mostly from shadow divergences and deliberate adversarial authoring, not mining.

  - **M5 corpus-loop implementation decisions/evidence (2026-12-07):** the lane-guarded tooling is `scripts/lane/eval-corpus.ts` because root `package.json` remains outside ownership. `export` mines the four plan surfaces from the current PROMOTED production policy: low-confidence keepers within 0.1 of threshold, unrescued needs_review older than a bounded age option (default 72 hours), expired-unclaimed keepers, and incumbent/candidate shadow divergences. Shadow divergences are prioritized first because they are the strongest evidence, followed by unrescued limbo, expired-unclaimed keepers, then low-confidence keepers; ties use newest judgment first. Export writes fixture-shaped drafts with listing evidence, strict catalog-shaped canned Tier-1 answers prefilled from receipts, suggested expectations, and `TODO(human-label)` notes. Those suggestions are not labels: `humanReviewedBy` and `humanReviewedAt` are emitted as null, and ingest mechanically refuses the file until a human fills them. Ingest then validates strict batch/fixture shape, schema-valid typed answers, unique mined ids, human-labeling provenance notes, injection-expansion constraints (a human-authored sanitized baseline is required), and offline replay agreement through the real golden harness before writing. Approved fixtures are generated into `packages/core/src/domains/judge/golden-corpus-supplements.ts`; base fixtures remain immutable in `golden-corpus.ts`, and corpus hashes change only when reviewed supplements actually land. The eval invariant already enforces every category at minimum four fixtures and at least five prompt-injection fixtures; the total ceiling was raised from 60 to 150 so the 100+ growth trajectory is mechanically possible while replay remains bounded. Shadow divergences are mined both from a live EVALUATING candidate and from durable `metrics_json.shadow` artifacts after the candidate leaves EVALUATING, because human labeling normally happens after promotion/rejection rather than during the few minutes of shadow activation. Dev proof: a three-draft export produced only low-confidence keepers when using the default age; a broad 100-draft/one-hour export surfaced 61 low-confidence keepers and 39 unrescued needs_review rows; priority proof with limit 10 selected 4 durable shadow divergences first, then 6 unrescued needs_review drafts. Unreviewed ingest exited 1 with the required human-review refusal. A reviewed-metadata dry run validated three fixtures through schema and offline replay, reporting resulting corpus count 49 and writing nothing without `--write`. No production-mined fixture was ingested in this step because the plan deliberately keeps labeling human.

## 7. The catalog track — first real policy evolution

Sequenced after M1/M2, exercising the machinery end-to-end on something real:

- **C1. Taxonomy in contracts** (zod enums — `packages/contracts/src/domains/catalog.ts`): category tree, extraction types, projection types. This is the plan's declared contract-opening.

  - **Implementation decisions (2026-12-07):** machine enum tokens use snake_case (`bed_frame`, `moving_boxes`, `baby_kids`, `home_goods`) rather than display whitespace/hyphens; display labels are downstream presentation. `CatalogItemTypeSchema` is a single exhaustive leaf enum such as `furniture.seating.sofa`, not separate category+subcategory fields in the model output, so structured output physically cannot pair a category with an incompatible subcategory. `classifyCatalogItemType` derives the two projection columns (`canonical_category`, `subcategory`) from that leaf. `miscellaneous` deliberately has no subcategory; forcing one would defeat the honesty valve. Extraction records are strict, total, typed evidence objects: every extraction question is answered, `unknown` is explicit for bounded enums, and nullable scalar facts use `null` when absent/unproven. Projection attrs are deliberately sparse jsonb: absent keys mean unknown/not evidenced, so cheap filters do not have to distinguish uncertainty representations. Value-projection contracts own units and bounds, while the C3 projector owns exact formulas; composition v1 is metadata shape only. `packages/contracts/src/index.ts` remains outside ownership and unchanged. The deep package export does not reliably resolve extensionless TypeScript source in the repo's plain `tsx` runtime (`@hoardr/contracts/domains/catalog` failed module resolution empirically), so `domains/judge.ts` re-exports `./catalog.js`; because the root index already exports the judge domain, consumers use the normal root contracts surface. To keep this acyclic, `catalog.ts` must never import `judge.ts`; shared primitives belong in lower-level contract modules if a future need appears. A future standalone contract-surface PR may replace this with a direct root index export when that file is in scope.
- **C2. Battery schema extension**: Tier-1 output gains the §4 dimensions; enum-constrained category. Tier-0 gains the free deterministic extractors (brand dictionary, dimension/curb/deadline patterns). Corpus extended with fine-category fixtures.

  - **Implementation decisions (2026-12-07):** catalog extraction is policy-gated by the optional boolean `catalogExtractionEnabled`; absent/false preserves the pre-catalog core battery and true enables the catalog battery. This makes C2 real DRAFT policy content rather than an uncontrolled code deploy: the same binary can run incumbent and candidate behavior side by side. The full battery and core battery are separate strict zod schemas. The installed `ai@7.0.188` structured-output documentation uses `generateText` + `Output.object`; the deprecated `generateObject` path is not used. When the flag is false, the gateway uses the legacy core schema/system prompt/token ceiling (`normalizedCategory` included, 800 max output tokens) and the service strips/ignores catalog output entirely — receipts and verdict structured attrs do not surface `catalogExtraction`; when true, the model classifies into authoritative enum-constrained `CatalogItemTypeSchema` (optional legacy `normalizedCategory` is compatibility metadata only) and deterministic high-precision Tier-0 evidence (brand dictionary, dimensions, curb/porch/delivery, deadline, carry crew, stairs, quantity shape, completeness) wins over model synthesis only for the exact facts it proves. Brand regexes require distinctive brand+product context so ordinary words such as apple crates or a trek across town do not become provenance facts. Harness agreement now includes catalog extraction expectations as well as verdict agreement, so extraction regressions cannot hide behind unchanged verdicts. The corpus grew intentionally from 35 to 46 fixtures (`catalog_extraction` coverage plus fine-category expectations), so its hash changed from `d55c70c24bcd393e` to `e6b40a5150018f4d`. Golden evidence is therefore additive and corpus-keyed: first-run artifacts still occupy immutable `metrics_json.golden`, while every artifact is also stored under immutable `metrics_json.goldenByCorpus[hash]`; evaluation never overwrites an existing same-corpus artifact, compare/promote select evidence for the current corpus, and the backcheck uses the same selection rule. Dev-lane proof: because the disabled-policy receipt semantics were finalized after the first corpus rebaseline, the identical incumbent config was evaluated correctly as v5 `pol_c8627280e4823617` and promoted over v1 with zero verdict flips; v5 agrees 27/46 (58.7%, extraction agreement 0/19) precisely because catalog evidence is correctly absent under the core policy. The direct dev backcheck passes for v5 with zero mismatches. DRAFT v4 `pol_1450ae171fec699d` (`catalogExtractionEnabled=true`) evaluates at 46/46 agreement (100%, extraction agreement 19/19), zero schema failures, zero injection outcome improvements, zero verdict flips, and zero asymmetric-cost deltas. That candidate remains DRAFT pending M3 shadow evidence and C3/C4.
- **C3. Write-back + projections**: schema additions (§5-P1), projection logic in the verdict-consumption path, backfill for existing ACTIVE listings via re-judge through the new policy (natural — new policy version means new verdicts).

  - **Implementation decisions (2026-12-07):** listings gain additive `canonical_category`/`subcategory` text columns, sparse `attrs` jsonb defaulting to `{}`, and a nullable `catalog_projection` jsonb aggregate containing the schema-validated value/composition projection; indexes are btree on `canonical_category` and gin on `attrs`. The duplicated top-level category columns exist solely for cheap indexing/filtering, while `catalog_projection` preserves the exact derived object including value and composition hooks. Supply remains the single writer of listing rows: the judge computes a pure `CatalogProjection`, and the verdict-consumption routes call `SupplyService.writeCatalogProjection` inside the same transaction. Production ingest, first-party creation, and operator re-judge without an explicit policy override project forward; explicit candidate-policy manual judgments and M3 shadow judgments never project. A verdict with no catalog extraction writes `undefined`, deliberately clearing the projection columns — policy flip re-projects forward without rewriting verdict/extraction history. Write-back happens before rejection consequences, so rejected listings retain whatever extraction the production verdict contains. Projection attrs omit unknown/unproven facts. Logistics effort is absent when every logistics input is unknown; when some logistics evidence exists, unknown size uses a neutral 0.4 prior and evidenced crew/stairs/pickup adjustments are additive, clamped to [0,1]. Value density is fair-value dollars divided by max(effort,0.1). Freshness heat is the remaining fraction of the listing freshness window. Scarcity v1 is the deliberately small plan-derived heuristic: bikes and mid-century pieces are scarce/fast-moving; moving boxes, soil, and scrap are abundant/slow-moving; miscellaneous is unknown; everything else normal. Composition v1 writes only bundle affinity keys. Backfill tooling is `scripts/lane/rejudge-catalog-projections.ts`: lane-guarded, dry-run by default, `--apply` invokes the production `/v1/judge/commands/judge-listing` path without a policy override for existing ACTIVE listings, with idempotency keys scoped by lane/promoted-policy/listing. It is intentionally not run in apply mode against catalog content until the catalog policy is promoted in C4. Dev schema push applied the four columns and two indexes (plus the pre-existing oauth default drift statement); rollback-only SQL smoke proved a real catalog verdict projection writes exact category/attrs/aggregate shape and rolls back cleanly without persisting candidate-policy state. A second rollback-only service-level policy-flip smoke seeded candidate projection state, replayed the promoted non-catalog verdict with zero model spend, proved the write cleared category/subcategory/attrs/aggregate forward, and rolled back without persisting either state. Founder-approved minimal ownership exception: implementing the supply-owned write required additive `writeCatalogProjection`/`updateCatalogProjection` surface in `packages/core/src/domains/supply/service.ts` and `apps/api/src/realtime/sql-supply-repository.ts`; direct SQL in routes or judge writes to `listings` would violate the single-writer architecture.
- **C4. Ship through the machinery**: DRAFT → evaluate → compare → shadow → promote. The full cycle on real behavior change is the machinery's proof of life.

  - **Implementation evidence (2026-12-07):** the dev API carrying the C3 write-back/runtime machinery was deployed and health-proved at revision `4ff1faf689e3` before promotion. Because the internal-worker sender gate accepts the established cron credential when `CRON_SECRET` is configured, lane worker scripts prefer `CRON_SECRET` and fall back to `INTERNAL_WORKER_TOKEN`; unauthenticated shadow/backcheck probes still return 401. Eight production-policy re-judges first proved the incumbent catalog-disabled path wrote no catalog columns. The live shadow sweep then compared 9 incumbent/candidate judgment pairs with zero errors and zero user-visible writes: 6 agreed and 3 diverged (`needs_review→reject` for free books, `keeper→reject` for used posts, and the deliberate smoke fixture `needs_review→keeper`); those divergences are preserved in `metrics_json.shadow` and copied into the promotion audit rather than silently hidden. Golden comparison for corpus `e6b40a5150018f4d` was mechanically clean: agreement 58.7% incumbent → 100.0% candidate, catalog extraction 0% → 100%, zero verdict flips, zero false keepers, zero false rejects, zero injection-outcome improvements, and zero schema failures. `promote pol_1450ae171fec699d` succeeded atomically at `2026-12-06T18:37:43.480Z`, demoting `pol_c8627280e4823617`; rollback/repromotion proof then demoted v4 back to v5 at `18:45:18.979Z` and restored v4 at `18:45:30.904Z`. Lifecycle semantics are intentional: once a candidate has been ROLLED_BACK, `rollback <id>` is the repromotion path and `promote` refuses it (`promote expects a DRAFT or EVALUATING candidate`). Full dev-lane backfill through production `/v1/judge/commands/judge-listing` selected and completed all 1,213 initially ACTIVE listings with zero failures under `pol_1450ae171fec699d`: 618 keeper, 467 needs_review, 128 reject; all 1,213 selected rows have canonical category and catalog projection columns populated, and 1,097 have non-empty sparse attrs. Concurrent production ingest increased the final projected-row count to 1,242, all whose latest verdicts are under the catalog policy (629 keeper, 483 needs_review, 130 reject at measurement time). The post-repromotion regression backcheck passed against corpus `e6b40a5150018f4d`: 46 fixtures, agreement/replay mismatch count zero. Rich end-to-end examples include `lst_48c66661-6be7-4c8c-8127-497b18811f36` (`furniture.storage.bookshelf`, truck-required solid-wood pair, deadline text preserved) and `lst_a0eb887e-1e47-4fb8-a380-362643bbd859` (`furniture.surface.dining_table`, dimensions/logistics attrs plus dining bundle affinity). These rows demonstrate extraction escaping the verdict blob into indexed columns, but they are evidence of machinery correctness, not a claim that v1 extraction semantics are final product quality.
- **C5. needs_review rescue sweep** (closes hole H4): periodic re-judge of needs_review listings — photo arrival, gateway recovery, and now richer extraction change outcomes. Sweep cadence rides existing cron pattern; rescue emits normal verdict flow.

  - **Implementation decisions/evidence (2026-12-07):** the verdict table enforces one current verdict per listing+policy, so an ordinary same-policy call correctly replays and can never rescue limbo. Rescue therefore uses an explicit internal-only `recompute` service path; it atomically replaces the current verdict/receipt pair inside the command transaction. This does not bypass auditability: every rescue runs through `runDomainCommand`, so the full new verdict/receipt response, idempotency key, input hash, and `judge.listing_judged` outbox payload are durably preserved in command receipts/outbox history. Manual `/commands/judge-listing` remains non-recomputing; M3 shadow judgments never use this path. Selection compares current `image_keys` count with the photo count captured in receipt `evidence_refs` rather than trusting `updated_at`, because catalog projection write-back itself touches `updated_at` and would otherwise create a permanent self-rescue loop. Priority is deterministic: photo-evidence changes first, then degraded/cost-breaker gateway recovery, then oldest aged limbo. Time-based retries default to six hours (`intervalHours`, bounded 1–336); batch size defaults to five (`limit`, bounded 1–25) so the hourly cron cannot spin or monopolize Tier-1 cost. The sweep runs before shadow evaluation inside the existing hourly `/v1/judge/internal/regression-backcheck` invocation — production rescue strictly precedes candidate spend — and is also manually invocable at `/v1/judge/internal/needs-review-rescue`; no new `vercel.json` cron entry or ownership exception was needed. Each selected listing emits the normal `judge.listing_judged` event with additive rescue metadata, recomputes catalog projection write-back, and applies normal reject consequences. Dev deployment proof passed at revision `75adcfbc6682c7cd80f6ab32b3f839985cb713b8e`. Smoke evidence: unauthenticated rescue probe 401, internal probe 200. First live batch recomputed two photo-changed listings (one completed Tier-1, one correctly captured `degraded` gateway state), with old verdict rows replaced and projections preserved. A five-item live batch then rescued `lst_c68139a0-e722-4f38-840e-38770d7c7919` (`Free-leather sofa couch`) from needs_review to keeper: exactly one verdict row for the listing+promoted policy remained, the outbox payload carried `rescue: true` plus prior/new verdict ids, and write-back populated `furniture.seating/sectional`, leather/truck/crew/curb/dimension attrs, and the corresponding value projection. Integrated cron proof: the hourly regression-backcheck invocation returned `status: passed`, corpus 46/46 with zero mismatches, rescue completed with poolCount=500/eligibleCount=25/processedCount=5/rescuedCount=1/errors=0, and shadow reported `no_evaluating_candidate` with `userVisibleWrites: false`.

**Explicitly deferred — Tier-2 vision:** the spend ladder's escalation rung (`PRODUCT.md`) — photo understanding, frontier-model hard cases. Real design work justified only when shadow/drift data shows Tier-1 struggling. Hooks must not obstruct: battery schema versioning, cost-breaker shape. Mentioned here so nobody thinks it was forgotten.

## 8. Execution order

```
1. M1 resolution + seed migration     ← keystone, alone, bit-identical proof
2. M2 promotion CLI                   ← additive tooling, comparison machinery
3. M4 regression backcheck cron       ← nearly free, guards everything after
4. C1 taxonomy contracts              ← pure design, everything downstream reads it
5. C2 battery + extraction upgrade    ← as DRAFT policy content + corpus fixtures
6. M3 async shadow pass               ← now there's something worth shadowing
7. C3 projections + write-back        ← extraction escapes the blob
8. C4 promote the catalog policy      ← full machinery cycle, proof of life
9. C5 needs_review rescue             ← limbo closes
10. M4 world-drift + M5 corpus loop   ← continuous layer completes
11. live dev transcript               ← full cycle artifacts, closing evidence
```

Steps 4–5 reorder after 3 deliberately: the catalog upgrade is the first content the machinery ships, so the machinery skeleton must exist first — but shadow engineering (6) benefits from watching the catalog candidate specifically, so it lands just before it.

### Step-11 live dev transcript evidence (2026-12-07)

The closing full-cycle transcript ran in the dev lane with a byte-for-byte config copy of catalog policy `pol_1450ae171fec699d`, so lifecycle transitions could prove machinery without changing decision configuration:

1. `create` produced DRAFT `pol_c653a53589907bf2` (version 6), copied from `pol_1450ae171fec699d` with zero patches.
2. `evaluate` wrote immutable golden evidence for corpus `e6b40a5150018f4d`: 46 fixtures, agreement 1, zero injection-outcome improvements, zero schema failures.
3. `activate-shadow` moved it to EVALUATING. The live sweep processed 10 real sampled listings, zero errors, 2,751 micros of candidate model cost, and `userVisibleWrites: false`. Listing-status counts, match count 4,955, and `judge.listing_judged` outbox count 1,243 were byte-for-byte unchanged before/after; the only writes were 10 candidate-policy verdict/receipt rows. The artifact compared 10 pairs and found 1 divergence (`lst_85ebf36c-d16a-43d8-a907-4667eb11e63e`, incumbent needs_review/0.6 → candidate keeper/0.7). Because the configs were identical, this is real live-model nondeterminism evidence — exactly the kind of evidence golden fixtures cannot provide — and it was preserved in `metrics_json.shadow` and copied into the promotion audit.
4. `compare` was mechanically clean: every category 100.0% → 100.0%, zero false keepers, zero false rejects, zero injection improvements, zero schema failures, zero flipped fixtures.
5. `promote` succeeded at `2026-12-06T20:18:03.621Z` (`pol_1450ae171fec699d` → `pol_c653a53589907bf2`) with the 10/1 shadow artifact attached.
6. `rollback pol_1450ae171fec699d` restored the original at `20:18:18.692Z`; `rollback pol_c653a53589907bf2` proved repromotion at `20:18:21.842Z`; one final restore rollback returned the original catalog policy at `20:18:24.718Z`. Final state: `pol_1450ae171fec699d` PROMOTED with 7 lifecycle entries, `pol_c653a53589907bf2` ROLLED_BACK with 4 lifecycle entries. The durable lifecycle rows are the transcript artifacts.
7. Post-transcript live regression backcheck returned HTTP 200/`passed` for `pol_1450ae171fec699d`, corpus `e6b40a5150018f4d`, 46 fixtures, zero mismatches, with rescue completed, world drift reporting honest `insufficient_evidence`, and shadow reporting `no_evaluating_candidate`.

## 9. Verification gate

- `pnpm check:types`, `pnpm check:boundaries`, `pnpm test:unit`, `pnpm eval:regression` green throughout — the harness is the instrument being extended; a broken instrument proves nothing.
- **Bit-identical cutover**: production verdicts identical pre/post M1 for identical inputs.
- **Refusal proof**: promotion mechanically refuses a regressed candidate — the negative test is the feature.
- **Shadow isolation proof**: zero user-visible effect (statuses/matches/notifications unchanged) with an EVALUATING candidate live; cost-cap proof that shadow yields under budget pressure.
- **Extraction quality proof**: per-category agreement on the extended corpus meets or exceeds incumbent; category enum conformance is structural (schema-invalid outputs cannot parse — test proves the battery rejects them).
- **Projection correctness**: catalog write-back reflects promoted verdict extraction exactly; policy flip re-projects forward without rewriting history.
- **Live dev transcript** (step 11): create → shadow → compare → promote → rollback → repromote with artifacts.

## 10. Explicit non-goals

- No Tier-2 vision/escalation implementation — hooks only.
- No feed experiences (collections, serendipity sequencing, bundle assembly) — substrate only.
- No auto-rollback, no auto-labeling — machines alarm and assemble evidence; humans decide and label.
- No scan-journal instrumentation (plan 12), no theater (plan 09), nothing in `apps/mobile` (plan 11).
- No changes to deterministic risk patterns themselves — that is policy *content* shipped through this machinery later.
- No prod-lane anything (founder decision 2026-12-06).

## 11. Skills to invoke while executing (mandatory)

The executing agent invokes these repo skills at the relevant steps rather than working from memory:

| Skill | When |
|---|---|
| `ai-sdk` | C2 battery schema work — generateObject/structured-output patterns, enum-constrained extraction, prompt structuring for typed batteries |
| `ai-gateway` | any change touching model routing, cost accounting, OIDC/key auth, spend observability for the breaker + shadow budget |
| `neon-postgres` | schema additions, partial-index question (M1), projection indexes, windowed drift SQL |
| `vercel-schedules` | M4/C5 cron additions — cron shape, CRON_SECRET worker pattern consistency |
| `workflow` | only if shadow pass needs durable execution (evaluate at step 6 — cron sweep may suffice; do not introduce Workflow for its own sake) |

## 12. Official documentation index — read these, not training data

Mandate mirroring plan 11's §7d: implementation follows official docs' best practices, not agent intuition. Versions drift — verify against installed packages.

**Judge model usage (the machinery core — most important section):**
- Vercel AI SDK `generateObject` / structured output: https://ai-sdk.dev/docs/ai-sdk-core/generating-structured-data — schema-constrained generation, enum enforcement, output validation, repair semantics. The enum-constrained taxonomy depends on exact behavior here.
- AI SDK agents/prompting patterns: https://ai-sdk.dev/docs/ai-sdk-core/tools-and-tool-calling — why the battery uses zero tools (already correct; keep it that way).
- Untrusted-input handling: the existing `wrapUntrusted` delimiter pattern in `ports/llm` is the standard — any new prompt field goes through it. AI SDK prompt construction: https://ai-sdk.dev/docs/ai-sdk-core/prompts
- Token usage/cost accounting: https://ai-sdk.dev/docs/ai-sdk-core/telemetry — the breaker and shadow budget read usage objects; verify fields against installed version rather than assuming shape.
- AI Gateway configuration/model strings: `apps/api/node_modules` + the `ai-gateway` skill — model pinning, fallback behavior, spend attribution.

**Data layer:**
- Drizzle indexes/partial indexes: https://orm.drizzle.team/docs/indexes-constraints — the M1 partial-unique-index question is answered HERE before writing schema.
- Drizzle migrations vs push: repo practice is `pnpm db:push:dev` through lane wrappers — confirm current state of migration practice in AGENTS.md before generating anything.
- Postgres partial unique indexes: https://www.postgresql.org/docs/current/indexes-partial.html
- zod v4 (installed major — verify): https://zod.dev — especially enum/strict-object semantics for battery schemas and config validation.

**Platform:**
- Vercel cron: https://vercel.com/docs/cron-jobs — schedule syntax, CRON_SECRET injection pattern already established; match it exactly.
- Neon branching/ephemeral DBs for contract tests: the `neon-postgres` skill + existing test setup in `apps/api` — reuse the existing ephemeral-Neon pattern, do not invent a new one.

**Evals methodology:**
- `PRODUCT.md` §3 is the canonical eval philosophy (narrow rubrics, outcome-grading, two corpora). Read it before extending the harness — the harness already embodies it; extensions must not dilute it.

## 13. Coordination notes

- **Plan 12**: both touch `judge/service.ts` — plan 12 adds event emission, this plan changes resolution + adds shadow path. Different regions, ~20-line merge seam, no blocking dependency either direction; whoever merges second rebases. M4 drift reads the journal when it exists, window queries until then.
- **Plan 11**: zero contact. The mobile app will *consume* catalog projections eventually — that consumption is mobile-plan work, not this plan.
- **Plan 09**: catalog extraction makes theater events richer when plan 12 lands (sprites can render category, verdict detail) — free downstream benefit, no work here.

## 14. Post-closeout hardening pass (2026-12-07)

A follow-up review correctly identified that the catalog feature was strong but several safety proofs and worst-day semantics needed to become durable rather than conversational. The hardening pass keeps the shipped catalog behavior intact while tightening the machinery:

- **Frozen version-1 anchor:** `ORIGINAL_JUDGE_POLICY_V1_CONFIG` is now an explicit historical snapshot separate from the mutable compatibility name `DEFAULT_JUDGE_POLICY_CONFIG`; seed helpers default to the frozen snapshot. A permanent unit test pins the exact v1 config and deterministic seed id `pol_11224a6f2920358e`, so a future innocent edit is a test-visible policy decision rather than silent history rewriting.
- **Empty policy storage fails closed without crashing ingestion:** if the judge policy table is completely empty, judging insert-if-absent recreates only the immutable v1 anchor as a non-promoted `ROLLED_BACK` row, then uses it for deterministic-only `needs_review` degradation. The row exists so verdict foreign keys and audit trails remain meaningful; it does not become promoted authority merely because it exists. Corrupt non-empty storage still requires operator repair rather than rewriting policy history. The old `ensurePolicyVersion` upsert/rewrite primitive is deleted; the replacement repository primitive is insert-only.
- **Durable M1 proof:** the canonical pre/post cutover replay for the original 35 fixtures is now a permanent eval test. Runtime ids, timestamps, trace ids, and embedded duplicate verdict shapes are canonicalized; the serialized semantic artifact must hash to `b1e55214ccbdb293d00e63cab612cdb116087231720364e3ab5bd714a7cd59ed`.
- **Separated evaluation evidence:** `verdictAgreementRate`/`perCategoryVerdict` now measure core verdict correctness separately from composite verdict+extraction agreement and `extractionAgreementRate`. Promotion comparison/gates use core verdict agreement for decision regression and report extraction agreement independently, preventing extraction capability from inflating or confusing verdict-quality evidence.
- **Promotion recomputes evidence:** stored immutable golden artifacts still prove that evaluation happened and preserve history, but `eval-policy promote` now replays both incumbent and candidate golden corpora at promotion time and applies hard gates to the fresh evidence rather than trusting stored summary numbers.
- **Alarms are operationally visible:** regression/world-drift detections still write durable command/outbox evidence, but detected failure now returns HTTP 500 so scheduler/deployment monitoring does not see a false success. If `OPS_ALARM_WEBHOOK_URL` is configured in the lane environment, the API also POSTs a compact JSON alarm to that operator-controlled webhook with a five-second timeout; delivery failure is reported in the response without erasing the durable alarm row.
- **Artifact-format compatibility:** the first hardened deployment exposed a false-positive backcheck because pre-hardening immutable artifacts lacked the additive `verdictAgreed`/verdict-metric fields. The comparator now derives those additive fields from the verdict evidence already present in older artifacts instead of treating schema evolution as behavioral drift; a regression test strips the additive fields and requires the backcheck to pass.

Verification for this hardening pass: `pnpm check:types` 11/11 successful; `pnpm test:unit` 228 passed and 1 skipped; `pnpm eval:regression` 28/28 passed; `pnpm check:boundaries` exit 0 with zero dependency violations and only the two pre-existing web raccoon unused-disable warnings; `pnpm build:dev` successful with the artifact lane audit passing.

Final publication/deployment evidence: `main` fast-forwarded and was pushed to `f11ae67`; dev API, Next.js web, and Expo web deployments were rebuilt from that revision. Alias health for `https://api.dev.hoardr.free/health` and `https://dev.hoardr.free/health` reports revision `f11ae676fafd95167453472d7c889ade935dec67`; `https://hoardr-free--dev.expo.app/` returns HTTP 200 with `apiHost=api.dev.hoardr.free` in the deployment proof. The final internal regression backcheck returned HTTP 200/`passed` for `pol_1450ae171fec699d`, corpus `e6b40a5150018f4d`, 46 fixtures, zero mismatches, rescue completed, world drift honestly `insufficient_evidence` while the baseline window remains empty, and shadow `no_evaluating_candidate` with `userVisibleWrites: false`.
