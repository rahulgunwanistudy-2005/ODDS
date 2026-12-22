import { DAY } from './question.ts';

type Timeline = readonly { at: number; p: number | null }[];
export function sustainedBelow(points: Timeline, observedAt: number, threshold: number, duration: number): number | null {
  let since: number | null = null;
  for (const {at, p} of [...points].sort((a, b) => a.at - b.at)) {
    if (at > observedAt) break;
    if (since !== null && at - since >= duration) return since;
    since = p !== null && p < threshold ? (since ?? at) : null;
  }
  return since !== null && observedAt - since >= duration ? since : null;
}

export function leadDays(points: Timeline, firstJiraSlip: number, threshold = 0.5, duration = 2 * DAY): number | null {
  const lead = sustainedBelow(points, firstJiraSlip, threshold, duration);
  return lead === null ? null : (firstJiraSlip - lead) / DAY;
}

/** A day can carry its own project's threshold when the sample spans projects. */
export function honesty(days: readonly { onTrack: boolean; p: number | null; threshold?: number }[], threshold = 0.4) {
  const observed = days.filter(day => day.onTrack && day.p !== null);
  const mismatches = observed.filter(day => day.p! < (day.threshold ?? threshold)).length;
  return { days: observed.length, mismatches, share: observed.length ? mismatches / observed.length : null };
}
