// CP-N1.4a — Script backfill-activity-days com banco em memória: dry-run não
// grava; apply grava; segunda execução não muda nada; contagens; fuso
// inválido → UTC; recorde nunca diminui; a API recalculando no meio vence.
// Rodar com: pnpm --filter @blendi/api test
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import mongoose from 'mongoose';

import { backfillActivityDays, parseScriptArgs, type BackfillDb } from './activityBackfill.service';
import { matches } from './nutritionTestFakes';

type Doc = Record<string, unknown>;

/** Subconjunto do driver: find, countDocuments e bulkWrite (updateOne com upsert, updateMany). */
class MemoryCollection {
  docs: Doc[] = [];
  writes = 0;
  /** Chamado antes de cada bulkWrite (para simular a API no meio). */
  beforeWrite: (() => void) | null = null;

  find(filter: Doc, options: { projection?: Doc } = {}): AsyncIterable<Doc> {
    const list = this.docs.filter(doc => matches(doc, filter)).map(doc => ({ ...doc }));
    void options;
    return (async function* () {
      yield* list;
    })();
  }

  async countDocuments(filter: Doc): Promise<number> {
    return this.docs.filter(doc => matches(doc, filter)).length;
  }

  private apply(doc: Doc, update: Doc): boolean {
    let changed = false;
    for (const [key, value] of Object.entries((update.$set as Doc | undefined) ?? {})) {
      if (doc[key] !== value) changed = true;
      doc[key] = value;
    }
    for (const key of Object.keys((update.$unset as Doc | undefined) ?? {})) {
      if (key in doc) changed = true;
      delete doc[key];
    }
    return changed;
  }

  async bulkWrite(operations: Doc[]) {
    this.beforeWrite?.();
    let modifiedCount = 0;
    let upsertedCount = 0;
    let matchedCount = 0;
    for (const operation of operations) {
      if (operation.updateMany) {
        const { filter, update } = operation.updateMany as { filter: Doc; update: Doc };
        for (const doc of this.docs.filter(item => matches(item, filter))) {
          matchedCount += 1;
          if (this.apply(doc, update)) modifiedCount += 1;
        }
        continue;
      }
      const { filter, update, upsert } = operation.updateOne as { filter: Doc; update: Doc; upsert?: boolean };
      const doc = this.docs.find(item => matches(item, filter));
      if (doc) {
        matchedCount += 1;
        if (this.apply(doc, update)) modifiedCount += 1;
      } else if (upsert) {
        this.docs.push({ _id: new mongoose.Types.ObjectId(), ...filter, ...((update.$setOnInsert as Doc | undefined) ?? {}) });
        upsertedCount += 1;
      }
    }
    this.writes += modifiedCount + upsertedCount;
    return { modifiedCount, upsertedCount, matchedCount };
  }
}

class MemoryDb implements BackfillDb {
  collections = new Map<string, MemoryCollection>();
  collection(name: string): MemoryCollection {
    if (!this.collections.has(name)) this.collections.set(name, new MemoryCollection());
    return this.collections.get(name) as MemoryCollection;
  }
  get writes(): number {
    return [...this.collections.values()].reduce((sum, collection) => sum + collection.writes, 0);
  }
}

// 08/12/2026 15:00 em São Paulo.
const NOW = new Date('2026-12-08T18:00:00Z');
const oid = () => new mongoose.Types.ObjectId();

function seed() {
  const db = new MemoryDb();
  const ana = oid(); // SP, streak de 3 (06, 07, 08) por fontes diferentes; recorde antigo 10
  const bia = oid(); // fuso inválido (UTC); um dia só, anteontem; gravado 4 (velho)
  const caio = oid(); // sem registro nenhum
  db.collection('users').docs.push(
    { _id: ana, timezone: 'America/Sao_Paulo', currentStreak: 1, longestStreak: 10 },
    { _id: bia, timezone: 'Mars/Olympus', currentStreak: 4, longestStreak: 4 },
    { _id: caio, timezone: 'America/Sao_Paulo', currentStreak: 0, longestStreak: 0 }
  );
  db.collection('food_logs').docs.push(
    { _id: oid(), userId: ana, localDate: '2026-12-08', status: 'skipped' }, // "Pulei", sem o campo
    { _id: oid(), userId: ana, localDate: '2026-12-01', streakEligible: false } // tardio: não conta
  );
  db.collection('hydration_logs').docs.push(
    { _id: oid(), userId: ana, localDate: '2026-12-07', createdAt: new Date('2026-12-07T12:00:00Z') },
    // Água antiga sem localDate: 06/12 22:00 em SP (07/12 01:00Z).
    { _id: oid(), userId: ana, createdAt: new Date('2026-12-07T01:00:00Z') }
  );
  db.collection('supplement_logs').docs.push({ _id: oid(), userId: bia, logDate: '2026-12-06' });
  db.collection('blend_logs').docs.push(
    // Blend antigo (sem localDate) em 06/12 SP; e um com localDate (o FoodLog dele é que conta).
    { _id: oid(), userId: ana, createdAt: new Date('2026-12-06T15:00:00Z') },
    { _id: oid(), userId: ana, localDate: '2026-11-20', createdAt: new Date('2026-11-20T15:00:00Z') }
  );
  return { db, ana, bia, caio };
}

const user = (db: MemoryDb, id: mongoose.Types.ObjectId) =>
  db.collection('users').docs.find(doc => String(doc._id) === String(id)) as Doc;
