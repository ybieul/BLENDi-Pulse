// CP-N4.5 — Testes focados do fechamento do bloco 4, pelas rotas reais
// (Express) sobre o banco em memória, relógio simulado em São Paulo:
//   • loggedAt (a hora do toque): válido, outro dia, futuro além da folga,
//     ausente, ilegível e reenvio idempotente; água; ordem do /nutrition/day;
//   • dia da dieta numa consulta só (a última opção comida de TODAS as
//     refeições) e a mesma resposta da regra antiga;
//   • comparação da capa do relatório (grátis também), completada na leitura
//     para comparação antiga; relatório marcado para refazer é refeito na
//     leitura; XP da capa quando o XPLog já expirou.
// Rodar com: pnpm --filter @blendi/api test
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, afterEach, before, beforeEach, describe, it, mock } from 'node:test';

import {
  DIET_DEFAULT_DAY_TYPE_ID,
  LOGGED_AT_CLOCK_SLACK_MINUTES,
  addDays,
  dietDayResponseSchema,
  nutritionDaySchema,
  startOfLocalDayUtc,
  weeklyReportResponseSchema,
  type LocalDate,
  type WeeklyReportData,
} from '@blendi/shared';
import express from 'express';
import mongoose from 'mongoose';

import { callApi, captureConsole, startTestServer, type TestServer } from '../services/dietTestFakes';
import { installDietMarkingFakes, type DietMarkingFakeDb } from '../services/dietMarkingTestFakes';

mock.module('../services/analytics.service', { namedExports: { captureServerEvent: mock.fn() } });

const SP = 'America/Sao_Paulo';
const HOUR_MS = 3_600_000;
const MINUTE_MS = 60_000;
// Segunda 28/12, 10h em SP. Semanas fechadas: 14–20/12 e 21–27/12.
const NOW = new Date('2026-12-28T10:00:00-03:00');
const TODAY = '2026-12-28' as LocalDate;
const YESTERDAY = addDays(TODAY, -1);
const WEEK_A = '2026-12-14' as LocalDate;
const WEEK_B = '2026-12-21' as LocalDate;

type Doc = Record<string, unknown>;
let db: DietMarkingFakeDb;
let server: TestServer;
let logged: string[];
let generateAccessToken: (userId: string, email: string) => string;
let jobs: typeof import('../jobs/notifications.jobs.js');
let generator: typeof import('../services/weeklyReportGenerator.service.js');
let dietMealLog: typeof import('../services/dietMealLog.service.js');

interface Account {
  user: Doc & { _id: mongoose.Types.ObjectId };
  token: string;
}

function addUser(isPro = true): Account {
  const user = {
    _id: new mongoose.Types.ObjectId(),
    email: `cpn45-${randomUUID()}@test.blendi.local`,
    timezone: SP,
    goal: 'Muscle',
    weightGoal: 'maintain',
    dailyCalorieTarget: 2000,
    dailyProteinTarget: 150,
    dailyHydrationTarget: 2500,
    blendCount: 0,
    currentStreak: 0,
    longestStreak: 0,
    totalXP: 0,
    isPro,
    locale: 'pt-BR',
    supplementStack: [] as Doc[],
  };
  db.nutrition.users.push(user);
  return { user, token: generateAccessToken(String(user._id), String(user.email)) };
}

const call = (account: Account, path: string, init: { method?: string; body?: unknown } = {}) =>
  callApi(server.baseUrl, path, { ...init, token: account.token });

const at = (localDate: LocalDate, hour: number, minute = 0) =>
  new Date(startOfLocalDayUtc(localDate, SP).getTime() + hour * HOUR_MS + minute * MINUTE_MS);

const foodBody = (extra: Doc = {}) => ({
  localDate: YESTERDAY,
  mealSlot: 'lunch',
  clientRequestId: randomUUID(),
  items: [{ name: 'Arroz', calories: 300, protein: 10, carbs: 60, fat: 2 }],
  ...extra,
});

const storedLog = (id: unknown) => db.nutrition.foodLogs.find(doc => String(doc._id) === String(id));

function addFood(account: Account, localDate: LocalDate, totals: Doc, extra: Doc = {}) {
  const createdAt = at(localDate, 12);
  db.nutrition.foodLogs.push({
    _id: new mongoose.Types.ObjectId(),
    userId: account.user._id,
    localDate,
    mealSlot: 'lunch',
    source: 'manual',
    status: 'eaten',
    items: [],
    totals: { calories: 0, protein: 0, carbs: 0, fat: 0, ...totals },
    clientRequestId: randomUUID(),
    createdAt,
    updatedAt: createdAt,
    ...extra,
  });
}

