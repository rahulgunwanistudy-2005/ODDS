import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { DAY, deadlineAt, honesty, publicView, reduceLedger, reliability } from '@odds/engine';
import type { LedgerEvent, Question } from '@odds/engine';
import { store } from './db/forge.ts';
import type { Scored } from './db/store.ts';
import { defaults, forecastInput, realityInput, settingsSchema } from './contracts.ts';
import type { CalibrationView, QuestionView, Settings, Track } from './contracts.ts';
import { AppError, JiraError } from './errors.ts';
import { Jira } from './platform/jira.ts';
import type { JiraIssue } from './platform/jira.ts';
import { jiraIssueSubject, recordDrift } from './lifecycle.ts';
import { subscribeToken, tick } from './platform/ticks.ts';

type UserSession = { accountId: string; jira: Jira };
const inaccessible = () => new AppError('forbidden', 'This question is unavailable or your Jira account cannot view its subject.');
export const subjectInput = z.string().regex(/^(?:[A-Z][A-Z0-9_]*-)?\d+$/i).max(64);
export const questionInput = z.string().uuid();

export function userSession(accountId?: string): UserSession {
  if (!accountId) throw new AppError('forbidden', 'Sign in with a Jira account to use Odds.');
  return { accountId, jira: new Jira('user') };
}
export async function admin(session: UserSession) {
  if (!await session.jira.permission('ADMINISTER')) throw new AppError('forbidden', 'You need the Administer Jira permission to manage Odds.');
}
async function accessible(q: Question, session: UserSession): Promise<JiraIssue | null> {
  try {
    const issue = q.subject.type === 'issue' ? await session.jira.issue(q.subject.id) : null;
    if (issue && String(issue.fields.project.id) !== q.projectId) throw inaccessible();
    if (q.versionId) {
      const version = await session.jira.version(q.versionId);
      if (String(version.projectId) !== q.projectId) throw inaccessible();
    }
    if (q.subject.type === 'manual' && !await session.jira.permission('BROWSE_PROJECTS', { projectId: q.projectId })) throw inaccessible();
    return issue;
  } catch (error) {
    if (error instanceof JiraError && [401,403,404].includes(error.status)) throw inaccessible();
    throw error;
  }
}
export async function authorizedQuestion(id: string, session: UserSession) {
  const q = await store.question(questionInput.parse(id));
  if (!q) throw inaccessible();
  const issue = await accessible(q, session);
  return { q, issue };
}
async function canWrite(session: UserSession, question: Question, issue: JiraIssue | null) {
  return issue ? issue.fields.assignee?.accountId === session.accountId
    : session.jira.permission('ADMINISTER_PROJECTS', { projectId: question.projectId });
}

export function riskSince(view: ReturnType<typeof publicView>, threshold: number, now: number, hold = 2 * DAY): number | null {
  if (view.resolution || view.onTrack !== true || !view.current || view.current.p === null || view.current.p >= threshold) return null;
  let since = view.current.at;
  for (const point of view.points.toReversed()) {
    if (point.p === null || point.p >= threshold) break;
    since = point.at;
  }
  return now - since >= hold ? since : null;
}
async function makeView(q: Question, session: UserSession, issue: JiraIssue | null, own: boolean): Promise<QuestionView> {
  const [events, settings, actor] = await Promise.all([
    store.events(q.id), store.settings(q.projectId), own ? store.actor(session.accountId) : undefined,
  ]);
  const view = publicView(events, actor);
  const now = Date.now();
  const status = events.filter(event => event.type === 'ON_TRACK').sort((a,b) => a.at - b.at).at(-1);
  const holdHours = settings?.holdHours ?? 48;
  const hold = holdHours * 3_600_000;
  const since = riskSince(view, settings?.threshold ?? 0.4, now, hold);
  const aligned = since === null ? null : Math.max(since, status?.at ?? since);
  const open = Boolean(settings?.enabled) && aligned !== null && now < q.pinnedDeadline && now - aligned >= hold &&
    !await store.reality(q.id, aligned);
  return { ...view, question: view.question ? { ...view.question, createdBy: view.question.createdBy === 'system' ? 'system' : 'declared' } : null,
    reality: open && aligned !== null ? { since: aligned, canAct: own && await canWrite(session, q, issue), holdHours } : null };
}

