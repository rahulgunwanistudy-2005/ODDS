import type { ForecasterKind } from './question.ts';
export const ANONYMITY_MINIMUM = 3;
export type Calibration = { method: 'identity' } | { method: 'platt'; slope: number; intercept: number }
  | { method: 'isotonic'; upper: number[]; values: number[] };
export type Parameters = {
  extremity: number; priorStrength: number; kindWeights: Record<ForecasterKind, number>; aiCalibration: Calibration;
};
export const DEFAULT_PARAMETERS: Parameters = {
  extremity: 1, priorStrength: 12, kindWeights: { human: 1, math: 1, ai: 0.65, agent: 0, outside: 0.35 },
  aiCalibration: { method: 'identity' },
};
export type Performance = { n: number; brier: number };
export type Vote = { forecasterId: string; kind: ForecasterKind; p: number; performance?: Performance };
export type Pool = { p: number | null; humans: number | null; humanCount: number | null; math: number | null; ai: number | null; outside: number | null };

export const clip = (p: number) => Math.min(0.99, Math.max(0.01, p));
export const logit = (p: number) => Math.log(clip(p) / (1 - clip(p)));
export const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));

export function calibrate(p: number, map: Calibration): number {
  if (map.method === 'platt') return clip(sigmoid(map.intercept + Math.max(0, map.slope) * logit(p)));
  if (map.method === 'isotonic') {
    const index = map.upper.findIndex(upper => p <= upper);
    return clip((index < 0 ? map.values.at(-1) : map.values[index]) ?? p);
  }
  return p;
}

export function skillWeight(performance: Performance | undefined, priorStrength: number, mean = 0.25): number {
  if (!performance || performance.n <= 0) return 1;
  const shrunk = (performance.n * performance.brier + priorStrength * mean) / (performance.n + priorStrength);
  return (mean + 0.05) / (shrunk + 0.05);
}

export function mix(values: readonly { p: number; weight: number }[], extremity = 1): number | null {
  let total = 0;
  let weighted = 0;
  for (const {p, weight} of values) {
    if (weight <= 0) continue;
    total += weight;
    weighted += weight * logit(p);
  }
  return total ? clip(sigmoid(extremity * weighted / total)) : null;
}

export function pool(votes: Iterable<Vote>, parameters = DEFAULT_PARAMETERS): Pool {
  const groups: Record<ForecasterKind, Vote[]> = { human: [], math: [], ai: [], agent: [], outside: [] };
  const latest = new Map<string, Vote>();
  for (const vote of votes) latest.set(vote.forecasterId, vote);
  for (const vote of latest.values()) groups[vote.kind].push(vote);
  const visible = groups.human.length >= ANONYMITY_MINIMUM;
  const aggregate = (kind: ForecasterKind) => mix(groups[kind].map(vote => ({
    p: kind === 'ai' ? calibrate(vote.p, parameters.aiCalibration) : vote.p,
    weight: skillWeight(vote.performance, parameters.priorStrength),
  })));
  const humans = visible ? aggregate('human') : null;
  const math = aggregate('math');
  const ai = aggregate('ai');
  const agent = aggregate('agent');
  const outside = aggregate('outside');
  const channels = { human: humans, math, ai, agent, outside };
  const values = (Object.keys(channels) as ForecasterKind[]).flatMap(kind => {
    const p = channels[kind];
    return p === null ? [] : [{ p, weight: parameters.kindWeights[kind] * skillWeight(groups[kind].length === 1 && kind !== 'human' ? groups[kind][0].performance : undefined, parameters.priorStrength) }];
  });
  return { p: mix(values, parameters.extremity), humans, humanCount: visible ? groups.human.length : null, math, ai, outside };
}

type Group = { n: number; weight: number; weightedLogit: number };
export class PoolAccumulator {
  private readonly groups: Record<ForecasterKind, Group> = {
    human: { n: 0, weight: 0, weightedLogit: 0 }, math: { n: 0, weight: 0, weightedLogit: 0 },
    ai: { n: 0, weight: 0, weightedLogit: 0 }, agent: { n: 0, weight: 0, weightedLogit: 0 },
    outside: { n: 0, weight: 0, weightedLogit: 0 },
  };
  private readonly parameters: Parameters;
  constructor(parameters: Parameters) { this.parameters = parameters; }
  add(vote: Vote, change: -1 | 1) {
    const group = this.groups[vote.kind];
    const weight = skillWeight(vote.performance, this.parameters.priorStrength);
    const p = vote.kind === 'ai' ? calibrate(vote.p, this.parameters.aiCalibration) : vote.p;
    group.n += change;
    group.weight += weight * change;
    group.weightedLogit += logit(p) * weight * change;
    if (!group.n) { group.weight = 0; group.weightedLogit = 0; }
  }
  value(): Pool {
    const humanCount = this.groups.human.n;
    const aggregate = (kind: ForecasterKind) => {
      const group = this.groups[kind];
      return group.n ? clip(sigmoid(group.weightedLogit / group.weight)) : null;
    };
    const humans = humanCount >= ANONYMITY_MINIMUM ? aggregate('human') : null;
    const math = aggregate('math');
    const ai = aggregate('ai');
    const outside = aggregate('outside');
    const channels = { human: humans, math, ai, agent: aggregate('agent'), outside };
    const values = (Object.keys(channels) as ForecasterKind[]).flatMap(kind => {
      const p = channels[kind];
      const group = this.groups[kind];
      return p === null ? [] : [{ p, weight: this.parameters.kindWeights[kind] * (group.n === 1 && kind !== 'human' ? group.weight : 1) }];
    });
    return { p: mix(values, this.parameters.extremity), humans, humanCount: humans === null ? null : humanCount, math, ai, outside };
  }
}