before(async () => {
  db = installDietMarkingFakes();
  logged = captureConsole();
  ({ generateAccessToken } = await import('../services/auth.service.js'));
  jobs = await import('../jobs/notifications.jobs.js');
  generator = await import('../services/weeklyReportGenerator.service.js');
  dietMealLog = await import('../services/dietMealLog.service.js');
  const { foodLogsRouter } = await import('../routes/foodLogs.js');
  const { hydrationLogsRouter } = await import('../routes/hydrationLogs.js');
  const { nutritionRouter } = await import('../routes/nutrition.js');
  const { dietPlanRouter } = await import('../routes/dietPlan.js');
  const { weeklyReportsRouter } = await import('../routes/weeklyReports.js');
  const { dietPlanJsonParser } = await import('../middlewares/dietPlanBody.js');
  const { errorHandler } = await import('../middlewares/errorHandler.js');
  server = await startTestServer(app => {
    app.use('/diet-plan', dietPlanJsonParser, dietPlanRouter);
    app.use('/food-logs', express.json(), foodLogsRouter);
    app.use('/hydration-logs', express.json(), hydrationLogsRouter);
    app.use('/nutrition', nutritionRouter);
    app.use('/weekly-reports', weeklyReportsRouter);
    app.use(errorHandler);
  });
});

after(async () => {
  mock.timers.reset();
  await server.close();
  mock.restoreAll();
});

beforeEach(() => {
  mock.timers.reset();
  mock.timers.enable({ apis: ['Date'], now: NOW });
  db.reset();
  logged.length = 0;
});

afterEach(() => mock.timers.reset());

// ─── loggedAt ────────────────────────────────────────────────────────────────

