// CP-N0.4 — Contador genérico de cotas (UsageCounter): limite, concorrência,
// devolução, virada de dia/semana no fuso da conta, lifetime e renovação.
// Sem banco: UsageCounter falso em memória que reproduz o índice único
// (E11000) e a corrida entre a busca e a inserção do upsert.
// Rodar com: pnpm --filter @blendi/api test
import assert from 'node:assert/strict';
import { before, beforeEach, describe, it, mock } from 'node:test';
import mongoose from 'mongoose';

type Doc = { userId: string; key: string; periodKey: string; count: number; expiresAt?: Date };
type Filter = { userId: string; key: string; periodKey: string; count?: { $lt?: number; $gt?: number } };

let docs: Doc[] = [];

const tick = () => new Promise(resolve => setImmediate(resolve));

function sameIdentity(doc: Doc, filter: Filter): boolean {
  return String(doc.userId) === String(filter.userId) && doc.key === filter.key && doc.periodKey === filter.periodKey;
}

function matches(doc: Doc, filter: Filter): boolean {
  if (!sameIdentity(doc, filter)) return false;
  if (filter.count?.$lt !== undefined && !(doc.count < filter.count.$lt)) return false;
  if (filter.count?.$gt !== undefined && !(doc.count > filter.count.$gt)) return false;
  return true;
}

function query<T>(run: () => Promise<T>) {
  const chain = { select: () => chain, lean: () => chain, exec: run };
  return chain;
}

const FakeUsageCounterModel = {
  findOne: (filter: Filter) => query(async () => {
    await tick();
    const doc = docs.find(candidate => sameIdentity(candidate, filter));
    return doc ? { ...doc } : null;
  }),
  findOneAndUpdate: (
    filter: Filter,
    update: { $inc: { count: number }; $setOnInsert?: { expiresAt: Date } },
    options: { upsert?: boolean },
  ) => query(async () => {
    // Busca e escrita separadas por um tick: dois upserts do primeiro
    // registro do período podem ver "não existe" ao mesmo tempo (como no Mongo).
    await tick();
    const found = docs.find(candidate => matches(candidate, filter));
    if (found) {
      found.count += update.$inc.count;
      return { ...found };
    }
    if (!options.upsert) return null;
    await tick();
    if (docs.some(candidate => sameIdentity(candidate, filter))) {
      throw Object.assign(new Error('E11000 duplicate key error'), { code: 11000 });
    }
    const created: Doc = {
      userId: String(filter.userId),
      key: filter.key,
      periodKey: filter.periodKey,
      count: update.$inc.count,
      ...(update.$setOnInsert && { expiresAt: update.$setOnInsert.expiresAt }),
    };
    docs.push(created);
    return { ...created };
  }),
};

mock.module('../models/UsageCounter', {
  namedExports: { UsageCounterModel: FakeUsageCounterModel, USAGE_COUNTER_RETENTION_DAYS: 60 },
});

type Service = typeof import('./usageQuota.service.js');
let service: Service;

before(async () => {
  service = await import('./usageQuota.service.js');
});

beforeEach(() => {
  docs = [];
});

const USER = new mongoose.Types.ObjectId().toHexString();
const SP = 'America/Sao_Paulo';
const AUCKLAND = 'Pacific/Auckland';

function food(now: Date, limit = 5, timeZone = SP) {
  return { userId: USER, key: 'food_ai' as const, period: 'day' as const, limit, timeZone, now };
}

