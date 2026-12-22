import { DAY, reduceLedger } from '@odds/engine';
import type { Question } from '@odds/engine';
import { InvocationError, InvocationErrorCode, Queue } from '@forge/events';
import type { AsyncEvent } from '@forge/events';
import { migrate, store } from './db/forge.ts';
import { discoverIssue, discoverVersion, recordVersion, refreshQuestion } from './lifecycle.ts';
import { Jira } from './platform/jira.ts';
import { botForecasts, outsideForecast } from './platform/bots.ts';
import { JiraError } from './errors.ts';

type Job = (
  | { kind: 'issue'; id: string; type: string; observedAt: number }
  | { kind: 'version'; id: string; type: string; observedAt: number }
  | { kind: 'discover'; projectId: string; token?: string }
  | { kind: 'sweep'; projectId: string; cursor?: string }
) & Record<string, unknown>;
const queue = new Queue<Job>({ key: 'odds-work' });
async function enqueue(body: Job) {
  // Serialize a subject's trigger deliveries and each project's scheduled cursor.
  const key = 'projectId' in body ? body.kind + ':' + body.projectId : body.kind + ':' + body.id;
  await queue.push({ body, concurrency: { key, limit: 1 } });
}
export const queueProject = (projectId: string) => enqueue({ kind: 'discover', projectId });
export const queueIssue = (id: string) => enqueue({ kind: 'issue', id, type: 'discover', observedAt: Date.now() });

export async function installed() {
  await migrate();
  for (const project of await store.projects()) await queueProject(project.projectId);
}
export async function scheduled() {
  await migrate();
  const projects = await store.projects();
  const hour = new Date().toISOString().slice(0, 13);
  for (const project of projects) {
    const latest = await store.get<{ hour: string }>('reconcile:' + project.projectId);
    if (latest?.hour !== hour) {
      await queueProject(project.projectId);
      await store.put('reconcile:' + project.projectId, { hour });
    }
    await enqueue({ kind: 'sweep', projectId: project.projectId });
  }
}

type ProductEvent = { eventType: string; timestamp?: string | number; issue?: { id: string | number }; version?: { id: string | number } };
export async function jiraEvent(event: ProductEvent) {
  const observedAt = Number(event.timestamp) || Date.now();
  if (event.issue?.id) await enqueue({ kind: 'issue', id: String(event.issue.id), type: event.eventType, observedAt });
  if (event.version?.id) await enqueue({ kind: 'version', id: String(event.version.id), type: event.eventType, observedAt });
}

async function nudgeOwner(question: Question, jira: Jira, at: number) {
  if (question.subject.type !== 'issue' || question.kind === 'AGENT_COMMIT' || at >= question.pinnedDeadline) return;
  const state = reduceLedger(await store.events(question.id));
  if (state.resolution || state.points.at(-1)?.humanCount == null) return;
  const team = [...state.forecasts.values()].filter(forecast => forecast.kind === 'human');
  if (team.some(forecast => forecast.at > at - 7 * DAY)) return;
  const key = 'weekly-nudge:' + question.projectId;
  const prior = await store.get<{ at: number }>(key);
  if (prior && prior.at > at - 7 * DAY) return;
  const issue = await jira.issue(question.subject.id);
  if (!issue.fields.assignee?.accountId || String(issue.fields.project.id) !== question.projectId) return;
  // A single assignee notification per enabled project per seven days.
  await store.put(key, { at });
  try { await jira.notifyOwner(question.subject.id); }
  catch (error) {
    if (error instanceof JiraError && error.status === 429) await store.release(key);
    throw error;
  }
}

