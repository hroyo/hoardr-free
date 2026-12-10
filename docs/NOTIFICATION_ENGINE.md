# NOTIFICATION_ENGINE — Per-User Desirability & Alert Delivery

*Status: boundary doc — defines ownership. The judge battery owns admission; this engine owns "is this worth YOUR time."*

## 1. What this is

The **Notification Engine** turns keeper inventory into the product promise: *"94 scanned · 3 worth your time."* Everything downstream of the judge — per-user desirability, match scoring, alert ranking, and delivery — lives here, independent of listing admission.

## 2. Why it's independent

A scam is bad for everyone (universal); "worth your Saturday" is per-person. Mixing the two was the `worth_alerting` bug: the judge battery asked a universal *"is this desirable?"* and Jev's honest answer was a dead-zone ~0.5 on most real listings — desirability isn't decidable without a user. The question was removed from the judge battery (2026-12-10); desirability questions live **here, always asked against a user context**.

| | Judge (`TASTE_MATCH_ENGINE` Engine 1) | Notification Engine |
|---|---|---|
| Question | Is this listing real, safe, and accurately described? | Would *this* user want *this* item, enough to interrupt them? |
| Authority | Universal admission | Per-person filter |
| Model | Jev battery over `listingState` + `model.jpg` | Deterministic ledger scorer + Jev match scorer |
| Failure mode | `needs_review` / `reject` | Simply doesn't alert — no harm done |

## 3. The funnel

```
keeper inventory (attrs from the battery)
   → physics/feasibility — deterministic: user's vehicle/crew/stairs/schedule
     vs item's weightClass/sizeClass/carryCrew/handoffSetting (hard filter, $0)
   → taste scoring — two rungs:
       · deterministic ledger scorer — always-on, $0, dimension:value affinities
       · Jev-native match scorer — Score each keeper vs a taste brief rendered
         from UserTasteDocument; one decide() per user per batch
         (docs.typesafe.ai/demos/airbnb-listing-search — 50 listings, 1 request)
   → alert budget — bounded count, ranked; every alert carries its why
   → delivery — push/digest, lane-local
```

## 4. What it reads — and never does

- **Reads:** `listings.attrs` (closed spine + descriptors), `taste_ledger`, `UserTasteDocument` (physics + facets + brief), `outcome_events`, `user_listing_state` (seen/passed/saved/claimed — shared substrate, written by feed interactions).
- **Never does:** re-judge legitimacy (the judge already decided), vote on admission, feed answers back into `decideJudgeVerdict`, or compute the browse feed's ordering — feed relevance lives in the feed read model (`docs/SERENDIPITY_FEED.md`); this engine answers only *"should we interrupt this user right now, and how?"* per the 2026-12-10 boundary decision (DECISIONS.md).

## 5. Desirability questions are per-user by construction

Any "worth alerting" question is reformulated with a user in scope — *"would a user whose brief says X want this item?"* — as Jev `Score`/`Noul` against the rendered taste brief, or a `Choice`/`Score` on composite utility. Never a bare listing-level boolean.

## 6. North-star + evals

- **Primary:** alert→claim rate.
- **Secondary:** time-to-claim, alert→regret (claimed then abandoned), suppressed-alert precision (would the skipped ones have been claimed?).
- The alert budget is measured, not a vibe: if users routinely claim fewer than the top 3, the budget tightens.

## 7. Cascades

The "what's good today?" relational reranker is a chat-LLM job over the Jev-scored shortlist (`TASTE_MATCH_ENGINE` §4 — slow reasoning belongs to the Agent Harness, never to Jev). Cascade A (claim verification) applies when the producer pass writes listing descriptors.
