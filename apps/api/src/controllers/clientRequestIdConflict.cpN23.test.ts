// CP-N2.3 (achados #1 e #3) — servidor Express real com /blend-logs,
// /food-logs (+ /copy) e /hydration-logs; FoodLog, BlendLog, HydrationLog,
// User e efeitos do dia em memória (índices únicos e transação simulados).
//   #3 — o mesmo clientRequestId em tipos diferentes: 409
//        'foodLog/client-request-id-conflict', nunca 500 e nunca o registro
//        do outro tipo devolvido como "reenvio". Água é outra coleção: o
//        mesmo id lá não conflita.
//   #1 — reenvio (200) da cópia também recalcula o dia de destino.
// Rodar com: pnpm --filter @blendi/api test
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, afterEach, before, beforeEach, describe, it, mock } from 'node:test';

import express from 'express';
import mongoose from 'mongoose';

import { installNutritionFakes, type FakeDb } from '../services/nutritionTestFakes';

mock.module('../services/xp.service', {
  namedExports: {
    revokeXP: async () => ({ revoked: false, amount: 0, newTotalXP: 0 }),
    awardXP: async () => ({ awarded: false, amount: 0, newTotalXP: 0, leveledUp: false, newLevel: null }),
  },
});
mock.module('../services/missionProgress.service', {
  namedExports: { updateMissionProgress: async () => undefined },
});

const CONFLICT = 'foodLog/client-request-id-conflict';
const SECRET = 'Comida-Secreta-CP-N23-ID';
const TODAY = '2026-12-08';
const YESTERDAY = '2026-12-07';

let db: FakeDb;
let server: Server;
let baseUrl: string;
const logged: string[] = [];
let generateAccessToken: (sub: string, email: string) => string;
let deriveCopyClientRequestId: (batchId: string, sourceId: string) => string;
let token: string;

before(async () => {
  db = installNutritionFakes();
  for (const level of ['log', 'info', 'warn', 'error', 'debug'] as const) {
    mock.method(console, level, (...args: unknown[]) => {
      logged.push(args.map(arg => (typeof arg === 'string' ? arg : JSON.stringify(arg))).join(' '));
    });
  }
  ({ generateAccessToken } = await import('../services/auth.service.js'));
  ({ deriveCopyClientRequestId } = await import('../services/foodLogCopy.service.js'));
  const { blendLogsRouter } = await import('../routes/blendLogs.js');
  const { foodLogsRouter } = await import('../routes/foodLogs.js');
  const { hydrationLogsRouter } = await import('../routes/hydrationLogs.js');
  const { errorHandler } = await import('../middlewares/errorHandler.js');

  const app = express();
  app.use(express.json({ limit: '1mb' }));
  app.use('/blend-logs', blendLogsRouter);
  app.use('/food-logs', foodLogsRouter);
  app.use('/hydration-logs', hydrationLogsRouter);
  app.use(errorHandler);
  await new Promise<void>(resolve => {
    server = app.listen(0, '127.0.0.1', () => resolve());
  });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  mock.timers.reset();
  await new Promise<void>(resolve => server.close(() => resolve()));
  mock.restoreAll();
});

beforeEach(() => {
  // 15:00 em São Paulo.
  mock.timers.reset();
  mock.timers.enable({ apis: ['Date'], now: new Date(`${TODAY}T15:00:00-03:00`) });
  db.reset();
  logged.length = 0;
  const created = {
    _id: new mongoose.Types.ObjectId(),
    timezone: 'America/Sao_Paulo',
    goal: 'Muscle',
    dailyCalorieTarget: 2000,
    dailyProteinTarget: 150,
    dailyHydrationTarget: 2500,
    blendCount: 0,
    currentStreak: 0,
    longestStreak: 0,
    totalXP: 0,
    isPro: true,
  };
  db.users.push(created);
  token = generateAccessToken(String(created._id), 'cpn23-id@test.blendi.local');
});

afterEach(() => {
  mock.timers.reset();
});

interface ApiResult {
  status: number;
  body: { success?: boolean; code?: string; data?: Record<string, unknown> } | null;
}

