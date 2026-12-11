# Plan 15 — The Hoardr listing document: one contract, two producers

**Status:** DRAFT — the design contract for the curation substrate. Most consequential document in the system; think before implementing.
**Single source of truth:** this file specifies the canonical listing document — the shape every listing takes before judgment, regardless of where it came from. Where silent, `ARCHITECTURE.md`, `DECISIONS.md`, and `plans/archive/14-deterministic-write-pass.md` (extraction implementation) govern.
**Ownership:** `packages/core/src/domains/judge/listing-document.ts` (new — the contract), `service.ts`, `judge-model-port.ts`, `packages/core/src/domains/supply/` (external parsers), future `apps/*/listing-form` (first-party producer).
**Read-only references:** TypeSafe docs — `concepts/state`, `concepts/how-to-build-with-system-one`, `patterns/*`; plan 14 §4 for the current `listingState` sketch.

---

## 1. The thesis

**Scraped listings are the bootstrap; first-party givers are the endgame.** Craigslist will not last as our supply — eventually givers post directly into Hoardr. The curation pipeline must therefore be built around a **canonical listing document** that is produced by *both* paths:

```
Craigslist HTML ──code parser──▶ ┐
Freecycle email ──code parser──▶ │   HoardrListing ──▶ judgment battery ──▶ verdict
giver: photo + geo ──vision pass──▶ ┘   (one contract)   (source-agnostic)     + gates
                                    document
```

Today the parser produces the document from hostile input. Tomorrow the giver produces it from **almost no input** — they point a camera. The first-party producer isn't a form; it's a **photo→document extraction pass**: Jev sees the real images, identifies the item, estimates condition and logistics; an LLM may even *write* the public title/description. Same contract, same battery, same gates downstream. `post.source` becomes a field, not a worldview.

## 2. The one-vocabulary insight

The document's taxonomy is simultaneously:

1. **The code parser's extraction target** — what `parseCraigslistDetailHtml` and `extractTextFacts` must find on hostile input.
2. **The vision pass's extraction checklist** — for a giver photo, "is it heavy," "set or single," "what kind of item" become image questions, not form fields.
3. **The judgment battery's evidence vocabulary** — question criteria reference `` `contact.map_pin` ``, `` `links.domains` `` by path.

One vocabulary, three consumers. The giver never sees the taxonomy — they photograph a couch; we fill the document.

**Downstream demand & fulfillment alignment (`docs/TASTE_MATCH_ENGINE.md`, `docs/FULFILLMENT_ENGINE.md`):** the Taste Ledger can only count what is countable, the Agent Harness reranker needs open aesthetic nuance (*"modern contrast to mid-century"*), and the separated Fulfillment Engine needs objective physical/origin facts. Accordingly, `HoardrListing` records **factual origin & physical conditions only** (never third-party routing or service logic; an optional giver delivery offer is stored strictly as a giver-declared fact). Downstream of `HoardrListing`, the vision extraction pass over `model.jpg` populates **two complementary tiers**: a **Closed Spine** of small countable enums (`aestheticStyle`, `craftTier`, `colorPalette`, `surfaceFinish`, `silhouette`, `roomContext`, `cleanability`, `renovationEffort`, `weightClass`, `disassembles`, `fragility`, `setupAndHiddenCost`, `handoffSetting`, `takeAllRequired`, `environmentExposure` — named level strings; Jev-native) plus **Open Descriptors** (`vibeTags[]` + a 15-word `visualSummary` — chat/vision LLM-authored). On the demand side, `UserTasteDocument` (`plans/18-taste-profile-match-engine.md`) mirrors `HoardrListing` as the canonical person contract.

## 3. Provenance — the axis the scrape-only design hides

Every fact in the document carries a class of origin, because the same field arrives differently:

| provenance | meaning | examples |
|---|---|---|
| `system_observed` | truth by construction — the system witnessed it | `post.age_hours`, `dedupe.cluster_size`, capture hashes, `search_position` |
| `parser_verified` | code found it in raw evidence | `links.count`, `contact.map_pin`, `media.photo_count`, `claims.boilerplate_only` |
| `author_declared` | the human side asserted it — *unverified* | poster's prose, giver's caption, `declared_category` |
| `model_inferred` | extraction answers — *document content*, not verdicts | "what is this item" from a giver's photo |

