// CP-N2.1 — O que a API ganhou para o Diário:
//   1a. GET /nutrition/day com hydration.entries (registros de água do dia,
//       pelo localDate gravado, em ordem de hora);
//   1b. DELETE /hydration-logs/:id (só o dono; ponto único de efeitos);
//   1c. PATCH /food-logs/:id de blend: só refeição e porção (macros pelo
//       BlendLog × fração, na mesma transação);
//   + contrato: as respostas reais passam pelos schemas novos do shared
//     (POST /blend-logs, POST /hydration-logs, /blend-logs/today|history,
//     /supplement-logs/history, /hydration-logs/today|history e o relatório).
//
// Servidor Express real com o errorHandler, serviços REAIS, banco em memória
// (nutritionTestFakes), missões simuladas e relógio simulado.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, afterEach, before, beforeEach, describe, it, mock } from 'node:test';

import {
  addDays,
  blendHistorySchema,
  blendLogsTodaySchema,
  createBlendLogResponseSchema,
  createHydrationLogResponseSchema,
  foodLogSchema,
  hydrationHistorySchema,
  hydrationTodaySchema,
  latestWeeklyReportSchema,
  nutritionDaySchema,
  roundNutrient,
  supplementHistorySchema,
  todayLocalDate,
  weekStartLocalDate,
  weeklyReportResponseSchema,
  type LocalDate,
  type NutritionDayResponse,
} from '@blendi/shared';
import express from 'express';
import mongoose from 'mongoose';

import { installNutritionFakes, type FakeDb } from './nutritionTestFakes';

mock.module('./missionProgress.service', {
  namedExports: { updateMissionProgress: async () => undefined },
});

const SP = 'America/Sao_Paulo';
const SECRET = 'Comida-Secreta-N21';

type Doc = Record<string, unknown>;
let db: FakeDb;
let server: Server;
let baseUrl: string;
const logged: string[] = [];
let generateAccessToken: (sub: string, email: string) => string;
let generateWeeklyReport: typeof import('./weeklyReportGenerator.service.js').generateWeeklyReport;

interface Account {
  _id: mongoose.Types.ObjectId;
  token: string;
}

function addAccount(overrides: Doc = {}): Account {
  const _id = new mongoose.Types.ObjectId();
  db.users.push({
    _id,
    email: 'cpn21@test.blendi.local',
    timezone: SP,
    goal: 'Muscle',
    weightGoal: 'gain',
    dailyCalorieTarget: 2000,
    dailyProteinTarget: 150,
    dailyHydrationTarget: 2000,
    blendCount: 0,
    currentStreak: 0,
    longestStreak: 0,
    totalXP: 0,
    isPro: true,
    locale: 'pt-BR',
    supplementStack: [
      { supplementId: 'sup-a', name: 'Creatina', dosage: '1', dailyTargetCount: 1, timing: 'morning', isActive: true, order: 0 },
    ],
    ...overrides,
  });
  return { _id, token: generateAccessToken(String(_id), 'cpn21@test.blendi.local') };
}

const stored = (account: Account) => db.users.find(doc => String(doc._id) === String(account._id)) as Doc;
const today = (): LocalDate => todayLocalDate(SP, new Date());

function setClock(instant: Date): void {
  mock.timers.reset();
  mock.timers.enable({ apis: ['Date'], now: instant });
}

before(async () => {
  db = installNutritionFakes();
  for (const level of ['log', 'info', 'warn', 'error', 'debug'] as const) {
    mock.method(console, level, (...args: unknown[]) => {
      logged.push(args.map(arg => (typeof arg === 'string' ? arg : JSON.stringify(arg))).join(' '));
    });
  }
  const { configureLogger } = await import('../utils/logger.js');
  configureLogger({ minLevel: 'debug' });
  ({ generateAccessToken } = await import('./auth.service.js'));
  ({ generateWeeklyReport } = await import('./weeklyReportGenerator.service.js'));
  const { blendLogsRouter } = await import('../routes/blendLogs.js');
  const { foodLogsRouter } = await import('../routes/foodLogs.js');
  const { hydrationLogsRouter } = await import('../routes/hydrationLogs.js');
  const { nutritionRouter } = await import('../routes/nutrition.js');
  const { supplementLogsRouter } = await import('../routes/supplementLogs.js');
  const { weeklyReportsRouter } = await import('../routes/weeklyReports.js');
  const { errorHandler } = await import('../middlewares/errorHandler.js');

  const app = express();
  app.use(express.json({ limit: '1mb' }));
  app.use('/blend-logs', blendLogsRouter);
  app.use('/food-logs', foodLogsRouter);
  app.use('/hydration-logs', hydrationLogsRouter);
  app.use('/nutrition', nutritionRouter);
  app.use('/supplement-logs', supplementLogsRouter);
  app.use('/weekly-reports', weeklyReportsRouter);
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
  db.reset();
  logged.length = 0;
  // 15:00 em São Paulo: longe da meia-noite e do meio-dia de tolerância.
  setClock(new Date('2026-12-11T18:00:00Z'));
});

