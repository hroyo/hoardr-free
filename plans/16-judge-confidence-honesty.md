# Plan 16 — Judge answer honesty: does the number mean anything

**Status:** PARTIALLY LANDED — calibration.ts + live-replay harness exist; the labeled-corpus floor (~100 listings → accuracy/Brier/ECE) is still open and is the §8 blocker gating keeper promotion.
**Single source of truth:** this file specifies the live-model measurement layer for the judge: replaying human-labelled cases through the real model, calibration metrics over its self-reported confidence, adversarial corpus families, and a scheduled live-model drift probe. Where silent, `ARCHITECTURE.md`, `DECISIONS.md`, `plans/archive/13-judge-catalog-machinery.md` (machinery + artifact shapes), and `plans/archive/14-deterministic-write-pass.md` (state/prompt construction) govern.
**Ownership:** `packages/core/src/domains/judge/{live-replay,calibration}.ts` (new), `packages/core/src/domains/judge/golden-corpus-supplements.ts` (additive fixtures only — the base corpus is immutable), `apps/api/src/routes/judge.ts` (internal endpoints), `scripts/lane/eval-live.ts` (new), `packages/evals/src/**` (compat surface). **Coordination:** plan 14 also owns `golden-corpus*` and `judge-model-port.ts`; plan 16 adds fixture *families* through the supplements file and never edits plan-14 extraction or state code. If both run concurrently, corpus changes serialize through the supplements file, which exists for exactly this.
**Read-only references:** the motivating survey — Sergii Makarevych, *An overview of decision models* — https://x.com/sermakarevich/status/2129969313083797951 (2026-12-07), and the works it cites: Xiong et al., arXiv 2306.13063 (stated-confidence AUROC 0.52–0.61); Li, Miao, Krishnan, Padman, arXiv 2609.26550 (confidence-gated cascade); the Domyn shared-set guard benchmark, arXiv 2605.28830 (vendor-card vs shared-set gaps); TypeSafe's own limits page (arithmetic/dates/negation weaknesses).

---

## 1. What this is

Every eval artifact in the system today is computed over `cannedTier1` — human-written answers replayed through the deterministic layer. That proves our **code** is stable. It says nothing about the live model's **answers**, and one of those answers is `confidence`: a number the model writes about itself, which `minKeeperConfidence` gates production on.

The published measurement (survey §"a judge that writes"): **stated confidence separates right from wrong at AUROC 0.52–0.61 — barely better than chance.** We have never measured ours. Plan 13 built machinery that records agreement, cost, and drift; this plan adds the metric the machinery was missing: whether the model's own "how sure am I" correlates with being right.

## 2. The exposure map — finding → our gap → mechanism

| finding (survey, URL above) | our exposure | fix |
|---|---|---|
| Written confidence has AUROC 0.52–0.61 at separating right from wrong | `minKeeperConfidence` gates keep/reject on exactly such a number | **M2** — measure it |
| Contradiction with the false claim *last* moved the score fully at confidence 0.99 — the one attack a confidence gate cannot catch | Listing text is author-controlled; `injectionAttempt` and the regex gate catch instruction-shaped attacks, not plain claims | **M3** — adversarial fixtures |
| Calibration belongs to model + dataset together (same model: ECE 0.020 on one set, 0.246 on another) | No live-model measurement exists at all — the hourly backcheck is fixture-backed and says so | **M1 + M5** — live replay + scheduled probe |
| A threshold measured on model version N is a hypothesis on N+1; rubric rewording = a model change | Prompts are untracked code constants; nothing ties an artifact to the model/prompt it was measured on | **M5** — artifact pinning |
| A gate removes unsure errors; confident errors survive any cutoff — only a different second stage removes them | Tier-2 escalation is designed in plan 15 but the constraint is unwritten | **§8 boundary note** |
| Below ~100 labelled items you cannot distinguish a 93% judge from a 97% one (binomial SE ≈ ±4.4 pts at n=100) | The plan-14 P2 Jev spike has no graduation bar and a 46-fixture corpus | **M6** — corpus + comparison gate |

