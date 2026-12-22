import type { Driver, Question, Resolution } from './question.ts';
import { DEFAULT_PARAMETERS, PoolAccumulator } from './pool.ts';
import type { Parameters, Pool, Vote } from './pool.ts';
export type Reference = { key: string; n: number };
type Base = { seq: number; at: number };
export type LedgerEvent = Base & (
  | { type: 'QUESTION_OPENED'; question: Question }
  | ({ type: 'FORECAST'; reason?: string; evidenceHash?: string; drivers?: Driver[]; reference?: Reference } & Vote)
  | { type: 'BOT_UNAVAILABLE'; kind: 'ai' | 'math'; evidenceHash?: string; message: string; withdraw?: boolean }
  | { type: 'DATE_DRIFT'; deadline: number | null }
  | { type: 'ON_TRACK'; value: boolean }
  | { type: 'VERSION_STATE'; released: boolean }
  | { type: 'RESOLVED' | 'VOIDED'; resolution: Resolution }
  | { type: 'REOPENED'; evidence: string }
);
export type NewEvent = LedgerEvent extends infer E ? E extends LedgerEvent ? Omit<E, 'seq'> : never : never;
export type Point = Pool & { at: number; drivers: Driver[]; reference?: Reference };
export type Ledger = {
  question: Question | null; resolution: Resolution | null;
  forecasts: Map<string, Extract<LedgerEvent, { type: 'FORECAST' }>>;
  drifts: Extract<LedgerEvent, { type: 'DATE_DRIFT' }>[];
  status: Extract<LedgerEvent, { type: 'ON_TRACK' }>[];
  unavailable: Partial<Record<'math' | 'ai', string>>;
  points: Point[];
};

export function reduceLedger(events: readonly LedgerEvent[], asOf = Infinity, parameters: Parameters = DEFAULT_PARAMETERS): Ledger {
  const state: Ledger = { question: null, resolution: null, forecasts: new Map(), drifts: [], status: [], unavailable: {}, points: [] };
  const pool = new PoolAccumulator(parameters);
  for (const event of [...events].sort((a, b) => a.at - b.at || a.seq - b.seq)) {
    if (event.at > asOf) break;
    switch (event.type) {
      case 'QUESTION_OPENED': state.question ??= event.question; break;
      case 'RESOLVED': case 'VOIDED': state.resolution = event.resolution; break;
      case 'REOPENED': state.resolution = null; break;
      case 'DATE_DRIFT': state.drifts.push(event); break;
      case 'ON_TRACK': state.status.push(event); break;
      case 'BOT_UNAVAILABLE':
        state.unavailable[event.kind] = event.message;
        if (event.withdraw && !state.resolution) {
          for (const [id, vote] of state.forecasts) if (vote.kind === event.kind) { pool.add(vote, -1); state.forecasts.delete(id); }
          state.points.push({ at: event.at, ...pool.value(), drivers: [] });
        }
        break;
      case 'FORECAST':
        if (state.resolution) break;
        {
          const previous = state.forecasts.get(event.forecasterId);
          if (previous) pool.add(previous, -1);
          pool.add(event, 1);
          state.forecasts.set(event.forecasterId, event);
        }
        if (event.kind === 'math' || event.kind === 'ai') delete state.unavailable[event.kind];
        // A private event only adds a public point once it can contribute to an aggregate.
        {
          const aggregate = pool.value();
          if (event.kind !== 'human' || aggregate.humanCount !== null) {
            state.points.push({ at: event.at, ...aggregate, drivers: event.kind === 'ai' ? (event.drivers ?? []) : [],
              ...(event.kind === 'outside' && event.reference ? { reference: event.reference } : {}) });
          }
        }
        break;
    }
  }
  return state;
}

export function publicView(events: readonly LedgerEvent[], viewer?: string, asOf = Infinity, parameters = DEFAULT_PARAMETERS) {
  const state = reduceLedger(events, asOf, parameters);
  const own = viewer ? state.forecasts.get(viewer) : undefined;
  return {
    question: state.question, resolution: state.resolution, current: state.points.at(-1) ?? null,
    points: state.points, drifts: state.drifts.map(({ at, deadline }) => ({ at, deadline })),
    onTrack: state.status.at(-1)?.value ?? null, unavailable: state.unavailable,
    own: own?.kind === 'human' ? { p: own.p, reason: own.reason ?? '', at: own.at } : null,
  };
}
