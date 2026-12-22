import { DAY } from './question.ts';

// The outside view: how often work in the same position made its date in public Jira history.
export type Stage = 'todo' | 'active' | 'done';
export type OutsideState = { stage: Stage; moved: boolean; daysLeft: number };
export type OutsideCell = { n: number; yes: number };
export type OutsideTable = { overall: OutsideCell; cells: Record<string, OutsideCell> };
export const OUTSIDE_CUTS = [1, 3, 7, 14, 30, 60, 120] as const;
export const OUTSIDE_PRIOR = 20;

export const stageOf = (category: string): Stage | null =>
  category === 'done' ? 'done' : category === 'indeterminate' ? 'active' : category === 'new' ? 'todo' : null;
/** A Jira date that is gone or later than the pinned one signals a slip. */
export const hasMoved = (current: number | null, pinned: number) => current === null || current > pinned;
const horizon = (daysLeft: number) => {
  const index = OUTSIDE_CUTS.findIndex(cut => daysLeft <= cut);
  return index < 0 ? OUTSIDE_CUTS.length : index;
};
/** From most to least specific. */
export function outsideKeys({ stage, moved, daysLeft }: OutsideState): [string, string, string] {
  const byHorizon = stage + '/' + horizon(daysLeft);
  return [byHorizon + (moved ? '/moved' : '/held'), byHorizon, stage];
}
export function outsideReference(table: OutsideTable, state: OutsideState): { p: number; n: number } {
  let p = table.overall.n ? table.overall.yes / table.overall.n : 0.5;
  const keys = outsideKeys(state);
  for (const key of keys.toReversed()) {
    const cell = table.cells[key];
    if (cell) p = (cell.yes + OUTSIDE_PRIOR * p) / (cell.n + OUTSIDE_PRIOR);
  }
  return { p, n: table.cells[keys[0]]?.n ?? 0 };
}

/** Plain words for a reference class, for the tape and the agent. */
export function describeOutside(key: string): string {
  const [stage, cut, moved] = key.split('/');
  const index = Number(cut);
  const from = index ? OUTSIDE_CUTS[index - 1] : 0;
  const range = index >= OUTSIDE_CUTS.length ? 'more than ' + from + ' days left'
    : index === 0 ? 'a day or less left' : from + ' to ' + OUTSIDE_CUTS[index] + ' days left';
  return ({ todo: 'Not started', active: 'In progress', done: 'Marked done' }[stage] ?? stage) + ', ' + range +
    (moved === 'moved' ? ', Jira date moved past the pinned date' : '');
}

export type OutsideChange = { at: number; stage?: Stage; moved?: boolean };
/** Every moment the reference class changes between opening and end, including calendar cuts. */
export function outsideTimeline(open: number, deadline: number, end: number, initial: Stage, changes: readonly OutsideChange[]) {
  const times = new Set([open, ...changes.map(change => change.at), ...OUTSIDE_CUTS.map(cut => deadline - cut * DAY)]);
  let stage = initial;
  let moved = false;
  let cursor = 0;
  const ordered = [...changes].sort((a, b) => a.at - b.at);
  return [...times].filter(at => at >= open && at < end).sort((a, b) => a - b).map(at => {
    for (; cursor < ordered.length && ordered[cursor].at <= at; cursor++) {
      stage = ordered[cursor].stage ?? stage;
      moved = ordered[cursor].moved ?? moved;
    }
    return { at, state: { stage, moved, daysLeft: (deadline - at) / DAY } };
  });
}
