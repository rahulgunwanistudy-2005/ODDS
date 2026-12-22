import { migrationRunner, sql } from '@forge/sql';
import { migrations } from './schema.ts';
import { Store } from './store.ts';

export const store = new Store({
  async execute<T>(query: string, args: (string | number | null)[]) {
    const response = await sql.prepare<T>(query).bindParams(...args).execute();
    return { rows: Array.isArray(response.rows) ? response.rows : [], affected: Array.isArray(response.rows) ? 0 : Number((response.rows as {affectedRows?: number}).affectedRows ?? 0) };
  },
});

export async function migrate() {
  for (const [name, ddl] of Object.entries(migrations)) migrationRunner.enqueue('001_' + name, ddl);
  await migrationRunner.run();
}

// A new installation can receive its first request before the install event has created the tables.
export function missingTable(error: unknown) {
  const debug = (error as { context?: { debug?: { errno?: number; code?: string; message?: string } } } | null)?.context?.debug;
  return debug?.errno === 1146 || debug?.code === 'ER_NO_SUCH_TABLE' || /doesn't exist/i.test(debug?.message ?? '');
}