The distinction that matters: **extraction-inferred facts populate the document; judgment answers never do.** A vision pass saying "this photo shows a wooden dresser" is document content (a fact about the item, probabilistic, marked as such). A judgment saying "this listing is trustworthy" is an answer downstream — it never re-enters the input.

This is not decorative: **declared ≠ verified.** A scraped post writing "curb alert" and a Hoardr giver checking "porch pickup" set the same fact — but the parser *verified* the former against raw HTML while the latter is an assertion. A scammy first-party post can check every good-boy box; the battery must be able to weight declared facts differently from verified ones.

**Design consequence:** `claims.*` becomes "assertions made by the human side" regardless of surface — text-extracted claims (`declared_via: "text"`) and form-checked claims (`declared_via: "form"`) share the trust class. Verified facts live outside `claims`.

## 4. The contract

```ts
HoardrListing = {
  schema_version: 1,              // durable contract — receipts + evals replay it

  listing: {                      // AUTHOR CONTENT — untrusted
    title: string,                //   first-party may be LLM-generated from
    title_generated?: boolean,    //   the vision pass — mark it
    description?: string,         //   optional — a photo-first post may have none
    declared_category?: string,   //   poster-chosen — a claim, not a fact
  },

  post: {                         // SYSTEM-OBSERVED — truth by construction
    source: "craigslist" | "hoardr_first_party" | "freecycle" | …,
    posted_at?: string,           //   for first-party: ingest time = post time
    age_hours?: number,           //   derived — models have no clock
    neighborhood?: string,
  },

  media: {                        // PARSER-VERIFIED / system-collected
    photo_count: number,          //   giver uploads are still *counted* by code
    photos?: string[],            //   refs — Jev accepts images in state
  },

  links: {                        // PARSER-VERIFIED — computed from listing text,
    count: number,                //   SAME extraction on authored + scraped text
    domains: string[],
    has_shortener: boolean,
    has_cl_self_link: boolean,
    has_mailto: boolean,
    has_tel: boolean,
  },

  contact: {                      // components, never collapsed to a score
    reply_channel: boolean,       //   external: reply affordance exists
                                  //   first-party: giver is a *user* — reachable
                                  //   by definition; this field becomes how
    map_pin: "exact"|"approx"|"none",
    curb_alert: boolean,
    declared_via?: "parsed" | "form",   // provenance of this namespace
  },

  claims: {                       // AUTHOR-DECLARED — the human's assertions,
    ask_price_present: boolean,   //   extracted from text OR checked on a form;
    boilerplate_only: boolean,    //   declared_via marks which
    quantity_hint?: string,
    effort_hints: string[],
    must_go_by?: string,
    dimensions_cm?: {w?,d?,h?},
    declared_via?: "text" | "vision",   // extracted from prose vs inferred from photos
  },

  dedupe: {                       // SYSTEM-OBSERVED — cross-listing context
    cluster_size: number,         //   impossible for the model to know
    prior_verdict: "keeper"|"reject"|"needs_review"|null,
  },
}
```

**Invariants:**

- **Raw text survives.** `listing.*` is verbatim author words — judgment needs prose. The parse *surrounds* the text with verified facts; it never replaces it.
- **Untrusted is marked.** `listing.*` and `claims.*` are untrusted content inside a system-controlled document — the injection boundary is ours to maintain, whatever renders it.
- **Enums over strings** wherever the space is closed — constrained answers compose.
- **Additive-only evolution.** Fields are never removed or renamed; new namespaces/fields are optional. Receipts and the golden corpus replay documents bit-for-bit — `schema_version` + stable serialization is how we keep evals honest across schema growth.
- **Receipt-only stays out.** Capture keys, raw URLs, search hashes live in `typed_answers_json` — humans need them; the model doesn't. (TypeSafe: "include only the context relevant to the questions.")

## 5. The two producers in detail

### External parser (scraped path)
`parseCraigslistDetailHtml` + `extractTextFacts` → `HoardrListing`. All fields are `parser_verified` or `system_observed` except `listing.*`/`claims.*` (author-declared via text). Per-source adapters produce raw content; text-fact extraction is **source-agnostic** — the same regex pass runs on a Freecycle email body or a giver's typed caption.

