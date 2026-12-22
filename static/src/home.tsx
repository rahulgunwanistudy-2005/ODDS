import { useState } from 'react';
import type { FormEvent, KeyboardEvent } from 'react';
import { publicView, reliability } from '@odds/engine';
import type { LedgerEvent, Observation, Parameters } from '@odds/engine';
import type { CalibrationView, Track } from '../../src/contracts.ts';
import { ask } from './client.ts';
import type { Host } from './client.ts';
import { dates, Empty, Heading, percent, Pill, Problem, Skeleton, useLoad } from './ui.tsx';
import { Drivers, Tape } from './tape.tsx';

type Proof = {
  preregistration: string; primary: { n: number; mathBrier: number | null; poolBrier: number | null; difference: number | null; ci: [number, number] | null };
  parameters: Parameters; reliability: ReturnType<typeof reliability>; warning: { days: number[]; missed: number };
};
type Slice = { id: string; label: string; attribution: string; events: LedgerEvent[]; parameters?: Parameters };
const proofFiles = import.meta.glob('../../eval/results/proof.json', { eager: true, import: 'default' });
const proof = Object.values(proofFiles)[0] as Proof | undefined;
const slices = Object.values(import.meta.glob('../../eval/replay-slices/*.json', { eager: true, import: 'default' })) as Slice[];
const tabs = ['Proof', 'Replay', 'Calibration', 'Agents'] as const;
type Tab = typeof tabs[number];

