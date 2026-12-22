import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { FORECAST_INSTRUCTIONS, groundDrivers, leadDays, publicView } from '@odds/engine';
import { caseSchema, cohort, daily, replayLedger, stratify } from './model.ts';
import type { Case, Prediction } from './model.ts';
import { fit, withPastPerformance } from './fit.ts';
import { measure } from './metrics.ts';
import { modelSchema } from '../../../src/contracts.ts';

import { hash, protocol, registration, root } from './registration.ts';

async function main() {
  const [mode, source, cacheFile] = process.argv.slice(2);
  if (!source || !['requests','report'].includes(mode)) throw new Error('Usage: npm run evaluate -- <requests|report> <cases.jsonl> [context-cache.json]');
  const preregistration = await registration();
  const cases: Case[] = [];
  const digest = createHash('sha256');
  const stream = createReadStream(source, { encoding: 'utf8' });
  stream.on('data', chunk => digest.update(chunk));
  const seen = new Set<string>();
  for await (const line of createInterface({ input: stream, crlfDelay: Infinity })) {
    if (!line.trim()) continue;
    const c = caseSchema.parse(JSON.parse(line));
    if (seen.has(c.id)) throw new Error('Duplicate case ID: ' + c.id);
    seen.add(c.id);
    cases.push(c);
  }
  const selected = stratify(cases).map(c => ({ c, days: daily(c) }));
  const inputs = new Map<string, string>();
  for (const row of selected) for (const day of row.days) inputs.set(hash(day.evidence), day.evidence);
  const fingerprint = { preregistration, protocolSha256: hash(await readFile(root + protocol)), inputSha256: digest.digest('hex'), promptSha256: hash(FORECAST_INSTRUCTIONS) };
  if (mode === 'requests') {
    await writeFile(root + 'eval/data/context-requests.json', JSON.stringify({ ...fingerprint, model: 'claude-haiku-5-5', system: FORECAST_INSTRUCTIONS,
      requests: Object.fromEntries(inputs) }), { flag: 'wx' });
    return;
  }
  if (!cacheFile) throw new Error('The paired report requires a context forecast cache, including recorded abstentions.');
  const cache = JSON.parse(await readFile(cacheFile, 'utf8'));
  for (const [key, value] of Object.entries(fingerprint)) if (cache[key] !== value) throw new Error('The forecast cache fingerprint does not match ' + key);
  if (cache.model !== 'claude-haiku-5-5') throw new Error('The forecast cache is for a different model.');
  const predictions = new Map<string, Prediction>();
  for (const [key, evidence] of inputs) {
    const value = modelSchema.parse(cache.responses?.[key]);
    predictions.set(key, { ...value, drivers: groundDrivers(value.drivers, evidence) });
  }
  const episodes = selected.map(({c, days}) => ({ c, events: replayLedger(c, days, predictions, hash) }));
  const training = episodes.filter(({c}) => cohort(c) === 'train');
  const parameters = fit(training);
  const results = Object.fromEntries((['temporal','site','clean'] as const).map(split => {
    const pool = episodes.filter(({c}) => cohort(c) === split);
    return [split, measure(withPastPerformance(pool, training), parameters)];
  }));
  const temporal = results.temporal;
  const counts: Record<string, number> = {};
  for (const c of cases) {
    const key = [cohort(c) ?? 'excluded', c.site, c.kind].join('/');
    counts[key] = (counts[key] ?? 0) + 1;
  }
  const replay = episodes.filter(({c}) => cohort(c) !== 'train' && c.kind === 'VERSION_BY_DATE')
    .map(episode => {
      const weighted = withPastPerformance([episode], training)[0];
      const points = publicView(weighted.events, undefined, Infinity, parameters).points;
      const warning = episode.c.outcome === 'NO' ? leadDays(points, episode.c.firstJiraSlip ?? episode.c.resolved) : null;
      return { episode: weighted, warning };
    }).sort((a, b) => (b.warning ?? 0) - (a.warning ?? 0) || a.episode.c.id.localeCompare(b.episode.c.id));
  const slices = replay.slice(0, 10).map(({ episode }, index) => {
    const id = 'release-' + hash(episode.c.id).slice(0, 12);
    const events = episode.events.map(event => event.type === 'QUESTION_OPENED'
      ? { ...event, question: { ...event.question, id, projectId: 'PROJ', subject: {
        ...event.question.subject, id, key: 'PROJ', title: 'Release ' + (index + 1),
      } } }
      : event.type === 'RESOLVED' || event.type === 'VOIDED'
        ? { ...event, resolution: { ...event.resolution, evidence: 'Public Jira outcome: ' + event.resolution.outcome } }
        : event);
    return { id, label: 'Release ' + (index + 1) + ' · ' + episode.c.site, attribution: episode.c.attribution, parameters, events };
  }).filter(slice => Buffer.byteLength(JSON.stringify(slice)) <= 300_000);
  await mkdir(root + 'eval/results', { recursive: true });
  await writeFile(root + 'eval/results/proof.json', JSON.stringify({
    ...fingerprint, ...temporal, results, counts, parameters, training: training.length,
    data: { doi: '10.5281/zenodo.15719919', attribution: 'Montgomery, Lüders and Maalej. CC BY 4.0.' },
    context: { model: cache.model, requestCount: predictions.size, usage: cache.usage ?? null },
    replayCount: slices.length >= 6 ? slices.length : 0,
    success: temporal.primary.ci !== null && temporal.primary.ci[1] < 0, created: new Date().toISOString(),
  }, null, 2) + '\n', { flag: 'wx' });
  if (slices.length >= 6) {
    await mkdir(root + 'eval/replay-slices', { recursive: true });
    for (const slice of slices) await writeFile(root + 'eval/replay-slices/' + slice.id + '.json', JSON.stringify(slice), { flag: 'wx' });
  }
}
await main().catch(error => { console.error((error as Error).message); process.exitCode = 1; });
