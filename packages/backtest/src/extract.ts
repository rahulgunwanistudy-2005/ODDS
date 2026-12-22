import { createReadStream, createWriteStream } from 'node:fs';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { deadlineAt, resolveIssue, resolveIssueMakesVersion, resolveVersion } from '@odds/engine';
import type { Question } from '@odds/engine';
import { caseSchema, cohort } from './model.ts';
import type { Case } from './model.ts';

const timestamp = z.number().int().nonnegative();
const frame = z.object({
  at: timestamp,
  proof: z.string().min(1),
  date: z.string().date().nullable().optional(),
  done: z.boolean().optional(),
  targeted: z.boolean().optional(),
  released: z.boolean().optional(),
  archived: z.boolean().optional(),
  deleted: z.boolean().optional(),
});
export const factSchema = caseSchema.pick({ id: true, site: true, cluster: true, source: true, attribution: true,
  project: true, timezone: true, kind: true, snapshots: true }).extend({
  observedUntil: timestamp,
  releaseHistoryComplete: z.boolean(),
  statusHistoryComplete: z.boolean(),
  membershipHistoryComplete: z.boolean(),
  frames: z.array(frame).min(1),
});
type Fact = z.infer<typeof factSchema>;
type Result = { included: Case } | { excluded: string };
export function extract(fact: Fact): Result {
  if (fact.kind !== 'EPIC_BY_DATE' && !fact.releaseHistoryComplete) return { excluded: 'Missing actual release history' };
  if (fact.kind !== 'VERSION_BY_DATE' && !fact.statusHistoryComplete) return { excluded: 'Incomplete status history' };
  if (fact.kind === 'ISSUE_MAKES_VERSION' && !fact.membershipHistoryComplete) return { excluded: 'Incomplete fixVersion history' };
  const frames = fact.frames.filter(row => row.at <= fact.observedUntil).sort((a, b) => a.at - b.at);
  if (new Set(frames.map(row => row.at)).size !== frames.length) return { excluded: 'Ambiguous timestamp ordering' };
  let currentDate: string | null = null;
  let targeted = false;
  let released: boolean | null = null;
  let done: boolean | null = null;
  let archived = false;
  let deleted = false;
  let opens: number | null = null;
  let deadline = 0;
  let bumpedAt: number | undefined;
  let firstJiraSlip: number | undefined;
  const drifts: { at: number; deadline: number | null }[] = [];
  const transitions: { at: number; released: boolean }[] = [];
  const status: { at: number; targeted: boolean; done: boolean | null }[] = [];
  for (const row of frames) {
    if (opens !== null && row.at > deadline) break;
    if (row.date !== undefined) currentDate = row.date;
    if (row.targeted !== undefined) targeted = row.targeted;
    if (row.done !== undefined) done = row.done;
    if (row.released !== undefined) released = row.released;
    if (row.archived !== undefined) archived = row.archived;
    if (row.deleted !== undefined) deleted = row.deleted;
    if (deleted) return { excluded: 'Deleted subject or version' };
    const eligible = currentDate && !archived &&
      (fact.kind === 'EPIC_BY_DATE' ? done === false :
        fact.kind === 'VERSION_BY_DATE' ? released === false : targeted && released === false);
    if (opens === null && eligible && currentDate) {
      deadline = deadlineAt(currentDate, fact.timezone);
      if (deadline > row.at) opens = row.at;
    }
    if (opens === null) continue;
    if (row.at > opens && row.date !== undefined) {
      const changed = row.date ? deadlineAt(row.date, fact.timezone) : null;
      const last = drifts.length ? drifts.at(-1)!.deadline : deadline;
      if (last !== changed) { drifts.push({ at: row.at, deadline: changed }); firstJiraSlip ??= row.at; }
    }
    if (row.released !== undefined) transitions.push({ at: row.at, released: row.released });
    if (row.at > opens && row.targeted === false) bumpedAt ??= row.at;
    status.push({ at: row.at, targeted, done });
  }
  if (opens === null) return { excluded: 'No observable date and eligibility' };
  const q: Question = {
    id: fact.id, kind: fact.kind, subject: { id: fact.id, type: fact.kind === 'VERSION_BY_DATE' ? 'version' : 'issue', key: 'PROJ', title: 'Public Jira work' },
    projectId: fact.project, pinnedDeadline: deadline, timezone: fact.timezone, createdAt: opens, createdBy: 'system',
  };
  const outcomeAt = Math.min(deadline, fact.observedUntil);
  const finalRelease = transitions.filter(item => item.at <= outcomeAt).at(-1);
  const releasedAt = finalRelease?.released ? finalRelease.at : undefined;
  const dated = status.findLast(row => row.at <= outcomeAt);
  const scoped = releasedAt === undefined ? undefined : status.findLast(row => row.at <= releasedAt);
  const version = { releasedAt: null, archived, transitions };
  const result = fact.kind === 'EPIC_BY_DATE'
    ? resolveIssue(q, fact.observedUntil, { doneAtDeadline: dated?.done ?? null })
    : fact.kind === 'VERSION_BY_DATE' ? resolveVersion(q, fact.observedUntil, version)
      : resolveIssueMakesVersion(q, fact.observedUntil, version,
        scoped?.targeted === false ? false : scoped?.done ?? null, bumpedAt);
  if (!result || result.outcome === 'VOID') return { excluded: 'Unobserved or void outcome' };
  // A release recorded before the window finishes could still be unreleased during that window.
  if (fact.kind !== 'EPIC_BY_DATE' && fact.observedUntil < deadline && result.at === releasedAt) {
    return { excluded: 'Insufficient follow-up to check for an unrelease' };
  }
  const actualRelease = releasedAt ?? transitions.find(item => item.released)?.at;
  const included = caseSchema.parse({
    ...fact, opens, deadline, drifts: drifts.filter(drift => drift.at <= result.at),
    outcome: result.outcome, resolved: result.at, oracle: result.evidence, actualRelease,
    firstJiraSlip: result.outcome === 'NO' ? Math.min(result.at, firstJiraSlip ?? result.at, bumpedAt ?? result.at) : undefined,
  });
  return cohort(included) ? { included } : { excluded: 'Outside pre-specified filters' };
}

async function main() {
  const [source, destination] = process.argv.slice(2);
  if (!source || !destination) throw new Error('Usage: npm run evaluate:extract -- <chronology-facts.jsonl> <cases.jsonl>');
  const output = createWriteStream(destination, { flags: 'wx' });
  await once(output, 'open');
  const counts: Record<string, number> = {};
  try {
    for await (const line of createInterface({ input: createReadStream(source), crlfDelay: Infinity })) {
      if (!line.trim()) continue;
      const fact = factSchema.parse(JSON.parse(line));
      const result = extract(fact);
      const reason = 'included' in result ? 'included' : result.excluded;
      const key = [fact.site, fact.kind, reason].join('/');
      counts[key] = (counts[key] ?? 0) + 1;
      if ('included' in result && !output.write(JSON.stringify(result.included) + '\n')) await once(output, 'drain');
    }
  } finally {
    output.end();
    await once(output, 'finish');
  }
  console.log(JSON.stringify(counts, null, 2));
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await main().catch(error => { console.error((error as Error).message); process.exitCode = 1; });
}
