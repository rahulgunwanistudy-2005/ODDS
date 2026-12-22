import { strict as a } from 'node:assert';
import { test } from 'node:test';
import {
  DAY, deadlineAt, deadlineDate, resolveIssue, resolveIssueMakesVersion, resolveManual, resolveVersion, releaseAt, reduceLedger, publicView,
  pool, PoolAccumulator, DEFAULT_PARAMETERS, clip, mix, calibrate, skillWeight, seededRandom, monteCarlo,
  evidenceWindow, groundDrivers, brier, logLoss, timeAverage, reliability, wilson, sustainedBelow, leadDays, honesty,
} from '../src/index.ts';
import type { Driver, LedgerEvent, Question, Vote } from '../src/index.ts';

const q: Question = { id: 'question', kind: 'EPIC_BY_DATE', projectId: '1',
  subject: { id: '2', type: 'issue', key: 'AA-2', title: 'A task' }, pinnedDeadline: DAY * 6, timezone: 'UTC',
  createdAt: DAY, createdBy: 'system' };
const open: LedgerEvent = { type: 'QUESTION_OPENED', question: q, at: DAY, seq: 1 };
const near = (a1: number, a2: number) => a.ok(Math.abs(a1 - a2) < 1e-10, a1 + ' != ' + a2);
const human = (seq: number, forecasterId: string, p: number): LedgerEvent => ({
  type: 'FORECAST', seq, at: DAY + seq, kind: 'human', forecasterId, p, reason: 'secret ' + forecasterId,
});

