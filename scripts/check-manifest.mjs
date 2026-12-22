import { validate } from '@forge/manifest';

const result = await validate(false, 'manifest.yml');
for (const error of result.errors ?? []) console.error(error.level + ' ' + error.message);
if (!result.success) process.exitCode = 1;
else console.log('Forge manifest passed local validation.');
