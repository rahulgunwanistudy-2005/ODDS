import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { RequestError } from './client.ts';
import type { Host } from './client.ts';

export const percent = (value?: number | null) => value == null ? '—' : Math.round(value * 100) + '%';
export const dates = (value: number, timezone = 'UTC', long = false) => new Intl.DateTimeFormat('en', {
  timeZone: timezone, month: 'short', day: 'numeric', ...(long ? { year: 'numeric' } : {}),
}).format(value);
export const delta = (n: number) => (Math.round(n * 100) > 0 ? '+' : Math.round(n * 100) < 0 ? '−' : '') +
  Math.abs(Math.round(n * 100)) + ' pp';
export const kind = {
  EPIC_BY_DATE: 'Epic', VERSION_BY_DATE: 'Release', ISSUE_MAKES_VERSION: 'Key issue', AGENT_COMMIT: 'Agent ETA', MANUAL: 'Manual',
};
export const outcomes = { YES: 'On time', NO: 'Missed', VOID: 'Voided' };

export function useLoad<T>(load: () => Promise<T>, key: string) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState<Error>();
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(undefined);
    load().then(value => { if (active) setData(value); }, reason => { if (active) setError(reason); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
    // key captures the identity and parameters of the request.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, revision]);
  return { data, error, loading, reload: () => setRevision(n => n + 1) };
}

export function Skeleton() {
  return <div className="skeleton" role="status"><span className="sr">Loading Odds</span><i /><i /><i /></div>;
}
export function Problem({ error, retry }: { error: Error; retry?: () => void }) {
  const forbidden = error instanceof RequestError && error.kind === 'forbidden';
  return <div className="notice" role="alert"><strong>{forbidden ? 'Access required' : 'Could not load Odds'}</strong>
    <p>{error.message}</p>{retry && !forbidden && <button className="button" onClick={retry}>Try again</button>}</div>;
}
export function Empty({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return <div className="empty"><span aria-hidden="true" className="empty-mark"><Spark /></span>
    <h2>{title}</h2><p>{children}</p>{action}</div>;
}
export function Pill({ tone = 'neutral', children }: { tone?: 'neutral' | 'warn' | 'success' | 'danger' | 'accent'; children: ReactNode }) {
  return <span className={'pill ' + tone}>{children}</span>;
}
export function Spark() {
  return <svg width="22" height="18" viewBox="0 0 22 18" fill="none" aria-hidden="true"><path d="M1 10h20" stroke="currentColor" strokeOpacity=".42" strokeDasharray="2 2"/><path d="m2 11 5-4 5 3 5-6 3 1" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"/><circle cx="17" cy="4" r="1.6" fill="currentColor"/></svg>;
}
export function Lock() {
  return <svg width="14" height="15" viewBox="0 0 14 15" fill="none" aria-hidden="true"><rect x="2.4" y="6.4" width="9.2" height="7.2" rx="1.4" stroke="currentColor"/><path d="M4.3 6.4V4.1a2.7 2.7 0 0 1 5.4 0v2.3" stroke="currentColor"/><circle cx="7" cy="9.8" r=".8" fill="currentColor"/></svg>;
}
export function Frame({ host, children }: { host: Host; children: ReactNode }) {
  const full = ['home', 'board', 'admin'].includes(host.surface);
  return <main className={full ? 'frame wide' : 'frame compact'}>
    {import.meta.env.DEV && host.preview && <div className="preview-bar"><strong>Local preview</strong><span>Test data</span>
      <nav aria-label="Preview surfaces">
        {(['home', 'board', 'panel', 'context', 'admin', 'widget'] as const).map(surface => <a key={surface} href={'?surface=' + surface + (new URLSearchParams(location.search).get('theme') === 'dark' ? '&theme=dark' : '')}
          aria-current={host.surface === surface ? 'page' : undefined}>{surface === 'context' ? 'Glance' : surface}</a>)}
      </nav><a href={'?surface=' + host.surface + (new URLSearchParams(location.search).get('theme') === 'dark' ? '' : '&theme=dark')}>Switch theme</a></div>}
    {children}
  </main>;
}
export function Heading({ title, detail, end }: { title: string; detail: string; end?: ReactNode }) {
  return <header className="page-head"><div className="brand"><span className="brand-mark"><Spark /></span><span>Odds</span></div>
    <div className="head-row"><div><h1>{title}</h1><p>{detail}</p></div>{end}</div></header>;
}
