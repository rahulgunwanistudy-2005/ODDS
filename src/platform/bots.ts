import { createHash } from 'node:crypto';
import { chat } from '@forge/llm';
import { DAY, evidenceWindow, FORECAST_INSTRUCTIONS, groundDrivers, hasMoved, monteCarlo, OUTSIDE_TABLE, outsideKeys, outsideReference, reduceLedger, stageOf } from '@odds/engine';
import type { Question, Stage } from '@odds/engine';
import { store } from '../db/forge.ts';
import { modelSchema } from '../contracts.ts';
import type { Settings } from '../contracts.ts';
import { AppError } from '../errors.ts';
import { Jira, textFromAdf } from './jira.ts';
import type { JiraIssue } from './jira.ts';
import { tick } from './ticks.ts';

export const MODEL = 'claude-haiku-5-5';
export const DEFAULT_CREDIT_CAP = 1;

function quoteJql(value: string) { return JSON.stringify(value); }
async function throughput(q: Question, at: number, jira: Jira) {
  const day = Math.floor(at / DAY);
  const key = 'history:' + q.projectId + ':' + day;
  const cached = await store.get<number[]>(key);
  if (cached) return cached;
  const windowStart = (day - 84) * DAY;
  const completed = await jira.searchAll('project = ' + q.projectId + ' AND resolutiondate >= "-12w" ORDER BY resolutiondate ASC', ['resolutiondate', 'created']);
  const baseline = await jira.search('project = ' + q.projectId + ' ORDER BY created ASC', undefined, 1, ['created']);
  const created = Date.parse(baseline.issues[0]?.fields.created ?? '');
  if (!Number.isFinite(created)) return [];
  const weeks = Array<number>(12).fill(0);
  for (const item of completed) {
    const time = Date.parse(item.fields.resolutiondate ?? '');
    const week = Math.floor((time - windowStart) / (7 * DAY));
    if (week >= 0 && week < 12 && time < day * DAY) weeks[week]++;
  }
  const history = weeks.slice(Math.max(0, Math.ceil((created - windowStart) / (7 * DAY))));
  await store.put(key, history);
  return history;
}

async function scope(q: Question, jira: Jira) {
  let jql = 'project = ' + q.projectId + ' AND statusCategory != Done';
  if (q.versionId) jql += ' AND fixVersion = ' + q.versionId;
  else if (q.kind === 'EPIC_BY_DATE') jql += ' AND parent = ' + quoteJql(q.subject.key);
  else return 1;
  const items = await jira.searchAll(jql, ['status']);
  if (q.kind === 'EPIC_BY_DATE') return Math.max(1, items.length);
  return items.length;
}

async function collect(q: Question, at: number, math: number | null, jira: Jira): Promise<string | null> {
  if (q.subject.type !== 'issue') return null;
  const issue = await jira.issue(q.subject.id);
  // Do not cross the issue's visibility boundary when collecting evidence.
  const [comments, changes] = await Promise.all([jira.comments(issue.id), jira.changes(issue.id)]);
  const people = [issue.fields.assignee, issue.fields.reporter, ...comments.map(c => c.author)].flatMap(user => user?.displayName ? [user.displayName] : []);
  const items: { at: number; type: string; text: string }[] = [];
  const fieldChange = (id: string) => changes.findLast(change => change.items.some(item => item.fieldId === id || item.field.toLowerCase() === id));
  const summaryAt = Date.parse(fieldChange('summary')?.created ?? issue.fields.created);
  const descriptionAt = Date.parse(fieldChange('description')?.created ?? issue.fields.created);
  items.push({ at: summaryAt, type: 'summary', text: issue.fields.summary });
  items.push({ at: descriptionAt, type: 'description', text: textFromAdf(issue.fields.description) });
  for (const comment of comments) items.push({ at: Date.parse(comment.updated || comment.created), type: 'comment', text: textFromAdf(comment.body) });
  for (const change of changes) for (const item of change.items) {
    if (!/^(fix versions?|status|due date|parent|link)$/i.test(item.field)) continue;
    // Link labels and keys are kept out of the evidence because the other issue may be restricted.
    items.push({ at: Date.parse(change.created), type: item.field,
      text: /link/i.test(item.field) ? 'A link changed' : [item.fromString, item.toString].filter(Boolean).join(' → ') });
  }
  for (const link of issue.fields.issuelinks ?? []) items.push({ at: Date.parse(issue.fields.updated), type: 'link', text: link.type.name });
  return evidenceWindow({ at, deadline: q.pinnedDeadline, math, items, people,
    names: [issue.fields.project.name, issue.fields.project.key], versions: (issue.fields.fixVersions ?? []).map(v => v.name) });
}

