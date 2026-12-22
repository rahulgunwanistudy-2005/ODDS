import { asApp, asUser, route } from '@forge/api';
import type { APIResponse } from '@forge/api';
import { AppError, JiraError } from '../errors.ts';

type Route = ReturnType<typeof route>;
export type JiraVersion = { id: string; projectId: number | string; name: string; released: boolean; archived?: boolean; releaseDate?: string | number };
export type Status = { id: string; name: string; statusCategory: { key: string; name: string } };
export type User = { accountId?: string; displayName?: string };
export type JiraIssue = { id: string; key: string; fields: {
  summary: string; description?: unknown; created: string; updated: string; resolutiondate?: string | null;
  duedate?: string | null; labels?: string[]; status: Status; assignee?: User | null; reporter?: User;
  project: { id: string; key: string; name: string }; issuetype: { id: string; name: string; hierarchyLevel?: number };
  fixVersions?: JiraVersion[]; issuelinks?: Array<{ type: { name: string }; inwardIssue?: { id: string }; outwardIssue?: { id: string } }>;
} & Record<string, unknown> };
export type Change = { id: string; created: string; items: Array<{ field: string; fieldId?: string; from?: string | null; to?: string | null; fromString?: string | null; toString?: string | null }> };
export type JiraComment = { created: string; updated: string; body: unknown; author?: User; visibility?: unknown; jsdPublic?: boolean };
export type Project = { id: string; key: string; name: string; projectTypeKey?: string };

const fields = ['summary', 'description', 'duedate', 'status', 'issuetype', 'project', 'labels', 'fixVersions',
  'created', 'updated', 'resolutiondate', 'issuelinks', 'assignee', 'reporter'];
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

export function retryDelay(value: string | null, at = Date.now()): number | null {
  if (!value?.trim()) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(0, date - at) : null;
}

class Bucket {
  private available = 8;
  private last = Date.now();
  async take() {
    const at = Date.now();
    this.available = Math.min(8, this.available + (at - this.last) / 125);
    this.last = at;
    this.available--;
    if (this.available < 0) await sleep(-this.available * 125);
  }
}

export function document(text: string) {
  return { version: 1, type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] };
}

export function textFromAdf(adf: unknown): string {
  if (typeof adf === 'string') return adf;
  if (!adf || typeof adf !== 'object') return '';
  const node = adf as { type?: string; text?: string; content?: unknown[] };
  if (node.type === 'mention') return '@user';
  if (node.type === 'inlineCard' || node.type === 'media') return '[link]';
  return (node.text ?? '') + (node.content ?? []).map(textFromAdf).join(node.type === 'paragraph' ? '' : ' ');
}

export function versionDate(version: JiraVersion): string | null {
  const date = version.releaseDate;
  if (typeof date === 'number' && Number.isFinite(date)) return new Date(date).toISOString().slice(0, 10);
  return typeof date === 'string' && /^\d{4}-\d\d-\d\d(?:$|T)/.test(date) ? date.slice(0, 10) : null;
}

export class Jira {
  private readonly buckets = new Map<string, Bucket>();
  private readonly issueCache = new Map<string, Promise<JiraIssue>>();
  private readonly versionCache = new Map<string, Promise<JiraVersion>>();
  private readonly statusCache = new Map<string, Promise<Status>>();
  private readonly principal: 'user' | 'app';
  constructor(principal: 'user' | 'app') { this.principal = principal; }

