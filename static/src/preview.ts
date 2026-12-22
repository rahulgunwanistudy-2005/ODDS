// Only imported by the Vite development server. These are browser-test fixtures.
import { DAY, publicView } from '@odds/engine';
import type { LedgerEvent, Question } from '@odds/engine';
import { defaults } from '../../src/contracts.ts';
import type { QuestionView } from '../../src/contracts.ts';
import { RequestError } from './client.ts';
import type { Host, Surface } from './client.ts';

const query = new URLSearchParams(location.search);
const state = query.get('state');
const now = Date.now();
const project = { id: '10001', name: 'Delivery systems', key: 'ODS' };
const q: Question = {
  id: '207d0efc-8c7c-4cb8-809d-fd111cd72f78', kind: 'EPIC_BY_DATE', projectId: project.id,
  subject: { id: '10042', type: 'issue', key: 'ODS-42', title: 'Stabilize the notification delivery pipeline' },
  pinnedDeadline: now + 6 * DAY, timezone: 'UTC', createdAt: now - 19 * DAY, createdBy: 'system',
};
const events: LedgerEvent[] = [{ type: 'QUESTION_OPENED', question: q, at: q.createdAt, seq: 1 },
  { type: 'ON_TRACK', value: true, at: q.createdAt + DAY, seq: 2 }];
events.push({ type: 'FORECAST', forecasterId: 'outside', kind: 'outside', at: q.createdAt, p: .41, seq: events.length + 1, reference: { key: 'active/4/held', n: 169 } });
for (const [i, p] of [.76, .69, .62, .57, .42, .38, .32, .30].entries()) {
  const at = q.createdAt + (i * 2 + 1) * DAY;
  events.push({ type: 'FORECAST', forecasterId: 'math', kind: 'math', at, p, seq: events.length + 1 });
  if (i === 4) events.push({ type: 'FORECAST', forecasterId: 'ai', kind: 'ai', at, p: .28, seq: events.length + 1,
    drivers: [{ direction: 'down', type: 'dependency', quote: 'The notification replay endpoint is still behind the upstream migration.' }] });
}
if (state === 'resolved') events.push({
  type: 'RESOLVED', at: now, seq: events.length + 1, resolution: { at: now, outcome: 'YES', evidence: 'The test issue was Done at its deadline.' },
});
let reality = true;
let seedProgress = 0;
const preferences = defaults(project.id);
const data = () => ({ ...publicView(events, 'viewer'), reality: reality && state !== 'resolved' ? { since: now - 4 * DAY, canAct: true, holdHours: 48 } : null }) satisfies QuestionView;

export function host(): Host {
  const theme = query.get('theme') === 'dark' ? 'dark' : 'light';
  document.documentElement.dataset.colorMode = theme;
  return { preview: true, surface: (query.get('surface') ?? 'home') as Surface, issueKey: q.subject.key, projectId: project.id, projectKey: project.key };
}

export async function ask(method: string, payload: Record<string, unknown>) {
  if (state === 'error') throw new RequestError('Jira is temporarily unavailable.', 'unavailable');
  if (state === 'forbidden') throw new RequestError('Your account cannot view this Jira work.', 'forbidden');
  if (state === 'loading') await new Promise(resolve => setTimeout(resolve, 6500));
  if (method === 'issue') return state === 'empty' ? [] : [data()];
  if (method === 'board') return { rows: state === 'empty' ? [] : [data()], honesty: { days: 14, mismatches: 6, share: 6 / 14, threshold: 0.4 }, cursor: null };
  if (method === 'forecast') {
    events.push({ type: 'FORECAST', forecasterId: 'viewer', kind: 'human', at: Date.now(), seq: events.length + 1, p: Number(payload.p), reason: String(payload.reason ?? '') });
  }
  if (method === 'reality') {
    reality = false;
    if (payload.action === 'date_moved') {
      events.push({ type: 'DATE_DRIFT', at: Date.now(), seq: events.length + 1, deadline: Date.parse(String(payload.date)) });
    }
  }
  if (method === 'admin') return { projects: [{ project, settings: preferences }], budget: { cap: 1, reserved: 0, month: new Date(now).toISOString().slice(0, 7) } };
  if (method === 'settings') Object.assign(preferences, payload);
  if (method === 'calibration') return {
    private: { label: 'Your forecasts', n: 0, confidence: null, kept: 0, brier: null, logLoss: null }, bins: [], leaderboard: [], agents: [{ label: 'Release helper', declaredBy: 'A Jira user', n: 1, confidence: 0.8, kept: 0, brier: 0.64, logLoss: 1.609 }], optedIn: false, label: '',
  };
  if (method === 'demo') { seedProgress += 11; return { project: { key: 'ODDSDEMO' }, done: Math.min(41, seedProgress), total: 41, complete: seedProgress >= 41 }; }
  return { saved: true };
}