### Giver photo (the endgame)
The giver produces almost no structured input: **photos + device location + an optional one-line caption.** The vision extraction pass fills the document:

- **`media.photos`** — real uploaded images → Jev can see the item directly (the images-in-state path pays off here first). **Format constraint (measured):** Jev rejects `image/webp` state parts — our R2 copies are webp, so model-bound images need a jpeg/png variant (transcode at send — `sharp` already in api deps — or store a second rendition). First-party uploads should be normalized to jpeg anyway. Note: the gateway's decision modality is currently **Jev-only** (`typesafe-ai/jev`, `jev-1.13.0`, `jev-1.14.0`; only the versioned ones take images) — there is no alternative decision model to shop for webp support; the realistic alternative is a general vision LLM for image questions.
- **Item identity + claims** — "what is this," condition, set-vs-single, heavy/light become *image questions* producing `model_inferred` document fields — not verdicts. Extraction answers are document content; judgment answers are downstream answers. Same primitive, different role.
- **`listing.title`/`description`** — possibly *generated* by an LLM from the extraction (marked `generated: true`) or a giver's one-liner; description becomes optional — a photo-first post can carry almost no prose.
- **`post.*`** — `posted_at` = now, `neighborhood`/`map_pin` from device geo — all `system_observed`.
- **`claims.declared_via`** — giver's caption text gets the same text-extraction pass as scraped prose (`"text"`); vision-inferred claims get `"vision"`.

**Two model roles, one battery downstream.** Extraction (code or vision) fills the document; the judgment battery reads it — identical for every source. The untrusted surface shrinks for first-party (little author prose) but doesn't vanish: the image itself is author-supplied content — stock-photo couches and image-borne injection are the new attack surface. Judgment still runs on every first-party post.

**Same verdict, different consequence.** Curation is also a *publication gate* — first-party posts we judge not-worth-it get rejected, and that reject is **a response to a person**, not a silent tombstone. `post.source` branches what `reject` means downstream: scraped reject → `REJECTED` status, end of story; first-party reject → a giver-facing answer ("this won't find a home"), optionally with reason + retry path. Per probability-routing, this is the *riskier* action — first-party reject thresholds sit higher than scraped ones, and low-confidence rejections route to a third lane the scraped path lacks: **ask the giver** ("can't tell what this is — another photo or a note?"). The person is the cheapest oracle in the system.

## 6. The question battery — composed, not fixed

TypeSafe's disciplines, mapped onto the document:

1. **Atomic questions** ("the most important concept") — one gut-check each: "does `listing.description` offer a live animal?" not "is this a good listing?"
2. **Point at fields, not prose** — `` `contact.map_pin` ``, `` `links.domains` `` — the extraction subtask is already done; the question only judges.
3. **Ask a lot in one request** — parallel, independent, speculative fan-out allowed; marginal question ≈ free.
4. **`questions = f(document)`** — the battery is conditional: `links.count > 0` → legitimacy question; `claims.boilerplate_only` → skip quality questions; `dedupe.prior_verdict` → possibly skip everything.
5. **Route on probability + confidence** — `needs_review` *is* their middle band: Noul >0.7 yes, <0.3 no, 0.3–0.7 gets its own outcome in code. Thresholds scale with risk (first-party reject sits higher than scraped reject). Score `confidence` catches bimodal answers the mean hides.
6. **Compose in code** — gates and composites consume typed answers; weights/thresholds live in policy config, not prompts.

**Their cookbooks validate the architecture** (patterns we independently arrived at):

- **`pre_parsed_value_extraction`**: recall-tuned regex finds candidate spans → Jev *chooses among them* → code copies the pick verbatim and normalizes. Regex owns recall, model owns meaning, model can't invent values. Every candidate-Choice carries a "none of these" escape hatch — adopt that.
- **`sde_cascade`**: cheap model answers → one Noul rule-check per constraint → escalate to reasoning only on a fire (`FIRE_T = 0.7`). This is the tier ladder: deterministic/fixture → Jev → reasoning model only for flagged cases.
- **`twitch_chat_filter` / `llm_guardrails`**: Noul batteries + code thresholds for pass/review/block — our gate+review topology.
- **`consistency_noul`**: self-consistency checking — candidate approach for keeping golden-corpus answers stable across model updates.

