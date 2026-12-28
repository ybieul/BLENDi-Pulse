// CP-N4.1 (ajustes) — Dois limites conferidos no SERVIDOR:
// 1. Histórico do grátis: /blend-logs/history, /hydration-logs/history e
//    /supplement-logs/history cortam no mesmo dia do /nutrition/history
//    (planHistoryWindow; FREE_HISTORY_DAYS no fuso da conta) e nunca
//    devolvem dado de antes dele.
// 2. Janela de escrita (DATE_RULES.backdateMaxDays): PATCH e DELETE de
//    food-logs (manual, blend e marcação da dieta), DELETE de blend-logs e
//    de hydration-logs recusam registro fora dela com o erro do POST, mesmo
//    quando o PATCH não muda a data. Nada é alterado.
// Servidor Express real, coleções em memória.
// Rodar com: pnpm --filter @blendi/api test
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, beforeEach, describe, it, mock } from 'node:test';

import {
  DATE_RULES,
  FREE_HISTORY_DAYS,
  addDays,
  oldestFreeHistoryDate,
  startOfLocalDayUtc,
  todayLocalDate,
  type LocalDate,
} from '@blendi/shared';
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

const SP = 'America/Sao_Paulo';
const OUT_OF_WINDOW = 'foodLog/date-out-of-window';
const SUPPLEMENT_ID = 'creatina';

let db: FakeDb;
let server: Server;
let baseUrl: string;
let generateAccessToken: (sub: string, email: string) => string;

const today = (): LocalDate => todayLocalDate(SP, new Date());
/** O dia mais antigo em que ainda se escreve, e o primeiro fora. */
const oldestWritable = () => addDays(today(), -DATE_RULES.backdateMaxDays);
const firstOutOfWindow = () => addDays(oldestWritable(), -1);

interface Account {
  _id: mongoose.Types.ObjectId;
  token: string;
}

function addAccount(isPro: boolean): Account {
  const _id = new mongoose.Types.ObjectId();
  db.users.push({
    _id,
    timezone: SP,
    goal: 'Muscle',
    dailyCalorieTarget: 2000,
    dailyProteinTarget: 150,
    dailyHydrationTarget: 2500,
    isPro,
    supplementStack: [
      { supplementId: SUPPLEMENT_ID, name: 'Creatina', dosage: '5 g', timing: 'morning', isActive: true, order: 0 },
    ],
  });
  return { _id, token: generateAccessToken(String(_id), 'cpn41w@test.blendi.local') };
}

const noonOf = (localDate: LocalDate) => new Date(startOfLocalDayUtc(localDate, SP).getTime() + 12 * 3_600_000);

function addFoodLog(account: Account, localDate: LocalDate, source = 'manual', extra: Record<string, unknown> = {}) {
  const _id = new mongoose.Types.ObjectId();
  db.foodLogs.push({
    _id,
    userId: account._id,
    localDate,
    mealSlot: 'lunch',
    source,
    status: 'eaten',
    items: [{ _id: new mongoose.Types.ObjectId(), name: 'Arroz', calories: 300, protein: 6, carbs: 60, fat: 1 }],
    totals: { calories: 300, protein: 6, carbs: 60, fat: 1 },
    clientRequestId: randomUUID(),
    createdAt: noonOf(localDate),
    updatedAt: noonOf(localDate),
    ...extra,
  });
  return String(_id);
}

function addBlend(account: Account, localDate: LocalDate) {
  const blendId = new mongoose.Types.ObjectId();
  const clientRequestId = randomUUID();
  db.blendLogs.push({
    _id: blendId,
    userId: account._id,
    localDate,
    recipeName: 'Vitamina',
    protein: 30,
    carbs: 40,
    fat: 5,
    calories: 330,
    blendiModel: 'Pro',
    durationSeconds: 60,
    clientRequestId,
    createdAt: noonOf(localDate),
  });
  const foodLogId = addFoodLog(account, localDate, 'blend', { blendLogId: blendId, clientRequestId });
  return { blendId: String(blendId), foodLogId };
}

function addWater(account: Account, localDate: LocalDate) {
  const _id = new mongoose.Types.ObjectId();
  db.hydrationLogs.push({ _id, userId: account._id, localDate, amountMl: 300, streakEligible: true, createdAt: noonOf(localDate) });
  return String(_id);
}