afterEach(() => {
  mock.timers.reset();
  // Nenhum nome de alimento nem dado de registro nos logs.
  assert.deepEqual(logged.filter(line => line.includes(SECRET)), []);
});

interface ApiResult<T = Record<string, unknown>> {
  status: number;
  body: { success?: boolean; code?: string; data?: T } | null;
}

async function call<T = Record<string, unknown>>(
  account: Account | null,
  path: string,
  init: { method?: string; body?: unknown } = {}
): Promise<ApiResult<T>> {
  const headers: Record<string, string> = {};
  if (account) headers.Authorization = `Bearer ${account.token}`;
  if (init.body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${baseUrl}${path}`, {
    method: init.method ?? 'GET',
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

async function postWater(account: Account, amountMl: number, localDate?: LocalDate) {
  const result = await call<Doc>(account, '/hydration-logs', {
    method: 'POST',
    body: { amountMl, clientRequestId: randomUUID(), ...(localDate && { localDate }) },
  });
  assert.equal(result.status, 201, JSON.stringify(result.body));
  const parsed = createHydrationLogResponseSchema.safeParse(result.body?.data);
  assert.ok(parsed.success, `contrato POST /hydration-logs: ${JSON.stringify(parsed.error?.issues)}`);
  return parsed.data;
}

async function postBlend(account: Account, fields: Doc = {}) {
  const result = await call<Doc>(account, '/blend-logs', {
    method: 'POST',
    body: {
      recipeName: SECRET,
      protein: 30,
      carbs: 41,
      fat: 9,
      calories: 351,
      blendiModel: 'ProPlus',
      durationSeconds: 60,
      clientRequestId: randomUUID(),
      localDate: today(),
      mealSlot: 'breakfast',
      ...fields,
    },
  });
  assert.equal(result.status, 201, JSON.stringify(result.body));
  const parsed = createBlendLogResponseSchema.safeParse(result.body?.data);
  assert.ok(parsed.success, `contrato POST /blend-logs: ${JSON.stringify(parsed.error?.issues)}`);
  const blendLogId = parsed.data.log.id;
  const foodLog = db.foodLogs.find(doc => String(doc.blendLogId) === blendLogId) as Doc;
  return { blendLogId, foodLogId: String(foodLog._id) };
}

async function getDay(account: Account, localDate: string): Promise<NutritionDayResponse> {
  const result = await call<NutritionDayResponse>(account, `/nutrition/day?date=${localDate}`);
  assert.equal(result.status, 200, JSON.stringify(result.body));
  const parsed = nutritionDaySchema.safeParse(result.body?.data);
  assert.ok(parsed.success, `contrato /nutrition/day: ${JSON.stringify(parsed.error?.issues)}`);
  return parsed.data as NutritionDayResponse;
}

const xpOf = (account: Account, xpType: string, logDate: string) =>
  db.xpLogs.filter(doc => String(doc.userId) === String(account._id) && doc.xpType === xpType && doc.logDate === logDate);

// ─── 1a ──────────────────────────────────────────────────────────────────────

describe('CP-N2.1 — /nutrition/day com os registros de água (hydration.entries)', () => {
  it('só os do dia pedido, em ordem de hora, e o total é a soma deles', async () => {
    const account = addAccount();
    const yesterday = addDays(today(), -1);
    setClock(new Date('2026-12-11T12:00:00Z'));
    const first = await postWater(account, 300);
    setClock(new Date('2026-12-11T13:00:00Z'));
    await postWater(account, 500, yesterday);
    setClock(new Date('2026-12-11T14:00:00Z'));
    const second = await postWater(account, 250);
    // Registro anterior ao backfill (sem localDate): fora de qualquer dia.
    db.hydrationLogs.push({
      _id: new mongoose.Types.ObjectId(),
      userId: account._id,
      amountMl: 999,
      createdAt: new Date('2026-12-11T15:00:00Z'),
    });

    const day = await getDay(account, today());
    assert.deepEqual(
      day.hydration.entries?.map(entry => [entry.id, entry.amountMl]),
      [
        [first.log.id, 300],
        [second.log.id, 250],
      ]
    );
    assert.equal(day.hydration.totalMl, 550);
    const before = await getDay(account, yesterday);
    assert.deepEqual(before.hydration.entries?.map(entry => entry.amountMl), [500]);
  });

  it('sem água: lista vazia; meta 0 nunca é "batida"', async () => {
    const account = addAccount({ dailyHydrationTarget: 0 });
    const day = await getDay(account, today());
    assert.deepEqual(day.hydration.entries, []);
    assert.equal(day.hydration.goalHit, false);
  });
});

// ─── 1b ──────────────────────────────────────────────────────────────────────

describe('CP-N2.1 — DELETE /hydration-logs/:id', () => {
  it('dono: 204 e o registro some do dia', async () => {
    const account = addAccount();
    const water = await postWater(account, 300);
    const result = await call(account, `/hydration-logs/${water.log.id}`, { method: 'DELETE' });
    assert.equal(result.status, 204);
    assert.equal(result.body, null);
    assert.equal(db.hydrationLogs.length, 0);
    assert.equal((await getDay(account, today())).hydration.totalMl, 0);
  });

  it('outro usuário, id inexistente ou inválido → 404 hydrationLog/not-found, sem apagar', async () => {
    const owner = addAccount();
    const stranger = addAccount();
    const water = await postWater(owner, 300);
    for (const [who, id] of [
      [stranger, water.log.id],
      [owner, new mongoose.Types.ObjectId().toHexString()],
      [owner, 'abc'],
      [owner, `${water.log.id}0`],
    ] as const) {
      const result = await call(who, `/hydration-logs/${id}`, { method: 'DELETE' });
      assert.equal(result.status, 404, id);
      assert.equal(result.body?.code, 'hydrationLog/not-found');
    }
    assert.equal(db.hydrationLogs.length, 1);
  });

  it('sem token → 401', async () => {
    const owner = addAccount();
    const water = await postWater(owner, 300);
    const result = await call(null, `/hydration-logs/${water.log.id}`, { method: 'DELETE' });
    assert.equal(result.status, 401);
    assert.equal(db.hydrationLogs.length, 1);
  });

  it('ponto único: o dia deixa de ser ativo e o streak cai quando era o único registro', async () => {
    const account = addAccount();
    const water = await postWater(account, 300);
    assert.equal(db.activityDays.length, 1);
    assert.equal(stored(account).currentStreak, 1);

    await call(account, `/hydration-logs/${water.log.id}`, { method: 'DELETE' });
    assert.equal(db.activityDays.length, 0);
    assert.equal(stored(account).currentStreak, 0);
  });

  it('XP da meta de água sai quando o total cai abaixo da meta', async () => {
    const account = addAccount({ dailyHydrationTarget: 2000 });
    await postWater(account, 1000);
    const second = await postWater(account, 1000);
    assert.equal(xpOf(account, 'hydrationGoal', today()).length, 1);
    const xpBefore = Number(stored(account).totalXP);

    await call(account, `/hydration-logs/${second.log.id}`, { method: 'DELETE' });
    assert.equal(xpOf(account, 'hydrationGoal', today()).length, 0);
    assert.ok(Number(stored(account).totalXP) < xpBefore);
  });

  it('CP-N4.1 — registro fora da janela de 30 dias: 400 foodLog/date-out-of-window e nada sai (antes apagava)', async () => {
    const account = addAccount();
    const old = new mongoose.Types.ObjectId();
    db.hydrationLogs.push({
      _id: old,
      userId: account._id,
      amountMl: 300,
      localDate: addDays(today(), -45),
      streakEligible: true,
      createdAt: new Date('2026-10-27T12:00:00Z'),
    });
    const result = await call(account, `/hydration-logs/${old.toHexString()}`, { method: 'DELETE' });
    assert.equal(result.status, 400);
    assert.equal((result.body as { code?: string }).code, 'foodLog/date-out-of-window');
    assert.equal(db.hydrationLogs.length, 1);
  });

  it('semana fechada: o relatório é marcado para refazer (ponto único chamado com o dia do registro)', async () => {
    const account = addAccount();
    const lastWeek = addDays(weekStartLocalDate(today()), -2);
    const water = await postWater(account, 300, lastWeek);
    db.weeklyReports.push({
      _id: new mongoose.Types.ObjectId(),
      userId: account._id,
      weekStartDate: weekStartLocalDate(lastWeek),
      weekEndDate: addDays(weekStartLocalDate(lastWeek), 6),
      createdAt: new Date(),
    });
    await call(account, `/hydration-logs/${water.log.id}`, { method: 'DELETE' });
    assert.ok(db.weeklyReports[0]?.staleAt instanceof Date);
  });
});

// ─── 1c ──────────────────────────────────────────────────────────────────────

describe('CP-N2.1 — PATCH /food-logs/:id de blend (refeição e porção)', () => {
  it('porção: macros = BlendLog cheio × fração (nunca pelo corpo) e a fração vai para o BlendLog', async () => {
    const account = addAccount();
    const { blendLogId, foodLogId } = await postBlend(account);
    const result = await call<{ foodLog: unknown }>(account, `/food-logs/${foodLogId}`, {
      method: 'PATCH',
      // calories/totals no corpo são descartados pelo Zod.
      body: { portionFraction: 0.5, calories: 9999, totals: { calories: 9999 } },
    });
    assert.equal(result.status, 200, JSON.stringify(result.body));
    const foodLog = foodLogSchema.parse(result.body?.data?.foodLog);
    assert.deepEqual(foodLog.totals, {
      calories: roundNutrient(351 * 0.5),
      protein: 15,
      carbs: roundNutrient(41 * 0.5),
      fat: roundNutrient(9 * 0.5),
    });
    assert.equal(foodLog.items[0]?.quantity, 0.5);
    assert.equal(foodLog.items.length, 1);
    assert.equal(foodLog.localDate, today());
    assert.equal(foodLog.mealSlot, 'breakfast');
    const blend = db.blendLogs.find(doc => String(doc._id) === blendLogId) as Doc;
    assert.equal(blend.portionFraction, 0.5);
    // O BlendLog continua com os macros cheios.
    assert.equal(blend.calories, 351);
    assert.equal((await getDay(account, today())).totals.calories, roundNutrient(351 * 0.5));

    // Voltar para "tudo" refaz a partir do BlendLog (sem perder precisão).
    const back = await call<{ foodLog: unknown }>(account, `/food-logs/${foodLogId}`, {
      method: 'PATCH',
      body: { portionFraction: 1 },
    });
    assert.equal(foodLogSchema.parse(back.body?.data?.foodLog).totals.calories, 351);
  });

  it('a fração volta exata no item (¼ e ¾ sem arredondar), na edição, na leitura do dia e na criação', async () => {
    const account = addAccount();
    const { foodLogId } = await postBlend(account);
    for (const portionFraction of [0.25, 0.5, 0.75, 1]) {
      const result = await call<{ foodLog: unknown }>(account, `/food-logs/${foodLogId}`, {
        method: 'PATCH',
        body: { portionFraction },
      });
      assert.equal(foodLogSchema.parse(result.body?.data?.foodLog).items[0]?.quantity, portionFraction);
      assert.equal((await getDay(account, today())).logs[0]?.items[0]?.quantity, portionFraction);
    }
    const { buildBlendFoodLogFields } = await import('./blendFoodLog.service.js');
    for (const portionFraction of [0.25, 0.75] as const) {
      const fields = buildBlendFoodLogFields(
        {
          _id: new mongoose.Types.ObjectId(),
          userId: account._id,
          recipeName: 'Verde',
          calories: 351,
          protein: 30,
          carbs: 41,
          fat: 9,
          createdAt: new Date(),
          portionFraction,
        },
        { localDate: today(), mealSlot: 'lunch', clientRequestId: randomUUID(), streakEligible: true }
      );
      assert.equal(fields.items[0]?.quantity, portionFraction);
      assert.equal(fields.totals.calories, roundNutrient(351 * portionFraction));
    }
  });

  it('refeição sozinha e refeição + porção juntas', async () => {
    const account = addAccount();
    const { foodLogId } = await postBlend(account);
    const meal = await call<{ foodLog: unknown }>(account, `/food-logs/${foodLogId}`, {
      method: 'PATCH',
      body: { mealSlot: 'dinner' },
    });
    assert.equal(meal.status, 200);
    assert.equal(foodLogSchema.parse(meal.body?.data?.foodLog).mealSlot, 'dinner');
    const both = await call<{ foodLog: unknown }>(account, `/food-logs/${foodLogId}`, {
      method: 'PATCH',
      body: { mealSlot: 'supper', portionFraction: 0.25 },
    });
    const foodLog = foodLogSchema.parse(both.body?.data?.foodLog);
    assert.equal(foodLog.mealSlot, 'supper');
    assert.equal(foodLog.totals.protein, 7.5);
  });

  it('data ou itens no PATCH de blend → 409 foodLog/not-editable, sem mudar nada', async () => {
    const account = addAccount();
    const { foodLogId } = await postBlend(account);
    const before = JSON.stringify(db.foodLogs);
    for (const body of [
      { localDate: addDays(today(), -1) },
      { portionFraction: 0.5, items: [{ name: SECRET, calories: 1, protein: 0, carbs: 0, fat: 0 }] },
      { mealSlot: 'lunch', localDate: today() },
    ]) {
      const result = await call(account, `/food-logs/${foodLogId}`, { method: 'PATCH', body });
      assert.equal(result.status, 409, JSON.stringify(body));
      assert.equal(result.body?.code, 'foodLog/not-editable');
    }
    assert.equal(JSON.stringify(db.foodLogs), before);
  });

  it('porção num registro manual → 409; fração inválida → 400', async () => {
    const account = addAccount();
    const manual = await call<{ foodLog: { id: string } }>(account, '/food-logs', {
      method: 'POST',
      body: {
        localDate: today(),
        mealSlot: 'lunch',
        clientRequestId: randomUUID(),
        items: [{ name: SECRET, calories: 100, protein: 5, carbs: 10, fat: 2 }],
      },
    });
    const manualId = manual.body?.data?.foodLog.id;
    const portion = await call(account, `/food-logs/${manualId}`, { method: 'PATCH', body: { portionFraction: 0.5 } });
    assert.equal(portion.status, 409);
    assert.equal(portion.body?.code, 'foodLog/not-editable');

    const { foodLogId } = await postBlend(account);
    const invalid = await call(account, `/food-logs/${foodLogId}`, { method: 'PATCH', body: { portionFraction: 0.3 } });
    assert.equal(invalid.status, 400);
  });

  it('de outra pessoa → 404; BlendLog sumido no meio → 404 sem gravar', async () => {
    const owner = addAccount();
    const stranger = addAccount();
    const { blendLogId, foodLogId } = await postBlend(owner);
    const result = await call(stranger, `/food-logs/${foodLogId}`, { method: 'PATCH', body: { portionFraction: 0.5 } });
    assert.equal(result.status, 404);

    db.blendLogs.splice(db.blendLogs.findIndex(doc => String(doc._id) === blendLogId), 1);
    const orphan = await call(owner, `/food-logs/${foodLogId}`, { method: 'PATCH', body: { portionFraction: 0.5 } });
    assert.equal(orphan.status, 404);
    assert.equal((db.foodLogs[0]?.totals as Doc).calories, 351);
  });

  it('ponto único: meia porção abaixo da meta de calorias tira o XP da meta (o XP do blend fica)', async () => {
    // CP-N3.4 (B7): meta e blend ACIMA do piso (1.500 sem sexo informado);
    // antes meta 300 com blend de 351 kcal, que agora nunca bate (decisão 3).
    const account = addAccount({ dailyCalorieTarget: 1600 });
    const { foodLogId } = await postBlend(account, { calories: 1600, carbs: 351 });
    assert.equal(xpOf(account, 'calorieGoal', today()).length, 1);
    const blendXp = db.xpLogs.filter(doc => doc.xpType === 'blend').length;

    await call(account, `/food-logs/${foodLogId}`, { method: 'PATCH', body: { portionFraction: 0.5 } });
    assert.equal(xpOf(account, 'calorieGoal', today()).length, 0);
    assert.equal(db.xpLogs.filter(doc => doc.xpType === 'blend').length, blendXp);

    // De volta a "tudo" (hoje, registro elegível): a meta dá XP de novo.
    await call(account, `/food-logs/${foodLogId}`, { method: 'PATCH', body: { portionFraction: 1 } });
    assert.equal(xpOf(account, 'calorieGoal', today()).length, 1);
  });
});

// ─── Contrato: respostas reais × schemas do shared ──────────────────────────

describe('CP-N2.1 — contrato das rotas sem schema até o N1.5', () => {
  it('/blend-logs/today e /history, /hydration-logs/today e /history, /supplement-logs/history', async () => {
    const account = addAccount();
    await postBlend(account);
    // Blend sem nome: a API manda null (antes /today omitia a chave).
    await postBlend(account, { recipeName: undefined });
    await postWater(account, 300);
    db.supplementLogs.push({
      _id: new mongoose.Types.ObjectId(),
      userId: account._id,
      supplementId: 'sup-a',
      supplementName: 'Creatina',
      logDate: today(),
      consumedCount: 1,
      createdAt: new Date(),
    });
    const from = `${addDays(today(), -6)}T00:00:00.000Z`;
    const to = `${today()}T23:59:59.999Z`;

    const todayBlends = await call(account, '/blend-logs/today');
    const parsedToday = blendLogsTodaySchema.safeParse(todayBlends.body?.data);
    assert.ok(parsedToday.success, JSON.stringify(parsedToday.error?.issues));
    assert.ok(parsedToday.data.logs.some(log => log.recipeName === null));

    const checks: Array<[string, { safeParse: (value: unknown) => { success: boolean; error?: unknown } }]> = [
      [`/blend-logs/history?from=${from}&to=${to}`, blendHistorySchema],
      ['/hydration-logs/today', hydrationTodaySchema],
      [`/hydration-logs/history?from=${from}&to=${to}`, hydrationHistorySchema],
      [`/supplement-logs/history?from=${from}&to=${to}`, supplementHistorySchema],
    ];
    for (const [path, schema] of checks) {
      const result = await call(account, path);
      assert.equal(result.status, 200, path);
      const parsed = schema.safeParse(result.body?.data);
      assert.ok(parsed.success, `${path}: ${JSON.stringify(parsed.error)}`);
    }
  });

  it('relatório semanal: /latest (sem e com relatório) e ?weekStart', async () => {
    const account = addAccount();
    const empty = await call(account, '/weekly-reports/latest');
    assert.ok(latestWeeklyReportSchema.safeParse(empty.body?.data).success, JSON.stringify(empty.body));

    const lastWeekDay = addDays(weekStartLocalDate(today()), -3);
    await postBlend(account, { localDate: lastWeekDay });
    await postWater(account, 300, lastWeekDay);
    const weekStart = weekStartLocalDate(lastWeekDay);
    // O gerador real monta os dados; o job grava o documento (aqui, direto).
    const data = await generateWeeklyReport(String(account._id), weekStart, addDays(weekStart, 6), new Date());
    db.weeklyReports.push({
      _id: new mongoose.Types.ObjectId(),
      userId: account._id,
      weekStartDate: weekStart,
      weekEndDate: addDays(weekStart, 6),
      isProAtGeneration: true,
      data,
      createdAt: new Date(),
    });

    const latest = await call(account, '/weekly-reports/latest');
    const parsedLatest = latestWeeklyReportSchema.safeParse(latest.body?.data);
    assert.ok(parsedLatest.success, JSON.stringify(parsedLatest.error?.issues));
    assert.equal(parsedLatest.data.hasReport, true);

    const byWeek = await call(account, `/weekly-reports?weekStart=${weekStart}`);
    const parsedWeek = weeklyReportResponseSchema.safeParse(byWeek.body?.data);
    assert.ok(parsedWeek.success, JSON.stringify(parsedWeek.error?.issues));
  });
});
