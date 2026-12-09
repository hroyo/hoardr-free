# JEV Battery — Question-Health Audit

**Generated 2026-12-09 · corpus: 12 dev listings, live batteries · 101 flagged answers · `artifacts/question-health-dev.md`**

This is a working audit for the question-quality loop, not a spec. It documents what the flagged-answer read-through found, the escalation census, and — most importantly — the A/B harness an agent uses to *test* question changes on live listings before touching the battery.

---

## 1. Escalation census

| Metric | Count | Note |
|---|---|---|
| dev verdicts | 159 | |
| `needs_review` (escalation candidates) | 4 | trigger pool for the hourly `regression-backcheck` sweep |
| `escalated: true` on verdicts | **0** | all receipts predate the escalation lane (landed same day) |
| `layerB` on verdicts | 0 | same — producer rung predates receipts |
| model of record | `typesafe-ai/jev-1.14.0` ×90 | Tier-1 is all JEV |

**Nothing has escalated yet** — the lane landed hours before this audit; the sweep fires on `rescue_interval_elapsed`. The escalation model is `anthropic/claude-haiku-4.5` (env `JUDGE_ESCALATION_MODEL`) — *not* gemini. `google/gemini-2.5-flash` is only the Layer-B *producer* (enrichment rung), a different thing. Model identity lands in `typed_answers_json.modelUsage`; `structured_attributes_json.escalated` / `.layerB` mark the verdicts.

## 2. Flag census (per-question rollup, 12 listings)

| question | flag | n | verdict |
|---|---|---|---|
| `fragility_determinable` | dead zone | 9 | **structurally weak** |
| `aesthetic_style_determinable` | dead zone | 7 | **structurally weak** |
| `setup_hidden_cost_determinable` | dead zone | 7 | **structurally weak** |
| `disassembles` | low conf | 6 | **structurally weak** (option design) |
| `disassembles_determinable` | dead zone | 6 | **structurally weak** |
| `environment_exposure` | low conf | 6 | **structurally weak** (lenient gate) |
| `setup_hidden_cost` | low conf | 6 | **structurally weak** (catch-all option) |
| `craft_tier_determinable` | dead zone | 5 | **structurally weak** |
| `exchange_kind` | low conf | 4 | **structurally weak** (unconditional ask) |
| `room_context_determinable` | dead zone | 4 | structurally weak |
| `size_class` | low conf | 4 | honest boundary (car↔truck) |
| `size_determinable` | dead zone | 4 | structurally weak |
| `handoff_setting` | low conf | 3 | **structurally weak** (invents on silent text) |
| `silhouette` | low conf | 3 | honest ambiguity |
| `color_palette`, `craft_tier`, `aesthetic_style`, `photo_item_condition`, `renovation_effort`, `surface_finish` | low conf | 2 each | mostly honest ambiguity |
| `photo_count_determinable`, `quantity_determinable` | dead zone | 2 each | honest (piles genuinely uncountable) |
| `scam_or_commercial` | dead zone | 2 | **watch** — integrity noul at coin-flip |
| `take_all_required` | dead zone | 1 | contrastive defs already — honest edge |
| `item_identifiable` | dead zone | 1 | honest ("Mix stuff free" mystery pile) |
| `cleanability` | low conf | 1 | **structurally weak** (category anchor) |

**~45 of 101 flags are companion-noul dead zones.** That's the single dominant pattern.

## 3. Findings

### F1 — Bare determinability nouls dead-zone; defined nouls don't *(biggest)*

Of the 17 companion nouls, only `take_all_required` carries contrastive `true:`/`false:` criteria — and it's the only one that doesn't systematically dead-zone (1 flag / 12 listings). The bare phrasing — *"How physically fragile the offered item is can be determined."* — is a convoluted meta-question the model can't hold a prior on. Absurd measurements prove it: a bobblehead scored `setup_hidden_cost_determinable = 0.36`; a mattress scored `fragility_determinable = 0.47`.

