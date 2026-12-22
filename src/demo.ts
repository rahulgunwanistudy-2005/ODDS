import { DAY } from '@odds/engine';
import { store } from './db/forge.ts';
import { defaults } from './contracts.ts';
import { JiraError, AppError } from './errors.ts';
import { queueProject } from './jobs.ts';
import { document, Jira } from './platform/jira.ts';
import type { Project } from './platform/jira.ts';

const KEY = 'ODDSDEMO';
const EPICS = [
  ['Stabilize the notification delivery pipeline', 'Review delay, deduplication and retry behavior.'],
  ['Ship organization-level access controls', 'Review policy changes and audit coverage.'],
  ['Reduce the time to restore service', 'Measure recovery against the current incident workflow.'],
];
const SLICES = ['Instrument', 'Test', 'Document', 'Roll out', 'Review', 'Validate', 'Prototype', 'Automate', 'Harden', 'Measure', 'Simplify', 'Verify'];
const dateAfter = (days: number) => new Date(Date.now() + days * DAY).toISOString().slice(0, 10);

export async function seedDemo(jira: Jira, accountId: string) {
  if (!await jira.permission('ADMINISTER')) throw new AppError('forbidden', 'You need Administer Jira to create the demo project.');
  type State = { project: Project; versions: string[]; epics: string[]; done: number };
  let state = await store.get<State>('demo-project');
  if (!state) {
    if (!await store.claim('demo-creating', { at: Date.now() })) {
      throw new AppError('conflict', 'Demo project creation is in progress. Refresh shortly.');
    }
    try {
      try {
        await jira.project(KEY);
        throw new AppError('conflict', 'The ODDSDEMO project key is already in use.');
      } catch (error) {
        if (!(error instanceof JiraError && error.status === 404)) throw error;
      }
      const project = await jira.createProject({
        key: KEY, name: 'Odds Demo', projectTypeKey: 'software', leadAccountId: accountId,
        projectTemplateKey: 'com.pyxis.greenhopper.jira:gh-simplified-scrum-classic', assigneeType: 'PROJECT_LEAD',
      });
      state = { project, versions: [], epics: [], done: 0 };
      await store.put('demo-project', state);
      await store.saveSettings({ ...defaults(String(project.id)), enabled: true, threshold: 0.5, holdHours: 0 });
    } finally { await store.release('demo-creating'); }
  }
  if (state.done >= 36) {
    await queueProject(String(state.project.id));
    return { project: state.project, done: 41, total: 41, complete: true };
  }
  if (!await store.claim('demo-writing', { at: Date.now() })) throw new AppError('conflict', 'A demo batch is already in progress.');
  try {
    const id = String(state.project.id);
    const types = await jira.issueTypes(id);
    const epic = types.find(type => type.hierarchyLevel === 1 || type.name.toLowerCase() === 'epic');
    const task = types.find(type => type.name.toLowerCase() === 'task') ?? types.find(type => type.hierarchyLevel === 0);
    if (!epic || !task) throw new AppError('unavailable', 'The project needs an Epic and a standard issue type.');
    while (state.versions.length < 2) {
      const index = state.versions.length;
      const name = ['Pilot', 'General availability'][index];
      const existing = (await jira.versions(id)).find(version => version.name === name);
      const version = existing ?? await jira.createVersion({ projectId: Number(id), name, releaseDate: dateAfter(14 + index * 14) });
      state.versions.push(String(version.id));
      await store.put('demo-project', state);
    }
    while (state.epics.length < EPICS.length) {
      const index = state.epics.length;
      const [summary, description] = EPICS[index];
      const existing = (await jira.search('project = ' + id + ' AND labels = "odds-demo-epic-' + index + '"', undefined, 1, ['summary'])).issues[0];
      const issue = existing ?? await jira.createIssue({ project: { id }, issuetype: { id: epic.id }, summary, description: document(description),
        duedate: dateAfter(7 + index * 7), assignee: { accountId }, labels: ['odds-demo-epic-' + index] });
      state.epics.push(issue.id);
      await store.put('demo-project', state);
    }
    const stop = Math.min(36, state.done + 6);
    while (state.done < stop) {
      const index = state.done;
      const group = Math.floor(index / SLICES.length);
      const labels = ['odds-demo-task-' + index, ...(index % 4 === 0 ? ['odds-key'] : [])];
      const existing = (await jira.search('project = ' + id + ' AND labels = "' + labels[0] + '"', undefined, 1, ['summary'])).issues[0];
      if (!existing) await jira.createIssue({
        project: { id }, issuetype: { id: task.id }, summary: SLICES[index % SLICES.length] + ' ' + ['notification delivery', 'access controls', 'service recovery'][group],
        parent: { id: state.epics[group] }, fixVersions: [{ id: state.versions[group % 2] }], labels,
      });
      state.done++;
      await store.put('demo-project', state);
    }
    if (state.done === 36) await queueProject(id);
    return { project: state.project, done: state.done + 5, total: 41, complete: state.done === 36 };
  } finally { await store.release('demo-writing'); }
}
