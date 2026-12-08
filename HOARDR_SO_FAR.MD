# HOARDR SO FAR

## The simple version of what we built

**One sentence:**

Hoardr now ingests free stuff, judges it with a versioned and testable judge, extracts structured catalog facts from it, shows only worthy inventory to users, and continuously checks whether the judge is drifting or regressing.

There are two separate loops to understand:

1. **The production line** — what happens to real listings.
2. **The safety spiral** — how we safely test and improve the judge without affecting users.

That distinction is the key to the whole system.

---

## 1. The production line: what happens to a real listing

```text
Craigslist / first-party listing
        │
        ▼
 ingest + dedupe + photo processing
        │      (Tier-2 dedupe: identical photos cluster the same item even
        │       across repost weeks; a repost attaching re-asserts the item,
        │       extending ACTIVE siblings' fresh_until — cluster freshness)
        │
        ▼
 judge listing using the current PROMOTED policy
        │
        ├── Tier-0 deterministic pre-filter — five gates, ALL reject-
        │      consequence: prompt_injection, is_supply, photo_evidence,
        │      location_known, posted_recently (maxPostAgeHours knob).
        │      The pre-filter can never hold: HOLD exists only post-model.
        │      (model-flagged scam/hazard/junk only hold, never veto)
        │
        ├── cost breaker
        │      if model budget is exhausted, degrade safely
        │
        └── Tier-1 typed model battery
               model extracts evidence, but does not decide
               (post-model hold gates: model_confirmation,
                model_flags_concern, evidence_sufficient, strictness)
        │
        ▼
 deterministic decision code produces:
 keeper / needs_review / reject
        │
        ▼
 verdict + full receipt written
        │
        ├── keeper       → eligible for matching/user visibility
        ├── needs_review → not treated as keeper; can be rescued later
        └── reject       → hidden, but retained as evidence
```

The important rule is:

> The model never decides what is a keeper.  
> The model answers structured questions. deterministic code makes the decision.

That makes the system auditable and much harder to manipulate.

---

## 2. What the catalog adds

Before this work, the judge mostly answered:

```text
Is this junk or not?
```

Now it also answers:

```text
What is it?
How big is it?
What is it made of?
Is it complete?
Is it a sofa, mattress, bike, lamp, boxes, etc.?
Does it need a truck?
Are stairs involved?
Is it curb pickup?
Is there a deadline?
What brand/era/material is it?
```

Those answers are extracted in a typed schema and projected onto the listing as queryable fields:

```text
canonical_category
subcategory
attrs
catalog_projection
```

So instead of a blob of text saying:

```text
"free brown leather sectional, must go today, two people needed"
```

the database can know approximately:

```text
category: furniture.seating
subcategory: sectional
material: leather
sizeClass: truck_required
carryCrew: two_person
pickupStyle: curb_alert or coordinated_pickup
urgency/deadline evidence
```

That is what enables future features like:

- faceted search
- bundles
- “moving starter pack”
- “office setup”
- value-density ranking
- scarcity/freshness ranking
- better match explanations

Important: **catalog extraction does not decide whether something is visible.** It enriches inventory after the judge decision machinery runs.

---

## 3. What a “policy” is

A judge policy is the versioned configuration controlling judgment behavior.

Examples:

```text
minimum keeper confidence
minimum evidence score
daily model budget
what to do when photos are missing
whether catalog extraction is enabled
```

Before Plan 13, this was basically compiled into the code. Changing the judge meant deploying new code and hoping nothing broke.

Now policy is data in `policy_versions`, with lifecycle states:

```text
DRAFT → EVALUATING → PROMOTED
                   → REJECTED
                   → ROLLED_BACK
```

The currently live policy is the single `PROMOTED` row.

The original v1 policy is frozen as an immutable historical anchor, so “rollback to v1” continues to mean the real original behavior.

---

## 4. The golden corpus: the fixed exam

