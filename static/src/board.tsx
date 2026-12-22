import { useState } from 'react';
import { ask, openIssue } from './client.ts';
import type { Host } from './client.ts';
import type { BoardRow, QuestionView } from '../../src/contracts.ts';
import { Forecast } from './issue.tsx';
import { Tape } from './tape.tsx';
import { dates, Empty, Heading, kind, outcomes, percent, Pill, Problem, Skeleton, useLoad } from './ui.tsx';

type BoardResponse = { rows: BoardRow[]; honesty: { days: number; mismatches: number; share: number | null; threshold?: number | null; recent?: { at: number; share: number | null }[] }; cursor: string | null };
export function Board({ host }: { host: Host }) {
  const [release, selectRelease] = useState<string>();
  const [filter, setFilter] = useState('all');
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState<string>();
  const [previous, setPrevious] = useState<(string | undefined)[]>([]);
  const state = useLoad(() => ask<BoardResponse>('board', { projectId: host.projectId, cursor }, host.preview), [host.projectId, cursor].join('/'));
  const widget = host.surface === 'widget';
  const rows = state.data?.rows.filter(row => {
    const q = row.question;
    if (!q) return false;
    if (Boolean(row.resolution) !== (filter === 'settled')) return false;
    const valid = filter === 'settled' || filter === 'all' || (filter === 'risk' ? (row.current?.p ?? 1) < 0.5 : q.kind === filter);
    return valid && (q.subject.title + ' ' + q.subject.key).toLowerCase().includes(query.trim().toLowerCase());
  }) ?? [];
  const record = state.data?.honesty;
  if (release) return <VersionForecast host={host} id={release} close={() => selectRelease(undefined)} />;
  return <>
    {widget ? <header className="widget-head"><h1>Delivery risk</h1><p className="muted">Lowest odds, nearest dates</p></header> :
      <Heading title="Odds board" detail={host.projectKey ? 'On-time forecasts for ' + host.projectKey : 'See which Jira dates need attention.'}
        end={<button className="button" onClick={state.reload}>Refresh board</button>} />}
    {state.error ? <Problem error={state.error} retry={state.reload} /> : !state.data && state.loading ? <Skeleton /> : <>
      {!widget && <div className="board-top"><div className="honesty"><h2>Status honesty</h2>
        <strong>{percent(record?.share == null ? null : 1 - record.share)}</strong><p>{record?.days ? 'Share of on-track days the odds agreed with. On ' + record.mismatches + ' of ' + record.days + ' work-item days, odds were below ' + (record.threshold == null ? 'the Reality check limit.' : percent(record.threshold) + '.') :
          'A 14-day view appears after on-track work has pooled forecasts.'}</p>
        {record?.recent?.some(day => day.share !== null) && <svg className="honesty-trend" viewBox="0 0 280 40" role="img" aria-label="Daily share of mismatched on-track work in the last 14 days">
          {record.recent.map((day, i) => day.share === null ? null : <rect key={day.at} x={i * 20 + 3} y={38 - Math.max(2, day.share * 35)}
            width="13" height={Math.max(2, day.share * 35)}><title>{dates(day.at)} · {percent(day.share)}</title></rect>)}</svg>}
        </div>
        <div className="board-filter"><label className="field">Find work<input value={query} onChange={event => setQuery(event.currentTarget.value)} placeholder="Issue key or title" /></label>
          <label className="field">Show<select value={filter} onChange={event => setFilter(event.currentTarget.value)}>
            <option value="all">All open work</option><option value="risk">Below 50%</option><option value="EPIC_BY_DATE">Epics</option>
            <option value="VERSION_BY_DATE">Releases</option><option value="ISSUE_MAKES_VERSION">Key issues</option><option value="AGENT_COMMIT">Agent ETAs</option>
            <option value="settled">Settled</option></select></label></div></div>}
      {rows.length === 0 ? <Empty title={state.data?.rows.length ? 'No matching work' : 'No dated work here yet'}>
        {state.data?.rows.length ? 'Change the filters or search by a different title.' : 'Add a due date to an epic or a release date to a version in an Odds-enabled project.'}</Empty>
        : <div className="table-scroll board-table"><table><caption className="sr">Forecast questions ordered by delivery risk</caption>
          <thead><tr><th scope="col">Work item</th><th scope="col">Pinned date</th><th scope="col">On-time odds</th>{!widget && <th scope="col">{filter === 'settled' ? 'Outcome' : 'Jira status'}</th>}</tr></thead>
          <tbody>{(widget ? rows.slice(0, 8) : rows).map(row => {
            const q = row.question!;
            const p = row.current?.p;
            return <tr key={q.id}><td><span className="row-meta">{q.subject.key} · {kind[q.kind]}</span>
              {q.subject.type === 'issue' ? <button className="table-link" onClick={() => openIssue(q.subject.key, host.preview)}>{q.subject.title}</button> : widget ? <strong>{q.subject.title}</strong> : <button className="table-link" onClick={() => selectRelease(q.id)}>{q.subject.title}</button>}</td>
              <td className="nowrap">{dates(q.pinnedDeadline, q.timezone)}</td><td><Pill tone={p == null ? 'neutral' : p < 0.4 ? 'danger' : p < 0.6 ? 'warn' : 'success'}>{percent(p)}</Pill></td>
              {!widget && <td>{row.resolution ? <Pill tone={row.resolution.outcome === 'YES' ? 'success' : row.resolution.outcome === 'NO' ? 'danger' : 'neutral'}>{outcomes[row.resolution.outcome]}</Pill> : row.reality ? <Pill tone="warn">Reality check</Pill> : row.onTrack ? 'On track' : '—'}</td>}</tr>;
          })}</tbody></table></div>}
      {!widget && (state.data?.cursor || previous.length > 0) && <div className="actions pagination">
        <button className="button" disabled={!previous.length} onClick={() => { setCursor(previous.at(-1)); setPrevious(history => history.slice(0, -1)); }}>Previous</button>
        <button className="button" disabled={!state.data?.cursor} onClick={() => { setPrevious([...previous, cursor]); setCursor(state.data?.cursor ?? undefined); }}>Next</button></div>}
    </>}
  </>;
}

function VersionForecast({ host, id, close }: { host: Host; id: string; close: () => void }) {
  const state = useLoad(() => ask<QuestionView>('question', { questionId: id }, host.preview), id);
  const q = state.data?.question;
  return <div className="issue-view">
    <div><button className="button" onClick={close}>Back to board</button></div>
    {state.error ? <Problem error={state.error} retry={state.reload} /> :
      !state.data || !q ? <Skeleton /> : <>
        <header className="issue-head"><div><p className="meta">{q.subject.key}</p><h1>{q.subject.title}</h1>
          <p>Will this release ship by {dates(q.pinnedDeadline, q.timezone)}?</p></div>
          <div className="issue-value"><span className="probability">{percent(state.data.current?.p)}</span><span>On-time odds</span></div></header>
        <div className="issue-grid"><Tape question={q} points={state.data.points} drifts={state.data.drifts} resolution={state.data.resolution} />
          <aside className="forecast-rail">{state.data.resolution || q.pinnedDeadline <= Date.now()
            ? <p>{state.data.resolution?.evidence ?? 'Awaiting the Jira release outcome.'}</p>
            : <Forecast question={q} view={state.data} host={host} onSaved={state.reload} />}</aside></div>
      </>}
  </div>;
}
