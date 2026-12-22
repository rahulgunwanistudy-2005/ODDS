import { readFile, rename, writeFile } from 'node:fs/promises';
import { modelSchema } from '../../../src/contracts.ts';
import { registration } from './registration.ts';

type Requests = {
  preregistration: string; inputSha256: string; protocolSha256: string; promptSha256: string;
  model: 'claude-haiku-5-5'; system: string; requests: Record<string, string>;
};
type Cache = Omit<Requests, 'requests' | 'system'> & {
  responses: Record<string, ReturnType<typeof modelSchema.parse>>;
  usage: { input: number; output: number; calls: number; reservedUsd: number };
};
const asleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

async function main() {
  const [input, output, maxSpend] = process.argv.slice(2);
  const budget = Number(maxSpend);
  const token = process.env.ANTHROPIC_API_KEY;
  if (!input || !output || !Number.isFinite(budget) || budget <= 0 || !token) {
    throw new Error('Usage: ANTHROPIC_API_KEY=<key> npm run evaluate:context -- <requests.json> <cache.json> <maximum-usd>');
  }
  const preregistration = await registration();
  const { requests, system, ...identity } = JSON.parse(await readFile(input, 'utf8')) as Requests;
  if (identity.preregistration !== preregistration || identity.model !== 'claude-haiku-5-5') throw new Error('Request file does not match the committed evaluation.');
  let cache: Cache;
  try { cache = JSON.parse(await readFile(output, 'utf8')); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    cache = { ...identity, responses: {}, usage: { input: 0, output: 0, calls: 0, reservedUsd: 0 } };
  }
  for (const [key, value] of Object.entries(identity)) {
    if (cache[key as keyof Cache] !== value) throw new Error('Cache identity mismatch: ' + key);
  }
  const checkpoint = async () => {
    await writeFile(output + '.tmp', JSON.stringify(cache));
    await rename(output + '.tmp', output);
  };
  for (const [key, evidence] of Object.entries(requests)) {
    if (Object.hasOwn(cache.responses, key)) continue;
    const reserved = ((Buffer.byteLength(evidence + system) + 1024) * .5 + 700 * 2.5) / 1_000_000;
    let prediction: ReturnType<typeof modelSchema.parse> | undefined;
    for (let attempt = 0; attempt < 2; attempt++) {
      if (cache.usage.reservedUsd + reserved > budget) throw new Error('Evaluation reached its explicit USD limit. Completed requests have been checkpointed.');
      cache.usage.reservedUsd += reserved;
      cache.usage.calls++;
      await checkpoint();
      const response = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST', headers: { 'x-api-key': token, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
        body: JSON.stringify({ model: identity.model, system, max_tokens: 700, messages: [{ role: 'user', content: evidence }] }),
        signal: AbortSignal.timeout(45_000),
      });
      if (response.status === 429 || response.status >= 500) {
        const raw = response.headers.get('retry-after');
        const ms = raw === null ? 1000 : Number(raw) * 1000;
        if (attempt || !Number.isFinite(ms) || ms > 20_000) throw new Error('Context endpoint temporarily unavailable; resume from the checkpoint.');
        await asleep(Math.max(500, ms));
        continue;
      }
      if (!response.ok) throw new Error('Claude Messages API returned HTTP ' + response.status);
      const output = await response.json() as { content: { type: string; text?: string }[]; usage: { input_tokens: number; output_tokens: number } };
      cache.usage.input += output.usage.input_tokens;
      cache.usage.output += output.usage.output_tokens;
      const text = output.content.filter(part => part.type === 'text').map(part => part.text ?? '').join('');
      try { prediction = modelSchema.parse(JSON.parse(text)); break; }
      catch { await checkpoint(); }
    }
    cache.responses[key] = prediction ?? { p: .5, abstain: true, drivers: [] };
    await checkpoint();
  }
}

await main().catch(error => { console.error((error as Error).message); process.exitCode = 1; });
