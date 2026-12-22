import { useState } from 'react';
import type { FormEvent } from 'react';
import { ask } from './client.ts';
import type { Host } from './client.ts';
import type { Settings } from '../../src/contracts.ts';
import { Heading, Lock, Pill, Problem, Skeleton, useLoad } from './ui.tsx';

type Inspection = { projects: { project: { id: string; key: string; name: string }; settings: Settings }[];
  budget: { cap: number; reserved: number; month: string } };
type Demo = { done: number; total: number; complete: boolean; project: { key: string } };
export function Admin({ host }: { host: Host }) {
  const state = useLoad(() => ask<Inspection>('admin', {}, host.preview), 'admin');
  const [selected, setSelected] = useState('');
  const [demo, setDemo] = useState<Demo>();
  const [seeding, setSeeding] = useState(false);
  const [error, setError] = useState('');
  async function seed() {
    setError(''); setSeeding(true);
    try {
      for (let i = 0; i < 12; i++) {
        const next = await ask<Demo>('demo', {}, host.preview);
        setDemo(next);
        if (next.complete) { state.reload(); return; }
      }
      setError('The project is still being created. Select Resume demo setup to continue.');
    } catch (reason) { setError((reason as Error).message); }
    finally { setSeeding(false); }
  }
  const projects = state.data?.projects ?? [];
  const entry = projects.find(row => row.project.id === selected) ?? projects[0];
  return <><Heading title="Odds settings" detail="Choose the Jira projects Odds tracks and control context forecasting." />
    {state.error ? <Problem error={state.error} retry={state.reload} /> : !state.data ? <Skeleton /> : <div className="admin-grid">
      <section className="sheet"><h2>Projects</h2><p>Odds creates questions for dated work in enabled projects.</p>
        {entry ? <><label className="field">Jira project<select value={entry.project.id} onChange={event => setSelected(event.currentTarget.value)}>
          {projects.map(({project}) => <option key={project.id} value={project.id}>{project.name} ({project.key})</option>)}</select></label>
          <ProjectSettings key={entry.project.id} initial={entry.settings} host={host} /></> : <p className="muted">No software projects are available to your Jira account.</p>}</section>
      <div className="admin-side">
        <Budget key={state.data.budget.cap} budget={state.data.budget} host={host} saved={state.reload} />
        <section className="sheet"><h2>Demo project</h2><p>Create epics, versions and issues in a separate Jira software project.</p>
          <button type="button" className="button" disabled={seeding || demo?.complete} onClick={seed}>
            {seeding ? 'Creating Jira work…' : demo?.complete ? 'Demo project created' : demo ? 'Resume demo setup' : 'Load demo project'}</button>
          {demo && <div className="demo-progress" role="status"><progress aria-label="Demo creation progress" value={demo.done} max={demo.total} />
            <span>{demo.complete ? 'Open ' + demo.project.key + ' in Jira and select Odds board.' : demo.done + ' of ' + demo.total + ' work items created'}</span></div>}
          {error && <p role="alert" className="error-text">{error}</p>}</section>
        <section className="sheet"><h2><Lock /> Privacy</h2><ul className="plain-list"><li>Forecasts and reasons are visible to their author only.</li>
          <li>Team odds require at least three people, including for Jira administrators.</li><li>Participation in the public leaderboard is optional.</li></ul></section>
      </div>
    </div>}</>;
}

function ProjectSettings({ initial, host }: { initial: Settings; host: Host }) {
  const [form, setForm] = useState(initial);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const change = <K extends keyof Settings>(name: K, value: Settings[K]) => setForm(current => ({ ...current, [name]: value }));
  async function save(event: FormEvent) {
    event.preventDefault(); setBusy(true); setMessage(''); setFailed(false);
    try { await ask('settings', form, host.preview); setMessage('Project settings saved.'); }
    catch (error) { setFailed(true); setMessage((error as Error).message); }
    finally { setBusy(false); }
  }
  return <form className="settings-form" onSubmit={save}><label className="check"><input type="checkbox" checked={form.enabled}
    onChange={event => change('enabled', event.currentTarget.checked)} />Forecast dated work in this project</label>
    <div className="two-fields"><label className="field">Project time zone<input required value={form.timezone} onChange={event => change('timezone', event.currentTarget.value)} /></label>
      <label className="field">Key-issue label<input required pattern="[a-zA-Z0-9_-]+" value={form.keyLabel} onChange={event => change('keyLabel', event.currentTarget.value)} /></label>
      <label className="field">On-track field<input required value={form.statusField} onChange={event => change('statusField', event.currentTarget.value)} /></label>
      <label className="field">On-track value<input required value={form.onTrackValue} onChange={event => change('onTrackValue', event.currentTarget.value)} /></label></div>
    <p className="muted detail">Use <code>status</code> for the Jira status category key or enter a select field ID such as <code>customfield_10050</code>.</p>
    <label className="field">Reality check threshold (%)<input type="number" min="10" max="90" required value={Math.round(form.threshold * 100)}
      onChange={event => change('threshold', Number(event.currentTarget.value) / 100)} /></label>
    <label className="field">Raise a Reality check after (hours)<input type="number" min="0" max="168" required value={form.holdHours ?? 48}
      onChange={event => change('holdHours', Number(event.currentTarget.value))} /></label>
    <p className="muted detail">Use 0 to raise it as soon as the odds and the status disagree. The demo project uses 0.</p>
    <label className="check"><input type="checkbox" checked={form.ai} onChange={event => change('ai', event.currentTarget.checked)} />Enable context forecasting</label>
    <label className="check"><input type="checkbox" checked={form.nudge} onChange={event => change('nudge', event.currentTarget.checked)} />Email an assignee when team forecasts are stale</label>
    <p className="muted detail">At most one reminder per project every seven days.</p>
    <button className="button primary" disabled={busy}>{busy ? 'Saving…' : 'Save project settings'}</button>
    {message && <p className={failed ? 'error-text' : 'feedback'} role={failed ? 'alert' : 'status'}>{message}</p>}
  </form>;
}
function Budget({ budget, host, saved }: { budget: Inspection['budget']; host: Host; saved: () => void }) {
  const [message, setMessage] = useState('');
  const [cap, setCap] = useState(budget.cap);
  async function save(event: FormEvent) {
    event.preventDefault();
    try { await ask('budget', { credits: cap }, host.preview); setMessage('Monthly cap saved.'); saved(); }
    catch (error) { setMessage((error as Error).message); }
  }
  return <section className="sheet"><div className="section-head"><h2>Forge AI credits</h2><Pill>{budget.month} UTC</Pill></div>
    <p><strong>{budget.reserved.toLocaleString(undefined, { maximumFractionDigits: 3 })}</strong> credits reserved against the monthly cap.</p>
    <form onSubmit={save} className="budget-form"><label className="field">Monthly cap<input type="number" min="0" max="100" step="0.01" value={cap}
      onChange={event => setCap(Number(event.currentTarget.value))} /></label><button className="button">Save cap</button></form>
    {message && <p role="status">{message}</p>}</section>;
}
