# SERENDIPITY_FEED_ALGORITHM_AUDIT — Opinion & Design Review

**Status:** advisory audit · 2026-12-10 · written against `plans/21-serendipity-feed.md` and the updated “teach your Hoardr” / decay / wipe framing in `docs/SERENDIPITY_FEED.md` and `DECISIONS.md`.
**Disposition:** adopted 12/14 into plan 21 + `SERENDIPITY_FEED.md` (milestone state, exposure denominators, memory classes, silent-pass semantics, probabilistic `owns`, smooth bands, control slice, human-legible receipts, saturation categories, availability, shadow-eval lane, reversible wipe). Qualified/deferred: §3.2's literal conditional chain (P(open) error propagation — conditional *semantics* kept in estimator naming) and §3.4's pairwise comparative learning (needs co-visibility instrumentation).
**Scope:** algorithmic and product-mechanism review only. This document is not canonical product direction; if it conflicts with root contracts or founder decisions, those win.

---

## 1. Executive verdict

The plan is directionally strong. The best parts are correct:

- separable outcome estimates instead of one opaque score;
- demote rather than hide;
- wildcard exploration;
- durable interaction state rather than durable scores;
- explicit, visible learning through `appliedFolds`;
- a finite feed that can be “caught up”;
- forgetting as a first-class product mechanic.

The main risk is not model quality. The main risk is **learning the wrong lesson cleanly**. Once the product says “you are training your hoardr,” every bad inference becomes a broken promise. If the system mistakes indifference for taste, convenience for ownership, or a casual rejection for a durable preference, the receipt will honestly display a lesson that was never true.

The highest-value improvements do not require reasoning LLM calls. They are mostly better memory design, better measurement, cautious use of uncertainty, and a more accurate behavioral model.

---

## 2. What is working conceptually

### 2.1 “Teach your Hoardr” is a strong framing

It matches the real mechanism. Taps, passes, claims, and corrections genuinely write training state. That makes transparency feel like product personality rather than compliance copy.

It also creates the right acceptance test:

> If a user teaches “no fireplace” and keeps seeing hearth tools, the framing fails.

That is healthy pressure. It forces receipts, explainability, and correction surfaces to be real.

### 2.2 The finite feed is strategically important

At ~30–60 keepers per metro per day, “you’re caught up” is achievable. That is fundamentally different from an infinite engagement feed.

The correct success metric is closer to:

> “Did the user clear today’s useful pile quickly and leave with the right item?”

than:

> “Did they keep scrolling?”

This means the feed can afford to be honest, finite, and utility-shaped.

### 2.3 The Rust mechanic fits — if the right half is copied

In Rust, unmaintained bases decay and periodic wipes make the early game fresh again. In Hoardr terms:

- taste weights can fade when they are not reinforced;
- a completed hunt can lead into a voluntary “new chapter” reset;
- the daily pile is a clearable loop.

The dangerous half of Rust is loss. Hoardr is a utility, not a game server. Users should feel freshness and renewal, not punishment.

---

## 3. Highest-priority corrections

## 3.1 Do not collapse interaction history into one enum

A single state like `seen | opened | saved | passed | claimed | suppressed` is lossy. Real interaction sequences are cumulative:

1. user sees a card;
2. opens it;
3. saves it;
4. passes later;
5. undoes the pass;
6. perhaps claims it.

`suppressed` is also different in kind: it is a system overlay, not a user milestone.

The durable row should remember milestones separately:

```text
first_seen_at / last_seen_at / seen_count / seen_ms
opened_at
saved_at / unsaved_at
passed_at / pass_reason
claimed_at
suppressed_at / suppressed_reason
wildcard_impressions / wildcard_taps
last_served_position
```

A derived `state` can still exist for convenience, but it should not be the source of truth.

Measurement also needs serving context: lens, ranker version, position, and exposure quality. Scores do not need to be persisted, but the system must be able to answer “what did the user react to, from where?”

---

## 3.2 Treat outcomes as a sequence, not independent votes

Opening, saving, claiming, and regretting are not parallel behaviors. They happen in order:

```text
open → save → claim → regret or satisfaction
```

So the feed should not optimize for “likely to open” as if that were intrinsically valuable. A strange item may earn taps and waste time. A plain but practical item may earn fewer taps and produce successful pickups.

The desired outcome is closer to:

> the user is glad they spent attention and effort on this item.

A useful conceptual shape is:

```text
value of a successful claim
× chance they open
× chance they save after opening
× chance they claim after saving
− expected regret cost
− attention and logistics cost
```

The first implementation can remain heuristic, but the estimator names and units should preserve this conditional structure.

---

## 3.3 Count opportunities, not just positive actions

If the feed shows mid-century furniture thirty times and the user taps twice, that is weak evidence. If it shows mid-century three times and the user taps twice, that is strong evidence.

Without exposure counts, the system creates its own proof:

```text
show more of X
→ user has more chances to tap X
→ user taps X more often
→ system concludes X is loved
→ shows even more X
```

