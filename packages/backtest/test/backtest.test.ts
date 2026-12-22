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