describe('CP-N4.5 — loggedAt (a hora do toque)', () => {
  it('válido (mesmo dia local, no fuso da conta): gravado e devolvido', async () => {
    const me = addUser();
    const loggedAt = at(YESTERDAY, 13, 15).toISOString();
    const result = await call(me, '/food-logs', { method: 'POST', body: foodBody({ loggedAt }) });
    assert.equal(result.status, 201, JSON.stringify(result.body));
    const foodLog = (result.body?.data as { foodLog: { id: string; loggedAt: string } }).foodLog;
    assert.equal(foodLog.loggedAt, loggedAt);
    assert.equal((storedLog(foodLog.id)?.loggedAt as Date).toISOString(), loggedAt);
  });

  it('outro dia local (no fuso da conta) e futuro além da folga: ignorados sem erro', async () => {
    const me = addUser();
    // 23:30 de ontem em SP = 02:30Z de hoje: é o MESMO dia local → vale.
    const lateNight = at(YESTERDAY, 23, 30).toISOString();
    const valid = await call(me, '/food-logs', { method: 'POST', body: foodBody({ loggedAt: lateNight }) });
    assert.equal(valid.status, 201);
    assert.equal((storedLog((valid.body?.data as { foodLog: { id: string } }).foodLog.id)?.loggedAt as Date).toISOString(), lateNight);

    const ignored: Array<[LocalDate, Date]> = [
      [YESTERDAY, at(addDays(YESTERDAY, -1), 20)], // anteontem
      [YESTERDAY, at(TODAY, 0, 5)], // hoje, para um registro de ontem
      [TODAY, new Date(NOW.getTime() + (LOGGED_AT_CLOCK_SLACK_MINUTES + 1) * MINUTE_MS)], // futuro além da folga
    ];
    for (const [localDate, instant] of ignored) {
      const result = await call(me, '/food-logs', { method: 'POST', body: foodBody({ localDate, loggedAt: instant.toISOString() }) });
      assert.equal(result.status, 201, JSON.stringify(result.body));
      const id = (result.body?.data as { foodLog: { id: string } }).foodLog.id;
      assert.equal(storedLog(id)?.loggedAt, undefined, instant.toISOString());
    }
    // Dentro da folga (relógio do aparelho um pouco adiantado): vale.
    const slack = new Date(NOW.getTime() + (LOGGED_AT_CLOCK_SLACK_MINUTES - 1) * MINUTE_MS).toISOString();
    const ok = await call(me, '/food-logs', { method: 'POST', body: foodBody({ loggedAt: slack, localDate: TODAY }) });
    assert.equal((storedLog((ok.body?.data as { foodLog: { id: string } }).foodLog.id)?.loggedAt as Date).toISOString(), slack);
  });

  it('ausente ou ilegível: aceita, não grava e a resposta usa o createdAt', async () => {
    const me = addUser();
    for (const extra of [{}, { loggedAt: 'ontem à tarde' }, { loggedAt: 12 }]) {
      const result = await call(me, '/food-logs', { method: 'POST', body: foodBody(extra) });
      assert.equal(result.status, 201, JSON.stringify(result.body));
      const foodLog = (result.body?.data as { foodLog: { id: string; loggedAt: string; createdAt: string } }).foodLog;
      assert.equal(storedLog(foodLog.id)?.loggedAt, undefined);
      assert.equal(foodLog.loggedAt, foodLog.createdAt);
    }
  });

  it('reenvio do mesmo clientRequestId: o mesmo registro, a hora do primeiro', async () => {
    const me = addUser();
    const body = foodBody({ loggedAt: at(YESTERDAY, 8).toISOString() });
    const first = await call(me, '/food-logs', { method: 'POST', body });
    const again = await call(me, '/food-logs', { method: 'POST', body: { ...body, loggedAt: at(YESTERDAY, 9).toISOString() } });
    assert.equal(first.status, 201);
    assert.equal(again.status, 200);
    const id = (first.body?.data as { foodLog: { id: string } }).foodLog.id;
    assert.equal((again.body?.data as { foodLog: { id: string } }).foodLog.id, id);
    assert.equal(db.nutrition.foodLogs.filter(doc => String(doc.userId) === String(me.user._id)).length, 1);
    assert.equal((storedLog(id)?.loggedAt as Date).toISOString(), at(YESTERDAY, 8).toISOString());
  });

  it('/nutrition/day: comida e água pela hora do toque (enviados fora de ordem)', async () => {
    const me = addUser();
    await call(me, '/food-logs', { method: 'POST', body: foodBody({ loggedAt: at(YESTERDAY, 19).toISOString(), mealSlot: 'dinner' }) });
    await call(me, '/food-logs', { method: 'POST', body: foodBody({ loggedAt: at(YESTERDAY, 7).toISOString(), mealSlot: 'breakfast' }) });
    for (const hour of [18, 6]) {
      const water = await call(me, '/hydration-logs', {
        method: 'POST',
        body: { amountMl: 250, clientRequestId: randomUUID(), localDate: YESTERDAY, loggedAt: at(YESTERDAY, hour).toISOString() },
      });
      assert.ok([200, 201].includes(water.status), JSON.stringify(water.body));
    }
    const result = await call(me, `/nutrition/day?date=${YESTERDAY}`);
    const day = nutritionDaySchema.parse(result.body?.data);
    assert.deepEqual(day.logs.map(log => log.mealSlot), ['breakfast', 'dinner']);
    assert.deepEqual(
      (day.hydration.entries ?? []).map(entry => entry.loggedAt),
      [at(YESTERDAY, 6).toISOString(), at(YESTERDAY, 18).toISOString()]
    );
  });

  it('mudar o dia do registro tira a hora do toque (ela era do dia antigo)', async () => {
    const me = addUser();
    const created = await call(me, '/food-logs', { method: 'POST', body: foodBody({ loggedAt: at(YESTERDAY, 13).toISOString() }) });
    const id = (created.body?.data as { foodLog: { id: string } }).foodLog.id;
    const moved = await call(me, `/food-logs/${id}`, { method: 'PATCH', body: { localDate: TODAY } });
    assert.equal(moved.status, 200, JSON.stringify(moved.body));
    assert.equal(storedLog(id)?.loggedAt, undefined);
    const edited = await call(me, `/food-logs/${id}`, { method: 'PATCH', body: { mealSlot: 'dinner' } });
    assert.equal(edited.status, 200);
  });

  it('nenhum dado de saúde nos logs', () => {
    assert.doesNotMatch(logged.join('\n'), /Arroz|amountMl|calories/);
  });
});

// ─── Dia da dieta numa consulta só ───────────────────────────────────────────

const option = (id: string, calories: number) => ({ id, label: id === 'opt_a' ? 'a' : 'b', totals: { calories, protein: 10, carbs: 10, fat: 5 } });