**Design insight:** determinability nouls earn their keep on *stated-fact* dims (`handoff_setting`, `environment_exposure`, `take_all_required` — facts that can be absent from a listing). They're noise on *intrinsic* properties (`fragility`, `aesthetic_style`, `craft_tier`, `color_palette`, `surface_finish`, `silhouette`, `disassembles`, `setup_hidden_cost`) — a photographed object always has those properties, so determinable ≈ 1.0 by construction. The dead zone means the meta-question itself confuses the model, and the ≤0.5 outcome **coin-flip-gates the real dim off**.

Two fixes, testable via variants: **(a)** drop the intrinsic nouls outright — `choiceConfident` already owns "can't tell" on the choice side; **(b)** keep them but add contrastive defs like `take_all_required`'s.

### F2 — `exchange_kind` is a conditional question asked unconditionally

Picks `payment` at 0.54–0.65 on listings demanding nothing ("Come and get it!", "Giving away…") — the model is forced to choose when the premise doesn't hold. Mapping already ignores it when `requires_payment` clears, so it's pure spend + flag noise.

**Fix:** scoped follow-up gated on `requires_payment` firing (same pattern as beam-descent subtypes), or drop it and derive exchange terms only when payment fires.

### F3 — `disassembles` option set misfires on monolithic goods

`already_disassembled` gets picked for canisters, cookware, a pack-n-play mattress — items never assembled. The model uses it as "single piece" and it competes with `no_rigid` for the same meaning → 6 low-conf flags, all on small goods.

**Fix:** reframe — "could one person break this down small enough to carry?" with `one_piece | yes_easy | no_rigid`.

### F4 — `environment_exposure` + `handoff_setting` invent on silent text

`environment_exposure` picks `outdoor_or_damp_stored` 0.41–0.58 on listings silent about environment; worse, on the mattress listing that **explicitly states "smoke-free, pet-free home"** it only gave `pet_smoke_free_stated 0.40`. `handoff_setting` picks `public_meetup 0.38` on a listing with zero pickup terms. Their determinable nouls are too lenient — "curb posting implies outdoors" fires the gate, then the choice guesses.

**Fix:** stated-evidence phrasing on both nouls (seeded in `stated-evidence-nouls.json`).

### F5 — `needs_part_or_consumable` is a hidden catch-all

`setup_hidden_cost` splits `plug_and_play ~0.5` / `needs_part ~0.35` on *everything* — mattresses, boxes, cookware. "Might be missing parts" attracts probability mass for any used item — the catch-all trap the codebase removed from `item_kind` et al.

**Fix:** require positive evidence — "a part is visibly missing or the listing says it's needed."

### F6 — `cleanability` anchors on category, not surface

"Wipeable" pack-n-play mattress → `hard_to_sanitize 0.80` because the criteria names "mattress" as an anchor. The category anchor beat the stated evidence.

**Fix:** anchor on surface/cover property ("porous fabric or foam with no removable washable cover").

### Working as intended — leave alone

`room_context` splits (canisters → kitchen 0.53 / garage 0.46 — genuinely both), `color_palette`/`silhouette`/`aesthetic_style` near-ties on ambiguous items (bobblehead: `eclectic_quirky 0.50 / vintage_retro 0.47` — a real coin flip), `quantity_determinable`/`photo_count_determinable` on piles, `size_class` car↔truck boundaries, `item_identifiable` on mystery piles. These flags are the sensor working — honest uncertainty, correctly reported.

---

## 4. The loop — how to test changes before coding them

### The harness

`scripts/evals/battery-variant.ts` runs the **same listings** through the stock battery and a variant, side by side:

```bash
pnpm exec tsx scripts/evals/battery-variant.ts --dev \
  --variants=scripts/evals/variants/<file>.json \
  --limit=12            # ~2 × 380µ$ per listing (baseline + variant)
```

Output: `artifacts/battery-variant-<name>-<lane>.md` + `.json` — a score table, per-question flag deltas, per-listing rows, and touched-question detail.

### Variant file format

