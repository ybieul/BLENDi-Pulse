// CP-N4.1 — Progresso na API: nível do dia, ritmo das refeições, limite do
// grátis em /nutrition/history (corta) e em /nutrition/day (403), e nenhum
// valor de saúde nos logs. Servidor Express real, coleções em memória.
// Rodar com: pnpm --filter @blendi/api test
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, beforeEach, describe, it, mock } from 'node:test';

import {
  BACKDATE_MAX_DAYS,
  CONSTANCY_WEEKS,
  FREE_HISTORY_DAYS,
  LOCAL_DATE_RANGE_MAX_DAYS,
  PLAN_PRO_REQUIRED_CODE,
  addDays,
  constancySpan,
  diffDays,
  nutritionHistorySchema,
  oldestFreeHistoryDate,
  startOfLocalDayUtc,
  todayLocalDate,
  type LocalDate,
} from '@blendi/shared';
import express from 'express';
import mongoose from 'mongoose';

import { errorHandler } from '../middlewares/errorHandler';
import { nutritionRouter } from '../routes/nutrition';
import { generateAccessToken } from '../services/auth.service';
import { getHistory } from '../services/nutrition.service';
import { installNutritionFakes, type FakeDb } from '../services/nutritionTestFakes';

const SP = 'America/Sao_Paulo';
const SECRET_FOOD = 'Coxinha-Secreta-XYZ';
const HOUR_MS = 3_600_000;

let db: FakeDb;
let server: Server;
let baseUrl: string;
const logged: string[] = [];

const today = () => todayLocalDate(SP, new Date());

function addUser(isPro: boolean) {
  const user = {
    _id: new mongoose.Types.ObjectId(),
    timezone: SP,
    goal: 'Muscle',
    dailyCalorieTarget: 2000,
    dailyProteinTarget: 150,
    dailyHydrationTarget: 2500,
    isPro,
  };
  db.users.push({ ...user });
  return { user, token: generateAccessToken(String(user._id), 'cpn41@test.blendi.local') };
}

type Account = ReturnType<typeof addUser>;

/** Registro gravado às `hour`h do próprio dia (ou no instante informado). */
function addFood(account: Account, localDate: LocalDate, hour: number, overrides: Record<string, unknown> = {}) {
  const createdAt = new Date(startOfLocalDayUtc(localDate, SP).getTime() + hour * HOUR_MS);
  db.foodLogs.push({
    _id: new mongoose.Types.ObjectId(),
    userId: account.user._id,
    localDate,
    mealSlot: 'lunch',
    source: 'manual',
    status: 'eaten',
    items: [{ _id: new mongoose.Types.ObjectId(), name: SECRET_FOOD, calories: 2000, protein: 140, carbs: 200, fat: 60 }],
    totals: { calories: 2000, protein: 140, carbs: 200, fat: 60 },
    clientRequestId: randomUUID(),
    createdAt,
    updatedAt: createdAt,
    ...overrides,
  });
}

function addWater(account: Account, localDate: LocalDate, amountMl: number) {
  const createdAt = startOfLocalDayUtc(localDate, SP);
  db.hydrationLogs.push({ _id: new mongoose.Types.ObjectId(), userId: account.user._id, localDate, amountMl, createdAt });
}

async function get(account: Account, path: string) {
  const res = await fetch(`${baseUrl}${path}`, { headers: { Authorization: `Bearer ${account.token}` } });
  return { status: res.status, body: (await res.json()) as { code?: string; data?: unknown } };
}

async function history(account: Account, from: LocalDate, to: LocalDate) {
  const result = await get(account, `/nutrition/history?from=${from}&to=${to}`);
  assert.equal(result.status, 200);
  return nutritionHistorySchema.parse(result.body.data);
}

