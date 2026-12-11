# Plan 14 — The deterministic write-pass: every fact code can honestly write down

**Status:** LANDED — `buildListingState`/`listingStateForPrompt` live in `packages/core/src/domains/judge/listing-state.ts`, consumed as Jev `state` verbatim; the three-sink fact routing is in production.
**Single source of truth:** this file specifies the deterministic tier's additive side. Where silent, `ARCHITECTURE.md`, `DECISIONS.md` (2026-12-07 entries), and `plans/13-judge-catalog-machinery.md` govern.
**Ownership:** `packages/core/src/domains/judge/service.ts` (typed answers + pre-filter), `packages/core/src/ports/llm/judge-model-port.ts` (prompt/state builder), `apps/api/src/routes/supply.ts` (detail-page fact capture), `packages/core/src/domains/judge/{tier1.test,golden-corpus,regression-backcheck.test}.ts`, `packages/evals/src/evals.test.ts`.
**Read-only references:** `DECISIONS.md` — pure-veto pre-filter; corpus audit (2026-12-07); TypeSafe/Jev docs (`docs.typesafe.ai/{primitives,patterns,images}`, `typesafe-ai/jev-1.14.0` on the AI Gateway model list).

---

## 1. What this is

Today the deterministic tier only *verifies*: five facts in, veto or pass out. This feature makes it **productive**: every fact code can honestly extract at $0 gets written into typed answers before the model runs — evidence the model doesn't have to spend tokens discovering, and a receipt humans can audit.

**The output artifact is a `listingState` document** — a namespaced, typed map of facts, shaped so a *decision model* can consume it directly (see §4). The current Tier-1 battery renders it as prompt-metadata lines; a Jev/System-One-style model consumes it as `state` verbatim. One write-pass, two renderers — the model swap becomes a renderer change, not a data change.

## 2. The rules

1. **Verifiable by looking.** A fact is a yes/no, a number, an enum, or a string written on the page — never an opinion.
2. **Raw structure, not interpretation.** Emit `links.domains: ["amazon.com"]`, not `looksLegit`. No domain taxonomies, keyword scores, or maintained interpretation lists — the model already knows what `amazon.com` means.
3. **No gates.** Zero new vetoes or holds. Consequences — if any ever exist — are a separate policy decision with corpus data behind them.
4. **Model can't override.** Deterministic facts pass through `mergeTier1Answers` untouched — same integrity floor as `hasPhotoEvidence`.
5. **Untrusted stays marked.** `listing.*` free-text fields are untrusted content inside an otherwise system-controlled document — the injection boundary is ours to maintain, whatever renders the state.

## 3. The three sinks — where each fact lands

| sink | consumer | what goes there | cost |
|---|---|---|---|
| **gate input** | `evaluatePreFilterGates` | structural facts with veto consequence | $0 |
| **`listingState` (model-visible)** | model prompt / `systemOne(state)` | facts that change *semantic interpretation* | ~10–30 input tokens |
| **receipt-only fact** | `typed_answers_json` → review UI | audit substrate — capture keys, positions, hashes | $0 |

Model-visible is **opt-in per fact**: a fact earns prompt/state space only if it could change what the model concludes. Provenance is receipt-only by default.

## 4. Structuring `listingState` for a decision model

Jev's contract (from the provider docs): `state` is a JSON object of named fields; questions reference fields by backtick dot-path (`` `ticket.messages[0].text` ``); answers are typed (Noul probability, Choice distribution, Score, Box). The shape that optimizes for it:

```ts
listingState = {
  listing: {                       // UNTRUSTED source text — marked as data
    title: string,
    description: string,
    declared_category?: string,
  },
  post: {                          // temporal/source facts — system-controlled
    source: "craigslist" | "first_party" | …,
    posted_at?: string,            // ISO — model can see real age
    age_hours?: number,            // derived at ingest (gate also uses it)
    neighborhood?: string,
  },
  media: {
    photo_count: number,           // 0 is the veto fact; >0 keeps gate happy
    photos?: string[],             // asset references (R2 keys / image refs) — Jev
                                   //   accepts images IN state: future questions
                                   //   can see the item, not just count it
  },
  links: {
    count: number,                 // true count — link-stuffing is a signal
    domains: string[],             // deduped, lowercased, no www — raw evidence
    has_shortener: boolean,        // destination-hiding — fact, not verdict
    has_cl_self_link: boolean,     // *.craigslist.org — bulk-poster signal — fact
    has_mailto: boolean,           // contact-channel components ↓
    has_tel: boolean,
  },
  contact: {                       // the has_reach_path composite — as COMPONENTS,
    reply_channel: boolean,        // never collapsed to a score
    map_pin: "exact" | "approx" | "none",
    curb_alert: boolean,           // self-serve pickup — counts as reachable
  },
  claims: {                        // literal text the poster wrote — presence is
    ask_price_present: boolean,    //   fact; meaning ("$95 ask" vs "orig $300")
    boilerplate_only: boolean,     //   is judgment — body ≈ CL boilerplate only
    quantity_hint?: string,        // "set of 4" — literal phrase
    effort_hints: string[],        // "heavy" | "stairs" | "truck" — literal phrases
    must_go_by?: string,
    dimensions_cm?: {w?, d?, h?},
  },
  dedupe: {
    cluster_size: number,          // repost count — corpus residue
    prior_verdict: "keeper" | "reject" | "needs_review" | null, // carry-over enabler
  },
}
```

