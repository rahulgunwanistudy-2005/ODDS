import { randomUUID } from 'node:crypto';
import { deadlineAt, reduceLedger, resolveIssue, resolveVersion, resolveIssueMakesVersion, releaseAt } from '@odds/engine';
import type { Question, Resolution } from '@odds/engine';
import { JiraError } from './errors.ts';
import { store } from './db/forge.ts';
import type { Settings } from './contracts.ts';
import { Jira, versionDate } from './platform/jira.ts';
import type { Change, JiraIssue, JiraVersion } from './platform/jira.ts';
import { tick } from './platform/ticks.ts';

export function isEpic(issue: JiraIssue) {
  return issue.fields.issuetype.hierarchyLevel === 1 ||
    (issue.fields.issuetype.hierarchyLevel === undefined && issue.fields.issuetype.name.toLowerCase() === 'epic');
}
export function onTrack(issue: JiraIssue, settings: Settings): boolean {
  const field = issue.fields[settings.statusField];
  const value = settings.statusField === 'status' ? issue.fields.status.statusCategory.key
    : typeof field === 'string' ? field : field && typeof field === 'object' && 'value' in field ? field.value : null;
  return typeof value === 'string' && value.trim().toLowerCase() === settings.onTrackValue.toLowerCase();
}

function jiraVersionSubject(version: JiraVersion): Question['subject'] {
  return { type: 'version', id: String(version.id), key: 'Version ' + version.id, title: version.name };
}
export function jiraIssueSubject(issue: JiraIssue): Question['subject'] {
  return { type: 'issue', id: String(issue.id), key: issue.key, title: issue.fields.summary };
}

async function open(
  kind: Question['kind'], subject: Question['subject'], settings: Settings, date: string, at: number, versionId?: string,
) {
  const pinnedDeadline = deadlineAt(date, settings.timezone);
  if (pinnedDeadline <= at) return null;
  return store.open({ id: randomUUID(), kind, subject, projectId: settings.projectId, pinnedDeadline, timezone: settings.timezone,
    createdAt: at, createdBy: 'system', versionId });
}

export async function discoverVersion(version: JiraVersion, settings: Settings, at: number) {
  const date = versionDate(version);
  if (date && !version.released && !version.archived) {
    await open('VERSION_BY_DATE', jiraVersionSubject(version), settings, date, at, String(version.id));
  }
}

export async function discoverIssue(issue: JiraIssue, settings: Settings, at: number, jira: Jira) {
  if (isEpic(issue) && issue.fields.duedate && issue.fields.status.statusCategory.key !== 'done') {
    await open('EPIC_BY_DATE', jiraIssueSubject(issue), settings, issue.fields.duedate, at);
  }
  if (!issue.fields.labels?.includes(settings.keyLabel)) return;
  for (const shortVersion of issue.fields.fixVersions ?? []) {
    const version = await jira.version(String(shortVersion.id));
    const date = versionDate(version);
    if (!version.released && !version.archived && date) {
      await open('ISSUE_MAKES_VERSION', jiraIssueSubject(issue), settings, date, at, String(version.id));
    }
  }
}

export async function recordDrift(q: Question, date: string | null, at: number) {
  const deadline = date ? deadlineAt(date, q.timezone) : null;
  return store.append(q.id, 'drift:' + at + ':' + deadline, events => {
    const state = reduceLedger(events);
    const previous = state.drifts.length ? state.drifts.at(-1)!.deadline : q.pinnedDeadline;
    return q.createdAt <= at && previous !== deadline && !state.resolution ? { type: 'DATE_DRIFT', at, deadline } : null;
  });
}

async function recordHealth(q: Question, value: boolean, at: number) {
  return store.append(q.id, 'track:' + at + ':' + value, events =>
    reduceLedger(events).status.at(-1)?.value === value ? null : { type: 'ON_TRACK', at, value });
}

async function settle(q: Question, resolution: Resolution | null) {
  if (!resolution) return;
  if (resolution.at < q.createdAt) return;
  const changed = await store.append(q.id, 'resolve:' + resolution.outcome + ':' + resolution.at, events => {
    const current = reduceLedger(events).resolution;
    if (current) return null;
    return { type: resolution.outcome === 'VOID' ? 'VOIDED' : 'RESOLVED', at: resolution.at, resolution };
  });
  // Repairs scoring on event redelivery if the earlier invocation ended after persistence.
  await store.score(q);
  if (changed) await tick(q.id);
}

export async function voidSubject(q: Question, at: number, evidence: string) {
  await settle(q, { outcome: 'VOID', at, evidence });
}

function versionsAsOf(issue: JiraIssue, changes: Change[], at: number): Set<string> {
  const ids = new Set((issue.fields.fixVersions ?? []).map(version => String(version.id)));
  for (const change of [...changes].sort((a, b) => Date.parse(b.created) - Date.parse(a.created))) {
    if (Date.parse(change.created) <= at) break;
    for (const item of change.items) {
      if (item.fieldId !== 'fixVersions' && !/^fix versions?$/i.test(item.field)) continue;
      for (const id of (item.to ?? '').split(/[, ]+/).filter(Boolean)) ids.delete(id);
      for (const id of (item.from ?? '').split(/[, ]+/).filter(Boolean)) ids.add(id);
    }
  }
  return ids;
}