before(async () => {
  db = installNutritionFakes();
  for (const level of ['log', 'info', 'warn', 'error', 'debug'] as const) {
    mock.method(console, level, (...args: unknown[]) => {
      logged.push(args.map(arg => (typeof arg === 'string' ? arg : JSON.stringify(arg))).join(' '));
    });
  }
  const app = express();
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

beforeEach(() => {
  db.reset();
  logged.length = 0;
});

describe('CP-N4.1 — /nutrition/history: campos novos', () => {
  it('nível de cada dia e ritmo das refeições; os campos antigos continuam', async () => {
    const pro = addUser(true);
    const [d0, d1, d2, d3] = [4, 3, 2, 1].map(back => addDays(today(), -back)) as [LocalDate, LocalDate, LocalDate, LocalDate];
    addWater(pro, d1, 300);
    addFood(pro, d2, 8, { totals: { calories: 900, protein: 40, carbs: 80, fat: 20 } });
    addFood(pro, d3, 12);
    addWater(pro, d3, 2500);

    const result = await history(pro, d0, d3);
    assert.deepEqual(result.days.map(day => day.completenessLevel), [0, 1, 2, 4]);
    assert.equal(result.lockedBefore, undefined);
    assert.equal(result.summary.loggedDays, 2);
    assert.equal(result.summary.hydration.loggedDays, 2);
    assert.equal(result.summary.mealRhythm?.sampleSize, 2);
    assert.equal(result.summary.mealRhythm?.firstMealAvgMinutes, 10 * 60);
  });

  it('ritmo: retroativo e "Pulei" ficam fora, mas o dia continua contando', async () => {
    const pro = addUser(true);
    const day = addDays(today(), -5);
    addFood(pro, day, 9, { createdAt: new Date() });
    addFood(pro, day, 10, { status: 'skipped' });
    const result = await history(pro, day, day);
    assert.equal(result.days[0]?.logCount, 1);
    assert.equal(result.summary.mealRhythm?.sampleSize, 0);
    assert.equal(result.summary.mealRhythm?.peakHour, null);
  });

  it('as 13 semanas da Constância cabem num pedido', async () => {
    const span = constancySpan(today());
    assert.ok(diffDays(span.from, span.to) + 1 <= LOCAL_DATE_RANGE_MAX_DAYS);
    const result = await history(addUser(true), span.from, span.to);
    assert.equal(Math.ceil(result.days.length / 7), CONSTANCY_WEEKS);
  });
});

describe('CP-N4.1 — limite do grátis', () => {
  it('90 dias no grátis: vêm os últimos FREE_HISTORY_DAYS, sem nada dos cortados; o Pro recebe tudo', async () => {
    const from = addDays(today(), -89);
    const oldestFree = oldestFreeHistoryDate(today());
    for (const isPro of [false, true]) {
      const account = addUser(isPro);
      addFood(account, addDays(oldestFree, -1), 7);
      addFood(account, oldestFree, 12);
      const result = await history(account, from, today());
      assert.equal(result.days.length, isPro ? 90 : FREE_HISTORY_DAYS);
      assert.equal(result.from, isPro ? from : oldestFree);
      assert.equal(result.lockedBefore, isPro ? undefined : oldestFree);
      assert.equal(result.summary.loggedDays, isPro ? 2 : 1);
      assert.equal(result.summary.mealRhythm?.sampleSize, isPro ? 2 : 1);
    }
  });

  it('30 dias no grátis não é cortado', async () => {
    const result = await history(addUser(false), oldestFreeHistoryDate(today()), today());
    assert.equal(result.days.length, FREE_HISTORY_DAYS);
    assert.equal(result.lockedBefore, undefined);
  });

  it('pedido inteiro fora do limite: 200 com dias vazios', async () => {
    const free = addUser(false);
    const day = addDays(today(), -60);
    addFood(free, day, 12);
    const result = await history(free, day, day);
    assert.deepEqual(result.days, []);
    assert.equal(result.lockedBefore, oldestFreeHistoryDate(today()));
    assert.equal(result.summary.loggedDays, 0);
  });

  it('getHistory (relatório semanal e seed) não corta', async () => {
    const free = addUser(false);
    const result = await getHistory(free.user as never, addDays(today(), -89), today());
    assert.equal(result.days.length, 90);
  });

  it('/day: grátis abre até o último dia em que escreve; antes disso, 403; Pro abre qualquer dia', async () => {
    const free = addUser(false);
    const lastWritable = addDays(today(), -BACKDATE_MAX_DAYS);
    const beyond = addDays(lastWritable, -1);
    assert.equal((await get(free, `/nutrition/day?date=${lastWritable}`)).status, 200);
    const blocked = await get(free, `/nutrition/day?date=${beyond}`);
    assert.equal(blocked.status, 403);
    assert.equal(blocked.body.code, PLAN_PRO_REQUIRED_CODE);
    assert.equal(blocked.body.data, undefined);
    assert.equal((await get(free, `/nutrition/targets?date=${beyond}`)).status, 200);
    assert.equal((await get(addUser(true), `/nutrition/day?date=${beyond}`)).status, 200);
  });
});

describe('CP-N4.1 — logs', () => {
  it('nenhum alimento, hora ou total sai no log', async () => {
    const free = addUser(false);
    addFood(free, today(), 0);
    await history(free, addDays(today(), -89), today());
    await get(free, `/nutrition/day?date=${addDays(today(), -80)}`);
    const text = logged.join('\n');
    assert.ok(!text.includes(SECRET_FOOD));
    assert.ok(!/mealRhythm|completenessLevel|peakHour|sampleSize/.test(text));
  });
});