function addSupplement(account: Account, logDate: LocalDate) {
  db.supplementLogs.push({
    _id: new mongoose.Types.ObjectId(),
    userId: account._id,
    supplementId: SUPPLEMENT_ID,
    logDate,
    consumedCount: 1,
    supplementName: 'Creatina',
    snapshotDosage: '5 g',
    snapshotDailyTargetCount: 1,
    createdAt: noonOf(logDate),
  });
}

async function call(account: Account, path: string, init: { method?: string; body?: unknown } = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    method: init.method ?? 'GET',
    headers: {
      Authorization: `Bearer ${account.token}`,
      ...(init.body !== undefined && { 'Content-Type': 'application/json' }),
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const text = await res.text();
  return { status: res.status, body: (text ? JSON.parse(text) : null) as { code?: string; data?: Record<string, unknown> } | null };
}

/** Pedido de 90 dias até hoje, no formato dos históricos antigos. */
function legacyRange(from: LocalDate = addDays(today(), -89), to: LocalDate = today()) {
  return `from=${from}T00:00:00.000Z&to=${to}T23:59:59.999Z`;
}

before(async () => {
  db = installNutritionFakes();
  for (const level of ['log', 'info', 'warn', 'error', 'debug'] as const) mock.method(console, level, () => undefined);
  ({ generateAccessToken } = await import('../services/auth.service.js'));
  const { blendLogsRouter } = await import('../routes/blendLogs.js');
  const { foodLogsRouter } = await import('../routes/foodLogs.js');
  const { hydrationLogsRouter } = await import('../routes/hydrationLogs.js');
  const { supplementLogsRouter } = await import('../routes/supplementLogs.js');
  const { nutritionRouter } = await import('../routes/nutrition.js');
  const { errorHandler } = await import('../middlewares/errorHandler.js');

  const app = express();
  app.use(express.json({ limit: '1mb' }));
  app.use('/blend-logs', blendLogsRouter);
  app.use('/food-logs', foodLogsRouter);
  app.use('/hydration-logs', hydrationLogsRouter);
  app.use('/supplement-logs', supplementLogsRouter);
  app.use('/nutrition', nutritionRouter);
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

beforeEach(() => db.reset());

// ─── 1. Histórico do grátis ──────────────────────────────────────────────────

describe('CP-N4.1 — históricos antigos: o grátis nunca recebe dado além do limite', () => {
  /** Um registro de cada tipo antes do limite, no limite e hoje. */
  function seed(account: Account) {
    const oldest = oldestFreeHistoryDate(today());
    const dates = [addDays(oldest, -15), addDays(oldest, -1), oldest, today()];
    const blends = dates.map(date => addBlend(account, date).blendId);
    for (const date of dates) {
      addWater(account, date);
      addSupplement(account, date);
    }
    return { oldest, dates, blends };
  }

  it('o limite é o mesmo do /nutrition/history (FREE_HISTORY_DAYS contando hoje)', async () => {
    const account = addAccount(false);
    const oldest = oldestFreeHistoryDate(today());
    assert.equal(addDays(oldest, FREE_HISTORY_DAYS - 1), today());
    const nutrition = await call(account, `/nutrition/history?from=${addDays(today(), -89)}&to=${today()}`);
    assert.equal(nutrition.body?.data?.lockedBefore, oldest);
    for (const path of ['/blend-logs/history', '/hydration-logs/history', '/supplement-logs/history']) {
      const result = await call(account, `${path}?${legacyRange()}`);
      assert.equal(result.status, 200, path);
      assert.equal(result.body?.data?.lockedBefore, oldest, path);
    }
  });

  it('/blend-logs/history: só os blends a partir do limite', async () => {
    const account = addAccount(false);
    const { oldest, blends } = seed(account);
    const data = (await call(account, `/blend-logs/history?${legacyRange()}&limit=50`)).body?.data as {
      logs: Array<{ id: string }>;
      dailyBreakdown: Array<{ date: string; count: number }>;
      summary: { blendCount: number };
      total: number;
    };
    assert.deepEqual(data.logs.map(log => log.id).sort(), blends.slice(2).sort());
    assert.equal(data.summary.blendCount, 2);
    assert.equal(data.total, 2);
    assert.ok(data.dailyBreakdown.every(day => day.date >= oldest));
    assert.equal(data.dailyBreakdown.length, FREE_HISTORY_DAYS);
  });

  it('/hydration-logs/history: só a água a partir do limite', async () => {
    const account = addAccount(false);
    const { oldest } = seed(account);
    const data = (await call(account, `/hydration-logs/history?${legacyRange()}&limit=50`)).body?.data as {
      logs: unknown[];
      dailyBreakdown: Array<{ date: string; totalMl: number }>;
      summary: { totalMl: number };
      total: number;
    };
    assert.equal(data.logs.length, 2);
    assert.equal(data.total, 2);
    assert.equal(data.summary.totalMl, 600);
    assert.ok(data.dailyBreakdown.every(day => day.date >= oldest));
    assert.equal(data.dailyBreakdown.length, FREE_HISTORY_DAYS);
  });

  it('/supplement-logs/history: só os dias a partir do limite', async () => {
    const account = addAccount(false);
    const { oldest } = seed(account);
    const data = (await call(account, `/supplement-logs/history?${legacyRange()}`)).body?.data as {
      history: Array<{ date: string; checkedSupplements: unknown[] }>;
    };
    assert.ok(data.history.every(day => day.date >= oldest));
    assert.equal(data.history.length, FREE_HISTORY_DAYS);
    assert.equal(data.history.filter(day => day.checkedSupplements.length > 0).length, 2);
  });

  it('pedido inteiro antes do limite: nenhum dia, nos três', async () => {
    const account = addAccount(false);
    const { oldest } = seed(account);
    const range = legacyRange(addDays(oldest, -20), addDays(oldest, -1));
    const blend = (await call(account, `/blend-logs/history?${range}`)).body?.data as { logs: unknown[]; dailyBreakdown: unknown[] };
    const water = (await call(account, `/hydration-logs/history?${range}`)).body?.data as { logs: unknown[]; dailyBreakdown: unknown[] };
    const supplements = (await call(account, `/supplement-logs/history?${range}`)).body?.data as { history: unknown[] };
    assert.deepEqual([blend.logs.length, blend.dailyBreakdown.length], [0, 0]);
    assert.deepEqual([water.logs.length, water.dailyBreakdown.length], [0, 0]);
    assert.equal(supplements.history.length, 0);
  });

  it('Pro: os três entregam o período inteiro, sem lockedBefore', async () => {
    const account = addAccount(true);
    seed(account);
    const blend = (await call(account, `/blend-logs/history?${legacyRange()}&limit=50`)).body?.data as { logs: unknown[]; lockedBefore?: string };
    const water = (await call(account, `/hydration-logs/history?${legacyRange()}&limit=50`)).body?.data as { logs: unknown[]; lockedBefore?: string };
    const supplements = (await call(account, `/supplement-logs/history?${legacyRange()}`)).body?.data as {
      history: Array<{ checkedSupplements: unknown[] }>;
      lockedBefore?: string;
    };
    assert.equal(blend.logs.length, 4);
    assert.equal(water.logs.length, 4);
    assert.equal(supplements.history.filter(day => day.checkedSupplements.length > 0).length, 4);
    assert.deepEqual([blend.lockedBefore, water.lockedBefore, supplements.lockedBefore], [undefined, undefined, undefined]);
  });
});

// ─── 2. Janela de escrita no PATCH e no DELETE ───────────────────────────────

describe('CP-N4.1 — PATCH e DELETE conferem a janela de escrita', () => {
  it('PATCH /food-logs (manual) sem mudar a data: fora da janela 400 e nada muda; no limite, 200', async () => {
    const account = addAccount(true);
    const old = addFoodLog(account, firstOutOfWindow());
    const edge = addFoodLog(account, oldestWritable());
    const refused = await call(account, `/food-logs/${old}`, { method: 'PATCH', body: { mealSlot: 'dinner' } });
    assert.equal(refused.status, 400);
    assert.equal(refused.body?.code, OUT_OF_WINDOW);
    assert.equal(db.foodLogs.find(log => String(log._id) === old)?.mealSlot, 'lunch');
    const accepted = await call(account, `/food-logs/${edge}`, { method: 'PATCH', body: { mealSlot: 'dinner' } });
    assert.equal(accepted.status, 200);
  });

  it('PATCH /food-logs de dia antigo para dentro da janela: 400 (o dia atual também conta)', async () => {
    const account = addAccount(true);
    const old = addFoodLog(account, firstOutOfWindow());
    const result = await call(account, `/food-logs/${old}`, { method: 'PATCH', body: { localDate: today() } });
    assert.equal(result.status, 400);
    assert.equal(result.body?.code, OUT_OF_WINDOW);
    assert.equal(db.foodLogs.find(log => String(log._id) === old)?.localDate, firstOutOfWindow());
  });

  it('PATCH /food-logs de blend fora da janela: 400', async () => {
    const account = addAccount(true);
    const { foodLogId } = addBlend(account, firstOutOfWindow());
    const result = await call(account, `/food-logs/${foodLogId}`, { method: 'PATCH', body: { mealSlot: 'dinner' } });
    assert.equal(result.status, 400);
    assert.equal(result.body?.code, OUT_OF_WINDOW);
  });

  it('DELETE /food-logs fora da janela: manual, blend e marcação da dieta ficam (400)', async () => {
    const account = addAccount(true);
    const ids = [
      addFoodLog(account, firstOutOfWindow()),
      addBlend(account, firstOutOfWindow()).foodLogId,
      addFoodLog(account, firstOutOfWindow(), 'diet_plan', { dietMealId: 'breakfast', dietOptionId: 'a' }),
    ];
    for (const id of ids) {
      const result = await call(account, `/food-logs/${id}`, { method: 'DELETE' });
      assert.equal(result.status, 400, id);
      assert.equal(result.body?.code, OUT_OF_WINDOW);
    }
    assert.equal(db.foodLogs.length, 3);
    assert.equal(db.blendLogs.length, 1);
  });

  it('DELETE /food-logs no limite da janela (marcação da dieta): 204', async () => {
    const account = addAccount(true);
    const id = addFoodLog(account, oldestWritable(), 'diet_plan', { dietMealId: 'breakfast', dietOptionId: 'a' });
    assert.equal((await call(account, `/food-logs/${id}`, { method: 'DELETE' })).status, 204);
    assert.equal(db.foodLogs.length, 0);
  });

  it('DELETE /blend-logs fora da janela: 400 e o blend e o registro ficam; no limite, 204', async () => {
    const account = addAccount(true);
    const old = addBlend(account, firstOutOfWindow());
    const refused = await call(account, `/blend-logs/${old.blendId}`, { method: 'DELETE' });
    assert.equal(refused.status, 400);
    assert.equal(refused.body?.code, OUT_OF_WINDOW);
    assert.equal(db.blendLogs.length, 1);
    assert.equal(db.foodLogs.length, 1);
    const edge = addBlend(account, oldestWritable());
    assert.equal((await call(account, `/blend-logs/${edge.blendId}`, { method: 'DELETE' })).status, 204);
    assert.equal(db.blendLogs.length, 1);
  });

  it('DELETE /hydration-logs fora da janela: 400 e o registro fica; no limite, 204', async () => {
    const account = addAccount(true);
    const old = addWater(account, firstOutOfWindow());
    const refused = await call(account, `/hydration-logs/${old}`, { method: 'DELETE' });
    assert.equal(refused.status, 400);
    assert.equal(refused.body?.code, OUT_OF_WINDOW);
    const edge = addWater(account, oldestWritable());
    assert.equal((await call(account, `/hydration-logs/${edge}`, { method: 'DELETE' })).status, 204);
    assert.equal(db.hydrationLogs.length, 1);
  });

  it('registro sem dia (anterior ao backfill) ainda pode ser apagado: não conta para dia nenhum', async () => {
    const account = addAccount(true);
    const _id = new mongoose.Types.ObjectId();
    db.hydrationLogs.push({ _id, userId: account._id, amountMl: 300, createdAt: noonOf(firstOutOfWindow()) });
    assert.equal((await call(account, `/hydration-logs/${String(_id)}`, { method: 'DELETE' })).status, 204);
  });
});
