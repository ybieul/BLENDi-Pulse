// CP-N1.3 — Os 3 scripts de correção de dados, com banco em memória:
// dry-run não grava; apply grava; segunda execução não muda nada; contagens
// certas; o script de índices apaga só os TTL das 3 coleções.
// Rodar com: pnpm --filter @blendi/api test
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it, mock } from 'node:test';

import { resolveDailyTargets, todayLocalDate } from '@blendi/shared';
import mongoose from 'mongoose';

import { recordTargetChange, type TargetUser } from './dailyTarget.service';
import {
  backfillHydrationLocalDate,
  backfillMacroTargets,
  dropHistoryTtlIndexes,
  parseScriptArgs,
  type MaintenanceCollection,
  type MaintenanceDb,
} from './historyMaintenance.service';
import { installNutritionFakes, matches, type FakeDb } from './nutritionTestFakes';

type Doc = Record<string, unknown>;

/** Coleção em memória com o subconjunto do driver que os scripts usam. */
class MemoryCollection {
  docs: Doc[] = [];
  indexList: Doc[] = [{ name: '_id_', key: { _id: 1 }, v: 2 }];
  writes = 0;
  exists = true;

  find(filter: Doc, options: { projection?: Doc; sort?: Doc } = {}): AsyncIterable<Doc> {
    const list = this.docs.filter(doc => matches(doc, filter));
    if (options.sort) list.sort((a, b) => String(a._id).localeCompare(String(b._id)));
    const projected = list.map(doc =>
      options.projection
        ? Object.fromEntries(Object.keys(options.projection).filter(key => key in doc).map(key => [key, doc[key]]))
        : { ...doc }
    );
    return (async function* () {
      yield* projected;
    })();
  }

  async bulkWrite(operations: Doc[]): Promise<{ modifiedCount: number }> {
    let modifiedCount = 0;
    for (const operation of operations) {
      const { filter, update } = (operation as { updateOne: { filter: Doc; update: { $set: Doc } } }).updateOne;
      const doc = this.docs.find(item => matches(item, filter));
      if (!doc) continue;
      const changed = Object.entries(update.$set).some(([key, value]) => doc[key] !== value);
      Object.assign(doc, update.$set);
      if (changed) modifiedCount += 1;
    }
    this.writes += modifiedCount;
    return { modifiedCount };
  }

  async indexes(): Promise<Doc[]> {
    if (!this.exists) throw Object.assign(new Error('ns does not exist'), { code: 26 });
    return this.indexList.map(index => ({ ...index }));
  }

  async dropIndex(name: string): Promise<void> {
    this.indexList = this.indexList.filter(index => index.name !== name);
  }
}

class MemoryDb implements MaintenanceDb {
  collections = new Map<string, MemoryCollection>();
  collection(name: string): MemoryCollection {
    if (!this.collections.has(name)) this.collections.set(name, new MemoryCollection());
    return this.collections.get(name) as MemoryCollection;
  }
}

const oid = () => new mongoose.Types.ObjectId();

describe('CP-N1.3 — argumentos dos scripts', () => {
  it('dry-run é o padrão; --apply grava; os dois juntos ou desconhecido é erro', () => {
    assert.equal(parseScriptArgs([]).apply, false);
    assert.equal(parseScriptArgs(['--dry-run']).apply, false);
    assert.equal(parseScriptArgs(['--apply']).apply, true);
    assert.throws(() => parseScriptArgs(['--apply', '--dry-run']));
    assert.throws(() => parseScriptArgs(['--aply']));
    assert.equal(parseScriptArgs(['--include-default-200'], ['--include-default-200']).flags.has('--include-default-200'), true);
  });
});

// ─── backfill-macro-targets ──────────────────────────────────────────────────