describe('CP-N0.4 — consumeQuota', () => {
  it('respeita o limite e informa uso, restante e renovação', async () => {
    const now = new Date('2026-12-07T15:00:00Z'); // 12:00 em SP
    const results = [];
    for (let i = 0; i < 4; i += 1) results.push(await service.consumeQuota(food(now, 3)));

    assert.deepEqual(results.map(r => [r.allowed, r.used, r.remaining]), [
      [true, 1, 2],
      [true, 2, 1],
      [true, 3, 0],
      [false, 3, 0],
    ]);
    assert.equal(results[0].resetsAt?.toISOString(), '2026-12-08T03:00:00.000Z'); // meia-noite em SP
    assert.equal(results[0].periodKey, '2026-12-07');
  });

  it('20 consumos simultâneos com limite 5: exatamente 5 passam', async () => {
    const now = new Date('2026-12-07T15:00:00Z');
    const results = await Promise.all(Array.from({ length: 20 }, () => service.consumeQuota(food(now, 5))));
    assert.equal(results.filter(r => r.allowed).length, 5);
    assert.equal(docs.length, 1, 'um contador só (índice único)');
    assert.equal(docs[0].count, 5);
  });

  it('limite 0: nunca passa e não grava nada', async () => {
    const result = await service.consumeQuota(food(new Date('2026-12-07T15:00:00Z'), 0));
    assert.equal(result.allowed, false);
    assert.equal(docs.length, 0);
  });

  it('Infinity (decisão de quem chama, ex. Pro sem teto): sempre passa, mas conta', async () => {
    const now = new Date('2026-12-07T15:00:00Z');
    for (let i = 0; i < 7; i += 1) assert.equal((await service.consumeQuota(food(now, Infinity))).allowed, true);
    const status = await service.getQuotaStatus(food(now, Infinity));
    assert.equal(status.used, 7);
    assert.equal(status.remaining, null);
    assert.equal(status.limit, null);
  });

  it('período diferente do definido para a chave: lança (não abre um segundo contador)', async () => {
    await assert.rejects(
      service.consumeQuota({ ...food(new Date()), period: 'week' }),
      service.UsageQuotaPeriodMismatchError,
    );
  });

  it('dia e semana expiram 60 dias depois do fim do período; lifetime não expira', async () => {
    await service.consumeQuota(food(new Date('2026-12-07T15:00:00Z')));
    assert.equal(docs[0].expiresAt?.toISOString(), '2027-02-06T03:00:00.000Z');

    await service.consumeQuota({
      userId: USER, key: 'diet_import', period: 'lifetime', limit: 1, timeZone: SP, now: new Date(),
    });
    assert.equal(docs[1].periodKey, 'lifetime');
    assert.equal(docs[1].expiresAt, undefined);
  });
});

describe('CP-N0.4 — refundQuota', () => {
  it('devolve 1 e libera de novo; nunca fica negativo', async () => {
    const now = new Date('2026-12-07T15:00:00Z');
    await service.consumeQuota(food(now, 1));
    assert.equal((await service.consumeQuota(food(now, 1))).allowed, false);

    const refunded = await service.refundQuota(food(now, 1));
    assert.equal(refunded.used, 0);
    assert.equal((await service.consumeQuota(food(now, 1))).allowed, true);

    await service.refundQuota(food(now, 1));
    const again = await service.refundQuota(food(now, 1));
    assert.equal(again.used, 0);
    assert.equal(docs[0].count, 0);
  });

  it('devolução sem consumo no período: nada muda', async () => {
    const status = await service.refundQuota(food(new Date('2026-12-07T15:00:00Z')));
    assert.equal(status.used, 0);
    assert.equal(docs.length, 0);
  });
});