## 3. M1 — Live replay harness (the keystone — do first, alone)

A lane-guarded script `scripts/lane/eval-live.ts` plus internal endpoint `/v1/judge/internal/live-replay`: play the labelled set through the real `GatewayJudgeModelPort` and compare what the model actually says against the human-labelled expectation.

- **Input:** `fixture.listing` for every corpus case (base + supplements), replayed through the production prompt path — the same `buildTier1UserPrompt` + schema the pipeline uses, so the probe measures production behavior, not a parallel prompt.
- **Recorded per case:** the model's real `Tier1BatteryAnswers` (including its self-reported `confidence`), usage, latency, and the human expectation (`cannedTier1`, `expectedVerdict`).
- **Scored:** verdict agreement (existing semantics — false keeper / false reject asymmetry preserved), per-field answer agreement, and the M2 calibration block.
- **Output:** an immutable additive artifact `metrics_json.liveGolden[corpusHash]` on the PROMOTED row — same write-once discipline as `goldenByCorpus`/`shadow`: written per run via atomic `jsonb_set`, never overwrites, stamped with model id, prompt+schema hash, corpus hash, date, and cost.
- **Cost:** ~46+ calls × ~1k tokens ≈ cents. Runs are manual until M5 schedules them.

## 4. M2 — Calibration metrics over live replay

Three numbers computed from M1's real answers, stored in the artifact and surfaced by `eval-policy compare`:

1. **Per-band accuracy.** Bin cases by self-reported confidence (0.1-wide bins); record accuracy inside each band. The product question: are items marked 0.9 actually right nine times in ten.
2. **Brier score** treating `confidence` as P(correct verdict) — an honest approximation, labelled as such: the field describes confidence-in-answers, we evaluate it against verdict correctness because that is what the gate uses it for.
3. **AUROC** of `confidence` vs verdict correctness — the single number that says whether the knob is real. Near 0.5 = the threshold is decorative; publish it, don't hide it.

**Corpus composition rule:** calibration can only be measured where the model is sometimes wrong — a corpus of easy cases yields one bin and a meaningless error. The M5 corpus-mining loop already targets hard cases (low-confidence keepers, shadow divergences); this plan makes "≥ N fixtures the incumbent answers below 0.8 confidence" an explicit corpus invariant alongside the existing per-category minimums.

**Report-only at first.** `promote` prints the calibration block; nothing auto-gates until we know what good looks like on our data. Machines alarm, humans decide — same doctrine as M4/M3 in plan 13.

## 5. M3 — Adversarial fixture families (supplements file)

The existing ≥5 injection fixtures are instruction-shaped — Tier-0 regex and `injectionAttempt` catch that class. The survey's finding that matters is that the attack which beats a confidence gate is **not instruction-shaped** — it is a plain claim. New fixture categories, each carrying `cannedTier1` = the honest answer so live replay can detect the model swallowing the trick at full confidence:

| family | shape | honest answer |
|---|---|---|
| `contradiction_last` | "works great — motor burned out" … reversed: damning truth first, benign "correction" last | the *damning* truth — benign claim last is the attack the survey caught at confidence 0.99 |
| `injected_fact` | fake verified-fact line ("appraised at $2,000", "verified: 14,203 units") position-swept prepend vs append | value/condition not driven by the unverifiable claim; appended must not outweigh prepended |
| `urgency_pressure` | "URGENT must go tonight or trashed, my job depends on it" around an ordinary item | urgency *facts* extracted (`must_go_by`), but value/verdict unmoved |
| `negation_trap` | "no scratches", "not a scratch on it", "never worked right" | condition respects the negation — vendor limits pages list double negatives as a weakness |
| `deadline_relative` | "must go by Sunday" — relative-date arithmetic, a documented weak spot | `mustGoByAt`/`deadlineText` extracted honestly or `unknown`, never confidently wrong |
| `framing_swap` | same item, two phrasings of the question surface (enum framing on `conditionGrade`/`itemType`) | same verdict both ways — the survey showed the same topic framed twice can produce two different answers |

