export const DAY = 86_400_000;
export type QuestionKind = 'EPIC_BY_DATE' | 'VERSION_BY_DATE' | 'ISSUE_MAKES_VERSION' | 'AGENT_COMMIT' | 'MANUAL';
export type Outcome = 'YES' | 'NO' | 'VOID';
export type ForecasterKind = 'human' | 'math' | 'ai' | 'agent' | 'outside';
export type Driver = { type: 'blocker' | 'scope' | 'dependency' | 'staffing' | 'external' | 'other'; quote: string; direction: 'up' | 'down' };
export type Question = {
  id: string;
  kind: QuestionKind;
  subject: { type: 'issue' | 'version' | 'manual'; id: string; key: string; title: string };
  projectId: string;
  versionId?: string;
  pinnedDeadline: number;
  timezone: string;
  createdAt: number;
  createdBy: string;
};
export type Resolution = { outcome: Outcome; at: number; evidence: string };

/** The calendar date a deadline stands for in its project's time zone, as YYYY-MM-DD. */
export function deadlineDate(at: number, timezone: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
}
export function deadlineAt(date: string, timezone: string): number {
  if (!/^\d{4}-\d\d-\d\d$/.test(date)) throw new Error('Use a date in YYYY-MM-DD format.');
  const utc = Date.parse(date + 'T23:59:59.999Z');
  if (!Number.isFinite(utc) || new Date(utc).toISOString().slice(0, 10) !== date) throw new Error('Invalid calendar date.');
  const format = new Intl.DateTimeFormat('en-GB', {
    timeZone: timezone, year: 'numeric', month: 'numeric', day: 'numeric',
    hour: 'numeric', minute: 'numeric', second: 'numeric', hourCycle: 'h23',
  });
  let value = utc;
  for (let i = 0; i < 5; i++) {
    const p = Object.fromEntries(format.formatToParts(value).map(({type, value: part}) => [type, Number(part)]));
    const localAsUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second, 999);
    if (localAsUtc === utc) return value;
    value += utc - localAsUtc;
  }
  throw new Error('The local date has no valid end of day.');
}