async function call(path: string, body: unknown): Promise<ApiResult> {
  const res = await fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

const ITEM = { name: SECRET, quantity: 100, unit: 'g', calories: 130, protein: 2.7, carbs: 28, fat: 0.3 };
const manual = (clientRequestId: string, localDate = TODAY) =>
  call('/food-logs', { localDate, mealSlot: 'lunch', clientRequestId, items: [ITEM] });
const blend = (clientRequestId: string) =>
  call('/blend-logs', {
    recipeName: SECRET,
    protein: 31,
    carbs: 45,
    fat: 9,
    calories: 387,
    blendiModel: 'ProPlus',
    durationSeconds: 60,
    clientRequestId,
    localDate: TODAY,
    portionFraction: 1,
  });
const water = (clientRequestId: string) => call('/hydration-logs', { amountMl: 250, clientRequestId, localDate: TODAY });

describe('CP-N2.3 #3 — clientRequestId cruzado entre tipos', () => {
  it('manual e depois blend com o mesmo id → 409 claro; o blend não fica gravado pela metade', async () => {
    const id = randomUUID();
    assert.equal((await manual(id)).status, 201);
    const result = await blend(id);
    assert.equal(result.status, 409);
    assert.equal(result.body?.code, CONFLICT);
    assert.equal(db.blendLogs.length, 0, 'a transação desfez o BlendLog');
    assert.equal(db.foodLogs.length, 1);
    assert.equal(db.foodLogs[0]?.source, 'manual');
  });

  it('blend e depois manual com o mesmo id → 409 (antes: 200 devolvendo o blend como se fosse o manual)', async () => {
    const id = randomUUID();
    assert.equal((await blend(id)).status, 201);
    const result = await manual(id);
    assert.equal(result.status, 409);
    assert.equal(result.body?.code, CONFLICT);
    assert.equal(db.foodLogs.length, 1);
    assert.equal(db.foodLogs[0]?.source, 'blend');
  });

  it('cópia com id derivado que bate num registro manual → 409, nada copiado', async () => {
    const source = await manual(randomUUID(), YESTERDAY);
    const sourceId = String((source.body?.data?.foodLog as { id: string }).id);
    const batch = randomUUID();
    // Improvável na vida real, mas não pode virar 500.
    assert.equal((await manual(deriveCopyClientRequestId(batch, sourceId))).status, 201);
    const result = await call('/food-logs/copy', { fromDate: YESTERDAY, toDate: TODAY, clientRequestId: batch });
    assert.equal(result.status, 409);
    assert.equal(result.body?.code, CONFLICT);
    assert.equal(db.foodLogs.filter(doc => doc.source === 'copy').length, 0);
  });

  it('água é outra coleção: o mesmo id de um registro de comida não conflita (nos dois sentidos)', async () => {
    const first = randomUUID();
    assert.equal((await manual(first)).status, 201);
    assert.equal((await water(first)).status, 201);
    const second = randomUUID();
    assert.equal((await water(second)).status, 201);
    assert.equal((await blend(second)).status, 201);
  });

  it('o reenvio do MESMO tipo continua 200 (sem regressão)', async () => {
    const id = randomUUID();
    assert.equal((await manual(id)).status, 201);
    assert.equal((await manual(id)).status, 200);
    const blendId = randomUUID();
    assert.equal((await blend(blendId)).status, 201);
    assert.equal((await blend(blendId)).status, 200);
  });

  it('nenhum 500 e nada de alimento ou id no log', async () => {
    const id = randomUUID();
    await manual(id);
    await blend(id);
    const text = logged.join('\n');
    assert.equal(text.includes('unhandled error'), false);
    assert.equal(text.includes(SECRET), false);
    assert.equal(text.includes(id), false);
  });
});

describe('CP-N2.3 #1 — reenvio da cópia recalcula o dia de destino', () => {
  it('a 1ª vez gravou e caiu antes do recálculo → o reenvio (200) refaz o dia ativo', async () => {
    await manual(randomUUID(), YESTERDAY);
    const batch = randomUUID();
    const first = await call('/food-logs/copy', { fromDate: YESTERDAY, toDate: TODAY, clientRequestId: batch });
    assert.equal(first.status, 201);
    assert.ok(db.activityDays.some(doc => doc.localDate === TODAY));

    // Simula a queda: o dia ativo de hoje não chegou a existir.
    const kept = db.activityDays.filter(doc => doc.localDate !== TODAY);
    db.activityDays.splice(0, db.activityDays.length, ...kept);

    const replay = await call('/food-logs/copy', { fromDate: YESTERDAY, toDate: TODAY, clientRequestId: batch });
    assert.equal(replay.status, 200);
    assert.ok(db.activityDays.some(doc => doc.localDate === TODAY), 'o reenvio refez o dia');
    assert.equal(db.foodLogs.filter(doc => doc.source === 'copy').length, 1, 'sem cópia a mais');
  });
});
