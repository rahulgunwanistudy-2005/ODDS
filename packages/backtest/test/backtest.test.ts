import { strict as a } from 'node:assert';
import { test } from 'node:test';
import { DAY, DEFAULT_PARAMETERS, publicView } from '@odds/engine';
import { caseSchema, cohort, daily, replayLedger, stratify } from '../src/model.ts';
import { fitIsotonic, fitPlatt } from '../src/fit.ts';
import { confidence, measure } from '../src/metrics.ts';

const opens = Date.UTC(2024, 0, 1);
const fixture = caseSchema.parse({
  id: 'generated-test', site: 'sample', cluster: 'sample-release', source: 'zenodo-v7', attribution: 'Unit-test fixture',
  project: 'test', kind: 'EPIC_BY_DATE', opens, deadline: opens + 6 * DAY, timezone: 'UTC',
  resolved: opens + 6 * DAY, outcome: 'NO', oracle: 'Fixture entered Done after the deadline.',
  snapshots: [{ at: opens, remaining: 7, weekly: [2,2,3,3], evidence: [{ at: opens + 1, type: 'comment', text: 'future' }] },
    { at: opens + 4 * DAY, remaining: 2, weekly: [3,3,3,3], evidence: [] }],
});
test('split exclusions and deterministic stratification', () => {
  a.equal(cohort(fixture), 'temporal');
  a.equal(cohort({ ...fixture, site: 'apache' }), 'site');
  a.equal(cohort({ ...fixture, site: 'apache', source: 'apache-2026' }), null);
  a.equal(cohort({ ...fixture, outcome: 'VOID' }), null);
  a.equal(cohort({ ...fixture, kind: 'ISSUE_MAKES_VERSION', actualRelease: opens + 20 }), null);
  const entries = Array.from({length: 15}, (_, i) => ({ ...fixture, id: String(i) }));
  a.deepEqual(stratify(entries, 7), stratify(entries.toReversed(), 7));
});
test('replay obeys snapshot boundary and shares the live engine', () => {
  const series = daily(fixture);
  a.ok(!series[0].evidence.includes('future'));
  a.ok(series[1].evidence.includes('future'));
  const ledger = replayLedger(fixture, series, new Map(), value => value);
  const result = publicView(ledger);
  a.equal(result.resolution?.outcome, 'NO');
  const summary = measure([{ c: fixture, events: ledger }], DEFAULT_PARAMETERS);
  a.equal(summary.primary.n, 1);
  a.equal(summary.primary.difference, 0);
  a.equal(summary.primary.ci, null);
});
test('isotonic, Platt and clustered confidence interval', () => {
  const points = [{ p: .1, y: 1 as const, w: 1 }, { p: .2, y: 0 as const, w: 1 }, { p: .9, y: 1 as const, w: 1 }];
  const bins = fitIsotonic(points);
  a.equal(bins.method, 'isotonic');
  if (bins.method === 'isotonic') a.deepEqual(bins.values, [.5, .99]);
  a.ok(fitPlatt(points).slope >= 0);
  const rows = Array.from({ length: 23 }, (_, i) => ({ cluster: String(i), difference: -.02 }));
  const interval = confidence(rows)!;
  a.ok(interval[0] < -.019 && interval[1] < -.019);
});

test('extraction pins the first observable date, excludes uncertain versions and reopens Jira releases', async () => {
  const { extract, factSchema } = await import('../src/extract.ts');
  const fact = factSchema.parse({
    ...fixture, timezone: 'UTC', observedUntil: opens + 12 * DAY,
    statusHistoryComplete: true, membershipHistoryComplete: true, releaseHistoryComplete: true,
    frames: [{at: opens, date: '2024-01-04', done: false, proof: 'first dated Jira observation'},
      {at: opens + DAY, date: '2024-01-09', done: true, proof: 'date edited and issue closed'},
      {at: opens + 2 * DAY, done: false, proof: 'issue reopened'}],
  });
  const result = extract(fact);
  a.ok('included' in result);
  a.equal(result.included.deadline, Date.UTC(2024, 0, 5) - 1);
  a.equal(result.included.outcome, 'NO');
  a.equal(result.included.drifts.length, 1);
  a.ok('excluded' in extract({ ...fact, kind: 'VERSION_BY_DATE', releaseHistoryComplete: false }));
  const release = extract({ ...fact, kind: 'VERSION_BY_DATE', frames: [
    {at: opens, date: '2024-01-04', released: false, proof: 'pinned at first observation'},
    {at: opens + DAY, released: true, proof: 'actual release'},
    {at: opens + 2 * DAY, released: false, proof: 'unreleased'},
  ]});
  a.ok('included' in release);
  a.equal(release.included.outcome, 'NO');
});

test('outside-view questions pin the first date, reopen correctly and ignore later facts', async () => {
  const { evaluate, fitTable, toLedger, toQuestion } = await import('../src/outside.ts');
  const categories = { '1': 'new', '3': 'indeterminate', '5': 'done' };
  const created = Date.UTC(2020, 0, 1);
  const row = { key: 'T-1', site: 'apache', project: 'T', created, status: '5', due: '2020-02-01', changes: [
    { at: created + DAY, field: 'status' as const, from: '1', to: '5' },
    { at: created + 3 * DAY, field: 'status' as const, from: '5', to: '3' },
    { at: created + 4 * DAY, field: 'duedate' as const, from: '2020-01-11', to: '2020-02-01' },
    { at: created + 20 * DAY, field: 'status' as const, from: '3', to: '5' },
  ] };
  const observed = created + 400 * DAY;
  const q = toQuestion(row, categories, observed);
  a.ok('y' in q);
  a.equal(q.deadline, Date.UTC(2020, 0, 12) - 1);
  a.equal(q.y, 0, 'done after the pinned date is a miss');
  a.equal(q.closed, created + DAY);
  a.equal(q.slip, created + 4 * DAY);
  a.ok(q.changes.every(change => change.at < q.deadline));
  a.ok('excluded' in toQuestion({ ...row, status: '9', changes: [] }, categories, observed));
  a.ok('excluded' in toQuestion({ ...row, changes: [] }, categories, observed), 'already done when dated');
  a.ok('excluded' in toQuestion(row, categories, created + 5 * DAY));
  const table = fitTable([q, { ...q, key: 'T-2', y: 1 }]);
  a.equal(publicView(toLedger(q, table)).resolution?.outcome, 'NO');
  a.equal(evaluate([q], table).primary.versusBaseRate.ci, null);
});
