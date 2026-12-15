// CP-N2.3 — POST /food-logs/copy (servidor Express real com o errorHandler;
// FoodLog, BlendLog, User e efeitos do dia em memória): dia inteiro, só uma
// refeição, logIds, "Pulei" fora, blend copiado sem efeitos de blend, grátis
// 403, janela, mesmo dia 400, teto de 100 tudo-ou-nada, idempotência (e
// corrida do mesmo lote), outra conta não vaza, streak/XP do dia de destino
// e 'copy' editável/apagável. Respostas conferidas com o schema do shared.
// Rodar com: pnpm --filter @blendi/api test
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, describe, it, mock } from 'node:test';

import {
  DAILY_FOOD_LOG_MAX,
  PLAN_PRO_REQUIRED_CODE,
  addDays,
  copyFoodLogsResponseSchema,
  todayLocalDate,
  type LocalDate,
} from '@blendi/shared';
import express from 'express';
import mongoose from 'mongoose';

import { errorHandler } from '../middlewares/errorHandler';
import { foodLogsRouter } from '../routes/foodLogs';
import { generateAccessToken } from '../services/auth.service';
import { deriveCopyClientRequestId } from '../services/foodLogCopy.service';
import { installNutritionFakes, type FakeDb } from '../services/nutritionTestFakes';

const SP = 'America/Sao_Paulo';
const SECRET_FOOD = 'Coxinha-Secreta-CP-N23';

let db: FakeDb;
let server: Server;
let baseUrl: string;
const logged: string[] = [];

type Doc = Record<string, unknown>;
let user: Doc & { _id: mongoose.Types.ObjectId };
let token: string;

function addUser(overrides: Doc = {}): { user: Doc & { _id: mongoose.Types.ObjectId }; token: string } {
  const created = {
    _id: new mongoose.Types.ObjectId(),
    timezone: SP,
    goal: 'Muscle',
    dailyCalorieTarget: 2000,
    dailyProteinTarget: 150,
    dailyHydrationTarget: 2500,
    blendCount: 3,
    isPro: true,
    ...overrides,
  };
  db.users.push({ ...created });
  return { user: created, token: generateAccessToken(String(created._id), 'cpn23@test.blendi.local') };
}

const today = (): LocalDate => todayLocalDate(SP, new Date());
const yesterday = (): LocalDate => addDays(today(), -1);

before(async () => {
  db = installNutritionFakes();
  for (const level of ['log', 'info', 'warn', 'error', 'debug'] as const) {
    mock.method(console, level, (...args: unknown[]) => {
      logged.push(args.map(arg => (typeof arg === 'string' ? arg : JSON.stringify(arg))).join(' '));
    });
  }
  const app = express();
  app.use(express.json({ limit: '1mb' }));
  app.use('/food-logs', foodLogsRouter);
  app.use(errorHandler);
  await new Promise<void>(resolve => {
    server = app.listen(0, '127.0.0.1', () => resolve());
  });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  await new Promise<void>(resolve => server.close(() => resolve()));
  mock.restoreAll();
});

beforeEach(() => {
  db.reset();
  logged.length = 0;
  ({ user, token } = addUser());
});

interface ApiResult {
  status: number;
  body: { success?: boolean; code?: string; data?: Doc } | null;
}

