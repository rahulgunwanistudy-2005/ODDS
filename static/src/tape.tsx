import { useId, useState } from 'react';
import type { Driver, Point, Question, Resolution } from '@odds/engine';
import { describeOutside } from '@odds/engine';
import { dates, outcomes, percent, Pill } from './ui.tsx';

type TapeProps = {
  question: Question; points: Point[]; drifts: { at: number; deadline: number | null }[];
  resolution?: Resolution | null; cursor?: number; full?: boolean;
};
export function Tape({ question, points, drifts, resolution, cursor, full }: TapeProps) {
  const id = useId();
  const [showSources, setShowSources] = useState(false);
  const [selected, setSelected] = useState<number | null>(null);
  const visible = points.filter(point => cursor === undefined || point.at <= cursor);
  const marks = visible.flatMap((point, i) => point.drivers.length && point.p !== null ? [{ point, i }] : []).slice(-8);
  const start = question.createdAt;
  const latest = Math.max(Date.now(), visible.at(-1)?.at ?? 0);
  // A new question has too little history to read against its whole window, so the live chart shows the history alone.
  const early = cursor === undefined && !resolution && visible.length > 0 && latest - start < (question.pinnedDeadline - start) * 0.12;
  const end = early ? latest : Math.max(question.pinnedDeadline, resolution?.at ?? 0, visible.at(-1)?.at ?? 0, ...drifts.flatMap(drift => drift.deadline === null || (cursor !== undefined && drift.at > cursor) ? [] : [drift.deadline]));
  const height = full ? 290 : 180;
  const width = 770;
  const chartPadding = { left: 46, top: 18, right: 24, bottom: 27 };
  const x = (at: number) => chartPadding.left + (width - chartPadding.left - chartPadding.right) * (at - start) / Math.max(1, end - start);
  const y = (p: number) => chartPadding.top + (height - chartPadding.top - chartPadding.bottom) * (1 - p);
  const line = (field: 'p' | 'math' | 'ai' | 'outside') => {
    let path = '';
    let prior: number | null = null;
    for (const point of visible) {
      const value = point[field];
      if (value === null) { prior = null; continue; }
      path += prior === null ? ' M' + x(point.at) + ' ' + y(value) : ' H' + x(point.at) + ' V' + y(value);
      prior = value;
    }
    const until = Math.max(visible.at(-1)?.at ?? start, Math.min(end, cursor ?? resolution?.at ?? Date.now()));
    return prior === null ? path : path + ' H' + x(until);
  };
  const chance = visible.at(-1)?.p ?? null;
  const plot = <svg className={'plot' + (showSources ? ' sources' : '')} role="img" aria-labelledby={id}
    viewBox={'0 0 ' + width + ' ' + height} preserveAspectRatio="none">
    <title id={id}>On-time odds over time. Pinned date {dates(question.pinnedDeadline, question.timezone)}.</title>
    {[0, 0.25, 0.5, 0.75, 1].map(level => <g key={level}>
      <line className={level === 0.5 ? 'grid midpoint' : 'grid'} x1={chartPadding.left} x2={width - chartPadding.right} y1={y(level)} y2={y(level)} />
      {[0, 0.5, 1].includes(level) && <text x={chartPadding.left - 8} y={y(level) + 4} textAnchor="end">{percent(level)}</text>}
    </g>)}
    {[0.25, 0.5, 0.75].map(fraction => {
      const cx = x(start + fraction * (end - start));
      return <line className="grid vertical" key={fraction} x1={cx} x2={cx} y1={y(0)} y2={y(1)} />;
    })}
    {!early && <line className="deadline" x1={x(question.pinnedDeadline)} x2={x(question.pinnedDeadline)} y1={y(0)} y2={y(1)} />}
    {drifts.map(({at, deadline}, i) => (early || deadline !== null) && (cursor === undefined || at <= cursor) &&
      <line key={i} className="drift" x1={x(early ? at : deadline!)} x2={x(early ? at : deadline!)} y1={y(0)} y2={y(1)} />)}
    {cursor !== undefined && <line className="playhead" x1={x(cursor)} x2={x(cursor)} y1={y(0)} y2={y(1)} />}
    <path className="trace math" d={line('math')} /><path className="trace ai" d={line('ai')} /><path className="trace outside" d={line('outside')} />
    <path className="trace pooled" d={line('p')} />
    {visible.at(-1) && chance !== null && <circle className="last-point" cx={x(visible.at(-1)!.at)} cy={y(chance)} r={4} />}
    {marks.map(({point, i}) => <circle key={i} className={'driver-point' + (selected === i ? ' selected' : '')}
      cx={x(point.at)} cy={y(point.p!)} r={5} />)}
    <text x={x(start)} y={height - 6}>{early ? 'Opened' : dates(start, question.timezone)}</text>
    {early ? <text x={x(end)} y={height - 6} textAnchor="end">Now</text> : <text x={x(question.pinnedDeadline)} y={height - 6} textAnchor={x(question.pinnedDeadline) > width - 86 ? 'end' : 'middle'}>{dates(question.pinnedDeadline, question.timezone)}</text>}
  </svg>;
  return <section className="tape" aria-label="Odds tape">
    <div className="tape-head"><div><h2>Odds tape</h2><span className="muted">Pinned {dates(question.pinnedDeadline, question.timezone, true)}</span></div>
      <div className="tape-tools">{resolution && <Pill tone={resolution.outcome === 'YES' ? 'success' : resolution.outcome === 'NO' ? 'danger' : 'neutral'}>{outcomes[resolution.outcome]}</Pill>}
        {visible.some(p => p.math !== null || p.ai !== null || p.outside !== null) && <button className="button quiet small" aria-pressed={showSources} onClick={() => setShowSources(!showSources)}>Sources</button>}</div></div>
    {plot}
    <div className="legend"><span><i className="line pooled" />Pooled odds</span>{!early && <span><i className="line deadline" />Pinned date</span>}
      {showSources && <><span><i className="line math" />Throughput</span><span><i className="line ai" />Context AI</span><span><i className="line outside" />Outside view</span></>}
      {drifts.length > 0 && <span><i className="line drift" />Jira date change</span>}</div>
    {!visible.some(point => point.p !== null) && <p className="muted tape-empty">The tape fills in when a pooled forecast is available.</p>}
    {marks.length > 0 && <div className="driver-nav" aria-label="Forecast changed on">
      {marks.map(({point, i}) => <button key={i} type="button" className="button small" aria-pressed={selected === i} onClick={() => setSelected(selected === i ? null : i)}>{dates(point.at, question.timezone)}</button>)}
    </div>}
    {selected !== null && <Drivers drivers={visible[selected]?.drivers ?? []} />}
    {visible.length > 0 && <details className="tape-data"><summary>View tape data</summary><div className="table-scroll">
      <table><caption className="sr">Historical forecasts</caption><thead><tr><th scope="col">Date</th><th scope="col">Pooled odds</th><th scope="col">Throughput</th><th scope="col">Context AI</th><th scope="col">Outside view</th><th scope="col">Team</th><th scope="col">Reference class</th></tr></thead>
        <tbody>{visible.slice(-120).map((point, i) => <tr key={i}><td>{dates(point.at, question.timezone, true)}</td>
          <td>{percent(point.p)}</td><td>{percent(point.math)}</td><td>{percent(point.ai)}</td><td>{percent(point.outside)}</td><td>{percent(point.humans)}</td>
          <td>{point.reference ? describeOutside(point.reference.key) : '—'}</td></tr>)}</tbody></table>
    </div></details>}
  </section>;
}
export function Drivers({ drivers }: { drivers: Driver[] }) {
  if (!drivers.length) return null;
  return <ul className="drivers">{drivers.map((driver, i) => <li key={i}><Pill tone={driver.direction === 'down' ? 'warn' : 'success'}>{driver.type} {driver.direction === 'down' ? '↓' : '↑'}</Pill>
    <q>{driver.quote}</q></li>)}</ul>;
}
