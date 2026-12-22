import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const root = fileURLToPath(new URL('.', import.meta.url));
export default defineConfig({
  root,
  base: './',
  build: { outDir: 'dist', emptyOutDir: true },
  server: { host: '127.0.0.1', port: Number(process.env.ODDS_UI_PORT ?? 5187), strictPort: true },
  esbuild: { jsx: 'automatic' },
});