async function call(path: string, init: { method?: string; body?: unknown; auth?: string } = {}): Promise<ApiResult> {
  const res = await fetch(`${baseUrl}${path}`, {
    method: init.method ?? 'POST',
    headers: { Authorization: `Bearer ${init.auth ?? token}`, 'Content-Type': 'application/json' },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

const ITEM = { name: SECRET_FOOD, quantity: 100, unit: 'g', calories: 130, protein: 2.7, carbs: 28, fat: 0.3 };

function stored(overrides: Doc = {}): Doc & { _id: mongoose.Types.ObjectId } {
  const doc = {
    _id: new mongoose.Types.ObjectId(),
    userId: user._id,
    localDate: yesterday(),
    mealSlot: 'lunch',
    source: 'manual',
    status: 'eaten',
    items: [{ _id: new mongoose.Types.ObjectId(), ...ITEM }],
    totals: { calories: 130, protein: 2.7, carbs: 28, fat: 0.3 },
    clientRequestId: randomUUID(),
    streakEligible: true,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
  db.foodLogs.push(doc);
  return doc;
}

function copyBody(overrides: Doc = {}): Doc {
  return { fromDate: yesterday(), toDate: today(), clientRequestId: randomUUID(), ...overrides };
}

function copied(result: ApiResult) {
  const parsed = copyFoodLogsResponseSchema.safeParse(result.body?.data);
  assert.ok(parsed.success, JSON.stringify(parsed.success ? null : parsed.error.issues));
  return parsed.data;
}

const copiesOn = (localDate: LocalDate) => db.foodLogs.filter(doc => doc.source === 'copy' && doc.localDate === localDate);

describe('CP-N2.3 — POST /food-logs/copy: o que é copiado', () => {
  it('dia inteiro: eaten e deviated de qualquer origem; "Pulei" fica de fora', async () => {
    const lunch = stored({ mealSlot: 'lunch' });
    const deviated = stored({ mealSlot: 'dinner', status: 'deviated' });
    stored({ mealSlot: 'breakfast', status: 'skipped' });
    const result = await call('/food-logs/copy', { body: copyBody() });
    assert.equal(result.status, 201);
    const data = copied(result);
    assert.equal(data.count, 2);
    assert.deepEqual(
      data.foodLogs.map(log => log.copiedFromId).sort(),
      [String(lunch._id), String(deviated._id)].sort()
    );
    for (const log of data.foodLogs) {
      assert.equal(log.source, 'copy');
      assert.equal(log.localDate, today());
      assert.equal(log.blendLogId, null);
    }
    // Mesma refeição e status da origem; totais refeitos pelo servidor.
    const dinner = data.foodLogs.find(log => log.copiedFromId === String(deviated._id));
    assert.equal(dinner?.mealSlot, 'dinner');
    assert.equal(dinner?.status, 'deviated');
    assert.deepEqual(dinner?.totals, { calories: 130, protein: 2.7, carbs: 28, fat: 0.3 });
    // Origem intacta.
    assert.equal(db.foodLogs.filter(doc => doc.localDate === yesterday()).length, 3);
  });

  it('só uma refeição (mealSlot) e só logIds', async () => {
    stored({ mealSlot: 'lunch' });
    const dinner = stored({ mealSlot: 'dinner' });
    const breakfast = stored({ mealSlot: 'breakfast' });

    const meal = copied(await call('/food-logs/copy', { body: copyBody({ mealSlot: 'dinner' }) }));
    assert.deepEqual(meal.foodLogs.map(log => log.copiedFromId), [String(dinner._id)]);

    const byIds = copied(await call('/food-logs/copy', { body: copyBody({ logIds: [String(breakfast._id)] }) }));
    assert.deepEqual(byIds.foodLogs.map(log => log.copiedFromId), [String(breakfast._id)]);
  });

  it('nada a copiar: 201 com count 0, sem efeitos', async () => {
    stored({ status: 'skipped' });
    const result = await call('/food-logs/copy', { body: copyBody() });
    assert.equal(result.status, 201);
    assert.equal(copied(result).count, 0);
    assert.equal(db.activityDays.length, 0);
  });

  it('blend copiado vira "copy" com a parte bebida: sem BlendLog, blendCount, XP ou missão de blend', async () => {
    const blendLogId = new mongoose.Types.ObjectId();
    stored({
      source: 'blend',
      blendLogId,
      items: [{ _id: new mongoose.Types.ObjectId(), name: 'Blend', calories: 200, protein: 20, carbs: 20, fat: 4 }],
      totals: { calories: 200, protein: 20, carbs: 20, fat: 4 },
    });
    const blendLogsBefore = db.blendLogs.length;
    const data = copied(await call('/food-logs/copy', { body: copyBody() }));
    assert.equal(data.count, 1);
    const copy = data.foodLogs[0];
    assert.equal(copy?.source, 'copy');
    assert.equal(copy?.blendLogId, null);
    assert.deepEqual(copy?.totals, { calories: 200, protein: 20, carbs: 20, fat: 4 });
    assert.equal(db.blendLogs.length, blendLogsBefore);
    assert.equal(db.calls.blendCountInc, 0);
    assert.equal(db.users[0]?.blendCount, 3);
    assert.ok(db.xpLogs.every(entry => entry.xpType !== 'blend'));
  });

  it('outra conta: os registros dela nunca são copiados nem aparecem', async () => {
    const other = addUser();
    db.foodLogs.push({
      _id: new mongoose.Types.ObjectId(),
      userId: other.user._id,
      localDate: yesterday(),
      mealSlot: 'lunch',
      source: 'manual',
      status: 'eaten',
      items: [{ _id: new mongoose.Types.ObjectId(), ...ITEM }],
      totals: { calories: 130, protein: 2.7, carbs: 28, fat: 0.3 },
      clientRequestId: randomUUID(),
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const theirId = String(db.foodLogs[0]?._id);
    const whole = copied(await call('/food-logs/copy', { body: copyBody() }));
    assert.equal(whole.count, 0);
    const byId = copied(await call('/food-logs/copy', { body: copyBody({ logIds: [theirId] }) }));
    assert.equal(byId.count, 0);
    assert.equal(db.foodLogs.filter(doc => same(doc.userId, user._id)).length, 0);
  });
});

function same(a: unknown, b: unknown): boolean {
  return String(a) === String(b);
}

describe('CP-N2.3 — POST /food-logs/copy: recusas', () => {
  it('conta grátis → 403 plan/pro-required, nada copiado', async () => {
    db.users[0]!.isPro = false;
    stored();
    const result = await call('/food-logs/copy', { body: copyBody() });
    assert.equal(result.status, 403);
    assert.equal(result.body?.code, PLAN_PRO_REQUIRED_CODE);
    assert.equal(copiesOn(today()).length, 0);
  });

  it('mesmo dia, logIds com mealSlot, corpo inválido → 400 validation/invalid-input', async () => {
    stored();
    for (const body of [
      copyBody({ toDate: yesterday() }),
      copyBody({ logIds: [new mongoose.Types.ObjectId().toHexString()], mealSlot: 'lunch' }),
      copyBody({ clientRequestId: 'nao-e-uuid' }),
      copyBody({ logIds: ['abc'] }),
      copyBody({ extra: 1 }),
    ]) {
      const result = await call('/food-logs/copy', { body });
      assert.equal(result.status, 400, JSON.stringify(body));
      assert.equal(result.body?.code, 'validation/invalid-input');
    }
    assert.equal(copiesOn(today()).length, 0);
  });

  it('dia fora da janela (origem ou destino) → 400 foodLog/date-out-of-window', async () => {
    stored({ localDate: addDays(today(), -31) });
    for (const body of [
      copyBody({ fromDate: addDays(today(), -31) }),
      copyBody({ toDate: addDays(today(), 2) }),
    ]) {
      const result = await call('/food-logs/copy', { body });
      assert.equal(result.status, 400);
      assert.equal(result.body?.code, 'foodLog/date-out-of-window');
    }
  });

  it('teto de 100: passar → 409 foodLog/daily-limit sem copiar NADA', async () => {
    for (let index = 0; index < DAILY_FOOD_LOG_MAX - 1; index += 1) stored({ localDate: today() });
    stored();
    stored({ mealSlot: 'dinner' });
    const result = await call('/food-logs/copy', { body: copyBody() });
    assert.equal(result.status, 409);
    assert.equal(result.body?.code, 'foodLog/daily-limit');
    assert.equal(copiesOn(today()).length, 0);
    // Exatamente no teto passa.
    const one = await call('/food-logs/copy', { body: copyBody({ mealSlot: 'dinner' }) });
    assert.equal(one.status, 201);
    assert.equal(db.foodLogs.filter(doc => doc.localDate === today()).length, DAILY_FOOD_LOG_MAX);
  });
});

describe('CP-N2.3 — POST /food-logs/copy: idempotência e efeitos', () => {
  it('mesmo clientRequestId → 200 com as MESMAS cópias, sem copiar de novo (nem depois de virar grátis)', async () => {
    stored();
    stored({ mealSlot: 'dinner' });
    const body = copyBody();
    const first = await call('/food-logs/copy', { body });
    assert.equal(first.status, 201);
    const firstIds = copied(first).foodLogs.map(log => log.id).sort();

    db.users[0]!.isPro = false;
    const again = await call('/food-logs/copy', { body });
    assert.equal(again.status, 200);
    assert.deepEqual(copied(again).foodLogs.map(log => log.id).sort(), firstIds);
    assert.equal(copiesOn(today()).length, 2);
  });

  it('corrida do mesmo lote: o outro envio grava primeiro → 200 com o dele, sem duplicar', async () => {
    const source = stored();
    const batchId = randomUUID();
    db.raceOnNextCreate = {
      userId: user._id,
      localDate: today(),
      mealSlot: 'lunch',
      source: 'copy',
      status: 'eaten',
      items: [{ ...ITEM }],
      totals: { calories: 130, protein: 2.7, carbs: 28, fat: 0.3 },
      clientRequestId: deriveCopyClientRequestId(batchId, String(source._id)),
      copiedFromId: source._id,
      copyBatchId: batchId,
    };
    const result = await call('/food-logs/copy', { body: copyBody({ clientRequestId: batchId }) });
    assert.equal(result.status, 200);
    assert.equal(copied(result).count, 1);
    assert.equal(copiesOn(today()).length, 1);
  });

  it('ids das cópias: derivados do lote + origem (estáveis), formato UUID', () => {
    const batch = randomUUID();
    const a = deriveCopyClientRequestId(batch, 'abc');
    assert.equal(a, deriveCopyClientRequestId(batch.toUpperCase(), 'ABC'));
    assert.notEqual(a, deriveCopyClientRequestId(batch, 'abd'));
    assert.match(a, /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it('copiar para hoje marca o dia de destino como ativo (streak) uma vez; para anteontem não conta', async () => {
    stored();
    await call('/food-logs/copy', { body: copyBody() });
    assert.deepEqual(
      db.activityDays.map(day => day.localDate),
      [today()]
    );
    assert.equal(copiesOn(today())[0]?.streakEligible, true);

    db.activityDays.length = 0;
    await call('/food-logs/copy', { body: copyBody({ toDate: addDays(today(), -2) }) });
    assert.equal(copiesOn(addDays(today(), -2))[0]?.streakEligible, false);
    assert.equal(db.activityDays.length, 0);
  });

  it('a cópia edita (itens) e apaga como o manual', async () => {
    stored();
    const data = copied(await call('/food-logs/copy', { body: copyBody() }));
    const id = data.foodLogs[0]!.id;
    const patched = await call(`/food-logs/${id}`, {
      method: 'PATCH',
      body: { items: [{ ...ITEM, calories: 200 }] },
    });
    assert.equal(patched.status, 200);
    const removed = await call(`/food-logs/${id}`, { method: 'DELETE' });
    assert.equal(removed.status, 204);
    assert.equal(copiesOn(today()).length, 0);
  });

  it('nenhum nome de alimento nos logs', async () => {
    stored();
    await call('/food-logs/copy', { body: copyBody() });
    assert.ok(logged.every(line => !line.includes(SECRET_FOOD)));
  });
});