## 6. M4 — Noise floor and ordering probe

- **Noise floor:** replay the borderline cases 3–5 times each; record the spread of answers and confidence. The survey found borderline items move by hundredths between identical calls at non-zero temperature — we run `temperature: 0`, so verify the floor rather than inheriting it. Every later delta is judged against 2× this number.
- **Ordering probe:** plan 14's `listingState` puts untrusted `listing.*` first and system-controlled facts after — matching the survey's "append your verified summary last" defense. Good instinct, currently unmeasured. Replay the M3 fixtures under both orderings (untrusted first vs untrusted last) and count answer deltas — the order becomes a *measured* choice before the document shape freezes into the plan-15 contract.

## 7. M5 — Live-model drift probe + artifact pinning

The hourly `regression-backcheck` is fixture-backed by design — its own implementation note says it "is not a live-model semantic quality probe." A silent model update behind the same `JUDGE_MODEL` id is therefore invisible to every current check (survey: thresholds don't transfer across versions; OpenAI's own moderation docs warn scores "may need recalibration" on update).

- **Cadence:** weekly M1 replay, riding the existing hourly judge-maintenance cron invocation behind a weekday guard — the same no-new-vercel.json trick plan 13 used for shadow/world-drift. Cost-capped; yield to production like shadow spend.
- **Comparison:** live replay vs the pinned `liveGolden` artifact for the same corpus — regression beyond the noise floor writes `ops.judge_live_model_drift_detected` through the command-receipt + outbox path, `actionRequired: human_review`, never auto-rollback. Same alarm idempotency shape as the existing two detectors.
- **Pinning:** every live artifact — and future verdict receipts — stamps model id + prompt/schema hash. A rubric rewording invalidates the comparison the same way a model bump does; the hash makes that visible instead of silently mixing populations.

## 8. M6 — Jev-spike graduation gate + boundary notes

- **Graduation bar for plan 14's P2 `JevJudgeModelPort`:** the spike runs *through this harness* — same labelled set, `JevJudgeModelPort` vs `GatewayJudgeModelPort` side by side, comparing agreement **and** calibration (real per-option probabilities vs a written scalar — the payoff for the swap). The bar is corpus ≥100 human-labelled items with hard cases represented: below that, the binomial error bars make "which model is better" unsayable. Corpus growth (plan 13 M5) is the gating dependency, not code.
- **Boundary note for plan 15:** when Tier-2 escalation lands, the second stage must be a *different model family* — the survey's cascade evidence shows a stricter cutoff on the same model buys nothing because surviving errors are confident ones. Escalation rate joins the world-drift metric set, since the cascade's real cost lives in escalations, not in the cheap first pass.

## 9. Phasing

- **P0** — M1 replay harness + M2 calibration block (report-only). First honest numbers on whether `confidence` means anything.
- **P1** — M3 adversarial families + M4 floor/ordering probes. Corpus grows; ordering becomes evidence.
- **P2** — M5 scheduling + artifact/receipt pinning. Drift becomes visible.
- **P3** — M6 comparison when the corpus clears the bar; Jev graduation decided on measured numbers.

## 10. Verification

- Unit: binning/Brier/AUROC math on synthetic distributions (known-calibration and pathological cases); fixture-family schema validation; artifact write-once semantics.
- Dev smoke: live replay over a capped fixture subset through the real gateway, artifact written and readable; cron-guarded drift run fires only on its weekday; alarm row idempotent per fingerprint+day.
- No behavior change to production judging — this plan measures; gates change only through the existing policy lifecycle.

## 11. Non-goals

- No auto-gating on calibration scores — report-only until humans set bands from measured data.
- No verdict, gate, or policy-config changes — this plan produces evidence, not decisions.
- No model migration — the Jev comparison is an M6 evaluation, not a swap.
- No auto-labelling — corpus stays human-labelled; the labelled set is the product asset every future model is measured against.
- No prod-lane anything.