Every taste signal should therefore carry the missing denominator: how many comparable opportunities did the user have?

This does not mean every skip is a dislike. It means taps need context.

---

## 3.4 Treat visible choices as comparisons

When two cards were visible and the user tapped one, the safest interpretation is:

> “This one was more attractive than that one in this moment.”

Not:

> “Everything about the tapped item is desirable.”

And definitely not:

> “The untapped item is bad.”

This comparative signal is especially valuable for onboarding pile taps and dense feed viewports. It is also much safer than assigning negative weight to skipped items.

In plain terms: learn “A beat B,” not “B is hated.”

---

## 3.5 Jev should answer simple questions, not predict people

Jev should not be asked:

> “Will this user open/save/claim this item?”

That is a behavioral prediction Jev cannot know directly.

Better questions are simple, concrete judgments:

- Does this item match the user’s demonstrated style?
- Is it similar to things they saved or claimed?
- Does it satisfy a declared want?
- Does it require a companion object the user says they lack?
- Is there meaningful uncertainty about whether it works?
- Is it the sort of item people usually own only one of?

Then deterministic code — or a small statistical model trained on real outcomes — combines those judgments.

The clean division is:

> Jev supplies calibrated judgments; Hoardr code owns decisions.

---

## 3.6 Shadow-test Jev before trusting it

Do not wait for the deterministic ranker to plateau before collecting model evidence.

Once the interaction state exists, Jev can score a sample of listings silently in the background without changing the feed. Later, compare:

1. deterministic baseline;
2. deterministic baseline with better behavioral math;
3. deterministic baseline plus Jev judgments;
4. the same plus learned weights.

That is how the plateau question becomes measurable. Otherwise the system will reach the plateau without evidence about what should replace it.

This does not require reasoning LLM calls. It is cheap System-One feature extraction and evaluation.

---

## 3.7 Avoid cliff-edge rules

A hard rule like:

```text
0.69 = nothing happens
0.71 = strong demotion
```

creates instability out of noise. The difference between those two values is small.

Penalties and boosts should grow smoothly with confidence. Thresholds can still exist for explanation or policy, but ranking should use continuous evidence underneath.

This matters especially for `requires` matching, ownership inference, saturation, and regret risk.

---

## 3.8 Inferred ownership is a clue, not a fact

Claiming typewriter ribbons does not prove the user owns a typewriter. They may be buying ahead, picking up for someone else, reselling, or hoping to find the parent object later.

Declared facts and inferred facts need different strength:

| Evidence type | Example | Correct treatment |
|---|---|---|
| Explicit declaration | “I don’t have a fireplace” | strong fact; may hide or veto |
| Repeated behavior | often saves typewriter accessories | moderate evidence |
| Single claim inference | claimed ribbons once | weak clue only |

A good rule:

> users can declare facts; the system can only suspect them.

---

## 3.9 Saturation depends on the object

“Already have one” is not one rule.

- One dining table usually saturates demand.
- One dining chair usually does not; people often need several.
- Consumables regenerate demand over time.
- Some objects are naturally collected in pairs or sets.

Claim→saturation is a good idea, but it should not apply uniformly to every category. The correct question is not “did they claim one?” but “how much more of this kind of thing are they likely to need?”

`supplyModality`, `quantityShape`, category semantics, and time since claim should all influence saturation.

---

## 3.10 Freshness should mean “still available,” not merely “new”

A spectacular curb item posted eight hours ago may be less useful than an ordinary porch item posted twenty minutes ago, because the spectacular item is probably already gone.

The feed should prefer items by a combination of:

```text
how good the item is
× how likely it is still to be there
× whether the user can realistically get it
− expected regret
```

Freshness is only a proxy for availability. Once claims, expirations, and gone-status outcomes exist, availability can be learned by category, handoff style, quality, and age.

---

## 3.11 Wildcards need a control group

Wildcard exploration is good. But if every wildcard is chosen because it is surprising or high-quality, the system cannot cleanly answer:

> “Did personalization help, or would the user have found this anyway?”

Reserve a small slice of genuinely randomized slots. Those slots are the control group. They make ranking quality measurable rather than anecdotal.

Wildcard positions should also vary or be logged carefully; otherwise position bias contaminates the experiment.

---

## 3.12 Diversity is broader than category

Category decay is a reasonable first pass, but repetition is not only categorical.

Eight visually similar chairs can feel repetitive even if their subcategories differ. A chair, lamp, rug, and side table can feel varied even though all are furniture.

The better goal is:

> the next card should add new information or possibility, not repeat the previous card.

A simple similarity penalty over tags, size, style, and category is enough initially.

---

## 4. Audit of the game mechanic

## 4.1 Decay is right, but only for the right memories

The most important rule is:

> taste can fade; facts should not.

It is acceptable for the hoardr to slowly forget that the user was into chrome lamps last season. It is not acceptable for it to forget that the user has no fireplace, cannot lift heavy items alone, or explicitly never wants mattresses.