The **golden corpus** is a fixed set of test listings with known expected outcomes.

Think of it as the judge’s exam.

It contains examples like:

- obvious keepers
- scams
- hazardous items
- junk
- insufficient-evidence cases
- prompt-injection attempts
- catalog extraction cases

When we replay the corpus, we compare the judge’s output to the expected output.

Currently:

```text
46 fixtures
corpus hash: e6b40a5150018f4d
live backcheck: 46/46 passed, zero mismatches
```

The important point:

> The golden corpus does not use live model calls during regression replay. It uses fixture-backed model responses, so it is deterministic and zero-cost.

---

## 5. The policy improvement flow

This is the flow for safely changing the judge:

```text
create DRAFT candidate policy
        │
        ▼
run golden corpus offline
        │
        ▼
compare candidate vs incumbent
        │
        ▼
optionally activate as EVALUATING shadow candidate
        │
        ▼
collect real-world shadow evidence
        │
        ▼
human/operator promotes only if gates pass
        │
        ▼
atomic demote old + promote new
```

The system intentionally does **not** self-promote.

Machines produce evidence. Humans make the production decision.

---

## 6. What shadow evaluation means

Golden fixtures are controlled test cases. But real listings are messier.

So a candidate policy can run in **shadow mode**:

- it judges a deterministic sample of real listings
- it writes verdicts under the candidate policy id
- it does **not** change listing status
- it does **not** affect matching
- it does **not** notify users
- it does **not** write catalog projections visible to production
- it yields to production if cost pressure appears

Think of it as:

> The candidate judge sits next to the real judge and answers the same real cases, but nobody acts on the candidate’s answers.

That gives evidence about real-world disagreement without risking users.

---

## 7. Promotion and rollback

Promotion is now mechanical and cautious.

Before promotion, the system recomputes golden evidence rather than trusting old summary numbers.

It checks things like:

- core verdict agreement
- extraction agreement
- false keepers
- false rejects
- injection resistance
- schema failures

Important distinction:

```text
core verdict agreement = did it make the right keeper/reject/needs_review decision?
extraction agreement   = did it extract the catalog facts correctly?
```

Those are measured separately so extraction ability cannot artificially inflate decision-quality evidence.

Rollback is not a code deploy. Because policy is data, rollback means repromoting an older stored policy version.

---

## 8. Regression backcheck: the recurring exam

Promotion proves the policy was good **at promotion time**.

But things can drift afterward:

- model provider behavior changes
- dependencies change
- parsing changes
- prompts/schemas change
- cost accounting changes

So every hour the system replays the golden corpus against the **currently promoted policy**.

That is the **regression backcheck**.

It answers:

```text
Does the live promoted policy still behave the way we proved it behaved?
```

If not:

- durable ops evidence is written
- the endpoint returns HTTP 500 instead of pretending everything is fine
- optionally an external webhook can be notified through `OPS_ALARM_WEBHOOK_URL`

It never automatically rolls back.

---

## 9. World drift: different from regression

Regression backcheck asks:

```text
Did behavior change on the same fixed exam?
```

World drift asks:

```text
Is the real-world distribution changing?
```

For example:

- are suddenly more listings being rejected?
- are confidence scores shifting?
- is category mix changing?
- are degraded/cost-breaker judgments increasing?
- is cost/day changing?

Right now world drift honestly reports:

```text
insufficient_evidence
```

That is correct, not a failure. There is current-window data, but not enough prior baseline data yet. The system refuses to pretend it knows something it does not.

---

## 10. Needs-review rescue

Some listings are not obviously good or bad. They land in:

```text
needs_review
```

Before this work, they could sit there forever.

Now there is a bounded rescue sweep. It reconsiders listings when something meaningful changed:

1. new photo evidence arrived
2. a previous gateway/cost-breaker degradation may have cleared
3. the listing has been stuck in limbo long enough to retry