export async function issueView(key: string, session: UserSession) {
  const issue = await session.jira.issue(subjectInput.parse(key));
  const questions = (await store.list({ subjectId: issue.id, limit: 50 })).sort((a,b) => b.createdAt - a.createdAt);
  const views: QuestionView[] = [];
  for (const q of questions) {
    try { await accessible(q, session); views.push(await makeView(q, session, issue, true)); }
    catch (error) { if (!(error instanceof AppError && error.kind === 'forbidden')) throw error; }
  }
  // The panel opens on the first view: the work's own open question, then agent ETAs, then settled ones.
  const rank = (view: QuestionView) => view.resolution ? 2 : view.question?.kind === 'AGENT_COMMIT' ? 1 : 0;
  return views.sort((a, b) => rank(a) - rank(b));
}

export async function viewQuestion(id: string, session: UserSession, own = false) {
  const { q, issue } = await authorizedQuestion(id, session);
  return makeView(q, session, issue, own);
}

function dailySamples(view: QuestionView, now: number) {
  const days: { at: number; p: number | null }[] = [];
  const start = Math.floor(now / DAY) * DAY;
  for (let daysAgo = 13; daysAgo >= 0; daysAgo--) {
    const end = Math.min(now, start - daysAgo * DAY + DAY - 1);
    if (end >= (view.resolution?.at ?? Infinity)) continue;
    const point = view.points.findLast(item => item.at <= end);
    days.push({ at: end, p: point?.p ?? null });
  }
  return days;
}

export async function board(session: UserSession, projectId?: string, cursor?: string) {
  if (projectId && !await session.jira.permission('BROWSE_PROJECTS', { projectId })) throw inaccessible();
  const page = await store.list({ projectId, cursor, limit: 40 });
  const visible = (await Promise.all(page.map(async q => {
    try { return { q, issue: await accessible(q, session) }; }
    catch (error) { if (error instanceof AppError && error.kind === 'forbidden') return null; throw error; }
  }))).filter(item => item !== null);
  const now = Date.now();
  const visibleViews = await Promise.all(visible.map(async ({ q, issue }) => {
    const view = await makeView(q, session, issue, false);
    return { q, view };
  }));
  const thresholds = new Map(await Promise.all([...new Set(visible.map(({ q }) => q.projectId))].map(async id =>
    [id, (await store.settings(id))?.threshold ?? 0.4] as const)));
  const settled = visibleViews.filter(({view}) => view.resolution).sort((a, b) => b.view.resolution!.at - a.view.resolution!.at);
  const ordered = visibleViews.filter(({view}) => !view.resolution).sort((a, b) => {
    const risk = (item: typeof a) => (1 - (item.view.current?.p ?? 0.5)) / Math.max(1, (item.q.pinnedDeadline - now) / DAY);
    return risk(b) - risk(a) || a.q.pinnedDeadline - b.q.pinnedDeadline;
  });
  const history = (await Promise.all(visibleViews.map(async ({ q, view }) => {
    const statuses = (await store.events(q.id)).flatMap(event => event.type === 'ON_TRACK' ? [event] : []).sort((a,b) => a.at - b.at);
    const days = dailySamples(view, now);
    return days.map(day => ({ at: day.at, p: day.p, threshold: thresholds.get(q.projectId), onTrack: statuses.findLast(item => item.at <= day.at)?.value ?? false }));
  }))).flat();
  const recent = Array.from({ length: 14 }, (_, i) => {
    const sample = history.filter(day => Math.floor(day.at / DAY) === Math.floor(now / DAY) - 13 + i);
    return { at: (Math.floor(now / DAY) - 13 + i) * DAY, ...honesty(sample) };
  });
  return { rows: [...ordered, ...settled].map(({view}) => ({
    question: view.question, resolution: view.resolution, current: view.current ? { ...view.current, drivers: [] } : null,
    onTrack: view.onTrack, reality: view.reality,
  })), honesty: { ...honesty(history), recent, threshold: projectId ? thresholds.get(projectId) ?? 0.4 : null }, cursor: page.length === 40 ? page.at(-1)!.id : null };
}

