import { leadDays, publicView, reliability, seededRandom, timeAverage } from '@odds/engine';
import type { Observation, Parameters } from '@odds/engine';
import { fitPlatt } from './fit.ts';
import type { Episode } from './fit.ts';

const mean = (values: number[]) => values.length ? values.reduce((a,b) => a + b, 0) / values.length : null;

export function confidence(rows: { cluster: string; difference: number }[], draws = 2000, seed = 'odds-v1-ci'): [number, number] | null {
  const clusters = new Map<string, number[]>();
  for (const row of rows) {
    const group = clusters.get(row.cluster) ?? [];
    group.push(row.difference);
    clusters.set(row.cluster, group);
  }
  const groups = [...clusters.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, values]) => values);
  if (groups.length < 20) return null;
  const random = seededRandom(seed);
  const estimates = Array.from({ length: draws }, () => {
    let total = 0, count = 0;
    for (let j = 0; j < groups.length; j++) {
      const group = groups[Math.floor(random() * groups.length)];
      total += group.reduce((a, b) => a + b, 0);
      count += group.length;
    }
    return total / count;
  }).sort((a, b) => a - b);
  return [estimates[Math.floor(draws * .025)], estimates[Math.ceil(draws * .975) - 1]];
}

export function measure(episodes: Episode[], parameters: Parameters) {
  const rows: { cluster: string; difference: number; math: number; pooled: number; mathLoss: number; poolLoss: number }[] = [];
  const observations: Observation[] = [];
  const warning = { days: [] as number[], missed: 0 };
  const aiMatched: { ai: number; math: number }[] = [];
  let mathUnavailable = 0;
  for (const {c, events} of episodes) {
    const points = publicView(events, undefined, c.resolved, parameters).points;
    const complete = points.filter(point => point.math !== null && point.p !== null);
    const y = c.outcome === 'YES' ? 1 : 0;
    const math = timeAverage(complete.map(point => ({ at: point.at, p: point.math! })), c.opens, c.resolved, y);
    const pooled = timeAverage(complete.map(point => ({ at: point.at, p: point.p! })), c.opens, c.resolved, y);
    if (math && pooled) {
      rows.push({ cluster: c.site + '/' + c.cluster, difference: pooled.brier - math.brier,
        math: math.brier, pooled: pooled.brier, mathLoss: math.logLoss, poolLoss: pooled.logLoss });
      observations.push({ p: complete[0].p!, y });
    } else mathUnavailable++;
    const shared = complete.filter(point => point.ai !== null);
    const ai = timeAverage(shared.map(point => ({ at: point.at, p: point.ai! })), c.opens, c.resolved, y);
    const sameMath = timeAverage(shared.map(point => ({ at: point.at, p: point.math! })), c.opens, c.resolved, y);
    if (ai && sameMath) aiMatched.push({ ai: ai.brier, math: sameMath.brier });
    if (y === 0) {
      const days = leadDays(points, Math.min(c.firstJiraSlip ?? c.resolved, c.resolved));
      if (days === null) warning.missed++;
      else warning.days.push(days);
    }
  }
  const primary = { n: rows.length, mathBrier: mean(rows.map(row => row.math)), poolBrier: mean(rows.map(row => row.pooled)),
    difference: mean(rows.map(row => row.difference)), ci: confidence(rows), mathUnavailable };
  const sorted = warning.days.sort((a,b) => a - b);
  return { primary, reliability: reliability(observations), warning: { ...warning, median: sorted.length ? sorted[(sorted.length - 1) >> 1] : null },
    secondary: { mathLogLoss: mean(rows.map(row => row.mathLoss)), poolLogLoss: mean(rows.map(row => row.poolLoss)),
      calibrationSlope: observations.length ? fitPlatt(observations.map(value => ({ ...value, w: 1 }))).slope : null,
      aiMatched: { n: aiMatched.length, aiBrier: mean(aiMatched.map(row => row.ai)), mathBrier: mean(aiMatched.map(row => row.math)) } } };
}
