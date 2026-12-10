# docs/archive — consumed documentation

Documents land here when their purpose is fulfilled and their extractable wisdom has been promoted into canonical sources (`DECISIONS.md`, `UI_GUIDELINES.md`, `AGENTS.md`, or the code itself). They are historical record, not guidance — never implement against anything in this directory. The same disposition rule as `plans/archive/`: read for archaeology, not direction.

## Disposition table

| Document | Archived | Why |
|---|---|---|
| `LANDING_REVIEW.md` | 2026-12-06 | Point-in-time review of draft PR #23 (2026-12-03). That page no longer exists — the landing went through complete redesigns since. Findings either fixed or irrelevant to the current machine-driven page. |
| `EXPO_APP_GATE_AUTH.md` | 2026-12-06 | Research findings fully consumed: open items were extracted into `DECISIONS.md` (2026-12-04) and are now resolved — session transport settled by the `@better-auth/expo` adoption in plan 11, reverse-domain schemes decided 2026-12-06, rejections preserved in DECISIONS.md so they can't be re-litigated. |
| `SERENDIPITY_DESIRE_PIPELINE_PLAN.md` | 2026-12-10 | Superseded before execution by `docs/archive/SERENDIPITY_DESIRE_PIPELINE_PLAN_V2.md`, which landed and was verified against live dev infrastructure the same day. The v1 draft's intent (batch vision "Object of Desire" pass + escalation ladder) shipped in revised form; the empirical record lives in V2. |
| `SERENDIPITY_DESIRE_PIPELINE_PLAN_V2.md` | 2026-12-10 | Fully landed: Phases 1–3 + 5 verified against live dev (sweep, cron, GIN mirror, lenses, desire-first `listing_embeddings` re-embed via `desireEmbedContent`). Retained as the substrate & measurement evidence record (411-listing audit, variant A/Bs, batch benchmarks) — code comments still cite its sections as design rationale. Only Phase 4 (optional auto Tier-2 comps) remains, by design deferred. |
| `SERENDIPITY_FEED_BRAINSTORM.md` | 2026-12-10 | Superseded by `docs/SERENDIPITY_FEED.md`. Retained as the UX-vocabulary record — the 9 browsing paradigms, picker personas/moods, composition rules, and the grounded codebase strength ranking. Its §4 metadata audit and §5 rankings were point-in-time snapshots; the canonical feed direction lives in the new doc. |
| `SERENDIPITY_HOMEPAGE_OPTIONS.md` | 2026-12-10 | Superseded by `docs/SERENDIPITY_FEED.md`. Retained as the decision record — composition options A–F, engines P0–P3, steering S1–S3, the three sequencing paths, and the X-algorithm appendix that validated read-time scoring / state-not-scores. Its "position for the record" (Path 3) was adopted. |
| `SERENDIPITY_PERSONAL_FEED.md` | 2026-12-10 | Superseded by `docs/SERENDIPITY_FEED.md`. Retained as the durable-projection destination spec (deferred, not cancelled), the `user_listing_state` lifecycle semantics, and the measurement plan — with its header sequencing/boundary revisions preserving how the decisions evolved. |