If the new judgment becomes `keeper`, normal consequences happen through the same auditable command/outbox path.

This is not a bypass. It is a controlled second look.

---

## 11. Corpus mining

When production/shadow behavior reveals hard or interesting cases, the system can mine them as draft corpus candidates.

But:

> The system never labels its own homework.

A human still has to label mined cases before they become part of the golden corpus.

That keeps the eval honest.

---

## 12. What is live right now

Live in dev at revision:

```text
f11ae676fafd95167453472d7c889ade935dec67
```

Working:

- production judging from database policy (v8 promoted: five-gate pure-veto
  pre-filter including posted_recently at maxPostAgeHours=336 — ancient
  posts die at zero model cost)
- catalog extraction and write-back
- policy lifecycle CLI
- promotion/rollback machinery
- shadow evaluation machinery
- hourly regression backcheck
- needs-review rescue
- world-drift measurement
- corpus-mining machinery
- durable receipts and audit evidence
- cluster-aware freshness (repost attach extends ACTIVE siblings) +
  stale/revalidation sweeps

Current live proof:

```text
regression backcheck: passed
fixtures: 46/46
mismatches: 0
shadow candidate: none currently evaluating
world drift: insufficient_evidence because baseline is still empty
```

Not yet built:

- Tier-2 vision/photo understanding
- automatic strictness retuning
- automatic policy promotion
- external alarm webhook in dev (`OPS_ALARM_WEBHOOK_URL` is optional and currently unset)
- production lane deployment

## 13. Demand side: taste, matching, and the agent reranker (landed 2026-12-08)

The other half of the loop — matching supply to a person — is now real:

- **Taste profile entity** — `taste_profiles` extended with `physics_jsonb`
  (vehicle/crew/stairs/cleanability floors), `tag_weights_jsonb`
  ("dimension:value" countable ledger), `constitution_jsonb` (steerable NL
  beliefs), `signals_jsonb` (capped-200 audit log), and an idempotent flush
  cursor. Schema pushed to dev Neon.
- **Writers are reason-routed** (`domains/demand/taste-ledger.ts`): claims
  pos+6, style passes neg+3 on leaf tags only, physics passes tighten physics
  dials only, already_have records saturation, want declarations seed pos+2.
  Mobile flushes the anonymous pile log once at signup.
- **FulfillmentPort** — thin deterministic stub per FULFILLMENT_ENGINE.md;
  rankCandidates drops `feasible:false` (declared physics only — learned
  defaults never gate) and applies a bounded effort penalty.
- **Ledger-affinity shadow ranking** — `rankScore = baseScore + α·affinity`
  (α=0.08) reorders matches; admission stays on baseScore; recorded in
  worthComponentsJson for shadow evaluation.
- **Agent reranker surface** — `browse_local_inventory` + enriched
  `search_free_stuff` (flattened catalog facets) + `get_taste_profile` /
  `update_taste_profile` / `record_match_feedback` on /chat and MCP.
  Corrections carry auditable provenance, never hidden chat memory.
- **Measured, not assumed** — M-e1/M-e2 corpus (792 pairs): 97.1% agreement,
  52% precision baseline. M-e3: facets +3.1pt precision, zero recall loss.
  M-e4: catalog attrs in embedding text ≈ +0.001 similarity — the lever is
  structured attrs; similarity is a rerank signal, not an admission gate.
- **Still open** — M-e5 agent curation eval, M-e6 alert→claim north-star
  (needs production traffic), Closed-Spine vision extraction (plans 15/17),
  objective/subjective verdict split (plan 17), reason picker UI in wants.tsx.

## The shortest mental model

Think of the system as three roles:

```text
Judge    = decides what is worth attention
Catalog  = describes what the thing actually is
Machinery = continuously proves the judge is still honest
```

And the most important safety rule is:

```text
Models extract evidence.
Code makes decisions.
Humans approve policy changes.
Machines only detect and alarm.
```
