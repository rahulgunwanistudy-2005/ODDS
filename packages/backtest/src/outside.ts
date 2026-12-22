// Runs eval/PREREGISTRATION-OUTSIDE-VIEW.md. Refuses unless that exact file is committed.
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { DAY, hasMoved, leadDays, outsideKeys, outsideReference, outsideTimeline, publicView, reliability, resolveIssue, stageOf, timeAverage } from '@odds/engine';
import type { LedgerEvent, Observation, OutsideChange, OutsideTable, Question, Stage } from '@odds/engine';
import { fitPlatt } from './fit.ts';
import { confidence } from './metrics.ts';
import { hash, registration, root } from './registration.ts';

const PROTOCOL = 'eval/PREREGISTRATION-OUTSIDE-VIEW.md';
const CUTOFF = Date.UTC(2019, 0, 1);
// The protocol fixes UTC. Parsing directly also tolerates mistyped years such as 0015, which the filters then exclude.
const endOfDay = (date: string) => Date.parse(date + 'T23:59:59.999Z');
export type Row = { key: string; site: string; project: string; created: number; status: string; due: string | null;
  changes: { at: number; field: 'status' | 'duedate'; from: string | null; to: string | null }[] };
export type Dated = { key: string; site: string; project: string; open: number; deadline: number; y: 0 | 1; initial: Stage;
  changes: OutsideChange[]; dates: { at: number; deadline: number | null }[]; closed: number; slip: number };

export function toQuestion(row: Row, categories: Record<string, string>, observed: number): Dated | { excluded: string } {
  const day = (value: string | null) => value ? value.slice(0, 10) : null;
  const dates = row.changes.filter(c => c.field === 'duedate' && (c.from || c.to));
  const status = row.changes.filter(c => c.field === 'status');
  const stage = (id: string | null) => stageOf(categories[id ?? ''] ?? '');
  const initialDate = dates.length ? day(dates[0].from) : day(row.due);
  const set = initialDate ? { at: row.created, date: initialDate } : dates[0]?.to ? { at: dates[0].at, date: day(dates[0].to)! } : null;
  if (!set) return { excluded: 'No observable first due date' };
  const { at: open } = set;
  const deadline = endOfDay(set.date);
  const ahead = (deadline - open) / DAY;
  if (ahead < 1 || ahead > 365) return { excluded: 'First due date not 1 to 365 days ahead' };
  if (deadline >= observed) return { excluded: 'Deadline after collection' };
  const stages = [stage(status[0]?.from ?? row.status), ...status.map(c => stage(c.to))];
  if (stages.some(value => value === null)) return { excluded: 'Status without a known category' };
  const at = (time: number) => stages[status.filter(c => c.at <= time).length]!;
  if (at(open) === 'done') return { excluded: 'Already done when dated' };
  const drift = dates.filter(c => c.at > open && c.at < deadline).map(c => ({ at: c.at, deadline: c.to ? endOfDay(day(c.to)!) : null }));
  const moves = status.flatMap((c, i) => c.at > open && c.at < deadline ? [{ at: c.at, stage: stages[i + 1]! }] : []);
  return { key: row.key, site: row.site, project: row.project, open, deadline, y: at(deadline) === 'done' ? 1 : 0, initial: at(open),
    changes: [...moves, ...drift.map(d => ({ at: d.at, moved: hasMoved(d.deadline, deadline) }))].sort((a, b) => a.at - b.at),
    dates: drift, closed: moves.find(m => m.stage === 'done')?.at ?? deadline,
    slip: drift.find(d => hasMoved(d.deadline, deadline))?.at ?? deadline };
}

export function fitTable(questions: Dated[]): OutsideTable {
  const table: OutsideTable = { overall: { n: questions.length, yes: questions.reduce((sum, q) => sum + q.y, 0) }, cells: {} };
  for (const q of questions) {
    const seen = new Set(outsideTimeline(q.open, q.deadline, q.deadline, q.initial, q.changes).flatMap(({ state }) => outsideKeys(state)));
    for (const key of seen) { const cell = table.cells[key] ??= { n: 0, yes: 0 }; cell.n++; cell.yes += q.y; }
  }
  table.cells = Object.fromEntries(Object.entries(table.cells).sort(([a], [b]) => a.localeCompare(b)));
  return table;
}