test('pins calendar dates in the project zone through daylight saving and validates dates', () => {
  a.equal(new Date(deadlineAt('2026-03-08', 'America/New_York')).toISOString(), '2026-03-09T03:59:59.999Z');
  a.equal(new Date(deadlineAt('2026-11-01', 'America/New_York')).toISOString(), '2026-11-02T04:59:59.999Z');
  a.equal(new Date(deadlineAt('2026-06-30', 'Asia/Kolkata')).toISOString(), '2026-06-30T18:29:59.999Z');
  for (const zone of ['America/New_York', 'Asia/Kolkata', 'Pacific/Kiritimati', 'UTC']) a.equal(deadlineDate(deadlineAt('2026-12-29', zone), zone), '2026-12-29');
  a.throws(() => deadlineAt('2026-02-30', 'UTC'));
  a.throws(() => deadlineAt('today', 'UTC'));
  a.throws(() => deadlineAt('2011-12-30', 'Pacific/Apia'));
});
test('uses status at the pinned deadline and voids deletion or a move', () => {
  a.equal(resolveIssue(q, q.pinnedDeadline - 1, { doneAtDeadline: true }), null);
  a.equal(resolveIssue(q, q.pinnedDeadline, { doneAtDeadline: null }), null);
  a.equal(resolveIssue(q, q.pinnedDeadline + 1, { doneAtDeadline: false })?.outcome, 'NO');
  a.equal(resolveIssue(q, q.pinnedDeadline, { doneAtDeadline: true })?.outcome, 'YES');
  for (const missing of ['deleted', 'moved'] as const) a.equal(resolveIssue(q, DAY * 2, { missing, doneAtDeadline: null })?.outcome, 'VOID');
});
test('uses release observations, supports unreleases, archived misses and issue bumps', () => {
  const released = { releasedAt: DAY * 3 };
  const stopped = { ...released, transitions: [{ at: DAY * 5, released: false }, { at: DAY * 7, released: true }] };
  a.equal(releaseAt(stopped, DAY * 2), null);
  a.equal(releaseAt(stopped, DAY * 8), DAY * 7);
  a.equal(resolveVersion(q, DAY * 4, stopped)?.outcome, 'YES');
  a.equal(resolveVersion(q, DAY * 5, stopped), null);
  a.equal(resolveVersion(q, DAY * 6, stopped)?.outcome, 'NO');
  a.equal(resolveVersion(q, DAY * 6, { releasedAt: null, archived: true })?.outcome, 'NO');
  a.equal(resolveVersion(q, DAY * 2, { releasedAt: null, deleted: true })?.outcome, 'VOID');
  a.equal(resolveIssueMakesVersion(q, DAY * 2, { releasedAt: null, deleted: true }, null)?.outcome, 'VOID');
  a.equal(resolveIssueMakesVersion(q, DAY * 4, released, true)?.outcome, 'YES');
  a.equal(resolveIssueMakesVersion(q, DAY * 4, released, false)?.outcome, 'NO');
  a.equal(resolveIssueMakesVersion(q, DAY * 4, released, null), null);
  a.equal(resolveIssueMakesVersion(q, DAY * 4, { releasedAt: null }, false, DAY * 2)?.outcome, 'NO');
  a.equal(resolveIssueMakesVersion(q, DAY * 6, { releasedAt: null }, null)?.at, q.pinnedDeadline);
});
test('manual resolution requires HTTPS evidence and 24 unchallenged hours', () => {
  a.equal(resolveManual(0, DAY - 1, 'YES', 'https://jira.example/a', false), null);
  a.equal(resolveManual(0, DAY, 'YES', 'https://jira.example/a', true), null);
  a.equal(resolveManual(0, DAY, 'YES', 'http://jira.example/a', false), null);
  a.equal(resolveManual(0, DAY, 'YES', 'https://jira.example/a', false)?.outcome, 'YES');
});
test('privacy applies to every historical point, ownerless views and repeated votes', () => {
  const first = [open, human(2, 'one', .95), human(3, 'one', .98), human(4, 'two', .8)];
  const view = publicView(first, 'admin');
  a.equal(view.current, null); a.deepEqual(view.points, []); a.equal(view.own, null);
  a.equal(publicView(first, 'one').own?.p, .98);
  const three = [...first, human(5, 'three', .6)];
  const result = publicView(three, 'admin');
  a.equal(result.points.length, 1); a.equal(result.current?.humanCount, 3);
  a.ok(!JSON.stringify(result).includes('secret'));
  a.equal(publicView(three, 'one', DAY + 4).current, null);
});
test('ledger ordering, terminal writes, reopening, drift, and bot withdrawal', () => {
  const events: LedgerEvent[] = [open, human(2, 'one', .7),
    { type: 'FORECAST', seq: 3, at: DAY + 3, kind: 'math', p: .8, forecasterId: 'math' },
    { type: 'DATE_DRIFT', seq: 4, at: DAY + 4, deadline: DAY * 7 },
    { type: 'ON_TRACK', seq: 5, at: DAY + 5, value: true },
    { type: 'RESOLVED', seq: 6, at: DAY + 6, resolution: { at: DAY + 6, outcome: 'YES', evidence: 'Released' } },
    human(7, 'one', .2),
    { type: 'REOPENED', seq: 8, at: DAY + 8, evidence: 'Unreleased' },
    { type: 'BOT_UNAVAILABLE', seq: 9, at: DAY + 9, kind: 'math', message: 'Missing history', withdraw: true },
    { type: 'VERSION_STATE', seq: 10, at: DAY + 10, released: false },
    { type: 'VOIDED', seq: 11, at: DAY + 11, resolution: { at: DAY + 11, outcome: 'VOID', evidence: 'Deleted' } }];
  const view = publicView(events, 'one');
  a.deepEqual(view, publicView(events.toReversed(), 'one'));
  a.equal(view.own?.p, .7); a.equal(view.resolution?.outcome, 'VOID');
  a.equal(view.current?.math, null); a.equal(view.onTrack, true);
  a.equal(view.question?.pinnedDeadline, q.pinnedDeadline);
  a.equal(view.drifts[0].deadline, 7 * DAY);
  a.equal(reduceLedger(events, DAY + 8).resolution, null);
  a.equal(view.unavailable.math, 'Missing history');
});
test('proper scoring in expectation and duration weighting', () => {
  for (const score of [brier, logLoss]) for (let q = 1; q < 100; q++) {
    const belief = q / 100;
    const expected = (p: number) => belief * score(p, 1) + (1 - belief) * score(p, 0);
    for (let i = 1; i < 100; i += 3) a.ok(expected(belief) <= expected(i / 100) + 1e-12);
  }
  a.equal(timeAverage([], 0, 3, 0), null);
  a.equal(timeAverage([], 3, 0, 0), null);
  const result = timeAverage([{ at: 4, p: .8 }, { at: 2, p: .4 }, { at: 7, p: .99 }], 1, 6, 1)!;
  near(result.brier, .2); near(result.coverage, .8); near(result.logLoss, (-Math.log(.4) - Math.log(.8)) / 2);
  a.equal(wilson(0, 0), null);
  a.ok(wilson(1, 2)![0] < .5 && wilson(1, 2)![1] > .5);
  a.equal(reliability([{p: 1, y: 1}]).at(-1)?.observed, 1);
});
test('monotone pooled probabilities and running-sum agreement', () => {
  const random = seededRandom('property');
  for (let i = 0; i < 100; i++) {
    const votes: Vote[] = (['human', 'human', 'human', 'math', 'ai'] as const).map((kind, j) => ({
      kind, forecasterId: String(j), p: random(), performance: { n: 2 + j, brier: random() },
    }));
    const baseline = pool(votes).p!;
    const incremental = new PoolAccumulator(DEFAULT_PARAMETERS);
    for (const vote of votes) incremental.add(vote, 1);
    near(incremental.value().p!, baseline);
    for (let j = 0; j < votes.length; j++) {
      const edited = { ...votes[j], p: Math.min(1, votes[j].p + .1) };
      a.ok(pool(votes.map((vote, k) => k === j ? edited : vote)).p! >= baseline - 1e-12);
      incremental.add(votes[j], -1); incremental.add(edited, 1);
      near(incremental.value().p!, pool(votes.map((vote, k) => k === j ? edited : vote)).p!);
      incremental.add(edited, -1); incremental.add(votes[j], 1);
    }
  }
  a.equal(calibrate(.5, { method: 'platt', slope: -1, intercept: 0 }), .5);
  a.equal(calibrate(.99, { method: 'isotonic', upper: [.6], values: [.4] }), .4);
  a.equal(calibrate(.3, { method: 'isotonic', upper: [.6], values: [.6] }), .6);
  a.equal(mix([{p: .7, weight: 0}]), null);
  a.equal(skillWeight({ n: 0, brier: 0 }, 12), 1);
  a.equal(clip(0), .01);
});
test('daily throughput draws are deterministic, handle sparse history and partial weeks', () => {
  const input = { questionId: 'Q1', at: 0, deadline: 3 * DAY, remaining: 3, weekly: [0, 1, 3, 10] };
  a.equal(monteCarlo({ ...input, weekly: [1, 2] }), null);
  a.equal(monteCarlo({ ...input, remaining: 0 }), 1);
  a.equal(monteCarlo({ ...input, deadline: 0 }), 0);
  a.equal(monteCarlo({ ...input, deadline: 7 * DAY, weekly: [4,4,4,4] }), 1);
  a.equal(monteCarlo(input), monteCarlo({ ...input }));
  a.ok(monteCarlo(input)! > 0 && monteCarlo(input)! < 1);
});
test('warning lead requires a continuous 48 hours below 50 percent', () => {
  const points = [{ at: 0, p: .55 }, { at: DAY, p: .49 }, { at: DAY * 2, p: null }, { at: DAY * 3, p: .48 }];
  a.equal(sustainedBelow(points, DAY * 4, .5, 2 * DAY), null);
  a.equal(leadDays(points, DAY * 8), 5);
  a.equal(leadDays([...points, { at: DAY * 5, p: .8 }], DAY * 8), 5);
  a.equal(honesty([{ onTrack: false, p: .1 }]).share, null);
  a.deepEqual(honesty([{ onTrack: true, p: .39 }, { onTrack: true, p: .4 }, { onTrack: true, p: null }]), { days: 2, mismatches: 1, share: .5 });
  a.deepEqual(honesty([{ onTrack: true, p: .45, threshold: .5 }, { onTrack: true, p: .45 }]), { days: 2, mismatches: 1, share: .5 });
});
test('evidence is canonical, masks identifiers, rejects the future and grounds driver text', () => {
  const items = [{ at: 2, type: 'comment', text: 'Grace Hopper blocked Test.Project 2.4 at https://example.com/a with ODS-42 and a@example.com.' },
    { at: 5, type: 'summary', text: 'outcome leaked' }];
  const input = { at: 3, deadline: DAY, math: .7123, items, names: ['Test.Project'], versions: ['2.4'], people: ['Grace Hopper'] };
  const evidence = evidenceWindow(input);
  a.equal(evidence, evidenceWindow({ ...input, items: items.toReversed() }));
  a.ok(evidence.includes('@user1 blocked PROJ V1 at [link] with PROJ-issue and [email]'));
  a.ok(!evidence.includes('outcome leaked'));
  const valid: Driver = { type: 'blocker', direction: 'down', quote: 'blocked PROJ' };
  a.deepEqual(groundDrivers([valid, { ...valid, quote: 'made up' }, { ...valid, quote: '' }, { ...valid, quote: 'x'.repeat(141) }], evidence), [valid]);
  a.equal(JSON.parse(evidenceWindow({ ...input, math: null })).math, null);
});
test('the outside view shrinks sparse cells, reacts to stage, date moves and calendar cuts', async () => {
  const { hasMoved, outsideKeys, outsideReference, outsideTimeline, stageOf } = await import('../src/index.ts');
  a.deepEqual(['new', 'indeterminate', 'done', 'undefined'].map(stageOf), ['todo', 'active', 'done', null]);
  a.ok(hasMoved(null, 5)); a.ok(hasMoved(6, 5)); a.ok(!hasMoved(5, 5)); a.ok(!hasMoved(4, 5));
  const state = { stage: 'todo' as const, moved: false, daysLeft: 200 };
  a.deepEqual(outsideKeys(state), ['todo/7/held', 'todo/7', 'todo']);
  a.equal(outsideReference({ overall: { n: 0, yes: 0 }, cells: {} }, state).p, 0.5);
  const table = { overall: { n: 100, yes: 50 }, cells: { todo: { n: 20, yes: 0 }, 'todo/7/held': { n: 20, yes: 20 } } };
  near(outsideReference(table, state).p, (20 + 20 * .25) / 40);
  a.equal(outsideReference(table, state).n, 20);
  const line = outsideTimeline(0, 10 * DAY, 10 * DAY, 'todo', [{ at: 2 * DAY, stage: 'active' }, { at: 4 * DAY, moved: true }]);
  a.deepEqual(line.map(point => point.at / DAY), [0, 2, 3, 4, 7, 9]);
  a.equal(line[1].state.stage, 'active'); a.ok(!line[2].state.moved); a.ok(line[3].state.moved);
});