export function Home({ host }: { host: Host }) {
  const actualTab = tabs.find(tab => tab.toLowerCase() === location.hash.slice(1)) ?? 'Proof';
  const [tab, setTab] = useState<Tab>(actualTab);
  function select(next: Tab) { setTab(next); history.replaceState(null, '', '#' + next.toLowerCase()); }
  function keys(event: KeyboardEvent, index: number) {
    const moves: Record<string, number> = { ArrowRight: (index + 1) % tabs.length, ArrowLeft: (index + tabs.length - 1) % tabs.length, Home: 0, End: tabs.length - 1 };
    const next = moves[event.key];
    if (next === undefined) return;
    event.preventDefault(); select(tabs[next]); document.getElementById('tab-' + tabs[next])?.focus();
  }
  return <><Heading title="Delivery forecasts" detail="See how Jira dates hold up against team judgment, throughput, and context." />
    <div className="tabs" role="tablist" aria-label="Odds home">{tabs.map((name, index) => <button type="button" key={name} id={'tab-' + name}
      role="tab" aria-controls={'section-' + name} aria-selected={tab === name} tabIndex={tab === name ? 0 : -1} onClick={() => select(name)}
      onKeyDown={event => keys(event, index)}>{name}</button>)}</div>
    <div role="tabpanel" aria-labelledby={'tab-' + tab} id={'section-' + tab} tabIndex={0} className="tab-content">
      {tab === 'Proof' ? <ProofTab /> : tab === 'Replay' ? <Replay /> : <Calibration host={host} agents={tab === 'Agents'} />}
    </div></>;
}
function ProofTab() {
  return <>
    <section className="proof-hero"><div className="proof-content">
      <Pill tone={proof ? 'success' : 'accent'}>{proof ? 'Published result' : 'Protocol drafted'}</Pill>
      <h2>Do pooled odds improve<br className="desktop-only" /> on throughput alone?</h2>
      <p>Odds measures each forecast against the Jira outcome. The primary backtest compares how close the pool and the throughput model were across a question’s lifetime.</p>
      {proof ? <div className="proof-result"><strong>{proof.primary.difference?.toFixed(4) ?? '—'}</strong><span>Pool minus throughput Brier score · {proof.primary.n.toLocaleString()} paired questions</span>
        {proof.primary.ci && <span>95% CI {proof.primary.ci.map(value => value.toFixed(4)).join(' to ')}</span>}</div>
        : <p className="proof-status">A result will appear after the protocol is committed and the evaluation is run.</p>}
    </div><div className="proof-method">
      <h3>How a question is scored</h3>
      <ol><li><span>1</span><div><strong>Pin the original date</strong><p>Later Jira date changes are recorded on the tape.</p></div></li>
        <li><span>2</span><div><strong>Record forecasts over time</strong><p>Each forecast contributes for as long as it stands.</p></div></li>
        <li><span>3</span><div><strong>Read the outcome from Jira</strong><p>Lower Brier scores indicate smaller prediction errors.</p></div></li></ol>
    </div></section>
    <div className="proof-notes"><section className="sheet"><h2>Evaluation design</h2><dl className="definition-list">
      <div><dt>Primary metric</dt><dd>Time-averaged Brier score</dd></div>
      <div><dt>Comparison</dt><dd>Odds pool and throughput alone</dd></div>
      <div><dt>Test cohorts</dt><dd>Later work, unseen Jira sites and 2026 Apache history</dd></div>
      <div><dt>Pre-registration commit</dt><dd>{proof ? <code>{proof.preregistration}</code> : 'Pending'}</dd></div></dl></section>
      <section className="sheet"><h2>Data attribution</h2><p>The Public Jira Dataset v7, Montgomery, Lüders and Maalej. CC BY 4.0.</p>
        <a href="https://doi.org/10.5281/zenodo.15719919" target="_blank" rel="noreferrer">Public Jira Dataset on Zenodo</a></section></div>
    {proof && <div className="proof-notes"><section className="sheet"><h2>Holdout calibration</h2><Reliability bins={proof.reliability} /></section>
      <section className="sheet"><h2>Warning lead time</h2><p>{proof.warning.missed} missed warnings.</p>
        <Histogram days={proof.warning.days} /><h3>Fitted parameters</h3><pre>{JSON.stringify(proof.parameters, null, 2)}</pre></section></div>}
  </>;
}
function Histogram({ days }: { days: number[] }) {
  const groups = [[0, 3], [3, 7], [7, 14], [14, 30], [30, Infinity]];
  return <div className="histogram">{groups.map(([first, last]) => {
    const count = days.filter(day => day >= first && day < last).length;
    return <div key={first}><span>{last === Infinity ? '30+ days' : first + '–' + last + ' days'}</span><meter min="0" max={Math.max(1, days.length)} value={count} aria-label={count + ' warnings'} /><span>{count}</span></div>;
  })}</div>;
}
function Replay() {
  const [selected, setSelected] = useState(0);
  const [step, setStep] = useState(0);
  const slice = slices[selected];
  if (!slice) return <Empty title="No public replays available">Anonymized episodes from public Jira history will appear after the pre-registered evaluation.</Empty>;
  const finished = publicView(slice.events, undefined, Infinity, slice.parameters);
  const question = finished.question;
  if (!question) return <Empty title="Replay unavailable">Select a different release to open its forecast history.</Empty>;
  const duration = Math.max(1, finished.resolution?.at ?? question.pinnedDeadline);
  const points = [...new Set([...slice.events.map(event => event.at), question.createdAt, duration])].sort((a, b) => a - b);
  const date = points[Math.min(step, points.length - 1)];
  const episode = publicView(slice.events, undefined, date, slice.parameters);
  return <section className="replay"><div className="section-head"><div><h2>Replay a release</h2><p>Anonymized public Jira history</p></div>
    <label className="field">Release<select value={selected} onChange={event => { setSelected(Number(event.currentTarget.value)); setStep(0); }}>
      {slices.map((item, index) => <option key={item.id} value={index}>{item.label}</option>)}</select></label></div>
    <div className="playback"><button className="button" disabled={step === 0} onClick={() => setStep(step - 1)}>Back</button>
      <label className="field">Replay date <strong>{dates(date, question.timezone, true)}</strong>
        <input type="range" min="0" max={points.length - 1} value={step} aria-valuetext={dates(date, question.timezone, true)}
          onChange={event => setStep(Number(event.currentTarget.value))} /></label>
      <button className="button" disabled={step === points.length - 1} onClick={() => setStep(step + 1)}>Next</button></div>
    <Tape question={question} points={episode.points} drifts={episode.drifts} resolution={episode.resolution} cursor={date} full />
    <Drivers drivers={episode.points.flatMap(point => point.drivers).slice(-4)} /><p className="muted">{slice.attribution}</p></section>;
}
function Calibration({ host, agents }: { host: Host; agents: boolean }) {
  const state = useLoad(() => ask<CalibrationView>('calibration', {}, host.preview), 'calibration');
  if (state.error) return <Problem error={state.error} retry={state.reload} />;
  if (!state.data) return <Skeleton />;
  const data = state.data;
  if (agents) return <section className="sheet"><h2>Agent track records</h2><p>Bookmaker can record an ETA and a confidence for an issue. The label records the invoking user's declaration.</p>
    {data.agents.length ? <Scores rows={data.agents} /> : <Empty title="No visible agent scores yet">Ask Bookmaker to declare an ETA. Jira checks the issue at the pinned time.</Empty>}</section>;
  return <div className="proof-notes"><section className="sheet"><div className="section-head"><h2>Your calibration</h2><Pill>Private</Pill></div>
    {data.private.n ? <><Scores rows={[data.private]} /><Reliability bins={reliability(data.bins as Observation[])} /></>
      : <p>Forecast an issue to see your score after Jira resolves the question.</p>}</section>
    <section className="sheet"><h2>Leaderboard</h2><p>Only opted-in human scores and visible bot results are included. Individual forecasts stay private.</p>
      <OptIn host={host} data={data} saved={state.reload} />
      {data.leaderboard.length ? <Scores rows={data.leaderboard} /> : <p className="muted">Scores appear after three visible resolved questions per forecaster.</p>}</section></div>;
}
function OptIn({ host, data, saved }: { host: Host; data: CalibrationView; saved: () => void }) {
  const [optedIn, setOptedIn] = useState(data.optedIn);
  const [label, setLabel] = useState(data.label);
  const [message, setMessage] = useState('');
  async function save(event: FormEvent) {
    event.preventDefault();
    try { await ask('leaderboard', { label: label || 'Jira forecaster', optedIn }, host.preview); setMessage('Leaderboard preference saved.'); saved(); }
    catch (error) { setMessage((error as Error).message); }
  }
  return <form onSubmit={save} className="optin"><label className="check"><input type="checkbox" checked={optedIn} onChange={event => setOptedIn(event.currentTarget.checked)} /> Show my score on the leaderboard</label>
    {optedIn && <label className="field">Leaderboard name<input value={label} required maxLength={50} onChange={event => setLabel(event.currentTarget.value)} /></label>}
    <button className="button">Save preference</button>{message && <p role="status">{message}</p>}</form>;
}
function Scores({ rows }: { rows: Track[] }) {
  return <div className="table-scroll"><table><caption className="sr">Forecast scores</caption><thead><tr><th>Forecaster</th><th>Resolved</th><th>Brier score</th><th>Log loss</th></tr></thead>
    <tbody>{rows.map((row, index) => <tr key={index}><td><strong>{row.label}</strong>{row.declaredBy && <span className="row-meta">{row.declaredBy === 'A Jira user' ? 'Declared by a Jira user' : row.declaredBy}</span>}</td>
      <td>{row.n}</td><td>{row.brier?.toFixed(3) ?? '—'}</td><td>{row.logLoss?.toFixed(3) ?? '—'}</td></tr>)}</tbody></table></div>;
}
function Reliability({ bins }: { bins: ReturnType<typeof reliability> }) {
  const available = bins.filter(bin => bin.observed !== null && bin.forecast !== null);
  return <section className="reliability"><h3>Forecast and observed frequency</h3>
    <svg viewBox="0 0 300 235" role="img" aria-label="Reliability diagram, forecast probability x axis and observed frequency y axis">
      <path d="M42 14v190h230M42 204 272 14" className="grid midpoint" fill="none" />
      {[0, .5, 1].map(n => <g key={n}><text x={42 + n * 230} y={225} textAnchor="middle">{percent(n)}</text>
        <text x={35} y={208 - n * 190} textAnchor="end">{percent(n)}</text></g>)}
      {available.map(bin => <g key={bin.lower}>{bin.interval && <line className="trace ai" x1={42 + bin.forecast! * 230} x2={42 + bin.forecast! * 230}
        y1={204 - bin.interval[0] * 190} y2={204 - bin.interval[1] * 190} />}
        <circle className="last-point" cx={42 + bin.forecast! * 230} cy={204 - bin.observed! * 190} r={4} /></g>)}
    </svg>
    <details><summary>View reliability data</summary><table><caption className="sr">Calibration bins</caption><thead><tr><th>Forecast</th><th>Observed</th><th>Count</th><th>95% interval</th></tr></thead>
      <tbody>{available.map(bin => <tr key={bin.lower}><td>{percent(bin.forecast)}</td><td>{percent(bin.observed)}</td><td>{bin.n}</td>
        <td>{bin.interval?.map(percent).join('–')}</td></tr>)}</tbody></table></details></section>;
}