describe('CP-N0.4 — virada do período no fuso da conta', () => {
  it('dia em São Paulo: 23:59 conta em um dia, 00:00 em outro', async () => {
    const before = new Date('2026-12-08T02:59:00Z'); // 07/12 23:59 em SP
    const after = new Date('2026-12-08T03:00:00Z'); // 08/12 00:00 em SP
    await service.consumeQuota(food(before, 1));
    assert.equal((await service.consumeQuota(food(before, 1))).allowed, false);
    const next = await service.consumeQuota(food(after, 1));
    assert.equal(next.allowed, true);
    assert.equal(next.periodKey, '2026-12-08');
  });

  it('dia em Auckland (horário de verão, UTC+13): vira na meia-noite local', async () => {
    const before = new Date('2026-12-07T10:59:00Z'); // 07/12 23:59 NZDT
    const after = new Date('2026-12-07T11:00:00Z'); // 08/12 00:00 NZDT
    const first = await service.consumeQuota(food(before, 1, AUCKLAND));
    assert.equal(first.periodKey, '2026-12-07');
    assert.equal(first.resetsAt?.toISOString(), '2026-12-07T11:00:00.000Z');
    const next = await service.consumeQuota(food(after, 1, AUCKLAND));
    assert.equal(next.allowed, true);
    assert.equal(next.periodKey, '2026-12-08');
  });

  it('semana (segunda a domingo) em São Paulo e em Auckland', async () => {
    const photo = (now: Date, timeZone: string) => ({
      userId: USER, key: 'photo_ai' as const, period: 'week' as const, limit: 3, timeZone, now,
    });

    // Domingo 13/12 23:00 em SP → semana de 07/12; renova segunda 14/12 00:00 SP.
    const sunday = await service.consumeQuota(photo(new Date('2026-12-14T02:00:00Z'), SP));
    assert.equal(sunday.periodKey, '2026-12-07');
    assert.equal(sunday.resetsAt?.toISOString(), '2026-12-14T03:00:00.000Z');
    const monday = await service.consumeQuota(photo(new Date('2026-12-14T03:00:00Z'), SP));
    assert.equal(monday.periodKey, '2026-12-14');
    assert.equal(monday.used, 1);

    // Mesmo instante UTC (13/12 12:00Z) é domingo em SP e segunda em Auckland.
    const instant = new Date('2026-12-13T12:00:00Z');
    assert.equal((await service.getQuotaStatus(photo(instant, SP))).periodKey, '2026-12-07');
    const nz = await service.getQuotaStatus(photo(instant, AUCKLAND));
    assert.equal(nz.periodKey, '2026-12-14');
    assert.equal(nz.resetsAt?.toISOString(), '2026-12-20T11:00:00.000Z'); // segunda 21/12 00:00 NZDT
  });

  it('horário de verão no meio da semana: renovação na meia-noite local certa (Auckland, abril)', async () => {
    // NZ sai do horário de verão em 05/04/2026 (domingo): segunda 06/04 00:00 é UTC+12.
    const status = await service.getQuotaStatus({
      userId: USER, key: 'close_day_shake', period: 'week', limit: 1, timeZone: AUCKLAND,
      now: new Date('2026-04-01T00:00:00Z'),
    });
    assert.equal(status.periodKey, '2026-03-30');
    assert.equal(status.resetsAt?.toISOString(), '2026-04-05T12:00:00.000Z');
  });
});

describe('CP-N0.4 — lifetime e getQuotaStatus', () => {
  it('lifetime: limite vale para sempre, resetsAt null', async () => {
    const dietImport = (now: Date) => ({
      userId: USER, key: 'diet_import' as const, period: 'lifetime' as const, limit: 1, timeZone: SP, now,
    });
    assert.equal((await service.consumeQuota(dietImport(new Date('2026-12-07T12:00:00Z')))).allowed, true);
    const years = await service.consumeQuota(dietImport(new Date('2029-01-01T12:00:00Z')));
    assert.equal(years.allowed, false);
    assert.equal(years.resetsAt, null);
  });

  it('status "2 de 3" sem consumir', async () => {
    const now = new Date('2026-12-07T15:00:00Z');
    await service.consumeQuota(food(now, 3));
    await service.consumeQuota(food(now, 3));
    const status = await service.getQuotaStatus(food(now, 3));
    assert.deepEqual(
      { used: status.used, remaining: status.remaining, limit: status.limit },
      { used: 2, remaining: 1, limit: 3 },
    );
    assert.equal(docs[0].count, 2);
  });
});