async function stage(q: Question, jira: Jira, issue?: JiraIssue): Promise<Stage | null> {
  if (q.subject.type === 'issue') return stageOf((issue ?? await jira.issue(q.subject.id)).fields.status.statusCategory.key);
  if (!q.versionId) return null;
  // A release still has to be shipped after its last issue closes, so it never reads as done here.
  const started = await jira.search('project = ' + q.projectId + ' AND fixVersion = ' + q.versionId + ' AND statusCategory != "To Do"', undefined, 1, ['status']);
  return started.issues.length ? 'active' : 'todo';
}
/** Public reference class for work in this position. Needs no local history, so every question has odds from day one. */
export async function outsideForecast(q: Question, at: number, jira: Jira, issue?: JiraIssue) {
  if (q.kind === 'MANUAL' || at >= q.pinnedDeadline) return;
  const ledger = reduceLedger(await store.events(q.id));
  if (ledger.resolution) return;
  const current = await stage(q, jira, issue);
  if (!current) return;
  const drift = ledger.drifts.at(-1);
  const state = { stage: current, moved: drift ? hasMoved(drift.deadline, q.pinnedDeadline) : false, daysLeft: (q.pinnedDeadline - at) / DAY };
  const [key] = outsideKeys(state);
  if (ledger.forecasts.get('outside')?.reference?.key === key) return;
  const { p, n } = outsideReference(OUTSIDE_TABLE, state);
  const performance = await store.performance('outside', at);
  await store.saveProfile({ id: 'outside', kind: 'outside', label: 'Outside view', opted_in: true, declared_by: null });
  const changed = await store.append(q.id, 'outside:' + key + ':' + at, events => {
    const latest = reduceLedger(events);
    return latest.resolution || latest.forecasts.get('outside')?.reference?.key === key ? null
      : { type: 'FORECAST', at, kind: 'outside', forecasterId: 'outside', p, performance, reference: { key, n } };
  });
  if (changed) await tick(q.id);
}

function publicMath(events: readonly import('@odds/engine').LedgerEvent[], mathDone: boolean) {
  return mathDone ? reduceLedger(events).points.at(-1)?.math ?? null : null;
}