export async function saveForecast(input: unknown, session: UserSession) {
  const forecast = forecastInput.parse(input);
  const { q } = await authorizedQuestion(forecast.questionId, session);
  if (!(await store.settings(q.projectId))?.enabled) throw new AppError('conflict', 'Odds is turned off for this project.');
  const at = Date.now();
  if (at >= q.pinnedDeadline) throw new AppError('conflict', 'The pinned deadline has passed.');
  const actor = await store.actor(session.accountId);
  const performance = await store.performance(actor, at);
  const dedupe = createHash('sha256').update(JSON.stringify([actor, forecast.p, forecast.reason ?? '', Math.floor(at / 2000)])).digest('hex');
  const changed = await store.append(q.id, 'human:' + dedupe, events => {
    if (reduceLedger(events).resolution) throw new AppError('conflict', 'This question has resolved.');
    return { type: 'FORECAST', forecasterId: actor, kind: 'human', p: forecast.p, reason: forecast.reason, at, performance };
  });
  if (changed && publicView(await store.events(q.id)).current?.humanCount) await tick(q.id);
  return { saved: true };
}

export async function realityAction(input: unknown, session: UserSession) {
  const args = realityInput.parse(input);
  const { q, issue } = await authorizedQuestion(args.questionId, session);
  const view = await makeView(q, session, issue, true);
  if (!view.reality?.canAct) throw new AppError('forbidden', 'Only the issue assignee or release project administrator can act on an open check.');
  const { since } = view.reality;
  const at = Date.now();
  if (args.action === 'date_moved') {
    if (!args.date || deadlineAt(args.date, q.timezone) <= at) throw new AppError('invalid', 'Choose a new date in the future.');
    if (q.kind === 'ISSUE_MAKES_VERSION') throw new AppError('invalid', 'Move the date from the release question.');
  }
  const actor = await store.actor(session.accountId);
  if (!await store.claimReality(q.id, since, actor, args.note, at)) throw new AppError('conflict', 'Someone has already acted on this check.');
  try {
    if (args.action !== 'held') await session.jira.writeReality(q.subject, args.action, 'Odds reality check. ' + args.note, args.date);
  } catch (error) {
    if (error instanceof JiraError && error.status >= 400 && error.status < 500) await store.releaseReality(q.id, since);
    throw error;
  }
  await store.finishReality(q.id, since, args.action);
  if (args.action === 'date_moved' && args.date) await recordDrift(q, args.date, at);
  await store.audit(actor, args.action, q.id, { note: args.note, date: args.date, since });
  await tick(q.id);
  return { saved: true };
}

function toTrack(label: string, scores: Scored[], declaredBy?: string): Track {
  const n = scores.length;
  return { label, calibration: reliability(scores.map(({ p, y }) => ({ p: Number(p), y: Number(y) === 1 ? 1 : 0 }))), declaredBy, n,
    confidence: n ? scores.reduce((total, row) => total + Number(row.p), 0) / n : null, kept: scores.filter(row => Number(row.y) === 1).length,
    brier: n ? scores.reduce((total, row) => total + Number(row.brier), 0) / n : null,
    logLoss: n ? scores.reduce((total, row) => total + Number(row.log_loss), 0) / n : null };
}

