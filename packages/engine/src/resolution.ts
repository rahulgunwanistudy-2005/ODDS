import type { Question, Resolution } from './question.ts';

export type IssueFacts = { missing?: 'deleted' | 'moved'; doneAtDeadline: boolean | null };
export type VersionFacts = {
  releasedAt: number | null;
  transitions?: readonly { at: number; released: boolean }[];
  archived?: boolean;
  deleted?: boolean;
};
const voided = (at: number, evidence: string): Resolution => ({ outcome: 'VOID', at, evidence });

export function resolveIssue(q: Question, observedAt: number, facts: IssueFacts): Resolution | null {
  if (facts.missing) return voided(observedAt, 'Jira issue ' + facts.missing);
  if (observedAt < q.pinnedDeadline || facts.doneAtDeadline === null) return null;
  return {
    outcome: facts.doneAtDeadline ? 'YES' : 'NO', at: q.pinnedDeadline,
    evidence: facts.doneAtDeadline ? 'Jira status was Done at the pinned deadline' : 'Jira status was outside Done at the pinned deadline',
  };
}

export function releaseAt(facts: VersionFacts, asOf: number): number | null {
  let release = facts.releasedAt !== null && facts.releasedAt <= asOf ? facts.releasedAt : null;
  for (const change of [...(facts.transitions ?? [])].sort((a, b) => a.at - b.at)) {
    if (change.at > asOf) break;
    release = change.released ? change.at : null;
  }
  return release;
}

export function resolveVersion(q: Question, observedAt: number, facts: VersionFacts): Resolution | null {
  if (facts.deleted) return voided(observedAt, 'Jira version deleted');
  const release = releaseAt(facts, Math.min(observedAt, q.pinnedDeadline));
  if (release !== null) return { outcome: 'YES', at: release, evidence: 'Jira version released by the pinned deadline' };
  if (observedAt < q.pinnedDeadline) return null;
  return { outcome: 'NO', at: q.pinnedDeadline, evidence: facts.archived ? 'Version archived without a release' : 'No Jira release by the pinned deadline' };
}

export function resolveIssueMakesVersion(
  q: Question, observedAt: number, facts: VersionFacts, targetedAndDoneAtRelease: boolean | null, bumpedAt?: number,
): Resolution | null {
  if (facts.deleted) return voided(observedAt, 'Target version deleted');
  const release = releaseAt(facts, Math.min(observedAt, q.pinnedDeadline));
  if (bumpedAt !== undefined && bumpedAt <= Math.min(observedAt, release ?? q.pinnedDeadline)) {
    return { outcome: 'NO', at: bumpedAt, evidence: 'Issue was bumped from the target version' };
  }
  if (release === null) return resolveVersion(q, observedAt, facts);
  if (targetedAndDoneAtRelease === null) return null;
  return { outcome: targetedAndDoneAtRelease ? 'YES' : 'NO', at: release,
    evidence: targetedAndDoneAtRelease ? 'Issue was Done and targeted at release' : 'Issue was unfinished or outside scope at release' };
}

export function resolveManual(
  proposedAt: number, observedAt: number, outcome: 'YES' | 'NO', evidenceUrl: string, challenged: boolean,
): Resolution | null {
  if (!/^https:\/\/[^/\s]+(?:\/[^\s]*)?$/.test(evidenceUrl) || observedAt < proposedAt + 86_400_000 || challenged) return null;
  return { outcome, at: proposedAt + 86_400_000, evidence: evidenceUrl };
}