export async function worker(event: AsyncEvent<Job>) {
  const body = event.body;
  const at = Date.now();
  const jira = new Jira('app');
  try {
    if (body.kind === 'issue') {
      const questions = await store.list({ subjectId: body.id, limit: 100 });
      const deleted = body.type === 'avi:jira:deleted:issue';
      if (deleted) {
        for (const question of questions) {
          if (question.subject.type !== 'issue') continue;
          const settings = await store.settings(question.projectId);
          if (settings) await refreshQuestion(question, settings, jira, body.observedAt, { deleted });
        }
        return;
      }
      let issue;
      try { issue = await jira.issue(body.id); }
      catch (error) { if (error instanceof JiraError && [403,404].includes(error.status)) return; throw error; }
      const settings = await store.settings(String(issue.fields.project.id));
      if (settings?.enabled) await discoverIssue(issue, settings, at, jira);
      for (const question of await store.list({ subjectId: body.id, limit: 100 })) {
        if (question.subject.type !== 'issue') continue;
        const original = await store.settings(question.projectId);
        if (!original?.enabled) continue;
        const fresh = original.statusField === 'status' ? issue : await jira.issue(body.id, original.statusField);
        await refreshQuestion(question, original, jira, at, { issue: fresh });
        await outsideForecast(question, at, jira, fresh);
      }
      return;
    }
    if (body.kind === 'version') {
      const deleted = body.type === 'avi:jira:deleted:version' || body.type === 'avi:jira:merged:version';
      let version;
      if (!deleted) {
        try { version = await jira.version(body.id); }
        catch (error) { if (error instanceof JiraError && [403,404].includes(error.status)) return; throw error; }
        const settings = await store.settings(String(version.projectId));
        if (settings?.enabled) await discoverVersion(version, settings, at);
      }
      // Read after discovery so a new release gets its first odds from this event.
      const questions = await store.list({ versionId: body.id, limit: 500 });
      for (const question of questions) {
        const settings = await store.settings(question.projectId);
        if (!settings?.enabled) continue;
        const released = body.type === 'avi:jira:released:version';
        if (released || body.type === 'avi:jira:unreleased:version') {
          await recordVersion(question, released, body.observedAt, String(body.observedAt) + ':' + body.type);
        }
        await refreshQuestion(question, settings, jira, at, { deleted, version });
        if (!deleted) await outsideForecast(question, at, jira);
      }
      return;
    }
    const settings = await store.settings(body.projectId);
    if (!settings?.enabled) return;
    const checkpoint = 'cursor:' + event.eventId;
    const saved = await store.get<{ index: number }>(checkpoint);
    if (body.kind === 'discover') {
      if (!body.token) for (const version of await jira.versions(body.projectId)) await discoverVersion(version, settings, at);
      const page = await jira.search('project = ' + body.projectId + ' AND ((issuetype = Epic AND duedate IS NOT EMPTY) OR labels = ' +
        JSON.stringify(settings.keyLabel) + ') ORDER BY created ASC', body.token, 25);
      for (let index = saved?.index ?? 0; index < page.issues.length; index++) {
        await discoverIssue(page.issues[index], settings, at, jira);
        await store.put(checkpoint, { index: index + 1 });
      }
      if (page.nextPageToken && !page.isLast) await enqueue({ ...body, token: page.nextPageToken });
      // Forecast new questions now instead of waiting for the next clock tick.
      else await enqueue({ kind: 'sweep', projectId: body.projectId });
    } else {
      const page = await store.list({ projectId: body.projectId, cursor: body.cursor, limit: 15 });
      for (let index = saved?.index ?? 0; index < page.length; index++) {
        const question = page[index];
        try {
          await refreshQuestion(question, settings, jira, at);
          await outsideForecast(question, at, jira);
          await botForecasts(question, settings, at, jira);
          if (settings.nudge) await nudgeOwner(question, jira, at);
        } catch (error) {
          if (!(error instanceof JiraError && [401,403,404].includes(error.status))) throw error;
        }
        await store.put(checkpoint, { index: index + 1 });
      }
      if (page.length === 15) await enqueue({ ...body, cursor: page.at(-1)!.id });
    }
    await store.release(checkpoint);
  } catch (error) {
    if (error instanceof JiraError && error.status === 429) return new InvocationError({
      retryAfter: Math.min(900, Math.max(1, Math.ceil((error.retryAfter ?? 30_000) / 1000))),
      retryReason: InvocationErrorCode.FUNCTION_UPSTREAM_RATE_LIMITED,
    });
    throw error;
  }
}