  private async request<T>(path: Route, family: string, method = 'GET', body?: object): Promise<T> {
    const client = this.principal === 'user' ? asUser() : asApp();
    const bucket = this.buckets.get(family) ?? new Bucket();
    this.buckets.set(family, bucket);
    for (let attempt = 0; ; attempt++) {
      await bucket.take();
      const response: APIResponse = await client.requestJira(path, {
        method, headers: { Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      if (response.ok) return response.status === 204 ? undefined as T : await response.json() as T;
      const delay = retryDelay(response.headers.get('Retry-After'));
      if (response.status !== 429 || attempt > 0 || method !== 'GET' || delay === null || delay > 2000) throw new JiraError(response.status, delay);
      await sleep(delay);
    }
  }

  issue(id: string, extra?: string) {
    const key = id + '/' + (extra ?? '');
    let issue = this.issueCache.get(key);
    if (!issue) {
      issue = this.request<JiraIssue>(route`/rest/api/3/issue/${id}?fields=${[...fields, ...(extra && extra !== 'status' ? [extra] : [])].join(',')}`, 'issue');
      this.issueCache.set(key, issue);
    }
    return issue;
  }
  status(id: string) {
    let status = this.statusCache.get(id);
    if (!status) { status = this.request<Status>(route`/rest/api/3/status/${id}`, 'issue'); this.statusCache.set(id, status); }
    return status;
  }
  version(id: string) {
    let version = this.versionCache.get(id);
    if (!version) { version = this.request<JiraVersion>(route`/rest/api/3/version/${id}`, 'version'); this.versionCache.set(id, version); }
    return version;
  }
  project(id: string) { return this.request<Project>(route`/rest/api/3/project/${id}`, 'project'); }
  async permission(key: string, target?: { issueId?: string; projectId?: string }) {
    const query = new URLSearchParams({ permissions: key, ...target });
    const result = await this.request<{ permissions: Record<string, { havePermission: boolean }> }>(
      route`/rest/api/3/mypermissions?${query}`, 'project');
    return result.permissions[key]?.havePermission === true;
  }
  async projects(): Promise<Project[]> {
    const result = await this.request<{ values: Project[] }>(route`/rest/api/3/project/search?typeKey=software&maxResults=100`, 'project');
    return result.values;
  }
  async versions(projectId: string) {
    return this.request<JiraVersion[]>(route`/rest/api/3/project/${projectId}/versions`, 'version');
  }
  search(jql: string, nextPageToken?: string, maxResults = 50, selectedFields = fields) {
    return this.request<{ issues: JiraIssue[]; nextPageToken?: string; isLast?: boolean }>(route`/rest/api/3/search/jql`, 'search', 'POST',
      { jql, nextPageToken, maxResults, fields: selectedFields });
  }
  async searchAll(jql: string, selectedFields?: string[], maxPages = 20) {
    let cursor: string | undefined;
    const issues: JiraIssue[] = [];
    for (let page = 0; page < maxPages; page++) {
      const result = await this.search(jql, cursor, 100, selectedFields);
      issues.push(...result.issues);
      cursor = result.nextPageToken;
      if (!cursor || result.isLast) return issues;
    }
    throw new AppError('unavailable', 'Jira history exceeds the current scan limit.');
  }
  async changes(issueId: string): Promise<Change[]> {
    let start = 0;
    const changes: Change[] = [];
    for (let page = 0; page < 20; page++) {
      const result = await this.request<{ values: Change[]; isLast: boolean; total: number }>(
        route`/rest/api/3/issue/${issueId}/changelog?startAt=${start}&maxResults=100`, 'history');
      changes.push(...result.values);
      start += result.values.length;
      if (result.isLast || start >= result.total || !result.values.length) return changes;
    }
    throw new AppError('unavailable', 'The issue history exceeds the current scan limit.');
  }
  async comments(issueId: string) {
    const result = await this.request<{ comments: JiraComment[] }>(
      route`/rest/api/3/issue/${issueId}/comment?maxResults=25&orderBy=-created`, 'history');
    return result.comments.filter(comment => !comment.visibility && comment.jsdPublic !== false);
  }
  async writeReality(q: { type: string; id: string }, action: 'date_moved' | 'risk_flagged', note: string, date?: string) {
    if (q.type === 'version') {
      if (action !== 'date_moved') throw new AppError('invalid', 'Jira versions do not support risk labels.');
      await this.request(route`/rest/api/3/version/${q.id}`, 'version', 'PUT', { releaseDate: date });
      return;
    }
    const body = document(note);
    await this.request(route`/rest/api/3/issue/${q.id}`, 'issue', 'PUT', {
      ...(action === 'date_moved' ? { fields: { duedate: date } } : {}),
      update: { comment: [{ add: { body } }], ...(action === 'risk_flagged' ? { labels: [{ add: 'odds-at-risk' }] } : {}) },
    });
  }
  notifyOwner(issueId: string) {
    return this.request<void>(route`/rest/api/3/issue/${issueId}/notify`, 'notify', 'POST', {
      subject: 'Review the delivery forecast for your Jira issue',
      textBody: 'This issue has an open, dated delivery question. Open the Odds issue panel to review the forecast.',
      to: { assignee: true },
    });
  }
  async createProject(body: object) {
    return this.request<Project>(route`/rest/api/3/project`, 'project', 'POST', body);
  }
  createVersion(body: object) { return this.request<JiraVersion>(route`/rest/api/3/version`, 'version', 'POST', body); }
  createIssue(body: object) { return this.request<{ id: string; key: string }>(route`/rest/api/3/issue`, 'issue', 'POST', { fields: body }); }
  async issueTypes(projectId: string) {
    const result = await this.request<{ issueTypes: JiraIssue['fields']['issuetype'][] }>(
      route`/rest/api/3/issue/createmeta/${projectId}/issuetypes?maxResults=100`, 'issue');
    return result.issueTypes;
  }
}
