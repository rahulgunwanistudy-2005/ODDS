import { useEffect, useState } from 'react';
import type { FormEvent, KeyboardEvent } from 'react';
import { describeOutside, publicView, reliability } from '@odds/engine';
import type { LedgerEvent, Observation, Stage } from '@odds/engine';
import type { CalibrationView, Track } from '../../src/contracts.ts';
import { ask } from './client.ts';
import type { Host } from './client.ts';
import { dates, Empty, Heading, outcomes, percent, Pill, Problem, Skeleton, useLoad } from './ui.tsx';
import { Tape } from './tape.tsx';

type Interval = { difference: number; ci: [number, number] | null };
type Comparison = { n: number; projects: number; brier: Record<'outside' | 'baseRate' | 'plan', number>; versusBaseRate: Interval; versusPlan: Interval };
type Evaluation = { onTime: { n: number; yes: number; share: number }; primary: Comparison; wholeLife: Comparison;
  reliability: ReturnType<typeof reliability>; neverMoved: { n: number; share: number } };
type Proof = { success: boolean; protocol: string; preregistration: string; training: { n: number; onTime: number }; test: Evaluation; unseenSite: Evaluation };
type Slice = { id: string; order: number; label: string; attribution: string; warningDays: number | null; stages: { at: number; stage: Stage }[]; events: LedgerEvent[] };
const proof = Object.values(import.meta.glob('../../eval/results/proof.json', { eager: true, import: 'default' }))[0] as Proof | undefined;
const slices = (Object.values(import.meta.glob('../../eval/replay-slices/*.json', { eager: true, import: 'default' })) as Slice[]).sort((a, b) => a.order - b.order);
const signed = (value: number) => (value > 0 ? '+' : value < 0 ? '−' : '') + Math.abs(value).toFixed(4);
const interval = (value: Interval) => value.ci ? signed(value.ci[0]) + ' to ' + signed(value.ci[1]) : 'Too few projects';
const stageNames: Record<Stage, string> = { todo: 'To do', active: 'In progress', done: 'Done' };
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
  if (!proof) return <Empty title="No published result">Run the pre-registered evaluation to fill this page.</Empty>;
  const { test, unseenSite } = proof;
  const rows: [string, 'plan' | 'baseRate' | 'outside'][] = [['Plan at face value', 'plan'], ['Constant base rate', 'baseRate'], ['Outside view', 'outside']];
  return <>
    <section className="proof-hero"><div className="proof-content">
      <Pill tone="accent">Real public Jira history</Pill>
      <h2>{percent(test.onTime.share)} of dated work was done by its first due date.</h2>
      <p>We followed {test.onTime.n.toLocaleString('en')} Apache Jira issues across {test.primary.projects} projects, from the day each got a due date in 2019 or later.</p>
      <p className="proof-status">In <strong>{percent(test.neverMoved.share)}</strong> of the misses, the Jira date had not moved before it passed. The date itself gave no warning.</p>
    </div><div className="proof-method">
      <h3>How a question is scored</h3>
      <ol><li><span>1</span><div><strong>Pin the first date</strong><p>Later Jira date changes are recorded and never reset the question.</p></div></li>
        <li><span>2</span><div><strong>Record forecasts over time</strong><p>Each forecast counts for as long as it stands.</p></div></li>
        <li><span>3</span><div><strong>Read the outcome from Jira</strong><p>A lower Brier score means smaller errors. Zero is perfect.</p></div></li></ol>
    </div></section>
    <section className="sheet proof-finding"><div className="section-head"><h2>What the pre-registered test found</h2>
      <Pill tone={proof.success ? 'success' : 'warn'}>{proof.success ? 'Supported' : 'Not supported'}</Pill></div>
      <p>{proof.success ? 'The outside view beat a constant base rate while work was still open.'
        : 'While work was still open, the outside view did not reliably beat a constant base rate. Status and time left are not enough on their own, so Odds also asks the team and reads local throughput.'}</p>
      <div className="table-scroll"><table><caption className="sr">Time-averaged Brier score by forecaster</caption>
        <thead><tr><th scope="col">Forecaster</th><th scope="col">While open</th><th scope="col">Whole life</th></tr></thead>
        <tbody>{rows.map(([label, key]) => <tr key={key}><td><strong>{label}</strong></td><td>{test.primary.brier[key].toFixed(3)}</td><td>{test.wholeLife.brier[key].toFixed(3)}</td></tr>)}</tbody></table></div>
      <dl className="definition-list">
        <div><dt>Primary: outside view minus base rate, while open</dt><dd>{signed(test.primary.versusBaseRate.difference)} (95% CI {interval(test.primary.versusBaseRate)})</dd></div>
        <div><dt>Whole life, including after work is marked Done</dt><dd>{signed(test.wholeLife.versusBaseRate.difference)} (95% CI {interval(test.wholeLife.versusBaseRate)})</dd></div>
        <div><dt>Against the plan at face value, while open</dt><dd>{signed(test.primary.versusPlan.difference)} (95% CI {interval(test.primary.versusPlan)})</dd></div>
        <div><dt>Unseen site, MongoDB, while open</dt><dd>{signed(unseenSite.primary.versusBaseRate.difference)} on {unseenSite.primary.n} issues, too few projects for an interval</dd></div>
        <div><dt>Pre-registration commit</dt><dd><code>{proof.preregistration}</code></dd></div></dl></section>
    <div className="proof-notes"><section className="sheet"><h2>Holdout calibration</h2><p>Forecast at the midpoint of the open window.</p><Reliability bins={test.reliability} /></section>
      <section className="sheet"><h2>Limits</h2><ul className="plain-list">
        <li>Apache projects are open source. Company teams may hit their dates more or less often.</li>
        <li>Issues whose due date was later removed are missing from the data, so the share of unmoved dates may be overstated.</li>
        <li>This test covers the outside view only. Team, throughput and context forecasts are scored live in your Jira.</li>
        <li>Trained on {proof.training.n.toLocaleString('en')} issues due before 2019. {percent(proof.training.onTime)} of those were on time.</li></ul>
        <p>Source: public Apache and MongoDB Jira APIs. Names, comments and issue text were not collected.</p></section></div>
  </>;
}
function Replay() {
  const [selected, setSelected] = useState(0);
  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState(false);
  const slice = slices[selected];
  const opened = slice?.events.find(event => event.type === 'QUESTION_OPENED');
  const question = opened?.type === 'QUESTION_OPENED' ? opened.question : null;
  const points = slice ? [...new Set(slice.events.map(event => event.at))].sort((a, b) => a - b) : [];
  const last = points.length - 1;
  useEffect(() => {
    if (!playing) return;
    if (step >= last) { setPlaying(false); return; }
    const timer = setTimeout(() => setStep(step + 1), 900);
    return () => clearTimeout(timer);
  }, [playing, step, last]);
  if (!slice || !question) return <Empty title="No public replays available">Anonymized episodes appear after the pre-registered evaluation.</Empty>;
  const date = points[Math.min(step, last)];
  const episode = publicView(slice.events, undefined, date);
  const stage = slice.stages.findLast(item => item.at <= date)?.stage ?? 'todo';
  const reference = episode.current?.reference;
  const go = (next: number) => { setPlaying(false); setStep(next); };
  return <section className="replay"><div className="section-head"><div><h2>Replay a real deadline</h2><p>Public Apache Jira history, project and issue masked</p></div>
    <label className="field">Episode<select value={selected} onChange={event => { setSelected(Number(event.currentTarget.value)); go(0); }}>
      {slices.map((item, index) => <option key={item.id} value={index}>{item.label}</option>)}</select></label></div>
    <div className="replay-facts"><div><span>Jira status</span><strong>{stageNames[stage]}</strong></div>
      <div><span>On-time odds</span><strong>{percent(episode.current?.p)}</strong></div>
      <div><span>Outcome</span><strong>{episode.resolution ? outcomes[episode.resolution.outcome] : 'Not yet known'}</strong></div></div>
    <div className="playback"><button className="button" onClick={() => { if (!playing && step >= last) setStep(0); setPlaying(!playing); }}>{playing ? 'Pause' : 'Play'}</button>
      <button className="button" disabled={step === 0} onClick={() => go(step - 1)}>Back</button>
      <label className="field">Replay date <strong>{dates(date, question.timezone, true)}</strong>
        <input type="range" min="0" max={last} value={step} aria-valuetext={dates(date, question.timezone, true)}
          onChange={event => go(Number(event.currentTarget.value))} /></label>
      <button className="button" disabled={step >= last} onClick={() => go(step + 1)}>Next</button></div>
    {reference && <p className="muted">{describeOutside(reference.key)}. Reference class: {reference.n.toLocaleString('en')} earlier issues.</p>}
    <Tape question={question} points={episode.points} drifts={episode.drifts} resolution={episode.resolution} cursor={date} full />
    <p className="muted">{slice.attribution} Forecast by the outside view, using only what Jira showed on each date. Episodes are illustrative.</p></section>;
}
function Calibration({ host, agents }: { host: Host; agents: boolean }) {
  const state = useLoad(() => ask<CalibrationView>('calibration', {}, host.preview), 'calibration');
  if (state.error) return <Problem error={state.error} retry={state.reload} />;
  if (!state.data) return <Skeleton />;
  const data = state.data;
  if (agents) return <section className="sheet"><h2>Agent track records</h2><p>Bookmaker can record an ETA and a confidence for an issue. The label records the invoking user's declaration.</p>
    {data.agents.length ? <Promises rows={data.agents} /> : <Empty title="No visible agent scores yet">Ask Bookmaker to declare an ETA. Jira checks the issue at the pinned time.</Empty>}</section>;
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
function Promises({ rows }: { rows: Track[] }) {
  return <div className="table-scroll"><table><caption className="sr">Agent promises</caption><thead><tr><th scope="col">Agent</th><th scope="col">Confidence declared</th><th scope="col">Promises kept</th><th scope="col">Brier score</th></tr></thead>
    <tbody>{rows.map((row, index) => <tr key={index}><td><strong>{row.label}</strong><span className="row-meta">{row.declaredBy === 'A Jira user' ? 'Declared by a Jira user' : row.declaredBy}</span></td>
      <td>{percent(row.confidence)}</td><td>{row.n ? row.kept + ' of ' + row.n : 'Not due yet'}</td><td>{row.brier?.toFixed(3) ?? '—'}</td></tr>)}</tbody></table>
    <p className="muted">A lower Brier score means smaller errors. Zero is perfect.</p></div>;
}
function Scores({ rows }: { rows: Track[] }) {
  return <div className="table-scroll"><table><caption className="sr">Forecast scores</caption><thead><tr><th scope="col">Forecaster</th><th scope="col">Resolved</th><th scope="col">Brier score</th><th scope="col">Log loss</th></tr></thead>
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
    <details><summary>View reliability data</summary><table><caption className="sr">Calibration bins</caption><thead><tr><th scope="col">Forecast</th><th scope="col">Observed</th><th scope="col">Count</th><th scope="col">95% interval</th></tr></thead>
      <tbody>{available.map(bin => <tr key={bin.lower}><td>{percent(bin.forecast)}</td><td>{percent(bin.observed)}</td><td>{bin.n}</td>
        <td>{bin.interval?.map(percent).join('–')}</td></tr>)}</tbody></table></details></section>;
}