```json
{
  "name": "my-variant",
  "description": "what hypothesis this tests",
  "set":    { "<key>": { "type": "boolean", "instructions": "...", "criteria": { "true": "...", "false": "..." } } },
  "drop":   ["<key>"],
  "toImage": ["<key>"]
}
```

`set` merges over the composed battery (same `Experimental_DecisionQuestion` shape as `jev-judge-model.ts` — `noul` = `{type:"boolean", instructions, criteria:{true,false}}`, `choice` = `{type:"choice", instructions, criteria:{opt:desc}}`, `score` = `{type:"score", instructions, criteria:[level0…levelN]}`). `drop` removes questions entirely. `toImage` moves questions onto the pixel channel.

### Score (lower is better)

| metric | meaning |
|---|---|
| `flagged` | answers in dead-zone / low-conf / flat / refused / no-dist — the primary metric |
| `flagRate` | `flagged / answers` — normalizes for dropped questions |
| `gatedOff` | gated choices whose companion noul blocked them (P ≤ 0.5 or refused). A **dropped noul counts as open** — that's the proposed production semantics; graduating a drop variant needs the `mapAnswers` one-liner |
| `costMicros` | spend guardrail — halving flags at 2× spend is not a win |

### Iteration protocol for the looping agent

1. **Baseline:** the harness always runs the stock battery as the control on the same corpus — every run is self-contained.
2. **Iterate:** pick a seeded variant (below), run `--limit=12`, read the md. If `flagged`/`gatedOff` drop without `costMicros` rising > ~15%, the hypothesis is confirmed.
3. **Refine:** fork the variant file, adjust wording, re-run on the same `--listing=` ids for comparability (the corpus list is in `artifacts/question-health-dev.md` headers).
4. **Corpus discipline:** always compare on identical listings. `--limit=12` is the measured corpus; `--listing=` pins exact ids. More listings = more confidence but linear spend.
5. **Graduate:** a winning variant becomes a real commit by editing `TIER1_JEV_TASTE_QUESTIONS` / `TIER1_JEV_QUESTIONS` in `jev-judge-model.ts` (and, for `drop` variants, the `mapAnswers` gate: absent noul → open). Then `pnpm check:types`, core vitest, evals vitest — repin the golden hash if `structuredAttributesJson` changes.
6. **Stop when:** flag rate stops improving, or remaining flags are all "working as intended" (§3 tail) — honest ambiguity is not a defect.

### Seeded variants (each maps to a finding)

| file | tests | first result |
|---|---|---|
| `drop-intrinsic-determinable.json` | F1a — drop the 9 intrinsic nouls | **flags 26→19, gated-off 18→7, cost −2%** on 4 listings |
| `contrastive-noul-defs.json` | F1b — keep nouls, add contrastive defs (9 visual + handoff/environment) | — |
| `stated-evidence-nouls.json` | F4 — stated-evidence phrasing on handoff/environment gates | — |
| `wording-fixes.json` | F5 + F6 + F3 — catch-all reword, surface-anchor cleanability, `one_piece` disassembles | — |
| `drop-exchange-kind.json` | F2 — drop the unconditional conditional-question | — |

### Not testable by the harness (needs code first)

- **F2's full fix** (scoped conditional ask on `requires_payment` — the beam-descent pattern): `drop-exchange-kind` measures the noise; the conditional ask is a `runRawBattery` change.
- **A second `exchange_kind`-like scoped call** for any new conditional question.
- **`mapAnswers` gate semantics** for graduated drop variants (one-liner: absent noul → open gate).
- **Determinability band routing** (0.3–0.7 → distinct outcome) — lives in `decided()`.

## 5. Watch list

- `scam_or_commercial` dead-zoned 2× — an integrity noul at coin-flip. If it recurs in the next dump, give it the `take_all_required` contrastive-defs treatment (concrete scam tells vs. honest giveaway language).
- Determinability nouls that survive a reword pass but still dead-zone → drop them; the meta-question may be irreducibly confusing to a small model.