function planBody(): Doc {
  return {
    author: 'nutritionist',
    source: 'manual',
    dayTypes: [{ id: DIET_DEFAULT_DAY_TYPE_ID, name: 'Todos os dias', weekdays: [] }],
    meals: ['breakfast', 'lunch', 'snack', 'dinner'].map((id, index) => ({
      id,
      name: `Refeição ${index + 1}`,
      referenceOptionId: 'opt_a',
      options: [option('opt_a', 300), option('opt_b', 400)],
    })),
  };
}

describe('CP-N4.5 — dia da dieta: a última opção comida numa consulta só', () => {
  it('GET /diet-plan/day faz UMA agregação para todas as refeições, com a mesma resposta da regra antiga', async () => {
    const me = addUser();
    const put = await call(me, '/diet-plan', { method: 'PUT', body: planBody() });
    assert.equal(put.status, 200, JSON.stringify(put.body).slice(0, 400));
    const plan = db.diet.dietPlans.find(doc => String(doc.userId) === String(me.user._id)) as Doc;
    plan.activeFrom = addDays(TODAY, -10);
    // Marcações de dias anteriores (e uma DEPOIS do dia pedido, que não conta).
    const markOn = (localDate: LocalDate, dietMealId: string, status: string, dietOptionId: string | null, minutes = 0) =>
      addFood(me, localDate, { calories: 300 }, {
        source: 'diet_plan',
        dietMealId,
        status,
        dietOptionId,
        dietPlanVersion: 1,
        updatedAt: new Date(at(localDate, 12).getTime() + minutes * MINUTE_MS),
      });
    markOn(addDays(TODAY, -5), 'breakfast', 'eaten', 'opt_a');
    markOn(addDays(TODAY, -3), 'breakfast', 'eaten', 'opt_b');
    markOn(addDays(TODAY, -2), 'breakfast', 'deviated', 'opt_a'); // não é "comi"
    markOn(addDays(TODAY, -4), 'lunch', 'eaten', 'opt_b');
    markOn(addDays(TODAY, -4), 'lunch', 'eaten', 'opt_a', 30); // mesmo dia, atualizada depois
    markOn(addDays(TODAY, -1), 'snack', 'skipped', null);
    markOn(addDays(TODAY, 1), 'dinner', 'eaten', 'opt_b'); // depois do dia pedido

    // A regra antiga: a marcação "comi" mais recente até o dia (dia, depois updatedAt).
    const expected = (mealId: string) => {
      const rows = db.nutrition.foodLogs
        .filter(doc => String(doc.userId) === String(me.user._id) && doc.source === 'diet_plan' && doc.dietMealId === mealId && doc.status === 'eaten' && String(doc.localDate) <= TODAY)
        .sort((a, b) => String(b.localDate).localeCompare(String(a.localDate)) || (b.updatedAt as Date).getTime() - (a.updatedAt as Date).getTime());
      return (rows[0]?.dietOptionId as string | undefined) ?? null;
    };

    const before = db.nutrition.calls.foodLogLastEatenAggregate;
    const result = await call(me, `/diet-plan/day?date=${TODAY}`);
    assert.equal(result.status, 200, JSON.stringify(result.body).slice(0, 400));
    assert.equal(db.nutrition.calls.foodLogLastEatenAggregate - before, 1, 'uma agregação para as 4 refeições');
    const day = dietDayResponseSchema.parse(result.body?.data).day;
    for (const meal of day.meals) assert.equal(meal.lastEatenOptionId ?? null, expected(meal.id), meal.id);
    assert.equal(day.meals.find(meal => meal.id === 'breakfast')?.lastEatenOptionId, 'opt_b');
    assert.equal(day.meals.find(meal => meal.id === 'lunch')?.lastEatenOptionId, 'opt_a');

    // A função de uma refeição (o POST de marcação) dá o mesmo.
    for (const mealId of ['breakfast', 'lunch', 'snack', 'dinner']) {
      assert.equal(await dietMealLog.findLastEatenOptionId(me.user._id, mealId, TODAY), expected(mealId), mealId);
    }
    const map = await dietMealLog.findLastEatenOptionIds(me.user._id, [], TODAY);
    assert.equal(map.size, 0, 'sem refeição: nada');
  });
});

// ─── Comparação da capa ──────────────────────────────────────────────────────

