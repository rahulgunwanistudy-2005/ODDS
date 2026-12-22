import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { reduceLedger, timeAverage } from '@odds/engine';
import type { ForecasterKind, LedgerEvent, NewEvent, Performance, Question } from '@odds/engine';
import type { Settings } from '../contracts.ts';

export type DriverResult<T> = { rows: T[]; affected: number };
export interface Database {
  execute<T>(query: string, args: (string | number | null)[]): Promise<DriverResult<T>>;
}
type Json = string | object;
const parse = <T>(value: Json): T => (typeof value === 'string' ? JSON.parse(value) : value) as T;
const uuid = (id: string) => id.replaceAll('-', '');
export type Profile = { id: string; kind: ForecasterKind; label: string; opted_in: number | boolean; declared_by: string | null };
export type Scored = { forecaster_id: string; brier: number; log_loss: number; p: number; y: 0 | 1 };

export class Store {
  private readonly db: Database;
  constructor(db: Database) { this.db = db; }

  async get<T>(key: string): Promise<T | null> {
    const { rows } = await this.db.execute<{ body: Json }>('SELECT body FROM odds_state WHERE item_key=?', [key]);
    return rows[0] ? parse<T>(rows[0].body) : null;
  }
  async put(key: string, value: unknown) {
    await this.db.execute('INSERT INTO odds_state (item_key,body) VALUES (?,?) ON DUPLICATE KEY UPDATE body=VALUES(body)', [key, JSON.stringify(value)]);
  }
  async claim(key: string, value: unknown) {
    return (await this.db.execute('INSERT IGNORE INTO odds_state (item_key,body) VALUES (?,?)', [key, JSON.stringify(value)])).affected === 1;
  }
  async release(key: string) {
    await this.db.execute('DELETE FROM odds_state WHERE item_key=?', [key]);
  }
  async actor(accountId: string) {
    const key = 'installation-salt';
    let salt = await this.get<{ value: string }>(key);
    if (!salt) {
      await this.claim(key, { value: randomBytes(32).toString('hex') });
      salt = await this.get<{ value: string }>(key);
    }
    if (!salt) throw new Error('Installation salt unavailable');
    return createHmac('sha256', salt.value).update(accountId).digest('hex');
  }
  async settings(projectId: string): Promise<Settings | null> {
    const { rows } = await this.db.execute<{ settings: Json }>('SELECT settings FROM odds_project WHERE project_id=?', [projectId]);
    return rows[0] ? parse(rows[0].settings) : null;
  }
  async projects(): Promise<Settings[]> {
    const {rows} = await this.db.execute<{ settings: Json }>('SELECT settings FROM odds_project WHERE enabled=TRUE ORDER BY project_id', []);
    return rows.map(row => parse(row.settings));
  }
  async saveSettings(settings: Settings) {
    await this.db.execute('INSERT INTO odds_project (project_id,enabled,settings) VALUES (?,?,?) ON DUPLICATE KEY UPDATE enabled=VALUES(enabled),settings=VALUES(settings)',
      [settings.projectId, Number(settings.enabled), JSON.stringify(settings)]);
  }