Structural choices:

- **Namespace by what questions interrogate** — `contact.*`, `links.*`, `claims.*` map onto question topics, not onto where the data came from. A Noul asking "is this item reachable?" reads `contact.*`; a Choice asking "what kind of item?" reads `listing.*` + `claims.*`.
- **Enums over free strings** where the value space is closed (`map_pin: exact|approx|none`) — same discipline as Choice criteria: constrained answers compose.
- **Per-link detail stays receipt-side.** `listingState.links.domains` is the model's view (a deduped domain list is enough — it applies world knowledge). The full per-link array `{url≤300ch, scheme, position, isShortener, isCraigslist}` lives in typed answers for the receipt — the model doesn't need URLs, it needs *what the links are*.
- **`photos` carries references, not binaries** — `media.photos: ["lst_abc/0.jpg"]`. Today's renderer ignores them; a Jev renderer resolves them into `assets` and the model *sees the actual item* — the largest single upgrade this shape unlocks ("does the photo show a usable sofa" beats `photo_count > 0` forever). R2 keys are already stored by `fetchAndStoreExternalImages`.
- **Receipt-only facts never enter `listingState`** — capture keys, search position, summary↔detail divergence, raw URLs: humans need them, the model doesn't.

## 5. The fact inventory

### Pass A — body text (one regex pass)

| fact | sink |
|---|---|
| `links.count` / `links.domains` / `links.has_*` | model + receipt |
| `links.items[]` (full per-link records) | receipt only |
| `claims.ask_price_present` | model only |
| `claims.boilerplate_only` | model + receipt — the ~8 corpus corpses |
| `claims.quantity_hint` / `effort_hints[]` / `must_go_by` / `dimensions_cm` | model only (dims/deadline/curb already done) |
| `hasMailto`/`hasTel` → `links.has_mailto`/`has_tel` | model + receipt |

### Pass B — page structure (from `parseCraigslistDetailHtml`)

| fact | sink |
|---|---|
| `contact.reply_channel` — reply affordance exists | model + receipt |
| `contact.map_pin` — exact / approx / none | model + receipt |
| `media.photo_count` | model + receipt |
| `post.posted_at` / `updated_at` | receipt (+age → gate input) |
| tombstone/`post_flagged` | **done** — gate-side via `detectSourceGoneReason` |

### Pass C — provenance (receipt-only)

raw page→R2 key+hash, search capture, `sourcePostedAt`, `craigslistPostId`, `searchSummaryHash` — **done**. New: `search_position` (rank on results page — trivial, parser already iterates in order), `summary_detail_divergence` (title/price changed between snippet and detail = repost edit).

### Pass D — dedupe residue

`dedupe.cluster_size`, `dedupe.prior_verdict` — clusters exist; surface them.

## 6. What this buys beyond today's battery

**The contract:** the model consumes the parsed `listingState` document, never the source page. The parser owns *"what the page says"*; the model owns *"what it means."* Craigslist's DOM, boilerplate, and quirks stay upstream as evidence. This makes the question battery **source-agnostic** — Freecycle, first-party posts, anything else each get a parser emitting the same shape, and `post.source` becomes one field, not the worldview. `listing.title`/`listing.description` still carry the poster's verbatim prose (wrapped, untrusted) — judgment needs the words; the parse surrounds them with verified facts rather than replacing them.

**How the deterministic tier relieves the decision tier** — ranked honestly after scrutiny:

| mechanism | verdict |
|---|---|
| token savings | weak — Jev-class models are too cheap for state-size to matter |
| question pruning | weak on cost; real as hygiene (no "are links suspicious" on `links.count: 0`) |
| **extraction subtask removed** | **strong — every question is locate-evidence + judge-evidence fused; code does the locating, probabilities sharpen** |
| **context the model cannot obtain** | **strong — `dedupe.*`, `post.age_hours`, scrape timing, provenance: impossible for the model, not merely hard** |
| image curation | strong — the only real cost lever; code picks which photos enter `state` |
| verdict carry-over | real but it's "skip the call" — same category as reject |

**The write-pass is also the question planner:** `questions = f(facts)` — the battery is conditional on `listingState`, not fixed. `links.has_shortener` demands a link question; `claims.boilerplate_only` makes quality questions meaningless. Facts decide both what the model reads and what it's asked.

