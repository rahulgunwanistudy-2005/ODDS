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
