/**
 * Calibration metrics over live-replay results (plan 16 M2).
 *
 * Measures whether the model's self-reported confidence correlates with being
 * right — the number `minKeeperConfidence` gates production on. All three
 * metrics treat `confidence` as P(correct verdict); that is an approximation
 * (the field describes confidence-in-answers) and is labelled as such wherever
 * reported, because the gate uses it exactly that way.
 */

export type CalibrationCase = {
  /** The model's written confidence for this case (0..1). */
  confidence: number;
  /** Whether the produced verdict matched the human-labelled expectation. */
  correct: boolean;
};

export type CalibrationBin = {
  /** Lower bound of the 0.1-wide confidence band. */
  lower: number;
  n: number;
  meanConfidence: number;
  accuracy: number;
};

export type CalibrationMetrics = {
  /** Cases included (tier-1 completed; confidence exists). */
  n: number;
  /** Mean squared error of confidence as P(correct). */
  brier: number;
  /**
   * Mann-Whitney AUROC of confidence vs correctness — the single number for
   * "does the knob mean anything." Null when outcomes are all-same (undefined
   * by definition). Published ~0.52–0.61 for chat-model stated confidence.
   */
  auroc: number | null;
  bins: CalibrationBin[];
};

export function computeCalibration(cases: CalibrationCase[]): CalibrationMetrics {
  const n = cases.length;
  const bins: CalibrationBin[] = [];
  for (let lower = 0; lower < 10; lower++) {
    const members = cases.filter((c) => Math.min(c.confidence, 0.9999) * 10 >= lower && Math.min(c.confidence, 0.9999) * 10 < lower + 1);
    if (members.length === 0) continue;
    bins.push({
      lower: lower / 10,
      n: members.length,
      meanConfidence: members.reduce((s, c) => s + c.confidence, 0) / members.length,
      accuracy: members.filter((c) => c.correct).length / members.length
    });
  }
  const brier = n === 0 ? 0 : cases.reduce((s, c) => s + (c.confidence - (c.correct ? 1 : 0)) ** 2, 0) / n;

  const correct = cases.filter((c) => c.correct);
  const wrong = cases.filter((c) => !c.correct);
  let auroc: number | null = null;
  if (correct.length > 0 && wrong.length > 0) {
    let wins = 0;
    for (const a of correct) {
      for (const b of wrong) {
        if (a.confidence > b.confidence) wins += 1;
        else if (a.confidence === b.confidence) wins += 0.5;
      }
    }
    auroc = wins / (correct.length * wrong.length);
  }
  return { n, brier, auroc, bins };
}
