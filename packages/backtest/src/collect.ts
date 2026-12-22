// Collects dated issues from a public Jira site. Keeps status and due-date history only: no people, text or comments.
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { root } from './registration.ts';

const sites: Record<string, string> = {
  apache: 'https://issues.apache.org/jira', mongodb: 'https://jira.mongodb.org',
};
type Item = { field: string; from: string | null; to: string | null };
type Page = { total: number; issues: { key: string; fields: Record<string, any>; changelog: { total: number; histories: { created: string; items: Item[] }[] } }[] };
const site = process.argv[2] ?? '';
const base = sites[site];
if (!base) throw new Error('Usage: node packages/backtest/src/collect.ts <' + Object.keys(sites).join('|') + '>');

async function get<T>(path: string): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(base + path, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(60_000) }).catch(() => null);
    if (response?.ok) return await response.json() as T;
    if (attempt >= 4 || (response && response.status < 500 && response.status !== 429)) throw new Error(site + ' returned ' + response?.status + ' for ' + path);
    await new Promise(resolve => setTimeout(resolve, (Number(response?.headers.get('Retry-After')) || 2 ** attempt) * 1000));
  }
}
const statuses = Object.fromEntries((await get<{ id: string; statusCategory: { key: string } }[]>('/rest/api/2/status')).map(s => [s.id, s.statusCategory.key]));
const jql = encodeURIComponent('duedate is not EMPTY AND created < "2026-12-01" ORDER BY created ASC, key ASC');
const size = 100;
const load = (start: number) => get<Page>(`/rest/api/2/search?jql=${jql}&startAt=${start}&maxResults=${size}&expand=changelog&fields=duedate,created,status,project`);
const rows: string[] = [];
let truncated = 0;
function keep(page: Page, start: number) {
  page.issues.forEach((issue, i) => {
    if (issue.changelog.histories.length < issue.changelog.total) { truncated++; return; }
    rows[start + i] = JSON.stringify({
      key: issue.key, site, project: issue.fields.project.key, created: Date.parse(issue.fields.created),
      status: issue.fields.status.id, due: issue.fields.duedate,
      changes: issue.changelog.histories.flatMap(h => h.items.filter(x => x.field === 'status' || x.field === 'duedate')
        .map(x => ({ at: Date.parse(h.created), field: x.field, from: x.from, to: x.to }))).sort((a, b) => a.at - b.at),
    });
  });
}
const first = await load(0);
keep(first, 0);
const starts = Array.from({ length: Math.ceil(first.total / size) - 1 }, (_, i) => (i + 1) * size);
await Promise.all(Array.from({ length: 4 }, async () => { for (let s = starts.shift(); s !== undefined; s = starts.shift()) keep(await load(s), s); }));
const body = [...new Set(rows.filter(Boolean))].join('\n') + '\n';
await mkdir(root + 'eval/data', { recursive: true });
await writeFile(root + 'eval/data/' + site + '.jsonl', body);
await writeFile(root + 'eval/data/' + site + '.meta.json', JSON.stringify({ site, base, collected: new Date().toISOString(), total: first.total,
  kept: body.split('\n').length - 1, truncated, sha256: createHash('sha256').update(body).digest('hex'), statuses }, null, 2) + '\n');
console.log(site, 'total', first.total, 'kept', body.split('\n').length - 1, 'truncated', truncated);
