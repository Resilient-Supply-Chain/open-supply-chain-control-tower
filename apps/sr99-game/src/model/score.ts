import { SCORING, type Outcome } from './design';

/**
 * Resilience score, 0-100, higher is better (v0.3 formula):
 * 100 - (0.5 x safety penalty + 0.3 x delay as % of 12 h cap + 0.2 x cost as % of $5,000 cap),
 * rounded half up. All inputs are simulated design parameters.
 */
export function score(o: Outcome): number {
  const { weights, delayCapHours, costCapUsd, riskScaleMax, roundingEpsilon } = SCORING;
  const S = o.riskPenalty;
  const D = o.additionalDelayHours;
  const C = o.incrementalCostUsd;
  if (![S, D, C].every((x) => Number.isFinite(x) && x >= 0) || S > riskScaleMax) {
    throw new RangeError('Invalid scoring inputs');
  }
  const raw = 100 - (
    weights.safety * S +
    weights.delay * Math.min(100, (D / delayCapHours) * 100) +
    weights.cost * Math.min(100, (C / costCapUsd) * 100)
  );
  return Math.max(0, Math.min(100, Math.floor(raw + 0.5 + roundingEpsilon)));
}