const daysOf = (db: MemoryDb, id: mongoose.Types.ObjectId) =>
  db
    .collection('activity_days')
    .docs.filter(doc => String(doc.userId) === String(id))
    .map(doc => doc.localDate)
    .sort();

describe('CP-N1.4a — backfill-activity-days', () => {
  it('argumentos: dry-run é o padrão', () => {
    assert.equal(parseScriptArgs([]).apply, false);
    assert.equal(parseScriptArgs(['--apply']).apply, true);
    assert.throws(() => parseScriptArgs(['--apply', '--dry-run']));
  });

  it('dry-run não grava nada e conta o que faria', async () => {
    const { db } = seed();
    const report = await backfillActivityDays(db, { apply: false, now: NOW });
    assert.equal(db.writes, 0);
    assert.deepEqual(report, {
      mode: 'dry-run',
      accountsRead: 3,
      accountsWithoutValidTimezone: 1,
      foodLogsMarked: 1,
      hydrationLogsMarked: 2,
      supplementLogsMarked: 1,
      activityDaysCreated: 4, // ana: 06, 07, 08; bia: 06
      streaksRecalculated: 2, // ana (1 → 3) e bia (4 → 0)
      streaksSkippedConcurrent: 0,
      failures: 0,
    });
    assert.equal(db.collection('activity_days').docs.length, 0);
  });

  it('apply grava; a segunda execução não muda nada', async () => {
    const { db, ana, bia, caio } = seed();
    const first = await backfillActivityDays(db, { apply: true, now: NOW });
    assert.equal(first.activityDaysCreated, 4);
    assert.equal(first.streaksRecalculated, 2);
    assert.equal(first.foodLogsMarked + first.hydrationLogsMarked + first.supplementLogsMarked, 4);

    assert.deepEqual(daysOf(db, ana), ['2026-12-06', '2026-12-07', '2026-12-08']);
    assert.deepEqual(daysOf(db, bia), ['2026-12-06']);
    assert.deepEqual(daysOf(db, caio), []);
    // Recorde nunca diminui (10 > 3).
    assert.deepEqual(
      { current: user(db, ana).currentStreak, longest: user(db, ana).longestStreak, last: user(db, ana).lastStreakDate },
      { current: 3, longest: 10, last: '2026-12-08' }
    );
    // bia: último dia ativo é anteontem → 0 (o recorde 4 fica).
    assert.deepEqual(
      { current: user(db, bia).currentStreak, longest: user(db, bia).longestStreak, last: user(db, bia).lastStreakDate },
      { current: 0, longest: 4, last: '2026-12-06' }
    );
    // O tardio continua não elegível; os antigos foram marcados.
    const foods = db.collection('food_logs').docs;
    assert.deepEqual(foods.map(doc => doc.streakEligible), [true, false]);

    const writes = db.writes;
    const second = await backfillActivityDays(db, { apply: true, now: NOW });
    assert.equal(db.writes, writes);
    assert.deepEqual(
      {
        marked: second.foodLogsMarked + second.hydrationLogsMarked + second.supplementLogsMarked,
        days: second.activityDaysCreated,
        streaks: second.streaksRecalculated,
        failures: second.failures,
      },
      { marked: 0, days: 0, streaks: 0, failures: 0 }
    );
  });

  it('recorde recalculado pelo histórico quando é maior que o gravado', async () => {
    const db = new MemoryDb();
    const id = oid();
    db.collection('users').docs.push({ _id: id, timezone: 'America/Sao_Paulo', currentStreak: 0, longestStreak: 1 });
    for (const day of ['2026-11-01', '2026-11-02', '2026-11-03', '2026-11-04']) {
      db.collection('food_logs').docs.push({ _id: oid(), userId: id, localDate: day });
    }
    await backfillActivityDays(db, { apply: true, now: NOW });
    assert.equal(user(db, id).longestStreak, 4);
    assert.equal(user(db, id).currentStreak, 0);
  });

  it('ActivityDay que a API já criou entra no cálculo', async () => {
    const db = new MemoryDb();
    const id = oid();
    db.collection('users').docs.push({ _id: id, timezone: 'America/Sao_Paulo', currentStreak: 1, longestStreak: 1, streakRevision: 3 });
    db.collection('activity_days').docs.push({ _id: oid(), userId: id, localDate: '2026-12-08' });
    db.collection('food_logs').docs.push({ _id: oid(), userId: id, localDate: '2026-12-07' });
    await backfillActivityDays(db, { apply: true, now: NOW });
    assert.equal(user(db, id).currentStreak, 2);
  });

  it('a API recalculou no meio (streakRevision mudou) → o valor da API fica', async () => {
    const db = new MemoryDb();
    const id = oid();
    db.collection('users').docs.push({ _id: id, timezone: 'America/Sao_Paulo', currentStreak: 0, longestStreak: 0 });
    db.collection('food_logs').docs.push({ _id: oid(), userId: id, localDate: '2026-12-08' });
    const users = db.collection('users');
    users.beforeWrite = () => {
      // A API gravou entre a leitura e a escrita do script.
      Object.assign(users.docs[0] as Doc, { currentStreak: 7, streakRevision: 1 });
    };
    const report = await backfillActivityDays(db, { apply: true, now: NOW });
    assert.equal(report.streaksSkippedConcurrent, 1);
    assert.equal(report.streaksRecalculated, 0);
    assert.equal(user(db, id).currentStreak, 7);
  });
});