export function toLedger(q: Dated, table: OutsideTable, title = 'Dated issue'): LedgerEvent[] {
  const id = 'episode-' + hash(q.key).slice(0, 12);
  const question: Question = { id, kind: 'EPIC_BY_DATE', projectId: 'PROJ', subject: { type: 'issue', id, key: 'PROJ', title },
    pinnedDeadline: q.deadline, timezone: 'UTC', createdAt: q.open, createdBy: 'system' };
  const events: LedgerEvent[] = [{ type: 'QUESTION_OPENED', at: q.open, seq: 1, question }];
  const add = (event: Record<string, unknown>) => events.push({ ...event, seq: events.length + 1 } as LedgerEvent);
  for (const date of q.dates) add({ type: 'DATE_DRIFT', ...date });
  for (const { at, state } of outsideTimeline(q.open, q.deadline, q.deadline, q.initial, q.changes)) {
    add({ type: 'FORECAST', at, kind: 'outside', forecasterId: 'outside', p: outsideReference(table, state).p });
  }
  const resolution = resolveIssue(question, q.deadline, { doneAtDeadline: q.y === 1 })!;
  add({ type: 'RESOLVED', at: q.deadline, resolution });
  return events;
}
const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
const quantile = (values: number[], q: number) => [...values].sort((a, b) => a - b)[Math.floor((values.length - 1) * q)] ?? null;

export function evaluate(questions: Dated[], table: OutsideTable) {
  const base = table.overall.yes / table.overall.n;
  const compare = (end: (q: Dated) => number) => {
    const rows = questions.flatMap(q => {
      const points = publicView(toLedger(q, table)).points.map(point => ({ at: point.at, p: point.p! }));
      const score = (series: { at: number; p: number }[]) => timeAverage(series, q.open, end(q), q.y);
      const [outside, rate, plan] = [score(points), score([{ at: q.open, p: base }]), score([{ at: q.open, p: 0.99 }])];
      return outside && rate && plan ? [{ cluster: q.site + '/' + q.project, outside, rate, plan }] : [];
    });
    const versus = (other: 'rate' | 'plan') => {
      const values = rows.map(row => ({ cluster: row.cluster, difference: row.outside.brier - row[other].brier }));
      return { difference: mean(values.map(v => v.difference)), ci: confidence(values, 2000, 'odds-outside-v1') };
    };
    return { n: rows.length, projects: new Set(rows.map(row => row.cluster)).size,
      brier: { outside: mean(rows.map(r => r.outside.brier)), baseRate: mean(rows.map(r => r.rate.brier)), plan: mean(rows.map(r => r.plan.brier)) },
      logLoss: { outside: mean(rows.map(r => r.outside.logLoss)), baseRate: mean(rows.map(r => r.rate.logLoss)), plan: mean(rows.map(r => r.plan.logLoss)) },
      versusBaseRate: versus('rate'), versusPlan: versus('plan') };
  };
  const middle: Observation[] = questions.map(q => {
    const at = q.open + (q.closed - q.open) / 2;
    return { y: q.y, p: publicView(toLedger(q, table), undefined, at).current!.p! };
  });
  const missed = questions.filter(q => q.y === 0);
  const warnings = missed.map(q => leadDays(publicView(toLedger(q, table)).points, q.slip));
  const days = warnings.filter(value => value !== null);
  return { onTime: { n: questions.length, yes: questions.length - missed.length, share: 1 - missed.length / questions.length },
    primary: compare(q => q.closed), wholeLife: compare(q => q.deadline), reliability: reliability(middle),
    calibrationSlope: fitPlatt(middle.map(value => ({ ...value, w: 1 }))).slope,
    warning: { missed: missed.length, warned: days.length, silent: missed.length - days.length, median: quantile(days, .5), quartiles: [quantile(days, .25), quantile(days, .75)], days: days.map(d => Math.round(d * 10) / 10) },
    neverMoved: { n: missed.filter(q => q.slip === q.deadline).length, share: missed.filter(q => q.slip === q.deadline).length / missed.length } };
}