Memory should therefore be split into at least three classes:

| Memory class | Examples | Decay behavior |
|---|---|---|
| Declared facts | lacks, explicit vetoes, declared wants | do not decay |
| Learned taste | style/material/craft preferences | decay slowly |
| Inferred facts | owns inferred from claims | decay faster or require confirmation |

Without this split, decay becomes betrayal.

## 4.2 Compute decay; do not destructively rewrite evidence

The system should keep the raw lesson history and calculate faded influence at read time. It should not permanently decrement weights in a nightly job.

Benefits:

1. bugs do not destroy months of training;
2. decay rates can change without rewriting history;
3. receipts can distinguish “you taught this strongly” from “it has faded because it was not reinforced.”

This also matches the broader principle that durable storage should hold state and evidence, while scores and effective weights are read-time derivatives.

## 4.3 The wipe should feel like a new chapter, not data destruction

The voluntary wipe is emotionally right, especially after a completed project or successful hunt. But in a utility product, irreversible loss is dangerous.

Recommended framing:

> “Start a new chapter”

The old hoardr can be archived for a limited period with a restore path. The user still gets the fresh-start feeling, but a mistaken tap does not erase months of training forever.

## 4.4 Unknown passes should mean “not this one,” not “less like this”

A user can reject an item for many reasons that have nothing to do with taste:

- too busy today;
- too far away;
- already enough clutter;
- not worth the trip;
- timing is wrong;
- simply not interested in that object.

Reasoned passes should teach strongly. Unreasoned passes should teach weakly or not at all.

In particular, an unexplained pass should not automatically punish style tags.

## 4.5 💩 needs careful interpretation

💩 is funny and on-brand, but users will use it loosely. It can mean:

- objectively broken;
- gross;
- ugly;
- scammy;
- not worth moving;
- merely not for them.

It should not become strong judge evidence by default. Treat it as a weak calibration signal unless the user clarifies what kind of junk they meant.

## 4.6 Receipts need human language

`appliedFolds` should absolutely be server-generated. That prevents the client from inventing lessons. But “verbatim” should mean faithful to the server’s truth, not raw machine keys.

Bad receipt:

```text
aesthetic_style:mid_century -3
```

Better receipt:

```text
less mid-century
```

or:

```text
your hoardr learned: fewer chrome pieces
```

The server should own both the exact fold and the canonical human phrasing.

---

## 5. Recommended ranking shape

A better plain-English ranking question is:

> “How glad would this user be that this card appeared near the top right now?”

That decomposes into:

```text
personal desire
× probability the item is still available
× practical feasibility
× ownership/context fit
− uncertainty and regret risk
− attention cost
```

Then apply:

- wildcard exploration;
- diversity;
- tail demotion for passed/suppressed items.

The important semantic change is that feasibility and ownership should often **scale down** desire, not merely subtract a little score. A perfect item the user cannot transport or use is not actually perfect for them.

---

## 6. Recommended amendments to Plan 21

These are the changes I would prioritize before implementation hardens:

1. **Change the state model** from one enum to milestone-based interaction state.
2. **Add exposure and serving context** so every lesson has an opportunity denominator.
3. **Do not use unexplained passes as strong negative taste evidence.**
4. **Split memory into declared facts, learned taste, and inferred facts.**
5. **Make decay read-time and class-dependent.** Declared facts do not decay; taste fades slowly; inferred facts fade faster or need confirmation.
6. **Make claim→saturation category-aware.** Do not treat dining tables, chairs, and consumables alike.
7. **Treat inferred ownership as probabilistic evidence**, never as a fact.
8. **Use smooth confidence-based penalties** rather than threshold cliffs.
9. **Add shadow Jev scoring as an evaluation lane** before any production P3 use.
10. **Reserve a small random control slice** inside wildcard exploration.
11. **Use comparative choice learning** where co-visible cards permit it.
12. **Frame reset as a reversible new chapter**, at least for a grace period.
13. **Make `appliedFolds` faithful but human-legible on the server.**
14. **Model freshness as availability risk**, not just age.

---

## 7. What not to do

- Do not optimize for opens or dwell. Opens are only a step toward treasure.
- Do not treat skipped cards as dislikes.
- Do not ask Jev to predict user behavior directly.
- Do not copy Rust-style punishment into a utility product.
- Do not let inferred facts override explicit user statements.
- Do not let 💩 become strong judge evidence without clarification.
- Do not permanently rewrite weights to implement decay.
- Do not let the receipt layer expose raw internal vocabulary as if it were user language.

---

## 8. Bottom line

The strongest version of this design is:

> a finite daily pile, ranked by expected real-world usefulness, where every interaction is a cautious lesson, taste fades unless reinforced, explicit facts remain durable, and the user can correct or restart the hoardr without losing trust.

The mechanic is promising. The algorithm should stay humble: remember context, avoid overconfident lessons, use Jev for narrow judgments, and measure whether the user leaves faster with better treasure.
