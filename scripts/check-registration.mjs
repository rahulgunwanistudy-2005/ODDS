import { readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';

let text;
try { text = await readFile('eval/results/proof.json', 'utf8'); }
catch (error) {
  if (error.code !== 'ENOENT') throw error;
}
if (text) {
  const result = JSON.parse(text);
  if (!/^[0-9a-f]{40}$/.test(result.preregistration)) throw new Error('Proof is missing a valid pre-registration commit.');
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8' });
  git('merge-base', '--is-ancestor', result.preregistration, 'HEAD');
  const protocol = git('show', result.preregistration + ':eval/PREREGISTRATION.md');
  const commitTime = Date.parse(git('show', '-s', '--format=%cI', result.preregistration));
  const recorded = Date.parse(result.created);
  if (!Number.isFinite(recorded) || recorded <= commitTime) throw new Error('The pre-registration must predate proof generation.');
  if (result.protocolSha256 !== createHash('sha256').update(protocol).digest('hex')) throw new Error('The registered protocol digest does not match.');
}