async function load(site: string) {
  const text = await readFile(root + 'eval/data/' + site + '.jsonl', 'utf8');
  const meta = JSON.parse(await readFile(root + 'eval/data/' + site + '.meta.json', 'utf8'));
  if (hash(text) !== meta.sha256) throw new Error(site + ' input does not match its recorded digest.');
  const questions: Dated[] = [];
  const exclusions: Record<string, number> = {};
  for (const line of text.trim().split('\n')) {
    const result = toQuestion(JSON.parse(line), meta.statuses, Date.parse(meta.collected));
    if ('excluded' in result) exclusions[result.excluded] = (exclusions[result.excluded] ?? 0) + 1;
    else questions.push(result);
  }
  return { questions, input: { site, source: meta.base, collected: meta.collected, sha256: meta.sha256, issues: meta.kept, questions: questions.length, exclusions } };
}

async function main() {
  const preregistration = await registration(PROTOCOL);
  const target = root + 'eval/results/proof.json';
  if (existsSync(target)) throw new Error('eval/results/proof.json already exists. Results are written once.');
  const [apache, mongodb] = await Promise.all([load('apache'), load('mongodb')]);
  const train = apache.questions.filter(q => q.deadline < CUTOFF);
  const temporal = apache.questions.filter(q => q.open >= CUTOFF);
  const table = fitTable(train);
  const test = evaluate(temporal, table);
  const { ci, difference } = test.primary.versusBaseRate;
  await mkdir(root + 'eval/results', { recursive: true });
  await writeFile(target, JSON.stringify({ protocol: PROTOCOL, preregistration, protocolSha256: hash(await readFile(root + PROTOCOL)), created: new Date().toISOString(),
    success: difference < 0 && ci !== null && ci[1] < 0, training: { n: train.length, onTime: table.overall.yes / table.overall.n, crossing: apache.questions.length - train.length - temporal.length },
    test, unseenSite: evaluate(mongodb.questions, table), inputs: [apache.input, mongodb.input] }, null, 2) + '\n', { flag: 'wx' });
  await writeFile(root + 'packages/engine/src/outside-table.ts', "// Generated by packages/backtest/src/outside.ts from training questions only. Do not edit.\nimport type { OutsideTable } from './outside.ts';\nexport const OUTSIDE_TABLE: OutsideTable = " + JSON.stringify(table, null, 1) + ';\n');
  const ordered = temporal.filter(q => q.changes.length >= 2).sort((a, b) => hash(a.key).localeCompare(hash(b.key)));
  const warned = ordered.filter(q => q.y === 0 && leadDays(publicView(toLedger(q, table)).points, q.slip) !== null).slice(0, 5);
  const episodes = [...warned, ...ordered.filter(q => q.y === 1).slice(0, 3)];
  await mkdir(root + 'eval/replay-slices', { recursive: true });
  for (const [i, q] of episodes.entries()) {
    const title = 'Dated issue ' + (i + 1);
    await writeFile(root + 'eval/replay-slices/episode-' + (i + 1) + '.json', JSON.stringify({ id: 'episode-' + (i + 1), order: i + 1,
      label: title + ' · ' + new Date(q.open).getUTCFullYear() + ' · ' + (q.y ? 'on time' : 'missed'), attribution: 'Public Apache Jira history, project and issue masked.',
      warningDays: q.y ? null : leadDays(publicView(toLedger(q, table)).points, q.slip),
      stages: [{ at: q.open, stage: q.initial }, ...q.changes.flatMap(c => c.stage ? [{ at: c.at, stage: c.stage }] : [])], events: toLedger(q, table, title) }));
  }
}
if (process.argv[1] === fileURLToPath(import.meta.url)) await main().catch(error => { console.error((error as Error).message); process.exitCode = 1; });
