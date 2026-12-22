import ResolverModule from '@forge/resolver';
import { z } from 'zod';
import { deadlineDate, describeOutside } from '@odds/engine';
import type { Question } from '@odds/engine';
import { migrate, missingTable, store } from './db/forge.ts';
import { AppError, JiraError } from './errors.ts';
import type { Result } from './contracts.ts';
import { queueProject, queueIssue } from './jobs.ts';
import { DEFAULT_CREDIT_CAP } from './platform/bots.ts';
import { seedDemo } from './demo.ts';
import * as service from './service.ts';

export { installed, scheduled, jiraEvent, worker } from './jobs.ts';

type Session = ReturnType<typeof service.userSession>;
async function result<T>(run: () => Promise<T>): Promise<Result<T>> {
  try {
    try { return { ok: true, data: await run() }; }
    catch (error) {
      if (!missingTable(error)) throw error;
      await migrate();
      return { ok: true, data: await run() };
    }
  }
  catch (error) {
    // Forge shows its own approval prompt only when this error leaves the function.
    if (error instanceof Error && error.name === 'NEEDS_AUTHENTICATION_ERR') throw error;
    if (error instanceof AppError) return { ok: false, kind: error.kind, message: error.message };
    if (error instanceof z.ZodError) return { ok: false, kind: 'invalid', message: error.issues[0]?.message ?? 'Check the supplied values.' };
    if (error instanceof JiraError && [401,403,404].includes(error.status)) return { ok: false, kind: 'forbidden', message: 'Your Jira account cannot access this item or perform this action.' };
    if (error instanceof JiraError && error.status === 429) return { ok: false, kind: 'unavailable', message: 'Jira is receiving too many requests. Try again shortly.' };
    const code = (error as { code?: unknown } | null)?.code;
    console.error('Odds operation failed', error instanceof Error ? error.name : 'unknown', typeof code === 'string' ? code : '');
    return { ok: false, kind: 'unavailable', message: 'Odds could not complete the request. Try again shortly.' };
  }
}
// In a module project the CommonJS default import is the whole module, so the class sits one level down.
const Resolver = (ResolverModule as unknown as { default?: typeof ResolverModule }).default ?? ResolverModule;
const resolver = new Resolver();
const define = <T>(key: string, run: (payload: unknown, session: Session) => Promise<T>) =>
  resolver.define<unknown, Result<T>>(key, ({ payload, context }) => result(() => run(payload, service.userSession(context.accountId))));
const idPayload = z.object({ questionId: service.questionInput });
const issuePayload = z.object({ issueKey: service.subjectInput });
const projectPayload = z.object({ projectId: z.string().regex(/^\d+$/).optional(), cursor: service.questionInput.optional() });

define('issue', async (payload, session) => {
  const { issueKey } = issuePayload.parse(payload);
  return service.issueView(issueKey, session);
});
define('discoverIssue', async (payload, session) => {
  const { issueKey } = issuePayload.parse(payload);
  const issue = await session.jira.issue(issueKey);
  if ((await store.settings(String(issue.fields.project.id)))?.enabled) await queueIssue(issue.id);
  return { queued: true };
});
define('board', async (payload, session) => {
  const { projectId, cursor } = projectPayload.parse(payload);
  return service.board(session, projectId, cursor);
});
define('question', (payload, session) => service.viewQuestion(idPayload.parse(payload).questionId, session, true));
define('forecast', service.saveForecast);
define('reality', service.realityAction);
define('subscribe', (payload, session) => service.realtimeToken(idPayload.parse(payload).questionId, session));
define('calibration', (_, session) => service.calibration(session));
define('leaderboard', service.setOptIn);
define('admin', async (_, session) => {
  const projects = await service.adminView(session);
  const month = new Date().toISOString().slice(0, 7);
  const [cap, reserved] = await Promise.all([store.get<{ credits: number }>('credit-cap'), store.credits(month)]);
  return { projects, budget: { cap: cap?.credits ?? DEFAULT_CREDIT_CAP, reserved: reserved / 1_000_000, month } };
});
define('settings', async (payload, session) => {
  const saved = await service.saveProject(payload, session);
  if (saved.enabled) await queueProject(saved.projectId);
  return saved;
});
define('budget', async (payload, session) => {
  await service.admin(session);
  const { credits } = z.object({ credits: z.number().min(0).max(100) }).parse(payload);
  await store.put('credit-cap', { credits });
  await store.audit(await store.actor(session.accountId), 'credit-cap', 'installation', { credits });
  return { saved: true };
});
define('demo', (_, session) => seedDemo(session.jira, session.accountId));
export const handler = resolver.getDefinitions();

