// CP-N1.1 — Rotas /food-logs e /nutrition (servidor Express real com o
// errorHandler; FoodLog, DailyTarget e User em memória): totais do servidor,
// idempotência, janela de datas (SP e Auckland), dono e origem do registro,
// meta de cada dia, dia, histórico, metas, macroMismatch e nada de alimento
// ou valor nos logs. Respostas conferidas com os schemas do shared.
// Rodar com: pnpm --filter @blendi/api test
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, describe, it, mock } from 'node:test';

import {
  addDays,
  foodLogSchema,
  nutritionDaySchema,
  nutritionHistorySchema,
  nutritionTargetsSchema,
  todayLocalDate,
  type LocalDate,
} from '@blendi/shared';
import express from 'express';
import mongoose from 'mongoose';

import { errorHandler } from '../middlewares/errorHandler';
import { foodLogsRouter } from '../routes/foodLogs';
import { nutritionRouter } from '../routes/nutrition';
import { generateAccessToken } from '../services/auth.service';
import { recordTargetChange } from '../services/dailyTarget.service';
import { installNutritionFakes, type FakeDb } from '../services/nutritionTestFakes';

const SP = 'America/Sao_Paulo';
const AKL = 'Pacific/Auckland';
const SECRET_FOOD = 'Coxinha-Secreta-XYZ';

let db: FakeDb;
let server: Server;
let baseUrl: string;
const logged: string[] = [];

interface UserFixture {
  _id: mongoose.Types.ObjectId;
  timezone: string;
  goal: string;
  dailyCalorieTarget: number;
  dailyProteinTarget: number;
  dailyCarbTarget?: number;
  dailyFatTarget?: number;
  dailyHydrationTarget: number;
  isPro?: boolean;
}

let user: UserFixture;
let token: string;

function addUser(overrides: Partial<UserFixture> = {}): { user: UserFixture; token: string } {
  const created: UserFixture = {
    _id: new mongoose.Types.ObjectId(),
    timezone: SP,
    goal: 'Muscle',
    dailyCalorieTarget: 2000,
    dailyProteinTarget: 150,
    dailyHydrationTarget: 2500,
    ...overrides,
  };
  db.users.push({ ...created });
  return { user: created, token: generateAccessToken(String(created._id), 'cpn11@test.blendi.local') };
}

function today(timezone = SP): LocalDate {
  return todayLocalDate(timezone, new Date());
}

