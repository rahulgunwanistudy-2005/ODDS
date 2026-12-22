import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { DAY, describeOutside } from '@odds/engine';
import type { Question } from '@odds/engine';
import type { QuestionView } from '../../src/contracts.ts';
import { refreshIssue, ask, watch } from './client.ts';
import type { Host } from './client.ts';
import { dates, delta, Empty, kind, Lock, outcomes, percent, Pill, Problem, Skeleton, Spark, useLoad } from './ui.tsx';
import { Drivers, Tape } from './tape.tsx';

export function Issue({ host }: { host: Host }) {
  const { issueKey, preview } = host;
  const state = useLoad(() => ask<QuestionView[]>('issue', { issueKey }, preview), issueKey ?? '');
  const [selection, setSelection] = useState('');
  const [discovery, setDiscovery] = useState('');
  async function discover() {
    setDiscovery('Checking Jira…');
    try {
      await ask('discoverIssue', { issueKey }, preview);
      setDiscovery('Discovery queued. Refresh in a moment.');
      state.reload();
    } catch (error) { setDiscovery((error as Error).message); }
  }
  const selected = state.data?.find(item => item.question?.id === selection) ?? state.data?.[0];
  const id = selected?.question?.id;
  const reload = state.reload;
  useEffect(() => {
    if (!id) return;
    let active = true;
    let subscription: Awaited<ReturnType<typeof watch>>;
    let renew: ReturnType<typeof setInterval>;
    const connect = async () => {
      await subscription?.unsubscribe();
      subscription = await watch(id, preview, reload);
      if (!active) await subscription?.unsubscribe();
    };
    void connect().catch(() => undefined);
    renew = setInterval(() => void connect().catch(() => undefined), 4 * 60_000);
    const poll = setInterval(reload, 45_000);
    return () => { active = false; clearInterval(renew); clearInterval(poll); void subscription?.unsubscribe(); };
    // The question ID is the identity of this subscription.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, preview]);
  if (!issueKey) return <Empty title="Open a Jira issue">The issue panel needs an issue context.</Empty>;
  if (state.error) return <Problem error={state.error} retry={reload} />;
  if (!state.data && state.loading) return <Skeleton />;
  if (!selected?.question) return <Empty title="No dated work here yet"
    action={<><button className="button" onClick={discover}>Check Jira again</button>{discovery && <p role="status">{discovery}</p>}</>}>Add a due date to an epic in an Odds-enabled project. Odds also tracks key issues assigned to a dated release.</Empty>;
  const question = selected.question;
  const current = selected.current;
  const reference = selected.points.findLast(point => point.reference)?.reference;
  const drifted = selected.drifts.at(-1)?.deadline;
  const week = selected.points.findLast(point => point.at <= (current?.at ?? Date.now()) - 7 * DAY)?.p;
  if (host.surface === 'context') return <div className="glance"><span className="brand-mark"><Spark /></span><div><strong>{percent(current?.p)} on-time odds</strong>
    <p>{selected.resolution ? outcomes[selected.resolution.outcome] : 'Pinned ' + dates(question.pinnedDeadline, question.timezone)}
      {current?.p != null && week != null && ' · ' + delta(current.p - week) + ' over 7 days'}</p></div></div>;
  return <div className="issue-view">
    {state.data && state.data.length > 1 && <label className="field selector">Forecast question
      <select value={id} onChange={event => setSelection(event.currentTarget.value)}>{state.data.flatMap(item => item.question ? [<option key={item.question.id} value={item.question.id}>
        {kind[item.question.kind]} · {dates(item.question.pinnedDeadline, item.question.timezone)}</option>] : [])}</select></label>}
    <header className="issue-head"><div><p className="meta">{question.subject.key} <span>·</span> {kind[question.kind]}</p>
      <h1>{question.subject.title}</h1><p className="muted">Will this ship by {dates(question.pinnedDeadline, question.timezone)}?</p></div>
      <div className="issue-value"><span className="probability">{percent(current?.p)}</span><span>On-time odds</span></div></header>
    {selected.reality && <Reality view={selected} question={question} host={host} refresh={reload} />}
    <div className="issue-grid"><Tape question={question} points={selected.points} drifts={selected.drifts} resolution={selected.resolution} />
      <aside className="forecast-rail">{selected.resolution || question.pinnedDeadline <= Date.now()
        ? <div><h2>{selected.resolution ? outcomes[selected.resolution.outcome] : 'Awaiting Jira outcome'}</h2><p className="muted">{selected.resolution?.evidence ?? 'The pinned deadline has passed. Odds will check Jira for the outcome.'}</p></div>
        : <Forecast key={question.id} view={selected} question={question} host={host} onSaved={reload} />}
        <dl className="sources-list"><div><dt>Team</dt><dd>{current?.humans == null ? 'Needs 3 people' : percent(current.humans)}</dd></div>
          <div><dt>Throughput</dt><dd>{current?.math == null ? 'Unavailable' : percent(current.math)}</dd></div>
          <div><dt>Context AI</dt><dd>{current?.ai == null ? 'Unavailable' : percent(current.ai)}</dd></div>
          <div><dt>Outside view</dt><dd>{current?.outside == null ? 'Unavailable' : percent(current.outside)}</dd></div></dl>
        {reference && <p className="muted detail">Outside view: {describeOutside(reference.key)}. {reference.n > 0 ? 'Based on ' + reference.n.toLocaleString('en') + ' dated issues in public Jira history.'
          : 'No public issue matches this exactly, so the odds use the broader group.'}</p>}
        {selected.unavailable.math && <p className="muted detail">{selected.unavailable.math}</p>}
        {selected.unavailable.ai && <p className="muted detail">{selected.unavailable.ai}</p>}
      </aside></div>
    {selected.drifts.length > 0 && <div className="notice"><strong>Jira date changed</strong><p>{drifted == null ? 'Jira no longer has a date.' : 'Jira now says ' + dates(drifted, question.timezone, true) + '.'} Scoring still uses the pinned date, {dates(question.pinnedDeadline, question.timezone, true)}.</p></div>}
    {selected.points.some(point => point.drivers.length) && <section className="driver-section"><h2>Recent context</h2>
      <Drivers drivers={selected.points.flatMap(point => point.drivers).slice(-4)} /></section>}
  </div>;
}

export function Forecast({ view, question, host, onSaved }: { view: QuestionView; question: Question; host: Host; onSaved: () => void }) {
  const [p, setP] = useState(view.own ? Math.round(view.own.p * 100) : 50);
  const [reason, setReason] = useState(view.own?.reason ?? '');
  const [message, setMessage] = useState('');
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  async function save(event: FormEvent) {
    event.preventDefault();
    setMessage(''); setBusy(true); setFailed(false);
    try {
      await ask('forecast', { questionId: question.id, p: p / 100, reason }, host.preview);
      setMessage('Forecast saved.'); onSaved();
    } catch (error) { setFailed(true); setMessage((error as Error).message); }
    finally { setBusy(false); }
  }
  return <form onSubmit={save} className="forecast-form"><h2>Your forecast</h2>
    <p className="privacy"><Lock />Only you can see this forecast and reason.</p>
    <div className="slider-line"><label htmlFor="forecast-p">Chance of shipping on time</label><output htmlFor="forecast-p">{p}%</output></div>
    <input id="forecast-p" type="range" min="0" max="100" step="1" value={p} onChange={event => setP(Number(event.currentTarget.value))} />
    <div className="range-labels"><span>0%</span><span>100%</span></div>
    <label className="field"><span><strong>Reason</strong> <span className="muted">(optional)</span></span><input value={reason} maxLength={240}
      onChange={event => setReason(event.currentTarget.value)} placeholder="What informs your forecast?" /></label>
    <button className="button primary" disabled={busy}>{busy ? 'Saving…' : 'Save forecast'}</button>
    {message && <p className={failed ? 'feedback error-text' : 'feedback'} role={failed ? 'alert' : 'status'}>{message}</p>}
  </form>;
}
function Reality({ view, question, host, refresh }: { view: QuestionView; question: Question; host: Host; refresh: () => void }) {
  const [action, setAction] = useState<'held' | 'date_moved' | 'risk_flagged'>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  async function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setMessage('');
    const values = new FormData(event.currentTarget);
    try {
      await ask('reality', { questionId: question.id, action, note: values.get('note'), ...(action === 'date_moved' ? { date: values.get('date') } : {}) }, host.preview);
      setAction(undefined); refresh();
      if (action !== 'held' && question.subject.type === 'issue') void refreshIssue(host.preview);
    } catch (error) { setMessage((error as Error).message); }
    finally { setBusy(false); }
  }
  return <section className="reality"><div className="reality-head"><h2>Reality check</h2><Pill tone="warn">Status mismatch</Pill></div>
    <p>Jira counts this work as on track. {view.reality?.holdHours ? 'Odds have stayed low for at least ' + view.reality.holdHours + ' hours.' : 'Odds are below the project threshold.'}</p>
    {view.reality?.canAct && <div className="actions">{question.kind !== 'ISSUE_MAKES_VERSION' && <button className="button" onClick={() => setAction('date_moved')}>Move Jira date</button>}
      {question.subject.type === 'issue' && <button className="button" onClick={() => setAction('risk_flagged')}>Flag risk</button>}
      <button className="button quiet" onClick={() => setAction('held')}>Hold date</button></div>}
    {action && <form onSubmit={apply} className="action-form">
      {action === 'date_moved' && <label className="field">New Jira date<input type="date" name="date" required /></label>}
      <label className="field">Reason<textarea name="note" minLength={3} maxLength={500} rows={2} required /></label>
      <button className="button primary" disabled={busy}>{busy ? 'Applying…' : 'Apply change'}</button>
      {message && <p role="alert" className="error-text">{message}</p>}
    </form>}
  </section>;
}