export async function calibration(session: UserSession): Promise<CalibrationView> {
  const actor = await store.actor(session.accountId);
  const [profiles, self] = await Promise.all([store.profiles(), store.profile(actor)]);
  const scores: Scored[] = [];
  const visibleAgents = new Set<string>();
  let cursor: string | undefined;
  for (let page = 0; page < 4; page++) {
    const questions = await store.list({ cursor, limit: 25 });
    await Promise.all(questions.map(async q => {
      const results = await store.scores(q.id);
      if (!results.length && q.kind !== 'AGENT_COMMIT') return;
      try {
        await accessible(q, session);
        scores.push(...results);
        if (q.kind === 'AGENT_COMMIT') visibleAgents.add(q.createdBy);
      }
      catch (error) { if (!(error instanceof AppError && error.kind === 'forbidden')) throw error; }
    }));
    if (questions.length < 25) break;
    cursor = questions.at(-1)?.id;
  }
  const rowsFor = (id: string) => scores.filter(row => row.forecaster_id === id);
  const own = rowsFor(actor);
  return {
    private: toTrack('Your forecasts', own), bins: own.map(({ p, y }) => ({ p: Number(p), y: Number(y) === 1 ? 1 : 0 })),
    optedIn: Boolean(self?.opted_in), label: self?.label ?? '',
    leaderboard: profiles.filter(p => p.kind !== 'agent').map(p => toTrack(p.label, rowsFor(p.id))).filter(p => p.n >= 3).sort((a,b) => a.brier! - b.brier!),
    agents: profiles.filter(p => p.kind === 'agent' && visibleAgents.has(p.id))
      .map(p => toTrack(p.label, rowsFor(p.id), p.declared_by ?? 'A Jira user')),
  };
}

export async function setOptIn(payload: unknown, session: UserSession) {
  const { label, optedIn } = z.object({ label: z.string().trim().min(1).max(50), optedIn: z.boolean() }).parse(payload);
  await store.saveProfile({ id: await store.actor(session.accountId), label, kind: 'human', opted_in: optedIn, declared_by: null });
  return { saved: true };
}

export async function saveProject(input: unknown, session: UserSession): Promise<Settings> {
  await admin(session);
  const settings = settingsSchema.parse(input);
  await session.jira.project(settings.projectId);
  await store.saveSettings(settings);
  await store.audit(await store.actor(session.accountId), 'project-settings', settings.projectId, { enabled: settings.enabled, ai: settings.ai });
  return settings;
}
export async function adminView(session: UserSession) {
  await admin(session);
  const projects = await session.jira.projects();
  return Promise.all(projects.map(async project => ({ project, settings: await store.settings(String(project.id)) ?? defaults(String(project.id)) })));
}

export async function agentCommit(input: unknown, session: UserSession) {
  const args = z.object({
    issueKey: subjectInput, eta: z.string().datetime({ offset: true }),
    confidence: z.number().min(0.01).max(0.99), agentLabel: z.string().trim().min(1).max(50),
  }).parse(input);
  const at = Date.now();
  const pinnedDeadline = Date.parse(args.eta);
  if (pinnedDeadline <= at || pinnedDeadline - at > 366 * DAY) throw new AppError('invalid', 'Use a future ETA within one year, including a time zone.');
  const issue = await session.jira.issue(args.issueKey);
  const settings = await store.settings(String(issue.fields.project.id));
  if (!settings?.enabled) throw new AppError('conflict', 'Enable Odds for this project before declaring an ETA.');
  const actor = await store.actor(session.accountId);
  const agent = 'agent:' + createHash('sha256').update(actor + '/' + args.agentLabel.toLowerCase()).digest('hex');
  await store.saveProfile({ id: agent, kind: 'agent', label: args.agentLabel, declared_by: 'A Jira user', opted_in: true });
  const q = await store.open({ id: randomUUID(), kind: 'AGENT_COMMIT', projectId: settings.projectId, pinnedDeadline,
    timezone: settings.timezone, createdAt: at, createdBy: agent, subject: jiraIssueSubject(issue) });
  const performance = await store.performance(agent, at);
  await store.append(q.id, 'commitment', events => reduceLedger(events).resolution ? null : {
    type: 'FORECAST', at, forecasterId: agent, kind: 'agent', p: args.confidence, performance,
  });
  return { questionId: q.id, issueKey: issue.key, eta: args.eta, label: args.agentLabel, attribution: 'Declared by the invoking Jira user' };
}

export async function realtimeToken(id: string, session: UserSession) {
  const { q } = await authorizedQuestion(id, session);
  return subscribeToken(q.id);
}