before(async () => {
  db = installNutritionFakes();
  for (const level of ['log', 'info', 'warn', 'error', 'debug'] as const) {
    mock.method(console, level, (...args: unknown[]) => {
      logged.push(args.map(arg => (typeof arg === 'string' ? arg : JSON.stringify(arg))).join(' '));
    });
  }

  const app = express();
  app.use(express.json({ limit: '1mb' }));
  app.use('/nutrition', nutritionRouter);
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
  body: { success?: boolean; code?: string; data?: Record<string, unknown> } | null;
}

async function call(
  path: string,
  init: { method?: string; body?: unknown; auth?: string | false } = {}
): Promise<ApiResult> {
  const headers: Record<string, string> = {};
  if (init.auth !== false) headers.Authorization = `Bearer ${init.auth ?? token}`;
  if (init.body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${baseUrl}${path}`, {
    method: init.method ?? 'GET',
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

const ITEM = { name: 'Arroz', quantity: 100, unit: 'g', calories: 130, protein: 2.7, carbs: 28, fat: 0.3 };

function newLog(overrides: Record<string, unknown> = {}) {
  return { localDate: today(), mealSlot: 'lunch', clientRequestId: randomUUID(), items: [ITEM], ...overrides };
}

function foodLogOf(result: ApiResult) {
  const parsed = foodLogSchema.safeParse(result.body?.data?.foodLog);
  assert.ok(parsed.success, JSON.stringify(parsed.success ? null : parsed.error.issues));
  return parsed.data;
}

/** Registro de outra origem gravado direto no banco (o app não cria isso no N1.1). */
function insertStored(overrides: Record<string, unknown> = {}) {
  const doc = {
    _id: new mongoose.Types.ObjectId(),
    userId: user._id,
    localDate: today(),
    mealSlot: 'lunch',
    source: 'manual',
    status: 'eaten',
    items: [{ _id: new mongoose.Types.ObjectId(), ...ITEM }],
    totals: { calories: 130, protein: 2.7, carbs: 28, fat: 0.3 },
    clientRequestId: randomUUID(),
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
  db.foodLogs.push(doc);
  return doc;
}

describe('CP-N1.1 — autenticação', () => {
  it('as seis rotas exigem token', async () => {
    const id = new mongoose.Types.ObjectId().toHexString();
    for (const [method, path] of [
      ['GET', '/nutrition/day'],
      ['GET', '/nutrition/history?from=2026-12-01&to=2026-12-02'],
      ['GET', '/nutrition/targets'],
      ['POST', '/food-logs'],
      ['PATCH', `/food-logs/${id}`],
      ['DELETE', `/food-logs/${id}`],
    ] as const) {
      const result = await call(path, { method, auth: false, body: method === 'GET' ? undefined : {} });
      assert.equal(result.status, 401, `${method} ${path}`);
    }
  });
});

describe('CP-N1.1 — POST /food-logs', () => {
  it('201: source manual, status eaten, totais do servidor (0,1 + 0,2 = 0,3) e os enviados ignorados', async () => {
    const result = await call('/food-logs', {
      method: 'POST',
      body: newLog({
        items: [
          { name: 'A', calories: 0.1, protein: 0.1, carbs: 0.1, fat: 0.1 },
          { name: 'B', calories: 0.2, protein: 0.2, carbs: 0.2, fat: 0.2 },
        ],
        totals: { calories: 9999, protein: 999, carbs: 999, fat: 999 },
        source: 'photo_ai',
        status: 'skipped',
      }),
    });
    assert.equal(result.status, 201);
    const log = foodLogOf(result);
    assert.equal(log.source, 'manual');
    assert.equal(log.status, 'eaten');
    assert.deepEqual(log.totals, { calories: 0.3, protein: 0.3, carbs: 0.3, fat: 0.3 });
    assert.equal(db.foodLogs.length, 1);
    assert.deepEqual(db.foodLogs[0]?.totals, { calories: 0.3, protein: 0.3, carbs: 0.3, fat: 0.3 });
  });

  it('valores de item guardados com 1 casa decimal', async () => {
    const result = await call('/food-logs', {
      method: 'POST',
      body: newLog({ items: [{ name: 'X', quantity: 33.333, calories: 99.96, protein: 1.45, carbs: 2.04, fat: 0.05 }] }),
    });
    const item = foodLogOf(result).items[0];
    assert.deepEqual(
      [item?.quantity, item?.calories, item?.protein, item?.carbs, item?.fat],
      [33.3, 100, 1.5, 2, 0.1]
    );
  });

  it('mesmo clientRequestId duas vezes → 1 registro, 2ª resposta 200 com o mesmo id (maiúsculas também)', async () => {
    const body = newLog();
    const first = await call('/food-logs', { method: 'POST', body });
    const second = await call('/food-logs', { method: 'POST', body });
    const third = await call('/food-logs', {
      method: 'POST',
      body: { ...body, clientRequestId: body.clientRequestId.toUpperCase() },
    });
    assert.equal(first.status, 201);
    assert.equal(second.status, 200);
    assert.equal(third.status, 200);
    assert.equal(foodLogOf(second).id, foodLogOf(first).id);
    assert.equal(foodLogOf(third).id, foodLogOf(first).id);
    assert.equal(db.foodLogs.length, 1);
  });

  it('dois envios simultâneos (chave duplicada no create) → 200 com o registro que ganhou', async () => {
    const body = newLog();
    const winner = { userId: user._id, ...body, source: 'manual', status: 'eaten', totals: ITEM, items: [ITEM] };
    db.raceOnNextCreate = winner;
    const result = await call('/food-logs', { method: 'POST', body });
    assert.equal(result.status, 200);
    assert.equal(db.foodLogs.length, 1);
    assert.equal(foodLogOf(result).id, String(db.foodLogs[0]?._id));
  });

  it('reenvio depois de a janela fechar devolve o já gravado (resposta perdida antes da meia-noite)', async () => {
    const stored = insertStored({ localDate: addDays(today(), -40) });
    const result = await call('/food-logs', {
      method: 'POST',
      body: newLog({ clientRequestId: stored.clientRequestId, localDate: stored.localDate }),
    });
    assert.equal(result.status, 200);
    assert.equal(foodLogOf(result).id, String(stored._id));
  });

  it('mesmo clientRequestId de OUTRA pessoa não colide', async () => {
    const other = addUser();
    const body = newLog();
    await call('/food-logs', { method: 'POST', body, auth: other.token });
    const mine = await call('/food-logs', { method: 'POST', body });
    assert.equal(mine.status, 201);
    assert.equal(db.foodLogs.length, 2);
  });

  for (const timezone of [SP, AKL]) {
    it(`janela (${timezone}): hoje−30 e hoje+1 aceitos; hoje−31 e hoje+2 recusados`, async () => {
      ({ user, token } = addUser({ timezone }));
      const base = today(timezone);
      for (const [offset, status] of [[-30, 201], [-31, 400], [1, 201], [2, 400], [0, 201]] as const) {
        const result = await call('/food-logs', { method: 'POST', body: newLog({ localDate: addDays(base, offset) }) });
        assert.equal(result.status, status, `offset ${offset}`);
        if (status === 400) assert.equal(result.body?.code, 'foodLog/date-out-of-window');
      }
    });
  }

  it('corpo inválido → 400 validation/invalid-input sem ecoar o valor enviado', async () => {
    const result = await call('/food-logs', {
      method: 'POST',
      body: newLog({ items: [{ ...ITEM, name: SECRET_FOOD, calories: 99999 }] }),
    });
    assert.equal(result.status, 400);
    assert.equal(result.body?.code, 'validation/invalid-input');
    assert.equal(JSON.stringify(result.body).includes(SECRET_FOOD), false);
    assert.equal(JSON.stringify(result.body).includes('99999'), false);
  });

  it('fuso da conta corrompido → 400 timezone/invalid (não 500)', async () => {
    ({ user, token } = addUser({ timezone: 'Mars/Olympus' }));
    const result = await call('/food-logs', { method: 'POST', body: newLog({ localDate: '2026-12-08' }) });
    assert.equal(result.status, 400);
    assert.equal(result.body?.code, 'timezone/invalid');
  });

  it('primeiro registro do dia grava a meta do dia (o segundo não regrava)', async () => {
    await call('/food-logs', { method: 'POST', body: newLog() });
    assert.equal(db.dailyTargets.length, 1);
    assert.equal(db.dailyTargets[0]?.localDate, today());
    assert.equal(db.dailyTargets[0]?.calories, 2000);
    db.users[0] = { ...db.users[0], dailyCalorieTarget: 1500 };
    await call('/food-logs', { method: 'POST', body: newLog() });
    assert.equal(db.dailyTargets.length, 1);
    assert.equal(db.dailyTargets[0]?.calories, 2000);
  });

  it('macroMismatch: kcal coerente → false; fora de ±15% → true (só aviso, grava igual)', async () => {
    const ok = await call('/food-logs', {
      method: 'POST',
      body: newLog({ items: [{ name: 'A', calories: 165, protein: 10, carbs: 20, fat: 5 }] }),
    });
    const off = await call('/food-logs', {
      method: 'POST',
      body: newLog({ items: [{ name: 'B', calories: 400, protein: 10, carbs: 20, fat: 5 }] }),
    });
    assert.equal(ok.status, 201);
    assert.equal(off.status, 201);
    assert.equal(foodLogOf(ok).macroMismatch, false);
    assert.equal(foodLogOf(off).macroMismatch, true);
  });

  it('CP-N2.2 — macroMismatch: só calorias → false; com um macro preenchido a regra vale', async () => {
    const onlyCalories = await call('/food-logs', {
      method: 'POST',
      body: newLog({ items: [{ name: 'A', calories: 800, protein: 0, carbs: 0, fat: 0 }] }),
    });
    const oneMacro = await call('/food-logs', {
      method: 'POST',
      body: newLog({ items: [{ name: 'B', calories: 800, protein: 10, carbs: 0, fat: 0 }] }),
    });
    assert.equal(onlyCalories.status, 201);
    assert.equal(oneMacro.status, 201);
    assert.equal(foodLogOf(onlyCalories).macroMismatch, false);
    assert.equal(foodLogOf(oneMacro).macroMismatch, true);
  });
});

describe('CP-N1.1 — PATCH e DELETE /food-logs/:id', () => {
  it('PATCH recalcula os totais e ignora source/status/totais do corpo', async () => {
    const created = foodLogOf(await call('/food-logs', { method: 'POST', body: newLog() }));
    const result = await call(`/food-logs/${created.id}`, {
      method: 'PATCH',
      body: {
        mealSlot: 'dinner',
        items: [ITEM, ITEM],
        totals: { calories: 1, protein: 1, carbs: 1, fat: 1 },
        source: 'photo_ai',
        status: 'skipped',
      },
    });
    assert.equal(result.status, 200);
    const log = foodLogOf(result);
    assert.equal(log.mealSlot, 'dinner');
    assert.equal(log.source, 'manual');
    assert.equal(log.status, 'eaten');
    assert.deepEqual(log.totals, { calories: 260, protein: 5.4, carbs: 56, fat: 0.6 });
    assert.equal(log.clientRequestId, created.clientRequestId);
  });

  it('PATCH corpo vazio → 400', async () => {
    const created = foodLogOf(await call('/food-logs', { method: 'POST', body: newLog() }));
    const result = await call(`/food-logs/${created.id}`, { method: 'PATCH', body: {} });
    assert.equal(result.status, 400);
  });

  it('PATCH de data: na janela grava a meta do dia novo; fora → 400', async () => {
    const created = foodLogOf(await call('/food-logs', { method: 'POST', body: newLog() }));
    const moved = await call(`/food-logs/${created.id}`, {
      method: 'PATCH',
      body: { localDate: addDays(today(), -3) },
    });
    assert.equal(moved.status, 200);
    assert.ok(db.dailyTargets.some(doc => doc.localDate === addDays(today(), -3)));

    const out = await call(`/food-logs/${created.id}`, { method: 'PATCH', body: { localDate: addDays(today(), -31) } });
    assert.equal(out.status, 400);
    assert.equal(out.body?.code, 'foodLog/date-out-of-window');
  });

  it('PATCH/DELETE de registro de outra pessoa → 404 (e nada muda)', async () => {
    const other = addUser();
    const theirs = foodLogOf(await call('/food-logs', { method: 'POST', body: newLog(), auth: other.token }));
    const patch = await call(`/food-logs/${theirs.id}`, { method: 'PATCH', body: { mealSlot: 'dinner' } });
    const del = await call(`/food-logs/${theirs.id}`, { method: 'DELETE' });
    assert.equal(patch.status, 404);
    assert.equal(patch.body?.code, 'foodLog/not-found');
    assert.equal(del.status, 404);
    assert.equal(db.foodLogs.length, 1);
    assert.equal(db.foodLogs[0]?.mealSlot, 'lunch');
  });

  it('id que não é ObjectId → 404 (não 500)', async () => {
    for (const method of ['PATCH', 'DELETE']) {
      const result = await call('/food-logs/abc', { method, body: method === 'PATCH' ? { mealSlot: 'dinner' } : undefined });
      assert.equal(result.status, 404, method);
      assert.equal(result.body?.code, 'foodLog/not-found');
    }
  });

  it('registro não manual → 409 foodLog/not-editable (CP-N1.2: DELETE de blend passou a valer; CP-N2.1: blend só refeição e porção)', async () => {
    const blend = insertStored({ source: 'blend', blendLogId: new mongoose.Types.ObjectId() });
    const patch = await call(`/food-logs/${String(blend._id)}`, { method: 'PATCH', body: { mealSlot: 'dinner', items: [{ name: 'X', calories: 1, protein: 0, carbs: 0, fat: 0 }] } });
    assert.equal(patch.status, 409);
    assert.equal(patch.body?.code, 'foodLog/not-editable');

    const fromPhoto = insertStored({ source: 'photo_ai' });
    const patchPhoto = await call(`/food-logs/${String(fromPhoto._id)}`, { method: 'PATCH', body: { mealSlot: 'dinner' } });
    const delPhoto = await call(`/food-logs/${String(fromPhoto._id)}`, { method: 'DELETE' });
    assert.equal(patchPhoto.status, 409);
    assert.equal(delPhoto.status, 409);
    assert.equal(delPhoto.body?.code, 'foodLog/not-editable');
    assert.equal(db.foodLogs.length, 2);
  });

  it('DELETE apaga de verdade (204); de novo → 404', async () => {
    const created = foodLogOf(await call('/food-logs', { method: 'POST', body: newLog() }));
    const first = await call(`/food-logs/${created.id}`, { method: 'DELETE' });
    assert.equal(first.status, 204);
    assert.equal(first.body, null);
    assert.equal(db.foodLogs.length, 0);
    const second = await call(`/food-logs/${created.id}`, { method: 'DELETE' });
    assert.equal(second.status, 404);
  });
});

describe('CP-N1.1 — GET /nutrition/day', () => {
  function dayOf(result: ApiResult) {
    const parsed = nutritionDaySchema.safeParse(result.body?.data);
    assert.ok(parsed.success, JSON.stringify(parsed.success ? null : parsed.error.issues));
    return parsed.data;
  }

  it('totais, quanto falta, carbo derivado sem meta (CP-N1.3), gordura com fallback e logs em ordem de criação', async () => {
    await call('/food-logs', { method: 'POST', body: newLog({ mealSlot: 'breakfast' }) });
    await call('/food-logs', {
      method: 'POST',
      body: newLog({ mealSlot: 'dinner', items: [{ name: 'Frango', calories: 300.25, protein: 50, carbs: 0, fat: 10.04 }] }),
    });
    const day = dayOf(await call('/nutrition/day'));
    assert.equal(day.localDate, today());
    assert.deepEqual(day.logs.map(log => log.mealSlot), ['breakfast', 'dinner']);
    assert.deepEqual(day.totals, { calories: 430.3, protein: 52.7, carbs: 28, fat: 10.3 });
    // CP-N1.3: sem meta de carbo = o que sobra das kcal: (2000 − 600 − 67×9) ÷ 4 → 199.
    assert.equal(day.targets.carbs, 199);
    assert.equal(day.targets.fat, 67);
    assert.deepEqual(day.remaining, { calories: 1569.7, protein: 97.3, carbs: 171, fat: 56.7 });
  });

  it('carbo com meta: remaining numérico', async () => {
    ({ user, token } = addUser({ dailyCarbTarget: 200, dailyFatTarget: 70 }));
    await call('/food-logs', { method: 'POST', body: newLog() });
    const day = dayOf(await call('/nutrition/day'));
    assert.equal(day.remaining.carbs, 172);
    assert.equal(day.remaining.fat, 69.7);
  });

  it('calorieGoal: WeightLoss só entre 90% e 100%; outro goal a partir de 100%, sem teto', async () => {
    const eat = async (calories: number, auth: string) => {
      const items = [{ name: 'X', calories, protein: 0, carbs: calories / 4, fat: 0 }];
      return call('/food-logs', { method: 'POST', auth, body: newLog({ items }) });
    };

    const weightLoss = addUser({ goal: 'WeightLoss', dailyCalorieTarget: 2000 });
    await eat(1700, weightLoss.token);
    let day = dayOf(await call('/nutrition/day', { auth: weightLoss.token }));
    assert.equal(day.calorieGoal.hit, false);
    assert.deepEqual(day.calorieGoal.range, { min: 1800, max: 2000 });
    await eat(200, weightLoss.token);
    assert.equal(dayOf(await call('/nutrition/day', { auth: weightLoss.token })).calorieGoal.hit, true);
    await eat(200, weightLoss.token);
    day = dayOf(await call('/nutrition/day', { auth: weightLoss.token }));
    assert.equal(day.calorieGoal.hit, false);

    const muscle = addUser({ goal: 'Muscle', dailyCalorieTarget: 2000 });
    await eat(1999, muscle.token);
    assert.equal(dayOf(await call('/nutrition/day', { auth: muscle.token })).calorieGoal.hit, false);
    await eat(1500, muscle.token);
    day = dayOf(await call('/nutrition/day', { auth: muscle.token }));
    assert.equal(day.calorieGoal.hit, true);
    assert.deepEqual(day.calorieGoal.range, { min: 2000 });
  });

  it('registro "skipped" aparece na lista mas não soma', async () => {
    insertStored({ status: 'skipped' });
    await call('/food-logs', { method: 'POST', body: newLog() });
    const day = dayOf(await call('/nutrition/day'));
    assert.equal(day.logs.length, 2);
    assert.equal(day.totals.calories, 130);
  });

  it('só os registros da própria pessoa e do dia pedido', async () => {
    const other = addUser();
    await call('/food-logs', { method: 'POST', body: newLog(), auth: other.token });
    await call('/food-logs', { method: 'POST', body: newLog({ localDate: addDays(today(), -1) }) });
    const day = dayOf(await call(`/nutrition/day?date=${today()}`));
    assert.equal(day.logs.length, 0);
    assert.equal(day.totals.calories, 0);
  });

  it('data inválida → 400 nutrition/invalid-date', async () => {
    for (const date of ['2026-02-31', '2026-12-8', 'hoje', '']) {
      const result = await call(`/nutrition/day?date=${encodeURIComponent(date)}`);
      assert.equal(result.status, 400, date);
      assert.equal(result.body?.code, 'nutrition/invalid-date');
    }
    const repeated = await call('/nutrition/day?date=2026-12-01&date=2026-12-02');
    assert.equal(repeated.status, 400);
  });
});

describe('CP-N1.1 — GET /nutrition/history e /targets', () => {
  function historyOf(result: ApiResult) {
    const parsed = nutritionHistorySchema.safeParse(result.body?.data);
    assert.ok(parsed.success, JSON.stringify(parsed.success ? null : parsed.error.issues));
    return parsed.data;
  }

  it('um item por dia (sem registro = 0), soma do período = soma dos dias, médias por dia registrado', async () => {
    const from = addDays(today(), -6);
    await call('/food-logs', { method: 'POST', body: newLog({ localDate: addDays(today(), -5) }) });
    await call('/food-logs', { method: 'POST', body: newLog({ localDate: addDays(today(), -5) }) });
    await call('/food-logs', { method: 'POST', body: newLog({ localDate: today() }) });
    insertStored({ localDate: addDays(today(), -2), status: 'skipped' });

    db.calls.aggregate = 0;
    const history = historyOf(await call(`/nutrition/history?from=${from}&to=${today()}`));
    assert.equal(db.calls.aggregate, 1);
    assert.equal(history.days.length, 7);
    assert.deepEqual(history.days.map(day => day.localDate), Array.from({ length: 7 }, (_, i) => addDays(from, i)));
    assert.deepEqual(history.days.map(day => day.logCount), [0, 2, 0, 0, 0, 0, 1]);
    assert.deepEqual(history.days[0]?.totals, { calories: 0, protein: 0, carbs: 0, fat: 0 });
    assert.deepEqual(history.days[1]?.totals, { calories: 260, protein: 5.4, carbs: 56, fat: 0.6 });

    const summed = history.days.reduce((acc, day) => acc + day.totals.calories, 0);
    assert.equal(history.summary.totals.calories, summed);
    assert.equal(history.summary.loggedDays, 2);
    assert.deepEqual(history.summary.averages, { calories: 195, protein: 4.1, carbs: 42, fat: 0.5 });
  });

  it('usa a meta de cada dia (mudar a meta hoje não muda o histórico)', async () => {
    const from = addDays(today(), -2);
    await call('/food-logs', { method: 'POST', body: newLog({ localDate: from }) });
    // CP-N3.4 (B7): a meta nova e o consumo ficam ACIMA do piso de calorias
    // (1.500 sem sexo informado) — abaixo dele a meta nunca bate (decisão 3).
    // Antes: meta 100 batida com 130 kcal.
    const changed = { ...db.users[0], dailyCalorieTarget: 1560 };
    db.users[0] = changed;
    await recordTargetChange(changed as never, new Date());
    const bigItem = { ...ITEM, quantity: 1200, calories: 1560, protein: 32.4, carbs: 336, fat: 3.6 };
    await call('/food-logs', { method: 'POST', body: newLog({ localDate: today(), items: [bigItem] }) });

    const history = historyOf(await call(`/nutrition/history?from=${from}&to=${today()}`));
    assert.deepEqual(history.days.map(day => day.targets.calories), [2000, 2000, 1560]);
    assert.deepEqual(history.days.map(day => day.calorieGoal.hit), [false, false, true]);
    assert.equal(history.summary.goalHitDays, 1);
  });

  it('sem nenhum registro: averages null e zeros', async () => {
    const history = historyOf(await call(`/nutrition/history?from=${addDays(today(), -1)}&to=${today()}`));
    assert.equal(history.summary.loggedDays, 0);
    assert.equal(history.summary.averages, null);
  });

  it('intervalo: 400 dias aceito; 401 → 400 invalid-range; from > to → invalid-range; faltando → invalid-date', async () => {
    const to = today();
    // CP-N4.1: o grátis recebe só o histórico do plano; 400 dias inteiros é Pro.
    ({ user, token } = addUser({ isPro: true }));
    const ok = await call(`/nutrition/history?from=${addDays(to, -399)}&to=${to}`);
    assert.equal(ok.status, 200);
    assert.equal(historyOf(ok).days.length, 400);

    const tooLong = await call(`/nutrition/history?from=${addDays(to, -400)}&to=${to}`);
    assert.equal(tooLong.status, 400);
    assert.equal(tooLong.body?.code, 'nutrition/invalid-range');

    const reversed = await call(`/nutrition/history?from=${to}&to=${addDays(to, -1)}`);
    assert.equal(reversed.status, 400);
    assert.equal(reversed.body?.code, 'nutrition/invalid-range');

    for (const query of [`from=${to}`, `to=${to}`, '', `from=ontem&to=${to}`]) {
      const missing = await call(`/nutrition/history?${query}`);
      assert.equal(missing.status, 400, query);
      assert.equal(missing.body?.code, 'nutrition/invalid-date');
    }
  });

  it('/targets: padrão hoje; meta atual sem nada gravado; a do dia depois do primeiro registro', async () => {
    const parse = (result: ApiResult) => {
      const parsed = nutritionTargetsSchema.safeParse(result.body?.data);
      assert.ok(parsed.success);
      return parsed.data;
    };
    const before = parse(await call('/nutrition/targets'));
    assert.equal(before.localDate, today());
    assert.equal(before.resolution, 'current');
    await call('/food-logs', { method: 'POST', body: newLog() });
    const afterLog = parse(await call(`/nutrition/targets?date=${today()}`));
    assert.equal(afterLog.resolution, 'day');
    const bad = await call('/nutrition/targets?date=2026-13-01');
    assert.equal(bad.status, 400);
    assert.equal(bad.body?.code, 'nutrition/invalid-date');
  });
});

describe('CP-N1.1 — logs', () => {
  it('nenhum nome de item, quantidade ou valor nutricional sai no log (nem em erro)', async () => {
    await call('/food-logs', {
      method: 'POST',
      body: newLog({ items: [{ name: SECRET_FOOD, quantity: 777, calories: 4321, protein: 123, carbs: 45, fat: 67 }] }),
    });
    ({ user, token } = addUser({ timezone: 'Mars/Olympus' }));
    await call('/food-logs', {
      method: 'POST',
      body: newLog({ localDate: '2026-12-08', items: [{ name: SECRET_FOOD, calories: 4321, protein: 1, carbs: 1, fat: 1 }] }),
    });
    const text = logged.join('\n');
    for (const secret of [SECRET_FOOD, '4321', '777']) {
      assert.equal(text.includes(secret), false, secret);
    }
  });
});
