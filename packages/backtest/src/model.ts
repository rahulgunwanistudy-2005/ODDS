import { z } from 'zod';
import { DAY, DEFAULT_PARAMETERS, evidenceWindow, monteCarlo, seededRandom } from '@odds/engine';
import type { LedgerEvent, Parameters, Question, Resolution } from '@odds/engine';
import { driverSchema } from '../../../src/contracts.ts';

const epoch = z.number().int().nonnegative();
const item = z.object({ at: epoch, type: z.string(), text: z.string() });
export const caseSchema = z.object({
  id: z.string().min(1), site: z.string().regex(/^[a-z][a-z0-9-]+$/), cluster: z.string().min(1),
  source: z.enum(['zenodo-v7', 'apache-2026']), attribution: z.string(), project: z.string(),
  kind: z.enum(['EPIC_BY_DATE', 'ISSUE_MAKES_VERSION', 'VERSION_BY_DATE']),
  opens: epoch, deadline: epoch, timezone: z.string(),
  resolved: epoch, outcome: z.enum(['YES', 'NO', 'VOID']), oracle: z.string(),
  actualRelease: epoch.optional(), firstJiraSlip: epoch.optional(),
  drifts: z.array(z.object({ at: epoch, deadline: epoch.nullable() })).default([]),
  snapshots: z.array(z.object({ at: epoch, remaining: z.number().int().nonnegative(),
    weekly: z.array(z.number().int().nonnegative()).max(12), evidence: z.array(item),
    names: z.array(z.string()).default([]), versions: z.array(z.string()).default([]), people: z.array(z.string()).default([]),
  })).min(1),
});
export type Case = z.infer<typeof caseSchema>;
export type Split = 'train' | 'temporal' | 'site' | 'clean';
export type Daily = { at: number; p: number | null; evidence: string };
export type Prediction = { p: number; abstain: boolean; drivers: z.infer<typeof driverSchema>[] };
export type PredictionCache = ReadonlyMap<string, Prediction>;
export const cutoff = Date.UTC(2023, 0, 1);
const heldOut = new Set(['apache', 'redhat', 'qt']);

export function cohort(c: Case): Split | null {
  if (c.outcome === 'VOID' || c.resolved <= c.opens || c.deadline <= c.opens ||
    (c.kind === 'ISSUE_MAKES_VERSION' && c.actualRelease !== undefined && c.actualRelease - c.opens < DAY)) return null;
  if (c.source === 'apache-2026') return c.site === 'apache' && c.opens >= Date.UTC(2026, 0, 1) ? 'clean' : null;
  if (heldOut.has(c.site)) return 'site';
  if (c.resolved < cutoff) return 'train';
  return c.opens >= cutoff ? 'temporal' : null;
}

export function stratify(cases: Case[], cap = 2400): Case[] {
  const strata = new Map<string, { cases: Case[]; cursor: number }>();
  for (const c of [...cases].sort((a, b) => a.id.localeCompare(b.id))) {
    const split = cohort(c);
    if (!split) continue;
    const key = [split, c.site, c.kind].join('/');
    const group = strata.get(key) ?? { cases: [], cursor: 0 };
    group.cases.push(c);
    strata.set(key, group);
  }
  const ordered = [...strata.entries()].sort(([a], [b]) => a.localeCompare(b));
  for (const [key, group] of ordered) {
    const random = seededRandom('odds-v1-sample/' + key);
    for (let i = group.cases.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [group.cases[i], group.cases[j]] = [group.cases[j], group.cases[i]];
    }
  }
  const sample: Case[] = [];
  for (;;) {
    let selected = 0;
    for (const [, group] of ordered) {
      if (group.cursor >= group.cases.length) continue;
      sample.push(group.cases[group.cursor++]);
      selected++;
      if (sample.length >= cap) return sample;
    }
    if (!selected) return sample;
  }
}

export function daily(c: Case): Daily[] {
  const days = Math.min(60, Math.ceil((c.resolved - c.opens) / DAY));
  const snapshots = [...c.snapshots].sort((a, b) => a.at - b.at);
  return Array.from({ length: days }, (_, i) => {
    const at = c.opens + DAY * i;
    const snapshot = snapshots.findLast(row => row.at <= at);
    const p = snapshot ? monteCarlo({ questionId: c.id, at, deadline: c.deadline, remaining: snapshot.remaining, weekly: snapshot.weekly }) : null;
    return { at, p, evidence: evidenceWindow({ at, deadline: c.deadline, math: p, items: snapshot?.evidence ?? [],
      names: snapshot?.names, versions: snapshot?.versions, people: snapshot?.people }) };
  });
}

export function replayLedger(c: Case, days: Daily[], predictions: PredictionCache, hash: (value: string) => string) {
  const q: Question = { id: c.id, kind: c.kind, subject: {
    type: c.kind === 'VERSION_BY_DATE' ? 'version' : 'issue', id: c.id, key: 'PROJ', title: c.kind === 'VERSION_BY_DATE' ? 'Release' : 'Work item',
  }, projectId: c.project, pinnedDeadline: c.deadline, createdAt: c.opens, timezone: c.timezone, createdBy: 'system' };
  const events: LedgerEvent[] = [{ type: 'QUESTION_OPENED', at: c.opens, question: q, seq: 1 }];
  let prior = '';
  for (const day of days) {
    if (day.p !== null) events.push({ type: 'FORECAST', at: day.at, seq: events.length + 1, p: day.p, kind: 'math', forecasterId: 'math' });
    const next = hash(day.evidence);
    if (next === prior) continue;
    prior = next;
    const model = predictions.get(next);
    if (!model || model.abstain) continue;
    events.push({ type: 'FORECAST', at: day.at, seq: events.length + 1, kind: 'ai', forecasterId: 'ai', p: model.p,
      evidenceHash: next, drivers: model.drivers });
  }
  for (const drift of c.drifts.filter(drift => drift.at >= c.opens && drift.at <= c.resolved)) {
    events.push({ type: 'DATE_DRIFT', at: drift.at, deadline: drift.deadline, seq: events.length + 1 });
  }
  const resolution: Resolution = { at: c.resolved, outcome: c.outcome, evidence: c.oracle };
  events.push({ type: c.outcome === 'VOID' ? 'VOIDED' : 'RESOLVED', at: c.resolved, resolution, seq: events.length + 1 });
  return events;
}

export const priorParameters: Parameters = DEFAULT_PARAMETERS;
