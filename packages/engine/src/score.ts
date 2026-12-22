import { clip } from './pool.ts';
export type Observation = { p: number; y: 0 | 1 };
export type ForecastPoint = { at: number; p: number };
export type Score = { brier: number; logLoss: number; coverage: number };
export const brier = (p: number, y: 0 | 1) => (p - y) ** 2;
export const logLoss = (p: number, y: 0 | 1) => -Math.log(y === 1 ? clip(p) : 1 - clip(p));

export function timeAverage(points: readonly ForecastPoint[], start: number, end: number, y: 0 | 1): Score | null {
  if (end <= start) return null;
  const sorted = [...points].filter(point => point.at < end).sort((a, b) => a.at - b.at);
  let duration = 0;
  let squared = 0;
  let loss = 0;
  for (let i = 0; i < sorted.length; i++) {
    const point = sorted[i];
    const weight = Math.max(0, (sorted[i + 1]?.at ?? end) - Math.max(start, point.at));
    duration += weight;
    squared += weight * brier(point.p, y);
    loss += weight * logLoss(point.p, y);
  }
  return duration > 0 ? { brier: squared / duration, logLoss: loss / duration, coverage: duration / (end - start) } : null;
}

export function wilson(success: number, n: number, z = 1.96): [number, number] | null {
  if (!n) return null;
  const p = success / n;
  const d = 1 + z ** 2 / n;
  const mid = (p + z ** 2 / (2 * n)) / d;
  const margin = z * Math.sqrt((p * (1 - p) + z ** 2 / (4 * n)) / n) / d;
  return [Math.max(0, mid - margin), Math.min(1, mid + margin)];
}

export function reliability(values: readonly Observation[], bins = 10) {
  return Array.from({ length: bins }, (_, i) => {
    const members = values.filter(({p}) => Math.min(bins - 1, Math.floor(p * bins)) === i);
    const n = members.length;
    const yes = members.reduce((total, item) => total + item.y, 0);
    return { lower: i / bins, upper: (i + 1) / bins, n,
      forecast: n ? members.reduce((total, item) => total + item.p, 0) / n : null,
      observed: n ? yes / n : null, interval: wilson(yes, n),
    };
  });
}
