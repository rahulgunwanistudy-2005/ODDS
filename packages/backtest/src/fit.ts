import { clip, logit, sigmoid, timeAverage } from '@odds/engine';
import { publicView } from '@odds/engine';
import type { Calibration, LedgerEvent, Observation, Parameters, Performance } from '@odds/engine';
import type { Case } from './model.ts';
import { priorParameters } from './model.ts';
export type Episode = { c: Case; events: LedgerEvent[] };
type Weighted = Observation & { w: number };

export function fitPlatt(values: readonly Weighted[]): Extract<Calibration, { method: 'platt' }> {
  let intercept = 0;
  let slope = 1;
  const total = values.reduce((sum, value) => sum + value.w, 0);
  if (!total) return { method: 'platt', slope, intercept };
  for (let i = 0; i < 300; i++) {
    let slopeGradient = 0;
    let interceptGradient = 0;
    for (const {p, y, w} of values) {
      const x = logit(p);
      const error = (sigmoid(intercept + slope * x) - y) * w;
      interceptGradient += error;
      slopeGradient += error * x;
    }
    intercept -= .08 * (interceptGradient / total + .01 * intercept);
    slope = Math.max(0, slope - .08 * (slopeGradient / total + .01 * (slope - 1)));
  }
  return { method: 'platt', slope, intercept };
}
export function fitIsotonic(values: readonly Weighted[]): Calibration {
  const blocks: { upper: number; weight: number; positives: number }[] = [];
  for (const item of [...values].sort((a,b) => a.p - b.p)) {
    const previous = blocks.at(-1);
    if (previous?.upper === item.p) {
      previous.weight += item.w;
      previous.positives += item.y * item.w;
    } else blocks.push({ upper: item.p, weight: item.w, positives: item.y * item.w });
    while (blocks.length > 1) {
      const right = blocks.at(-1)!;
      const left = blocks.at(-2)!;
      if (left.positives / left.weight <= right.positives / right.weight) break;
      blocks.splice(-2, 2, { upper: right.upper, weight: left.weight + right.weight, positives: left.positives + right.positives });
    }
  }
  if (!blocks.length) return { method: 'identity' };
  return { method: 'isotonic', upper: blocks.map(block => block.upper), values: blocks.map(block => clip(block.positives / block.weight)) };
}
function forTraining(episodes: Episode[]): Weighted[] {
  return episodes.flatMap(({c, events}) => {
    const estimates = events.flatMap(e => e.type === 'FORECAST' && e.kind === 'ai' ? [e.p] : []);
    return estimates.map(p => ({ p, y: (c.outcome === 'YES' ? 1 : 0) as 0 | 1, w: 1 / estimates.length }));
  });
}

export function withPastPerformance(episodes: Episode[], history: Episode[] = episodes): Episode[] {
  const totals = { math: [] as { at: number; brier: number }[], ai: [] as { at: number; brier: number }[] };
  for (const {c, events} of [...history].sort((a,b) => a.c.resolved - b.c.resolved)) {
    for (const kind of ['math', 'ai'] as const) {
      const estimates = events.flatMap(e => e.type === 'FORECAST' && e.kind === kind ? [{ at: e.at, p: e.p }] : []);
      const score = timeAverage(estimates, c.opens, c.resolved, c.outcome === 'YES' ? 1 : 0);
      if (score) {
        const series = totals[kind];
        series.push({ at: c.resolved, brier: (series.at(-1)?.brier ?? 0) + score.brier });
      }
    }
  }
  const performance = (kind: 'math' | 'ai', at: number): Performance | undefined => {
    const series = totals[kind];
    let left = 0;
    let right = series.length;
    while (left < right) {
      const mid = Math.floor((left + right) / 2);
      if (series[mid].at < at) left = mid + 1;
      else right = mid;
    }
    return left ? { n: left, brier: series[left - 1].brier / left } : undefined;
  };
  return episodes.map(({c, events}) => ({ c, events: events.map(event => {
    if (event.type !== 'FORECAST' || (event.kind !== 'math' && event.kind !== 'ai')) return event;
    return { ...event, performance: performance(event.kind, event.at) };
  }) }));
}

function loss(episodes: Episode[], parameters: Parameters) {
  const scores = episodes.flatMap(({c, events}) => {
    const sequence = publicView(events, undefined, Infinity, parameters).points.flatMap(point => point.p === null ? [] : [{ at: point.at, p: point.p }]);
    const score = timeAverage(sequence, c.opens, c.resolved, c.outcome === 'YES' ? 1 : 0);
    return score ? [score.logLoss] : [];
  });
  return scores;
}

export function fit(episodes: Episode[]): Parameters {
  const ordered = [...episodes].sort((a,b) => a.c.resolved - b.c.resolved || a.c.id.localeCompare(b.c.id));
  if (ordered.length < 8) throw new Error('Need at least eight training questions for expanding validation.');
  const calibrators = [(points: Weighted[]): Calibration => ({ method: 'identity' }), fitPlatt, fitIsotonic];
  const folds = [1, 2, 3].map(quarter => {
    const validation = ordered.slice(Math.floor(ordered.length * quarter / 4), Math.floor(ordered.length * (quarter + 1) / 4));
    const earliest = Math.min(...validation.map(episode => episode.c.opens));
    const training = ordered.slice(0, Math.floor(ordered.length * quarter / 4)).filter(e => e.c.resolved < earliest);
    return { calibration: calibrators.map(calibrate => calibrate(forTraining(training))), test: withPastPerformance(validation, training) };
  });
  let winner = { index: 0, parameters: priorParameters, loss: Infinity };
  for (const [index] of calibrators.entries()) for (const extremity of [1, .75, 1.25, 1.5])
    for (const priorStrength of [12, 4, 24]) for (const ai of [.5, .25, 1, 2]) {
      const candidate: Parameters = { ...priorParameters, extremity, priorStrength, kindWeights: { ...priorParameters.kindWeights, ai } };
      const scores = folds.flatMap(fold => loss(fold.test, { ...candidate, aiCalibration: fold.calibration[index] }));
      const value = scores.length ? scores.reduce((sum, score) => sum + score, 0) / scores.length : Infinity;
      if (value + 1e-9 < winner.loss) winner = { index, parameters: candidate, loss: value };
    }
  return { ...winner.parameters, aiCalibration: calibrators[winner.index](forTraining(ordered)) };
}