- **The model swap becomes a renderer.** `buildTier1UserPrompt` renders `listingState` as metadata lines (today); a `JevJudgeModelPort` would send `systemOne({state: listingState, questions})` — same document, different transport. Policy decides the renderer.
- **Questions stay atomic.** `offersLiveAnimal` becomes a Noul question returning a probability; `liveAnimalAction` evolves `hold|reject` to a *threshold* knob later — same gate shape, better input.
- **Images become evidence.** Jev accepts images in state — `photo_evidence` graduates from "has photos" to "the photos show the item." Receipt-side R2 keys already exist.
- **Their patterns map onto ours.** Noul-first screening ≈ our pre-filter; confidence routing ≈ `needs_review`; speculative fan-out ≈ our one-call battery.
- **Scoring is honest only where intelligence produced the number.** The deterministic tier never scores — `minEvidenceScore`/`fairValueFloorCents` proved a regex proxy wearing score clothing is fake precision. At the Jev layer scoring becomes legitimate: Noul/Score answers are real measurements, so threshold routing (`liveAnimalAction` → a probability knob) and composite scoring (several question dimensions combined by our code, with weights in policy config — the honest version of what `minEvidenceScore` pretended to be) are both admitted. Judgments come from the model; the arithmetic stays ours.

## 7. Implementation sketch

- `service.ts`: `extractTextFacts(title, description)` → Pass-A shape; `buildListingState(listing, answers)` → the namespaced document.
- `craigslist-poll.ts`: `parseCraigslistDetailHtml` gains `hasReplyChannel`, `mapPinPrecision`, `updatedAt`, `photoCount`; `supply.ts` persists into `attributesJson` and feeds `deterministicTypedAnswers`.
- `TypedJudgeAnswers` gains fields mirroring `listingState` (flat optional fields; `listingState` is built from them).
- `buildTier1UserPrompt`: render `listingState` as JSON (not prose lines) — decision models read structure natively; untrusted fields stay wrapped.
- `mergeTier1Answers`: pass-through.
- Zero changes to gates, policy config, `PATCHABLE_KEYS`.

## 8. Phasing

**Shadow-run findings** (`scripts/lane/write-pass-shadow.ts`, 2026-12-08 — 1,520 ACTIVE + 120 R2 captures; measured before building, per the measure-before-gating rule):

- **Pass A validates**: links on 3.2% (domains: amazon×12, ikea×6 — legitimacy-readable), claims dense (dims 9.1%, effort 8.9%, deadline 5.3%, qty 5.7%), `posted_at` 99.9% coverage with **100% agreement** between page `<time>` and stored `sourcePostedAt` across 120 captures.
- **`contact.reply_channel` demoted** — 100% on ACTIVE. It's a CL platform constant, not a signal: variance eaten upstream by ingest. Keep the field in the contract (it matters for other sources/first-party) but don't build CL extraction for it — P0 no longer includes it.
- **`contact.map_pin` demoted** — 120/120 "exact": the location gate pre-filtered the corpus so the variance is gone. Same verdict — contract keeps it, CL extraction deprioritized.
- **`boilerplate_only` redesigned** — as specced it over-fires: catches terse real posts ("Free blender", "See picture") — only ~2 are literal CL default text. Split into strict `boilerplate_only` (rare corpse signal) + `description_length` scalar (the actually-informative fact: terse post → model leans on photos).
- **`media.photo_count` divergence found** — page `imgList` count ≠ stored `image_keys` in 12.5% of captures (parser slices at 8 / post-capture edits). True count belongs from the page.
- **`questions = f(facts)` works** — link-legitimacy Noul fires on only 49/1520 listings; 97% never see that question.

- **P0** — `listingState` shape + Pass A in full (with `description_length` replacing naive `boilerplate_only`) + `media.photo_count` from `imgList`. JSON-rendered metadata in the prompt.
- **P1** — Pass C additions + `dedupe.*` residue; `media.photos` references wired through.
- **P2** — a `JevJudgeModelPort` spike: same `listingState`, `systemOne` transport, Noul battery shadow-evaluated against the golden corpus. Separate plan if it graduates.
- **Probably never** — language detection, lot detection (judgment-shaped).

## 9. Verification

- Unit: extraction edge cases; `listingState` shape stability (bit-stable serialization for the eval pin); merge passthrough; prompt rendering.
- Golden corpus: +3–4 fixtures (product-page link, commercial link, boilerplate-only, link-stuffed). Verdicts unchanged.
- Eval baseline re-pin, dated comment.
- Corpus replay histogram — link domains, boilerplate hits, reach-path coverage.
- `pnpm -r check:types` green.

## 10. Non-goals

- No vetoes, gates, consequences, or policy knobs.
- No domain taxonomy, no link-following, no PII capture (presence-of-channel only — CL ToU).
- No model swap in this plan — `listingState` is forward-compatible prep, not a Jev migration.
- No retroactive re-judging.
