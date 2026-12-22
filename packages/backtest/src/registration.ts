import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

export const root = fileURLToPath(new URL('../../../', import.meta.url));
export const protocol = 'eval/PREREGISTRATION.md';
export const hash = (source: string | Buffer) => createHash('sha256').update(source).digest('hex');

export async function registration(file = protocol) {
  try {
    const git = (...args: string[]) => execFileSync('git', args, { cwd: root, stdio: ['ignore', 'pipe', 'ignore'] }).toString();
    const commit = git('log', '-1', '--format=%H', '--', file).trim();
    if (!/^[0-9a-f]{40}$/.test(commit)) throw new Error();
    const committed = git('show', commit + ':' + file);
    if (committed !== await readFile(root + file, 'utf8')) throw new Error();
    return commit;
  } catch { throw new Error('The exact protocol must be committed before generating any evaluation requests or results.'); }
}