async function doneAsOf(issue: JiraIssue, changes: Change[], at: number, jira: Jira): Promise<boolean | null> {
  let status = issue.fields.status.id;
  for (const change of [...changes].sort((a, b) => Date.parse(b.created) - Date.parse(a.created))) {
    if (Date.parse(change.created) <= at) break;
    const transition = change.items.find(item => item.fieldId === 'status' || item.field.toLowerCase() === 'status');
    if (transition) {
      if (!transition.from) return null;
      status = transition.from;
    }
  }
  try {
    return (status === issue.fields.status.id ? issue.fields.status : await jira.status(status)).statusCategory.key === 'done';
  } catch (error) {
    if (error instanceof JiraError && error.status === 404) return null;
    throw error;
  }
}

function bumpTime(changes: Change[], versionId: string, createdAt: number) {
  return changes.map(change => ({ at: Date.parse(change.created), items: change.items }))
    .filter(({at, items}) => at >= createdAt && items.some(item =>
      (item.fieldId === 'fixVersions' || /^fix versions?$/i.test(item.field)) &&
      (item.from ?? '').split(/[, ]+/).includes(versionId) && !(item.to ?? '').split(/[, ]+/).includes(versionId)))
    .map(change => change.at).sort((a, b) => a - b)[0];
}

export async function recordVersion(q: Question, released: boolean, at: number, eventKey: string) {
  const key = 'version:' + eventKey;
  await store.append(q.id, key, events => {
    const previous = events.filter(event => event.type === 'VERSION_STATE').at(-1);
    return previous?.released === released || at < q.createdAt ? null : { type: 'VERSION_STATE', at, released };
  });
  if (!released && at < q.pinnedDeadline) {
    const changed = await store.append(q.id, 'reopen:' + eventKey, events =>
      reduceLedger(events).resolution?.outcome && reduceLedger(events).resolution?.evidence.includes('release')
        && !reduceLedger(events).resolution!.evidence.includes('bumped')
        ? { type: 'REOPENED', at, evidence: 'Jira version unreleased before its pinned deadline' } : null);
    if (changed) { await store.score(q); await tick(q.id); }
  }
}

export async function refreshQuestion(q: Question, settings: Settings, jira: Jira, at: number, event: {
  issue?: JiraIssue; version?: JiraVersion; deleted?: boolean;
} = {}) {
  if (event.deleted) return voidSubject(q, at, 'Jira removed the question subject or target');
  const events = await store.events(q.id);
  if (reduceLedger(events).resolution) { await store.score(q); return; }
  let issue: JiraIssue | undefined;
  if (q.subject.type === 'issue') {
    try { issue = event.issue ?? await jira.issue(q.subject.id, settings.statusField); }
    catch (error) { if (error instanceof JiraError && [403,404].includes(error.status)) return; throw error; }
    if (String(issue.fields.project.id) !== q.projectId) return voidSubject(q, at, 'Jira issue moved out of its original project');
    if (q.kind !== 'AGENT_COMMIT') await recordHealth(q, onTrack(issue, settings), at);
    if (q.kind === 'EPIC_BY_DATE') await recordDrift(q, issue.fields.duedate ?? null, at);
  }
  if (q.kind === 'EPIC_BY_DATE' || q.kind === 'AGENT_COMMIT') {
    if (!issue || at < q.pinnedDeadline) return;
    const changes = await jira.changes(issue.id);
    return settle(q, resolveIssue(q, at, { doneAtDeadline: await doneAsOf(issue, changes, q.pinnedDeadline, jira) }));
  }
  if (!q.versionId) return;
  let version: JiraVersion;
  try { version = event.version ?? await jira.version(q.versionId); }
  catch (error) { if (error instanceof JiraError && [403,404].includes(error.status)) return; throw error; }
  if (String(version.projectId) !== q.projectId) return voidSubject(q, at, 'Jira version moved out of its original project');
  // A Jira release date is a planned calendar date. Only an observed release can establish its execution time.
  if (version.released && !events.some(e => e.type === 'VERSION_STATE' && e.released)) {
    // A late, un-timestamped observation cannot prove the version was released after its deadline.
    if (at > q.pinnedDeadline) return;
    await recordVersion(q, true, at, 'first-observation');
  }
  await recordDrift(q, versionDate(version), at);
  const transitions = (await store.events(q.id)).flatMap(item => item.type === 'VERSION_STATE' ? [{ at: item.at, released: item.released }] : []);
  const facts = { releasedAt: null, transitions, archived: version.archived };
  if (q.kind === 'VERSION_BY_DATE') return settle(q, resolveVersion(q, at, facts));
  if (!issue) return;
  const actualRelease = releaseAt(facts, Math.min(at, q.pinnedDeadline));
  if (actualRelease === null && at < q.pinnedDeadline && issue.fields.fixVersions?.some(v => String(v.id) === q.versionId)) return;
  const changes = await jira.changes(issue.id);
  const bump = bumpTime(changes, q.versionId, q.createdAt);
  let included: boolean | null = null;
  if (actualRelease !== null) {
    included = versionsAsOf(issue, changes, actualRelease).has(q.versionId)
      ? await doneAsOf(issue, changes, actualRelease, jira) : false;
  }
  return settle(q, resolveIssueMakesVersion(q, at, facts, included, bump));
}