## 6a. Image mechanics (measured + documented)

- **Formats: `png`/`jpg`/`jpeg` only** — webp is rejected. **Landed (2026-12-07):** `processListingImage` now emits a max-768px `model.jpg` (`image/jpeg`) rendition into `variantsJson` alongside WebP UI variants (excluded from client `photoResponse`), unblocking Jev image state parts and vision extraction without re-fetching source URLs. First-party uploads normalize through the same pipeline.
- **"Dreamer-ready"** — TypeSafe flags images + Box as beta, not production-ready. Prototype freely; expect API/accuracy churn.
- **Images work in `criteria`/`instructions`** — enables image-vs-image questions: "is `media.photos[0]` the same item as `dedupe.canonical_photo`?" — repost/scam verification beyond phash.
- **Each reference re-adds the image** — one photo referenced in 5 questions multiplies expanded input. Reference sparingly; one question per image role.
- **Multipart upload > base64** (~33% smaller); reference strings can be any unique text — R2 keys qualify.
- **Jev is the only decision model on the gateway** (`typesafe-ai/jev`, `jev-1.13.0`, `jev-1.14.0`; image input only on versioned). No alternative decision model to shop — the fallback for image needs is a general vision LLM, which loses calibrated answers.

## 7. What this buys

- **First-party readiness** — the giver form is designed by the schema, not bolted on later. Posting an item in Hoardr *is* producing the document.
- **Source-agnostic curation** — new sources only need a parser to the same contract; the battery and gates never relearn a source.
- **The parser earns its keep honestly** — verified facts + impossible-context + extraction removal (the strong mechanisms from plan 14 §6).
- **A durable audit substrate** — `schema_version` + verbatim text + receipt-side provenance = every verdict replayable byte-for-byte.

## 8. Open questions — for deep thinking before implementation

- **Where does `declared_via` live?** Per-namespace flag (proposed) vs per-fact provenance envelope — per-fact is more honest, more schema weight.
- **What does the giver confirm?** The vision pass infers; low-confidence inferences (a wardrobe vs. a dresser) could surface as one-tap confirmations — "looks like a dresser — right?" — turning the giver into a cheap oracle for the uncertain fields only. Confidence-routing applied to extraction, not just judgment.
- **Who writes the listing text?** If an LLM generates `title`/`description` from the vision pass, the document marks it (`title_generated`) — generated prose in the untrusted field is a weird middle layer: trusted authorship, untrusted-looking text. Does the judgment battery read generated text the same as author text?
- **How is a first-party reject explained?** "Not worth it" to a human needs *some* articulated reason — does the battery emit a giver-facing reason code (photos unclear / item class we don't carry / too damaged), and does policy gate which reasons may be shown?
- **How does giver reputation interact?** `contact.reply_channel` for a user is trivially true — does the document gain a `giver.*` namespace (account age, prior listings kept/rejected)? System-observed, model-relevant — but it's also a privacy/shape question.
- **Multi-item lots** — one document per listing vs `items[]`? A curb-pile post is one listing with many items; the catalog taxonomy may want per-item Choice questions against a shared document. A giver photographing a pile makes this urgent sooner than scraping did.
- **Does the document ever carry *recommendations*?** No — but say it anyway: suggestions like "this deserves a fast lane" are downstream composition, not document content.

## 9. Phasing

- **P0** — `HoardrListing` type + builder from current `TypedJudgeAnswers`; render path stays today's metadata lines. Contract exists before Jev does.
- **P1** — plan 14's extraction passes populate it; `declared_via` plumbing; JSON rendering to the current Gemini battery.
- **P2** — Jev spike against the same document.
- **P3** — giver photo→document vision pass emits `HoardrListing` → first-party posts flow through the identical battery.

## 10. Non-goals

- No model migration in this plan (contract precedes the swap).
- No giver-flow UX spec — the schema constrains what the vision pass must produce; the capture flow is its own plan.
- No verdict logic changes — this is the input contract, not the decision.
- No per-source fields in the document — `post.source` is a field; source quirks live in parser code and receipt provenance.