type Action = { context?: { accountId?: string; extension?: { issue?: { key?: string } } } } & Record<string, unknown>;
const run = <T>(event: Action, action: (session: Session) => Promise<T>) => result(() => action(service.userSession(event.context?.accountId)));
/** Agents read these results as text, so instants become dates in the project's time zone. */
const forAgent = (question: Question | null) => {
  if (!question) return null;
  const { pinnedDeadline, createdAt, ...rest } = question;
  return { ...rest, opened: new Date(createdAt).toISOString(),
    pinnedDate: question.kind === 'AGENT_COMMIT' ? new Date(pinnedDeadline).toISOString() : deadlineDate(pinnedDeadline, question.timezone) };
};
export const getOdds = (event: Action) => run(event, async session => {
  const data = z.object({ issueKey: service.subjectInput.optional(), versionId: z.string().regex(/^\d+$/).optional() }).parse(event);
  const key = data.issueKey ?? (data.versionId ? undefined : event.context?.extension?.issue?.key);
  if (key) {
    const views = await service.issueView(key, session);
    return views.map(({ question, current, resolution, drifts, points }) => ({ question: forAgent(question), current, resolution, dateDriftCount: drifts.length,
      drivers: points.flatMap(point => point.drivers).slice(-4) }));
  }
  if (!data.versionId) throw new AppError('invalid', 'Provide an issue key or version ID.');
  const version = await session.jira.version(data.versionId);
  const questions = (await store.list({ versionId: String(version.id), limit: 100 })).filter(q => q.kind === 'VERSION_BY_DATE');
  return Promise.all(questions.map(async q => {
    const { question, current, resolution, drifts } = await service.viewQuestion(q.id, session);
    return { question: forAgent(question), current, resolution, dateDriftCount: drifts.length };
  }));
});
export const listAtRisk = (event: Action) => run(event, async session => {
  const { projectKey, threshold } = z.object({ projectKey: z.string().regex(/^[A-Z][A-Z0-9_]{0,19}$/i).optional(),
    threshold: z.number().min(0).max(1).default(0.5) }).parse(event);
  const id = projectKey ? String((await session.jira.project(projectKey)).id) : undefined;
  const board = await service.board(session, id);
  return board.rows.filter(row => !row.resolution && row.current?.p != null && row.current.p < threshold)
    .map(({ question, current, onTrack, reality }) => ({ question: forAgent(question), odds: current?.p, onTrack, realityCheck: Boolean(reality) }));
});
export const explainMove = (event: Action) => run(event, async session => {
  const { questionId, days } = z.object({ questionId: service.questionInput, days: z.number().min(1).max(365).default(14) }).parse(event);
  const view = await service.viewQuestion(questionId, session);
  const since = Date.now() - days * 86_400_000;
  const moves = view.points.flatMap((point, i) => {
    const prior = view.points[i - 1]?.p;
    return point.at >= since && point.p !== null && prior != null ? [{
      at: new Date(point.at).toISOString(), change: point.p - prior, p: point.p, drivers: point.drivers, because: point.reference ? describeOutside(point.reference.key) : null,
    }] : [];
  }).sort((a,b) => Math.abs(b.change) - Math.abs(a.change)).slice(0, 5);
  return { moves, pinnedDate: forAgent(view.question)?.pinnedDate,
    dateChanges: view.drifts.filter(drift => drift.at >= since).map(drift => ({ at: new Date(drift.at).toISOString(),
      newDate: drift.deadline === null ? null : deadlineDate(drift.deadline, view.question?.timezone ?? 'UTC') })) };
});
export const submitForecast = (event: Action) => run(event, session => service.saveForecast(event, session));
export const commitEta = (event: Action) => run(event, session => service.agentCommit(event, session));
export const trackRecord = (event: Action) => run(event, async session => {
  const { forecasterLabel } = z.object({ forecasterLabel: z.string().trim().min(1).max(80) }).parse(event);
  const records = await service.calibration(session);
  return [...records.leaderboard, ...records.agents].filter(track => track.label.toLowerCase() === forecasterLabel.toLowerCase());
});