  async question(id: string): Promise<Question | null> {
    const { rows } = await this.db.execute<{ definition: Json }>('SELECT definition FROM question WHERE id=UNHEX(?)', [uuid(id)]);
    return rows[0] ? parse(rows[0].definition) : null;
  }
  async list(filter: { projectId?: string; subjectId?: string; versionId?: string; cursor?: string; limit?: number } = {}): Promise<Question[]> {
    const clauses: string[] = [];
    const args: (number | string)[] = [];
    for (const [column, value] of [
      ['project_id', filter.projectId], ['subject_id', filter.subjectId], ['version_id', filter.versionId],
    ] as const) {
      if (value) { clauses.push(column + '=?'); args.push(value); }
    }
    if (filter.cursor) { clauses.push('id>UNHEX(?)'); args.push(uuid(filter.cursor)); }
    // Forge SQL rejects a bound LIMIT, so only a bounded integer is written into the statement.
    const limit = Math.max(1, Math.min(500, Math.trunc(filter.limit ?? 100) || 1));
    const {rows} = await this.db.execute<{ definition: Json }>(
      'SELECT definition FROM question' + (clauses.length ? ' WHERE ' + clauses.join(' AND ') : '') + ' ORDER BY id LIMIT ' + limit, args);
    return rows.map(row => parse(row.definition));
  }
  async open(question: Question): Promise<Question> {
    const identity = [question.kind, question.subject.id, question.versionId ?? ''];
    if (question.kind === 'AGENT_COMMIT' || question.kind === 'MANUAL') identity.push(String(question.pinnedDeadline), question.createdBy);
    const origin = identity.join('/');
    await this.db.execute('INSERT IGNORE INTO question (id,kind,subject_id,version_id,project_id,origin_key,deadline,created_at,definition) VALUES (UNHEX(?),?,?,?,?,?,?,?,?)',
      [uuid(question.id), question.kind, question.subject.id, question.versionId ?? '', question.projectId, origin, question.pinnedDeadline, question.createdAt, JSON.stringify(question)]);
    const {rows} = await this.db.execute<{ definition: Json }>(
      'SELECT definition FROM question WHERE origin_key=?', [origin]);
    if (!rows[0]) throw new Error('Question creation did not persist');
    const stored = parse<Question>(rows[0].definition);
    await this.append(stored.id, 'opened', events => events.length ? null : ({ type: 'QUESTION_OPENED', at: stored.createdAt, question: stored }));
    return stored;
  }
  async events(id: string): Promise<LedgerEvent[]> {
    const events: LedgerEvent[] = [];
    let cursor = 0;
    for (;;) {
      const {rows} = await this.db.execute<{ seq: number; body: Json }>(
        'SELECT seq,body FROM ledger WHERE question_id=UNHEX(?) AND seq>? ORDER BY seq LIMIT 400', [uuid(id), cursor]);
      for (const row of rows) events.push({ ...parse<NewEvent>(row.body), seq: Number(row.seq) });
      if (rows.length < 400) return events;
      cursor = Number(rows[rows.length - 1].seq);
    }
  }
  async append(id: string, dedupe: string, build: (events: readonly LedgerEvent[]) => NewEvent | null): Promise<boolean> {
    for (let retry = 0; retry < 6; retry++) {
      const events = await this.events(id);
      const event = build(events);
      if (!event) return false;
      const seq = (events.at(-1)?.seq ?? 0) + 1;
      const result = await this.db.execute('INSERT IGNORE INTO ledger (question_id,seq,at_ms,type,dedupe,body) VALUES (UNHEX(?),?,?,?,?,?)',
        [uuid(id), seq, event.at, event.type, dedupe, JSON.stringify(event)]);
      if (result.affected === 1) return true;
      const duplicate = await this.db.execute('SELECT seq FROM ledger WHERE question_id=UNHEX(?) AND dedupe=?', [uuid(id), dedupe]);
      if (duplicate.rows.length) return false;
    }
    throw new Error('Concurrent forecast updates. Retry the operation.');
  }
  async profile(id: string): Promise<Profile | null> {
    const {rows} = await this.db.execute<Profile>('SELECT id,kind,label,opted_in,declared_by FROM forecaster WHERE id=?', [id]);
    return rows[0] ?? null;
  }
  async saveProfile(profile: Profile) {
    await this.db.execute(`INSERT INTO forecaster (id,kind,label,opted_in,declared_by) VALUES (?,?,?,?,?)
      ON DUPLICATE KEY UPDATE label=VALUES(label),opted_in=VALUES(opted_in)`,
      [profile.id, profile.kind, profile.label, Number(profile.opted_in), profile.declared_by]);
  }
  async profiles(): Promise<Profile[]> {
    const {rows} = await this.db.execute<Profile>(
      "SELECT id,kind,label,opted_in,declared_by FROM forecaster WHERE opted_in OR kind<>'human' ORDER BY id LIMIT 300", []);
    return rows;
  }
  async performance(id: string, at: number): Promise<Performance | undefined> {
    const {rows} = await this.db.execute<{ n: number; brier: number | null }>(
      'SELECT COUNT(*) AS n, AVG(brier) AS brier FROM forecaster_score WHERE forecaster_id=? AND outcome_at<?', [id, at]);
    const row = rows[0];
    return row?.brier == null ? undefined : { n: Number(row.n), brier: Number(row.brier) };
  }
  async scores(questionId: string): Promise<Scored[]> {
    const {rows} = await this.db.execute<Scored>(
      'SELECT forecaster_id,brier,log_loss,p,y FROM forecaster_score WHERE question_id=UNHEX(?)', [uuid(questionId)]);
    return rows;
  }
  async score(question: Question) {
    const events = await this.events(question.id);
    const resolution = reduceLedger(events).resolution;
    const marker = 'scored:' + question.id;
    const prior = await this.get<{ at: number; outcome: string }>(marker);
    if (prior && resolution && prior.at === resolution.at && prior.outcome === resolution.outcome) return;
    if (!resolution || resolution.outcome === 'VOID') {
      await this.db.execute('DELETE FROM forecaster_score WHERE question_id=UNHEX(?)', [uuid(question.id)]);
      if (resolution) await this.put(marker, { at: resolution.at, outcome: resolution.outcome });
      else if (prior) await this.release(marker);
      return;
    }
    const votes = new Map<string, { at: number; p: number }[]>();
    let active = true;
    for (const event of [...events].sort((a,b) => a.at - b.at || a.seq - b.seq)) {
      if (event.type === 'RESOLVED' || event.type === 'VOIDED') active = false;
      if (event.type === 'REOPENED') active = true;
      if (event.type !== 'FORECAST' || !active || event.at >= resolution.at) continue;
      const points = votes.get(event.forecasterId) ?? [];
      points.push({ at: event.at, p: event.p });
      votes.set(event.forecasterId, points);
    }
    const y = resolution.outcome === 'YES' ? 1 : 0;
    for (const [id, points] of votes) {
      points.sort((a, b) => a.at - b.at);
      const score = timeAverage(points, question.createdAt, resolution.at, y);
      if (!score) continue;
      await this.db.execute(`INSERT INTO forecaster_score (question_id,forecaster_id,outcome_at,brier,log_loss,p,y)
        VALUES (UNHEX(?),?,?,?,?,?,?) ON DUPLICATE KEY UPDATE outcome_at=VALUES(outcome_at),brier=VALUES(brier),
        log_loss=VALUES(log_loss),p=VALUES(p),y=VALUES(y)`,
        [uuid(question.id), id, resolution.at, score.brier, score.logLoss, points.at(-1)!.p, y]);
    }
    await this.put(marker, { at: resolution.at, outcome: resolution.outcome });
  }
  async reality(id: string, since: number) {
    const {rows} = await this.db.execute<{ state: string }>(
      'SELECT state FROM reality_check WHERE question_id=UNHEX(?) AND raised_at=?', [uuid(id), since]);
    return rows[0]?.state ?? null;
  }
  async claimReality(id: string, since: number, actor: string, note: string, at: number) {
    return (await this.db.execute('INSERT IGNORE INTO reality_check (question_id,raised_at,state,actor,note,acted_at) VALUES (UNHEX(?),?,?,?,?,?)',
      [uuid(id), since, 'applying', actor, note, at])).affected === 1;
  }
  async finishReality(id: string, since: number, state: string) {
    await this.db.execute('UPDATE reality_check SET state=? WHERE question_id=UNHEX(?) AND raised_at=?', [state, uuid(id), since]);
  }
  async releaseReality(id: string, since: number) {
    await this.db.execute("DELETE FROM reality_check WHERE question_id=UNHEX(?) AND raised_at=? AND state='applying'", [uuid(id), since]);
  }
  async audit(actor: string, action: string, target: string, detail: object) {
    await this.db.execute('INSERT INTO audit_event (id,at_ms,actor,action,target,detail) VALUES (UNHEX(?),?,?,?,?,?)',
      [uuid(randomUUID()), Date.now(), actor, action, target, JSON.stringify(detail)]);
  }
  async credits(month: string): Promise<number> {
    const {rows} = await this.db.execute<{ reserved: number }>('SELECT reserved FROM ai_budget WHERE month=?', [month]);
    return Number(rows[0]?.reserved ?? 0);
  }
  async budget(month: string, reservation: number, limit: number): Promise<boolean> {
    await this.db.execute('INSERT IGNORE INTO ai_budget (month,reserved) VALUES (?,0)', [month]);
    return (await this.db.execute('UPDATE ai_budget SET reserved=reserved+? WHERE month=? AND reserved+?<=?',
      [reservation, month, reservation, limit])).affected === 1;
  }
}