export async function botForecasts(q: Question, settings: Settings, at: number, jira: Jira) {
  if (q.kind === 'AGENT_COMMIT' || q.kind === 'MANUAL' || at >= q.pinnedDeadline) return;
  const events = await store.events(q.id);
  if (reduceLedger(events).resolution) return;
  const day = new Date(at).toISOString().slice(0, 10);
  const mathDone = events.some(event => (event.type === 'FORECAST' && event.kind === 'math' || event.type === 'BOT_UNAVAILABLE' && event.kind === 'math')
    && new Date(event.at).toISOString().startsWith(day));
  const openOnly = (ledger: readonly import('@odds/engine').LedgerEvent[]) => !reduceLedger(ledger).resolution;
  let p = publicMath(events, mathDone);
  let mathMessage = 'Not enough Jira history (needs 4 full weeks).';
  if (!mathDone) try {
    const weeks = await throughput(q, at, jira);
    if (weeks.length >= 4) p = monteCarlo({ questionId: q.id, at, deadline: q.pinnedDeadline, remaining: await scope(q, jira), weekly: weeks });
  } catch (error) {
    if (!(error instanceof AppError)) throw error;
    mathMessage = 'Jira history exceeds the forecast scan limit.';
  }
  let changed = false;
  if (!mathDone && p === null) {
    changed = await store.append(q.id, 'math:' + day, ledger => openOnly(ledger)
      ? { type: 'BOT_UNAVAILABLE', at, kind: 'math', message: mathMessage, withdraw: true } : null);
  } else if (!mathDone) {
    const performance = await store.performance('math', at);
    await store.saveProfile({ id: 'math', kind: 'math', label: 'Throughput', opted_in: true, declared_by: null });
    changed = await store.append(q.id, 'math:' + day, ledger => openOnly(ledger)
      ? { type: 'FORECAST', kind: 'math', forecasterId: 'math', at, p: p!, performance } : null);
  }
  if (!settings.ai) {
    if (reduceLedger(events).forecasts.has('ai')) changed = await store.append(q.id, 'ai-disabled:' + day, ledger => openOnly(ledger)
      ? { type: 'BOT_UNAVAILABLE', kind: 'ai', at, message: 'Context forecasting is off for this project.', withdraw: true } : null) || changed;
    if (changed) await tick(q.id);
    return;
  }
  let evidence: string | null;
  try { evidence = await collect(q, at, p, jira); }
  catch (error) {
    if (error instanceof AppError) evidence = null;
    else throw error;
  }
  if (!evidence) { if (changed) await tick(q.id); return; }
  const hash = createHash('sha256').update(evidence).digest('hex');
  if (events.some(event => (event.type === 'FORECAST' || event.type === 'BOT_UNAVAILABLE') && event.kind === 'ai'
    && new Date(event.at).toISOString().startsWith(day))) { if (changed) await tick(q.id); return; }
  const previous = events.findLast(event => (event.type === 'FORECAST' || event.type === 'BOT_UNAVAILABLE') && event.kind === 'ai');
  if (previous && 'evidenceHash' in previous && previous.evidenceHash === hash && previous.type === 'FORECAST') {
    if (changed) await tick(q.id);
    return;
  }
  const month = day.slice(0, 7);
  const cap = await store.get<{ credits: number }>('credit-cap');
  // Reserve microcredits before each request. UTF-8 byte length bounds text tokens conservatively.
  const reservation = (Buffer.byteLength(evidence + FORECAST_INSTRUCTIONS) + 1536) * 10;
  let message = 'Context forecast unavailable. Throughput and team forecasts still work.';
  for (let attempt = 0; attempt < 2; attempt++) {
    if (!await store.budget(month, reservation, Math.floor((cap?.credits ?? DEFAULT_CREDIT_CAP) * 1_000_000))) {
      message = 'The monthly AI credit cap has been reached.';
      break;
    }
    try {
      const response = await chat({ model: MODEL, max_completion_tokens: 700,
        messages: [{ role: 'system', content: FORECAST_INSTRUCTIONS }, { role: 'user', content: evidence }] });
      const content = response.choices[0]?.message.content;
      const text = typeof content === 'string' ? content : content?.map(part => part.text).join('');
      const forecast = modelSchema.parse(JSON.parse(text ?? ''));
      if (forecast.abstain) { message = 'The context forecaster abstained on the available evidence.'; break; }
      const performance = await store.performance('ai', at);
      await store.saveProfile({ id: 'ai', kind: 'ai', label: 'Context AI', opted_in: true, declared_by: null });
      changed = await store.append(q.id, 'ai:' + day + ':' + hash, ledger => openOnly(ledger) ? {
        type: 'FORECAST', at, kind: 'ai', forecasterId: 'ai', p: forecast.p, evidenceHash: hash,
        drivers: groundDrivers(forecast.drivers, evidence), performance,
      } : null) || changed;
      if (changed) await tick(q.id);
      return;
    } catch { /* One retry within budget; optional AI must not break the question. */ }
  }
  await store.append(q.id, 'ai-unavailable:' + day + ':' + hash, ledger => openOnly(ledger)
    ? { type: 'BOT_UNAVAILABLE', kind: 'ai', at, message, evidenceHash: hash } : null);
  if (changed) await tick(q.id);
}