describe('CP-N1.3 — backfill-macro-targets', () => {
  let db: FakeDb;
  before(() => {
    db = installNutritionFakes();
  });
  after(() => mock.restoreAll());
  beforeEach(() => db.reset());

  function seed(): MemoryCollection {
    const users = new MemoryCollection();
    users.docs = [
      // sem carbo e sem gordura
      { _id: oid(), timezone: 'UTC', dailyCalorieTarget: 2000, dailyProteinTarget: 150 },
      // sem carbo, com gordura salva (o carbo usa a gordura salva)
      { _id: oid(), timezone: 'UTC', dailyCalorieTarget: 2000, dailyProteinTarget: 150, dailyFatTarget: 40 },
      // sem gordura, com carbo salvo
      { _id: oid(), timezone: 'UTC', dailyCalorieTarget: 2400, dailyProteinTarget: 180, dailyCarbTarget: 250 },
      // completa
      { _id: oid(), timezone: 'UTC', dailyCalorieTarget: 2200, dailyProteinTarget: 160, dailyCarbTarget: 230, dailyFatTarget: 70 },
      // carbo 200 do default, sem onboarding do corpo
      { _id: oid(), timezone: 'UTC', dailyCalorieTarget: 1800, dailyProteinTarget: 160, dailyCarbTarget: 200, dailyFatTarget: 60 },
      // carbo 200 escolhido depois do onboarding do corpo: nunca tocado
      {
        _id: oid(),
        timezone: 'UTC',
        dailyCalorieTarget: 1800,
        dailyProteinTarget: 160,
        dailyCarbTarget: 200,
        dailyFatTarget: 60,
        hasRealBodyProfile: true,
      },
      // dado quebrado: sem calorias
      { _id: oid(), timezone: 'UTC', dailyProteinTarget: 150 },
    ];
    return users;
  }

  it('dry-run conta e não grava nada', async () => {
    const users = seed();
    const before = JSON.stringify(users.docs);
    const report = await backfillMacroTargets(users as MaintenanceCollection, { apply: false, includeDefault200: true });
    assert.deepEqual(report, {
      mode: 'dry-run',
      accountsRead: 7,
      missingCarbs: 2,
      missingFat: 2,
      legacyDefaultCarbs: 1,
      toWrite: 4,
      written: 0,
      dailyTargetsRecorded: 0,
      failures: 1,
    });
    assert.equal(JSON.stringify(users.docs), before);
  });

  it('apply grava só o que falta (valores de resolveDailyTargets) e nunca troca valor salvo', async () => {
    const users = seed();
    const report = await backfillMacroTargets(users as MaintenanceCollection, { apply: true, includeDefault200: false });
    assert.equal(report.written, 3);
    assert.equal(report.legacyDefaultCarbs, 0);
    const [noBoth, savedFat, savedCarb, complete, legacy, chosen200] = users.docs;
    assert.equal(noBoth?.dailyFatTarget, 67);
    assert.equal(noBoth?.dailyCarbTarget, 199);
    assert.equal(savedFat?.dailyFatTarget, 40);
    assert.equal(savedFat?.dailyCarbTarget, resolveDailyTargets({ dailyCalorieTarget: 2000, dailyProteinTarget: 150, dailyFatTarget: 40 }).carbs);
    assert.equal(savedCarb?.dailyCarbTarget, 250);
    assert.equal(savedCarb?.dailyFatTarget, 80);
    assert.equal(complete?.dailyCarbTarget, 230);
    assert.equal(legacy?.dailyCarbTarget, 200, 'sem a opção, o 200 fica');
    assert.equal(chosen200?.dailyCarbTarget, 200);
  });

  it('--include-default-200: troca o 200 só de quem não fez o onboarding do corpo e regrava a meta de hoje', async () => {
    const users = seed();
    const report = await backfillMacroTargets(users as MaintenanceCollection, {
      apply: true,
      includeDefault200: true,
      onLegacyCarbReplaced: user => recordTargetChange(user as unknown as TargetUser, new Date()),
    });
    assert.equal(report.written, 4);
    assert.equal(report.dailyTargetsRecorded, 1);
    const legacy = users.docs[4];
    // (1800 − 640 − 540) ÷ 4 = 155
    assert.equal(legacy?.dailyCarbTarget, 155);
    assert.equal(users.docs[5]?.dailyCarbTarget, 200, 'quem fez o onboarding fica com o 200 escolhido');
    assert.equal(db.dailyTargets.length, 1);
    assert.equal(db.dailyTargets[0]?.carbs, 155);
    assert.equal(db.dailyTargets[0]?.localDate, todayLocalDate('UTC', new Date()));
  });

  it('segunda execução não muda nada', async () => {
    const users = seed();
    await backfillMacroTargets(users as MaintenanceCollection, { apply: true, includeDefault200: true });
    const snapshot = JSON.stringify(users.docs);
    const writesBefore = users.writes;
    const second = await backfillMacroTargets(users as MaintenanceCollection, { apply: true, includeDefault200: true });
    assert.equal(second.toWrite, 0);
    assert.equal(second.written, 0);
    assert.equal(users.writes, writesBefore);
    assert.equal(JSON.stringify(users.docs), snapshot);
  });

  it('conta do 200 cujo carbo derivado também dá 200: nada a fazer', async () => {
    const users = new MemoryCollection();
    // (1740 − 100×4 − 60×9) ÷ 4 = 200
    users.docs = [{ _id: oid(), timezone: 'UTC', dailyCalorieTarget: 1740, dailyProteinTarget: 100, dailyCarbTarget: 200, dailyFatTarget: 60 }];
    assert.equal(resolveDailyTargets({ dailyCalorieTarget: 1740, dailyProteinTarget: 100, dailyFatTarget: 60 }).carbs, 200);
    const report = await backfillMacroTargets(users as MaintenanceCollection, { apply: true, includeDefault200: true });
    assert.equal(report.toWrite, 0);
    assert.equal(report.legacyDefaultCarbs, 0);
  });
});

