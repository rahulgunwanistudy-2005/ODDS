import { validate } from '@forge/manifest';

// Only used by local schema validation. Deploy requires an ID assigned by Atlassian.
process.env.ODDS_FORGE_APP_ID ??= 'ari:cloud:ecosystem::app/00000000-0000-4000-8000-000000000000';
const result = await validate(false, 'manifest.yml');
for (const error of result.errors ?? []) console.error(error.level + ' ' + error.message);
if (!result.success) process.exitCode = 1;
else console.log('Forge manifest passed local validation.');
