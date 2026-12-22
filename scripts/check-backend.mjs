import { readFile } from 'node:fs/promises';

// Node and Forge's bundler apply the same default-import rules to CommonJS packages in a module project.
// Loading the built backend catches import mistakes that type checks and bundling both accept.
const manifest = await readFile('manifest.yml', 'utf8');
const handlers = [...manifest.matchAll(/handler: index\.(\w+)/g)].map(match => match[1]);
// Packages only need the runtime global to exist while loading. No handler runs here.
globalThis.__forge_runtime__ = { proxy: {}, contextAri: '', aaid: '', tracing: {} };
const backend = await import('../src/index.js');
const missing = handlers.filter(name => typeof backend[name] !== 'function');
if (!handlers.length || missing.length) {
  console.error('Missing backend handlers: ' + (missing.join(', ') || 'none found in the manifest'));
  process.exitCode = 1;
} else console.log('Backend loaded with ' + handlers.length + ' handlers.');
