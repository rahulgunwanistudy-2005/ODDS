import { randomUUID } from 'node:crypto';
import { strict as a } from 'node:assert';
import { test } from 'node:test';
import mysql from 'mysql2/promise';
import type { ResultSetHeader, RowDataPacket } from 'mysql2';
import { DAY, publicView, reduceLedger, resolveIssue } from '@odds/engine';
import type { Question } from '@odds/engine';
import { migrations } from './schema.ts';
import { Store } from './store.ts';

test('production migrations, private forecasts, racing writes, dedupe, scores and installation credit claims', async () => {
  const connection = { host: '127.0.0.1', port: Number(process.env.ODDS_TEST_SQL_PORT ?? 4407), user: 'root' };
  const bootstrap = await mysql.createConnection(connection);
  const database = 'odds_test_' + randomUUID().replaceAll('-', '');
  await bootstrap.query('CREATE DATABASE ' + database);
  const pool = mysql.createPool({ ...connection, database, connectionLimit: 8 });
  const store = new Store({
    async execute<T>(sql: string, args: (string | number | null)[]) {
      a.doesNotMatch(sql, /\b(LIMIT|OFFSET)\s+\?/i, 'Forge SQL rejects bound limits');
      const [rows] = await pool.execute(sql, args);
      return { rows: Array.isArray(rows) ? rows as T[] : [], affected: Array.isArray(rows) ? 0 : (rows as ResultSetHeader).affectedRows };
    },
  });
  try {
    for (const sql of Object.values(migrations)) { await pool.query(sql); await pool.query(sql); }
    const [probe] = await pool.query<RowDataPacket[]>('SELECT ROW_NUMBER() OVER () AS n FROM (SELECT 1) t');
    a.equal(Number(probe[0].n), 1);
    const at = DAY * 20;
    const q: Question = { id: randomUUID(), kind: 'EPIC_BY_DATE', projectId: '1000', timezone: 'UTC',
      subject: { type: 'issue', id: '10001', key: 'ODDS-1', title: 'Existing work' },
      createdBy: 'system', createdAt: at, pinnedDeadline: at + DAY };
    await store.open(q);
    const duplicate = await store.open({ ...q, id: randomUUID(), pinnedDeadline: at + 2 * DAY });
    a.equal(duplicate.id, q.id);
    a.equal(duplicate.pinnedDeadline, q.pinnedDeadline);
    a.deepEqual((await store.list({ projectId: '1000', limit: 15 })).map(item => item.id), [q.id]);
    a.deepEqual(await store.list({ projectId: '1000', cursor: q.id, limit: 15 }), []);
    const people = await Promise.all(['one', 'two', 'three', 'admin'].map(account => store.actor(account)));
    a.equal(await store.actor('one'), people[0]);
    a.notEqual(people[0], 'one');
    async function vote(id: string, p: number) {
      return store.append(q.id, 'forecast:' + id, () => ({ type: 'FORECAST', kind: 'human', at: at + 1, p, forecasterId: id, reason: 'private reason' }));
    }
    const writes = await Promise.all([vote(people[0], .9), vote(people[0], .9), vote(people[1], .2)]);
    a.equal(writes.filter(Boolean).length, 2);
    const hidden = publicView(await store.events(q.id), people[3]);
    a.equal(hidden.current, null);
    a.equal(hidden.own, null);
    a.equal(publicView(await store.events(q.id), people[0]).own?.reason, 'private reason');
    await vote(people[2], .55);
    const visible = publicView(await store.events(q.id), people[3]);
    a.equal(visible.current?.humanCount, 3);
    a.equal(JSON.stringify(visible).includes('private reason'), false);
    const resolution = resolveIssue(q, q.pinnedDeadline, { doneAtDeadline: true })!;
    const outcomes = await Promise.all(Array.from({length: 4}, () => store.append(q.id, 'resolved:done', events =>
      reduceLedger(events).resolution ? null : { type: 'RESOLVED', at: resolution.at, resolution })));
    a.equal(outcomes.filter(Boolean).length, 1);
    await store.score(q);
    await store.score(q);
    a.equal((await store.scores(q.id)).length, 3);
    const claims = await Promise.all(Array.from({length: 4}, () => store.budget('2026-12', 40, 100)));
    a.equal(claims.filter(Boolean).length, 2);
    a.equal(await store.credits('2026-12'), 80);
    a.equal(await store.claimReality(q.id, at, people[0], 'reviewed', at), true);
    a.equal(await store.claimReality(q.id, at, people[1], 'other reason', at), false);
    await store.finishReality(q.id, at, 'held');
    a.equal(await store.reality(q.id, at), 'held');
  } finally {
    await pool.end();
    await bootstrap.query('DROP DATABASE ' + database);
    await bootstrap.end();
  }
});