// ─── backfill-hydration-local-date ───────────────────────────────────────────

describe('CP-N1.3 — backfill-hydration-local-date', () => {
  function seed(): { db: MemoryDb; ids: Record<string, mongoose.Types.ObjectId> } {
    const db = new MemoryDb();
    const ids = { sp: oid(), akl: oid(), broken: oid(), gone: oid() };
    db.collection('users').docs = [
      { _id: ids.sp, timezone: 'America/Sao_Paulo' },
      { _id: ids.akl, timezone: 'Pacific/Auckland' },
      { _id: ids.broken, timezone: 'Mars/Olympus' },
    ];
    // 2026-12-08 16:00 UTC = 13:00 de 08/12 em SP = 05:00 de 09/12 em Auckland.
    const instant = new Date('2026-12-08T16:00:00Z');
    // 2026-12-09 01:30 UTC = 22:30 de 08/12 em SP.
    const lateSp = new Date('2026-12-09T01:30:00Z');
    db.collection('hydration_logs').docs = [
      { _id: oid(), userId: ids.sp, amountMl: 250, createdAt: instant },
      { _id: oid(), userId: ids.sp, amountMl: 250, createdAt: lateSp },
      { _id: oid(), userId: ids.akl, amountMl: 250, createdAt: instant },
      { _id: oid(), userId: ids.broken, amountMl: 250, createdAt: lateSp },
      { _id: oid(), userId: ids.gone, amountMl: 250, createdAt: lateSp },
      { _id: oid(), userId: ids.sp, amountMl: 250, createdAt: instant, localDate: '2026-12-07' },
      { _id: oid(), userId: ids.sp, amountMl: 250 },
    ];
    return { db, ids };
  }

  it('dry-run conta e não grava', async () => {
    const { db } = seed();
    const report = await backfillHydrationLocalDate(db, { apply: false, batchSize: 2 });
    assert.deepEqual(report, {
      mode: 'dry-run',
      logsWithoutLocalDate: 6,
      toWrite: 5,
      written: 0,
      logsUsingUtc: 2,
      accountsWithoutValidTimezone: 1,
      logsWithoutAccount: 1,
      failures: 1,
    });
    assert.equal(db.collection('hydration_logs').docs.filter(doc => doc.localDate !== undefined).length, 1);
  });

  it('apply: dia de createdAt no fuso atual da conta; sem fuso válido ou sem conta → UTC; o já gravado fica', async () => {
    const { db } = seed();
    const report = await backfillHydrationLocalDate(db, { apply: true, batchSize: 2 });
    assert.equal(report.written, 5);
    const dates = db.collection('hydration_logs').docs.map(doc => doc.localDate);
    assert.deepEqual(dates, ['2026-12-08', '2026-12-08', '2026-12-09', '2026-12-09', '2026-12-09', '2026-12-07', undefined]);
  });

  it('segunda execução não muda nada', async () => {
    const { db } = seed();
    await backfillHydrationLocalDate(db, { apply: true });
    const logs = db.collection('hydration_logs');
    const snapshot = JSON.stringify(logs.docs);
    const second = await backfillHydrationLocalDate(db, { apply: true });
    assert.equal(second.written, 0);
    assert.equal(second.toWrite, 0);
    assert.equal(JSON.stringify(logs.docs), snapshot);
  });
});

