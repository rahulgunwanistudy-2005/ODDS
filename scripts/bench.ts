import { performance } from 'node:perf_hooks';
import { publicView } from '@odds/engine';
import type { LedgerEvent } from '@odds/engine';

function scenario(n: number) {
  const events: LedgerEvent[] = Array.from({ length: n }, (_, i) => ({
    type: 'FORECAST', seq: i + 1, at: 1000 + i, p: ((i * 31) % 100) / 100,
    kind: i % 16 === 0 ? 'math' : 'human', forecasterId: i % 16 === 0 ? 'math' : 'actor-' + i % 35,
  }));
  const samples = Array.from({ length: 25 }, () => {
    const start = performance.now();
    publicView(events, 'actor-5');
    return performance.now() - start;
  }).sort((a, b) => a - b);
  return { events: n, p50ms: +samples[12].toFixed(2), p95ms: +samples[23].toFixed(2) };
}
console.log(JSON.stringify({ scope: 'in-memory ledger projection only', cases: [scenario(5000), scenario(50000)] }, null, 2));