async function store(account: Account, weekStart: LocalDate) {
  await jobs.storeWeeklyReport(account.user._id, weekStart, addDays(weekStart, 6), new Date());
  return db.nutrition.weeklyReports.find(doc => String(doc.userId) === String(account.user._id) && doc.weekStartDate === weekStart) as Doc;
}

async function report(account: Account, weekStart: LocalDate) {
  const result = await call(account, `/weekly-reports?weekStart=${weekStart}`);
  assert.equal(result.status, 200, JSON.stringify(result.body).slice(0, 400));
  return weeklyReportResponseSchema.parse(result.body?.data);
}

function seedTwoWeeks(account: Account) {
  addFood(account, addDays(WEEK_A, 1), { calories: 2000, protein: 100 });
  addFood(account, addDays(WEEK_B, 1), { calories: 2200, protein: 110 });
  addFood(account, addDays(WEEK_B, 2), { calories: 2200, protein: 110 });
}

describe('CP-N4.5 — comparação da capa com a semana anterior', () => {
  it('os 4 números (dieta nula sem dieta; XP 0 × 0 = igual); a 1ª semana não compara; o grátis recebe', async () => {
    for (const isPro of [true, false]) {
      const me = addUser(isPro);
      seedTwoWeeks(me);
      await store(me, WEEK_A);
      await store(me, WEEK_B);
      const first = await report(me, WEEK_A);
      assert.equal(first.previousWeekComparison, undefined);
      const second = await report(me, WEEK_B);
      assert.deepEqual(second.previousWeekComparison?.cover, {
        avgCaloriesDeltaPercent: 10,
        dietFollowedDeltaPoints: null,
        avgProteinDeltaPercent: 10,
        xpEarnedDeltaPercent: 0,
      });
      // O campo antigo continua (builds antigos leem).
      assert.equal(typeof second.previousWeekComparison?.avgProteinPerDayDeltaPercent, 'number');
    }
  });

  it('comparação gravada sem a capa (antes do CP-N4.5): completada na leitura, sem subir a versão', async () => {
    const me = addUser();
    seedTwoWeeks(me);
    await store(me, WEEK_A);
    const doc = await store(me, WEEK_B);
    const version = doc.generatorVersion;
    delete (doc.previousWeekComparison as Doc).cover;
    const read = await report(me, WEEK_B);
    assert.equal(read.previousWeekComparison?.cover?.avgCaloriesDeltaPercent, 10);
    assert.ok((doc.previousWeekComparison as Doc).cover, 'gravada');
    assert.equal(doc.generatorVersion, version);
  });

  it('relatório marcado para refazer (registro numa semana fechada): a leitura já mostra o número novo', async () => {
    const me = addUser();
    seedTwoWeeks(me);
    await store(me, WEEK_A);
    await store(me, WEEK_B);
    const created = await call(me, '/food-logs', { method: 'POST', body: foodBody({ localDate: addDays(WEEK_B, 3) }) });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const doc = db.nutrition.weeklyReports.find(item => String(item.userId) === String(me.user._id) && item.weekStartDate === WEEK_B) as Doc;
    assert.ok(doc.staleAt instanceof Date, 'marcado');
    const read = await report(me, WEEK_B);
    assert.equal(read.data.cover?.loggedDays, 3);
    assert.equal(doc.staleAt, undefined, 'a marca sai');
  });

  it('XP expirado na origem (semana além do TTL): a capa fica com o XP gravado, igual à gamificação', () => {
    const cover = { headline: { key: 'started', params: {} }, loggedDays: 1, avgCalories: 2000, avgProtein: 100, dietFollowedPercent: null, completeDays: 0 };
    const data = (xpEarned: number) =>
      ({
        nutrition: {},
        hydration: {},
        supplements: {},
        gamification: { xpEarned, currentLevel: 1, missionsCompleted: 0, blendDaysInWeek: 0, currentStreak: 0, levelUpOccurred: false },
        cover: { ...cover, xpEarned },
      }) as unknown as WeeklyReportData;
    const longAfter = new Date(NOW.getTime() + 200 * 24 * HOUR_MS);
    const merged = generator.mergeRegeneratedReportData(data(80), data(0), WEEK_A, longAfter);
    assert.equal(merged.gamification.xpEarned, 80);
    assert.equal(merged.cover?.xpEarned, 80);
    const recent = generator.mergeRegeneratedReportData(data(80), data(30), WEEK_A, NOW);
    assert.equal(recent.cover?.xpEarned, 30);
    assert.equal(recent.gamification.xpEarned, 30);
  });
});