// ─── drop-history-ttl-indexes ────────────────────────────────────────────────

describe('CP-N1.3 — drop-history-ttl-indexes', () => {
  function seed(): MemoryDb {
    const db = new MemoryDb();
    db.collection('hydration_logs').indexList.push(
      // TTL com nome fora do padrão: achado pelo expireAfterSeconds, não pelo nome.
      { name: 'expira_agua', key: { createdAt: 1 }, expireAfterSeconds: 31_536_000 },
      { name: 'userId_1_createdAt_-1', key: { userId: 1, createdAt: -1 } },
      { name: 'userId_1_localDate_1', key: { userId: 1, localDate: 1 } }
    );
    db.collection('supplement_logs').indexList.push(
      { name: 'createdAt_1', key: { createdAt: 1 }, expireAfterSeconds: 31_536_000 },
      { name: 'userId_1_supplementId_1_logDate_1', key: { userId: 1, supplementId: 1, logDate: 1 }, unique: true }
    );
    db.collection('weekly_reports').indexList.push(
      { name: 'createdAt_1', key: { createdAt: 1 }, expireAfterSeconds: 7_776_000 },
      { name: 'userId_1_weekStartDate_1', key: { userId: 1, weekStartDate: 1 }, unique: true }
    );
    // Coleções que continuam com prazo: nunca são lidas nem tocadas.
    db.collection('xp_logs').indexList.push({ name: 'createdAt_1', key: { createdAt: 1 }, expireAfterSeconds: 7_776_000 });
    db.collection('notification_logs').indexList.push({ name: 'createdAt_1', key: { createdAt: 1 }, expireAfterSeconds: 259_200 });
    return db;
  }

  const names = (db: MemoryDb, collection: string) => db.collection(collection).indexList.map(index => index.name);

  it('dry-run lista os 3 TTL e não apaga nada', async () => {
    const db = seed();
    const report = await dropHistoryTtlIndexes(db, { apply: false });
    assert.deepEqual(
      report.indexes.map(item => [item.collection, item.name, item.expireAfterSeconds, item.dropped]),
      [
        ['hydration_logs', 'expira_agua', 31_536_000, false],
        ['supplement_logs', 'createdAt_1', 31_536_000, false],
        ['weekly_reports', 'createdAt_1', 7_776_000, false],
      ]
    );
    assert.ok(names(db, 'hydration_logs').includes('expira_agua'));
  });

  it('apply apaga só os TTL das 3 coleções; os outros índices e as outras coleções ficam', async () => {
    const db = seed();
    const report = await dropHistoryTtlIndexes(db, { apply: true });
    assert.equal(report.failures, 0);
    assert.ok(report.indexes.every(item => item.dropped));
    assert.deepEqual(names(db, 'hydration_logs'), ['_id_', 'userId_1_createdAt_-1', 'userId_1_localDate_1']);
    assert.deepEqual(names(db, 'supplement_logs'), ['_id_', 'userId_1_supplementId_1_logDate_1']);
    assert.deepEqual(names(db, 'weekly_reports'), ['_id_', 'userId_1_weekStartDate_1']);
    assert.deepEqual(names(db, 'xp_logs'), ['_id_', 'createdAt_1']);
    assert.deepEqual(names(db, 'notification_logs'), ['_id_', 'createdAt_1']);
  });

  it('segunda execução não acha nada; coleção que não existe não é erro', async () => {
    const db = seed();
    await dropHistoryTtlIndexes(db, { apply: true });
    db.collection('weekly_reports').exists = false;
    const second = await dropHistoryTtlIndexes(db, { apply: true });
    assert.deepEqual(second.indexes, []);
    assert.deepEqual(second.missingCollections, ['weekly_reports']);
  });
});
