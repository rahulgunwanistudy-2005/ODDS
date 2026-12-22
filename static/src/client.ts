import type { Result } from '../../src/contracts.ts';

export type Surface = 'panel' | 'context' | 'board' | 'home' | 'admin' | 'widget';
export type Host = { surface: Surface; issueKey?: string; projectId?: string; projectKey?: string; preview: boolean };
const modules: Record<string, Surface> = {
  'odds-panel': 'panel', 'odds-context': 'context', 'odds-board': 'board',
  'odds-home': 'home', 'odds-admin': 'admin', 'odds-widget': 'widget',
};
export class RequestError extends Error {
  constructor(message: string, readonly kind: string) { super(message); }
}

export async function host(): Promise<Host> {
  if (import.meta.env.DEV && new URLSearchParams(location.search).has('surface')) {
    const preview = await import('./preview.ts');
    return preview.host();
  }
  const { view } = await import('@forge/bridge');
  const theme = view.theme.enable().catch(() => undefined);
  const context = await view.getContext();
  await theme;
  const extension = context.extension as {
    issue?: { key?: string }; project?: { id?: string; key?: string };
  } | undefined;
  return { surface: modules[context.moduleKey] ?? 'home', issueKey: extension?.issue?.key,
    projectId: extension?.project?.id ? String(extension.project.id) : undefined, projectKey: extension?.project?.key, preview: false };
}

export async function ask<T>(method: string, payload: Record<string, unknown> = {}, preview = false): Promise<T> {
  if (import.meta.env.DEV && preview) {
    const mocked = await import('./preview.ts');
    return mocked.ask(method, payload) as T;
  }
  const { invoke } = await import('@forge/bridge');
  const result = await invoke<Result<T>>(method, payload);
  if (!result.ok) throw new RequestError(result.message, result.kind);
  return result.data;
}
export async function watch(id: string, preview: boolean, callback: () => void) {
  if (import.meta.env.DEV && preview) return;
  const token = await ask<{ channel: string; token: string } | null>('subscribe', { questionId: id });
  const { realtime } = await import('@forge/bridge');
  if (token) return realtime.subscribeGlobal(token.channel, (_, error) => { if (!error) callback(); }, { token: token.token });
}
/** Asks Jira to reread the open issue after Odds changes it. Jira keeps the change even where refresh is unsupported. */
export async function refreshIssue(preview: boolean) {
  if (import.meta.env.DEV && preview) return;
  const { view } = await import('@forge/bridge');
  await view.refresh().catch(() => undefined);
}
export function openIssue(key: string, preview: boolean) {
  if (import.meta.env.DEV && preview) { location.assign('?surface=panel'); return; }
  void import('@forge/bridge').then(({ router }) => router.navigate('/browse/' + encodeURIComponent(key)));
}
