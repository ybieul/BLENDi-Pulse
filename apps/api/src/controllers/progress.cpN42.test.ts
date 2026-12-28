// CP-N4.2 — Minha dieta, blends e suplementos no /nutrition/history; histórico
// do stack (PUT/DELETE, pausa, migração preguiçosa) e check de suplemento com
// localDate + clientRequestId (fila offline). Servidor Express real, coleções
// em memória. Rodar com: pnpm --filter @blendi/api test
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, beforeEach, describe, it, mock } from 'node:test';

import {
  BACKDATE_MAX_DAYS,
  DIET_DEFAULT_DAY_TYPE_ID,
  FREE_HISTORY_DAYS,
  SUPPLEMENT_STACK_HISTORY_MAX,
  addDays,
  localDateRange,
  localDateWeekday,
  nutritionHistorySchema,
  startOfLocalDayUtc,
  todayLocalDate,
  type LocalDate,
} from '@blendi/shared';
import express from 'express';
import mongoose from 'mongoose';

import { errorHandler } from '../middlewares/errorHandler';
import { SupplementLogModel } from '../models/SupplementLog';
import { nutritionRouter } from '../routes/nutrition';
import { supplementStackRouter } from '../routes/supplementStack';
import { generateAccessToken } from '../services/auth.service';
import { FOOD_LOG_ERROR_CODES } from '../services/foodLog.service';
import { installNutritionFakes, type FakeDb } from '../services/nutritionTestFakes';

const SP = 'America/Sao_Paulo';
const SECRET_SUPPLEMENT = 'Vitamina-Secreta-XYZ';
const HOUR_MS = 3_600_000;

type Doc = Record<string, unknown>;

let db: FakeDb;
let server: Server;
let baseUrl: string;
const logged: string[] = [];

const today = () => todayLocalDate(SP, new Date());
const day = (offset: number) => addDays(today(), offset);

function addUser(isPro: boolean, extra: Doc = {}) {
  const user = {
    _id: new mongoose.Types.ObjectId(),
    timezone: SP,
    goal: 'Muscle',
    dailyCalorieTarget: 2000,
    dailyProteinTarget: 150,
    dailyHydrationTarget: 2500,
    isPro,
    supplementStack: [] as Doc[],
    ...extra,
  };
  db.users.push(user);
  return { user, token: generateAccessToken(String(user._id), 'cpn42@test.blendi.local') };
}

type Account = ReturnType<typeof addUser>;
const stored = (account: Account) => db.users.find(doc => String(doc._id) === String(account.user._id)) as Doc;

function addFood(account: Account, localDate: LocalDate, overrides: Doc = {}) {
  const createdAt = new Date(startOfLocalDayUtc(localDate, SP).getTime() + 12 * HOUR_MS);
  db.foodLogs.push({
    _id: new mongoose.Types.ObjectId(),
    userId: account.user._id,
    localDate,
    mealSlot: 'lunch',
    source: 'manual',
    status: 'eaten',
    items: [],
    totals: { calories: 500, protein: 30, carbs: 50, fat: 15 },
    clientRequestId: randomUUID(),
    createdAt,
    updatedAt: createdAt,
    ...overrides,
  });
}

function addMark(account: Account, localDate: LocalDate, dietMealId: string, status: string, portionFraction?: number) {
  addFood(account, localDate, { source: 'diet_plan', dietMealId, status, ...(portionFraction !== undefined && { portionFraction }) });
}

function addDiet(account: Account, activeFrom: LocalDate, meals: Doc[], dayTypes: Doc[] = [{ id: DIET_DEFAULT_DAY_TYPE_ID, name: 'Todos', weekdays: [] }], activeTo?: LocalDate) {
  db.dietPlans.push({
    _id: new mongoose.Types.ObjectId(),
    userId: account.user._id,
    activeFrom,
    ...(activeTo && { activeTo }),
    status: activeTo ? 'archived' : 'active',
    dayTypes,
    meals,
  });
}

function addSupplementLog(account: Account, logDate: LocalDate, supplementId: string, consumedCount = 1, extra: Doc = {}) {
  db.supplementLogs.push({
    _id: new mongoose.Types.ObjectId(),
    userId: account.user._id,
    supplementId,
    supplementName: SECRET_SUPPLEMENT,
    snapshotDosage: '1',
    snapshotDailyTargetCount: 1,
    logDate,
    consumedCount,
    streakEligible: true,
    createdAt: startOfLocalDayUtc(logDate, SP),
    ...extra,
  });
}

const stackItem = (supplementId: string, extra: Doc = {}) => ({
  supplementId,
  name: SECRET_SUPPLEMENT,
  dosage: '1',
  dailyTargetCount: 1,
  timing: 'morning',
  isActive: true,
  order: 0,
  ...extra,
});

async function call(account: Account, path: string, init: { method?: string; body?: unknown } = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    method: init.method ?? 'GET',
    headers: { Authorization: `Bearer ${account.token}`, 'Content-Type': 'application/json' },
    ...(init.body !== undefined && { body: JSON.stringify(init.body) }),
  });
  return { status: res.status, body: (await res.json()) as { code?: string; data?: Doc } };
}

async function history(account: Account, from: LocalDate, to: LocalDate) {
  const result = await call(account, `/nutrition/history?from=${from}&to=${to}`);
  assert.equal(result.status, 200, JSON.stringify(result.body).slice(0, 400));
  return nutritionHistorySchema.parse(result.body.data);
}

/** SupplementLog com documento do Mongoose (save/deleteOne), como o check usa. */
function installSupplementDocs(): void {
  const asDocument = (row: Doc) => {
    const doc: Doc = {
      ...row,
      async save() {
        for (const [key, value] of Object.entries(doc)) if (typeof value !== 'function') row[key] = value;
      },
      async deleteOne() {
        const index = db.supplementLogs.indexOf(row);
        if (index !== -1) db.supplementLogs.splice(index, 1);
      },
      toObject: () => ({ ...row }),
    };
    return doc;
  };
  const same = (a: unknown, b: unknown) => String(a) === String(b);
  mock.method(SupplementLogModel, 'findOne', async (filter: Doc) => {
    const row = db.supplementLogs.find(
      item => same(item.userId, filter.userId) && item.supplementId === filter.supplementId && item.logDate === filter.logDate
    );
    return row ? asDocument(row) : null;
  });
  mock.method(SupplementLogModel, 'create', async (input: Doc) => {
    if (
      db.supplementLogs.some(
        item => same(item.userId, input.userId) && item.supplementId === input.supplementId && item.logDate === input.logDate
      )
    ) {
      throw Object.assign(new Error('E11000 duplicate key error'), { code: 11000 });
    }
    const row: Doc = { _id: new mongoose.Types.ObjectId(), ...input, userId: new mongoose.Types.ObjectId(String(input.userId)), createdAt: new Date() };
    db.supplementLogs.push(row);
    return asDocument(row);
  });
}

before(async () => {
  db = installNutritionFakes();
  installSupplementDocs();
  for (const level of ['log', 'info', 'warn', 'error', 'debug'] as const) {
    mock.method(console, level, (...args: unknown[]) => {
      logged.push(args.map(arg => (typeof arg === 'string' ? arg : JSON.stringify(arg))).join(' '));
    });
  }
  const app = express();
  app.use(express.json());
  app.use('/nutrition', nutritionRouter);
  app.use('/supplement-stack', supplementStackRouter);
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

const MEALS = [
  { id: 'breakfast', name: 'Café', time: '07:00' },
  { id: 'lunch', name: 'Almoço', time: '12:00' },
];

describe('CP-N4.2 — /nutrition/history: Minha dieta, blends e suplementos', () => {
  it('contrato: aderência do período e por dia, parte dos blends e série dos suplementos', async () => {
    const pro = addUser(true, { supplementStack: [stackItem('vit', { addedAt: day(-2) })] });
    addDiet(pro, day(-3), MEALS);
    addMark(pro, day(-3), 'breakfast', 'eaten');
    addMark(pro, day(-3), 'lunch', 'skipped');
    addMark(pro, day(-2), 'breakfast', 'eaten', 0.5);
    addMark(pro, day(-2), 'lunch', 'deviated');
    addFood(pro, day(-1), { source: 'blend', totals: { calories: 500, protein: 30, carbs: 50, fat: 15 } });
    addSupplementLog(pro, day(-1), 'vit');

    const result = await history(pro, day(-4), day(-1));
    const adherence = result.summary.dietAdherence;
    assert.ok(adherence);
    assert.equal(adherence.daysWithDiet, 3);
    assert.equal(adherence.planned, 6);
    assert.deepEqual(
      [adherence.eaten, adherence.partial, adherence.deviated, adherence.skipped, adherence.unmarked],
      [1, 1, 1, 1, 2]
    );
    assert.equal(adherence.followedPercent, 33.3);
    assert.deepEqual(adherence.byMeal.map(meal => [meal.mealId, meal.percent]), [['breakfast', 66.7], ['lunch', 0]]);
    assert.deepEqual(adherence.partialByFraction, [{ fraction: 0.5, count: 1 }]);
    // Por dia: só os dias com dieta levam o campo.
    const byDay = new Map(result.days.map(item => [item.localDate, item.dietAdherence]));
    assert.equal(byDay.get(day(-4)), undefined);
    assert.deepEqual(byDay.get(day(-3)), { planned: 2, followed: 1 });
    assert.deepEqual(byDay.get(day(-1)), { planned: 2, followed: 0 });
    // Blends: 500 de (500 + 500 + 500 + 500 + 500) — o "Pulei" não soma.
    assert.equal(result.summary.blendCaloriesShare, 25);
    // Suplementos: entrou há 2 dias; antes disso, fora do stack.
    const supplements = result.summary.supplements;
    assert.equal(supplements?.stackSize, 1);
    assert.deepEqual(supplements?.items[0]?.days, ['notInStack', 'notInStack', 'missed', 'taken']);
    assert.equal(supplements?.items[0]?.since, day(-2));
    assert.deepEqual([supplements?.items[0]?.taken, supplements?.items[0]?.eligible], [1, 2]);
    assert.equal(logged.join('\n').includes(SECRET_SUPPLEMENT), false, 'nome do suplemento não vai para o log');
  });

  it('sem dieta e sem blend: sem dietAdherence, blendCaloriesShare null, stack vazio', async () => {
    const account = addUser(true);
    addFood(account, day(-1));
    const result = await history(account, day(-6), day(0));
    assert.equal(result.summary.dietAdherence, undefined);
    assert.equal(result.summary.blendCaloriesShare, null);
    assert.deepEqual(result.summary.supplements, { stackSize: 0, items: [] });
    assert.ok(result.days.every(item => item.dietAdherence === undefined));
  });

  it('pedido inteiro bloqueado (grátis): nenhum campo novo', async () => {
    const free = addUser(false);
    const result = await history(free, day(-80), day(-60));
    assert.deepEqual(result.days, []);
    assert.equal(result.summary.dietAdherence, undefined);
    assert.equal(result.summary.supplements, undefined);
  });

  it('grátis: corta tudo em FREE_HISTORY_DAYS (série e sequência inclusive) e usa all_days', async () => {
    const weekday = localDateWeekday(day(-1));
    const dayTypes = [
      { id: DIET_DEFAULT_DAY_TYPE_ID, name: 'Descanso', weekdays: [] },
      { id: 'training', name: 'Treino', weekdays: [weekday] },
    ];
    const meals = [
      { id: 'rest', name: 'Descanso', time: '07:00', dayTypeIds: [DIET_DEFAULT_DAY_TYPE_ID] },
      { id: 'pre', name: 'Pré-treino', time: '17:00', dayTypeIds: ['training'] },
    ];
    const free = addUser(false, { supplementStack: [stackItem('creatina', { addedAt: day(-80) })] });
    addDiet(free, day(-80), meals, dayTypes);
    for (const date of localDateRange(day(-60), day(-1))) addSupplementLog(free, date, 'creatina');

    const result = await history(free, day(-89), day(0));
    assert.equal(result.days.length, FREE_HISTORY_DAYS);
    const series = result.summary.supplements?.items[0];
    assert.equal(series?.days.length, FREE_HISTORY_DAYS);
    // Hoje sem marcar não quebra; ontem para trás até o limite do grátis.
    assert.equal(series?.currentStreak, FREE_HISTORY_DAYS - 1);
    // Grátis: o tipo do calendário não vale — só a refeição de all_days é planejada.
    const adherence = result.summary.dietAdherence;
    assert.deepEqual(adherence?.byMeal.map(meal => meal.mealId), ['rest']);

    stored({ user: free.user, token: free.token } as Account).isPro = true;
    const pro = await history(free, day(-89), day(0));
    assert.equal(pro.summary.supplements?.items[0]?.currentStreak, 60);
    assert.deepEqual(pro.summary.dietAdherence?.byMeal.map(meal => meal.mealId), ['rest', 'pre']);
  });

  it('90 dias: o mesmo número de consultas que 7 (nenhuma por dia)', async () => {
    const pro = addUser(true, { supplementStack: [stackItem('a', { addedAt: day(-100) }), stackItem('b', { addedAt: day(-10), order: 1 })] });
    addDiet(pro, day(-120), MEALS, undefined, day(-40));
    addDiet(pro, day(-40), MEALS);
    for (const date of localDateRange(day(-89), day(0))) {
      addMark(pro, date, 'breakfast', 'eaten');
      addSupplementLog(pro, date, 'a');
      addFood(pro, date, { source: 'blend' });
    }

    const measure = async (from: LocalDate) => {
      db.calls = { ...db.calls, ...Object.fromEntries(Object.keys(db.calls).map(key => [key, 0])) } as FakeDb['calls'];
      await history(pro, from, day(0));
      return { ...db.calls };
    };
    const week = await measure(day(-6));
    const quarter = await measure(day(-89));
    assert.deepEqual(quarter, week);
    assert.equal(quarter.foodLogFind, 1, 'um find do FoodLog (ritmo + blends + marcações)');
    assert.equal(quarter.dietPlanFind, 1, 'um find das versões da dieta');
    assert.equal(quarter.supplementLogFind, 1, 'um find do SupplementLog');
  });

  it('coerência (cenário do seed em miniatura): 336 marcações, 27 blends, Vitamina D há 12 dias', async () => {
    const meals = [
      { id: 'm1', name: 'Café', time: '06:00' },
      { id: 'm2', name: 'Lanche', time: '09:00' },
      { id: 'm3', name: 'Almoço', time: '12:00' },
      { id: 'm4', name: 'Jantar', time: '19:00' },
    ];
    const pro = addUser(true, {
      supplementStack: [stackItem('creatina', { addedAt: day(-89) }), stackItem('vitd', { addedAt: day(-11), order: 1 })],
    });
    const dietDays = localDateRange(day(-84), day(-1));
    addDiet(pro, dietDays[0] as LocalDate, meals);
    const expected = { eaten: 0, partial: 0, deviated: 0, skipped: 0 };
    dietDays.forEach((date, index) => {
      meals.forEach((meal, mealIndex) => {
        const pick = (index + mealIndex) % 6;
        if (pick === 4) { addMark(pro, date, meal.id, 'deviated'); expected.deviated += 1; }
        else if (pick === 5) { addMark(pro, date, meal.id, 'skipped'); expected.skipped += 1; }
        else if (pick === 3) { addMark(pro, date, meal.id, 'eaten', 0.75); expected.partial += 1; }
        else { addMark(pro, date, meal.id, 'eaten'); expected.eaten += 1; }
      });
    });
    localDateRange(day(-27), day(-1)).forEach(date => addFood(pro, date, { source: 'blend', totals: { calories: 400, protein: 30, carbs: 40, fat: 10 } }));
    localDateRange(day(-11), day(-1)).forEach(date => addSupplementLog(pro, date, 'vitd'));

    const marks = db.foodLogs.filter(log => log.source === 'diet_plan').length;
    assert.equal(marks, 336);
    const result = await history(pro, day(-89), day(-1));
    const adherence = result.summary.dietAdherence;
    assert.equal(adherence?.planned, 336);
    assert.deepEqual(
      [adherence?.eaten, adherence?.partial, adherence?.deviated, adherence?.skipped, adherence?.unmarked],
      [expected.eaten, expected.partial, expected.deviated, expected.skipped, 0]
    );
    const followed = expected.eaten + expected.partial;
    assert.equal(adherence?.followedPercent, Math.round((followed / 336) * 1000) / 10);
    // kcal: 336 marcações × 500 sem as puladas + 27 × 400 de blend.
    const counted = (336 - expected.skipped) * 500 + 27 * 400;
    assert.equal(result.summary.blendCaloriesShare, Math.round(((27 * 400) / counted) * 1000) / 10);
    // A soma dos dias bate com o período.
    const sumPlanned = result.days.reduce((sum, item) => sum + (item.dietAdherence?.planned ?? 0), 0);
    assert.equal(sumPlanned, 336);
    const vitd = result.summary.supplements?.items.find(item => item.supplementId === 'vitd');
    assert.equal(vitd?.since, day(-11));
    assert.deepEqual([vitd?.taken, vitd?.eligible, vitd?.currentStreak], [11, 11, 11]);
    assert.equal(vitd?.days.filter(state => state === 'notInStack').length, 89 - 11);
  });
});

describe('CP-N4.2 — histórico do stack', () => {
  const putStack = (account: Account, items: Doc[]) => call(account, '/supplement-stack', { method: 'PUT', body: items });
  const body = (item: Doc) => ({ name: item.name, dosage: item.dosage, dailyTargetCount: item.dailyTargetCount, timing: item.timing, isActive: item.isActive, ...(item.supplementId ? { supplementId: item.supplementId } : {}) });

  it('PUT: quem entra ganha addedAt de hoje; quem sai ou pausa fecha o período; quem volta abre outro', async () => {
    const account = addUser(true, {
      supplementStack: [stackItem('a', { addedAt: day(-20) }), stackItem('b', { addedAt: day(-5), order: 1 })],
    });
    // Entra "c", pausa "b", "a" continua.
    let result = await putStack(account, [
      body(stackItem('a')),
      body(stackItem('b', { isActive: false })),
      body({ name: 'Nova', dosage: '1', dailyTargetCount: 1, timing: 'evening', isActive: true }),
    ]);
    assert.equal(result.status, 200, JSON.stringify(result.body));
    let user = stored(account);
    const stack = user.supplementStack as Doc[];
    assert.equal(stack[0]?.addedAt, day(-20));
    assert.equal(stack[1]?.addedAt, undefined);
    assert.equal(stack[2]?.addedAt, today());
    assert.deepEqual(user.supplementStackHistory, [{ supplementId: 'b', name: SECRET_SUPPLEMENT, addedAt: day(-5), removedAt: today() }]);

    // "a" sai da lista, "b" volta.
    result = await putStack(account, [body(stackItem('b')), body({ ...stack[2], supplementId: stack[2]?.supplementId })]);
    assert.equal(result.status, 200);
    user = stored(account);
    assert.equal((user.supplementStack as Doc[])[0]?.addedAt, today());
    assert.deepEqual(
      (user.supplementStackHistory as Doc[]).map(entry => [entry.supplementId, entry.addedAt, entry.removedAt]),
      [['b', day(-5), today()], ['a', day(-20), today()]]
    );
  });

  it('DELETE: o período fecha hoje; os registros ficam; a série mostra os dias dele', async () => {
    const account = addUser(true, { supplementStack: [stackItem('a', { addedAt: day(-3) })] });
    addSupplementLog(account, day(-2), 'a');
    assert.equal((await call(account, '/supplement-stack/a', { method: 'DELETE' })).status, 200);
    assert.deepEqual(stored(account).supplementStackHistory, [{ supplementId: 'a', name: SECRET_SUPPLEMENT, addedAt: day(-3), removedAt: today() }]);
    const result = await history(account, day(-4), day(0));
    assert.equal(result.summary.supplements?.stackSize, 0);
    assert.deepEqual(result.summary.supplements?.items[0]?.days, ['notInStack', 'missed', 'taken', 'missed', 'notInStack']);
  });

  it('histórico tem teto (os mais novos ficam)', async () => {
    const old = Array.from({ length: SUPPLEMENT_STACK_HISTORY_MAX }, (_, index) => ({ supplementId: `old-${index}`, name: 'x', addedAt: day(-50), removedAt: day(-40) }));
    const account = addUser(true, { supplementStack: [stackItem('a', { addedAt: day(-3) })], supplementStackHistory: old });
    assert.equal((await call(account, '/supplement-stack/a', { method: 'DELETE' })).status, 200);
    const history = stored(account).supplementStackHistory as Doc[];
    assert.equal(history.length, SUPPLEMENT_STACK_HISTORY_MAX);
    assert.equal(history[history.length - 1]?.supplementId, 'a');
    assert.equal(history[0]?.supplementId, 'old-1');
  });

  it('migração preguiçosa: item antigo ganha a data do 1º registro (ou hoje) e grava uma vez', async () => {
    const account = addUser(true, { supplementStack: [stackItem('legacy'), stackItem('never', { order: 1 }), stackItem('paused', { isActive: false, order: 2 })] });
    addSupplementLog(account, day(-10), 'legacy');
    addSupplementLog(account, day(-4), 'legacy');
    const first = await history(account, day(-13), day(0));
    const stack = stored(account).supplementStack as Doc[];
    assert.deepEqual(stack.map(item => item.addedAt), [day(-10), today(), undefined]);
    assert.equal(first.summary.supplements?.items[0]?.since, day(-10));
    assert.equal(first.summary.supplements?.stackSize, 2);
    const updates = db.calls.userUpdateOne;
    await history(account, day(-13), day(0));
    assert.equal(db.calls.userUpdateOne, updates, 'a segunda leitura não grava');
  });
});

describe('CP-N4.2 — check de suplemento com localDate e clientRequestId', () => {
  const check = (account: Account, id: string, payload?: Doc, method = 'POST') =>
    call(account, `/supplement-stack/${id}/check`, { method, ...(payload !== undefined && { body: payload }) });
  const logsOf = (supplementId: string) => db.supplementLogs.filter(log => log.supplementId === supplementId);

  it('check de ontem pela fila: grava no dia certo; o reenvio do mesmo id não conta de novo', async () => {
    const account = addUser(true, { supplementStack: [stackItem('omega', { dosage: '2', dailyTargetCount: 2, addedAt: day(-5) })] });
    const id = randomUUID();
    const first = await check(account, 'omega', { localDate: day(-1), clientRequestId: id });
    assert.equal(first.status, 201);
    assert.equal(logsOf('omega')[0]?.logDate, day(-1));
    const replay = await check(account, 'omega', { localDate: day(-1), clientRequestId: id });
    assert.equal(replay.status, 200);
    assert.equal(logsOf('omega')[0]?.consumedCount, 1);
    const second = await check(account, 'omega', { localDate: day(-1), clientRequestId: randomUUID() });
    assert.equal(second.status, 200);
    assert.equal(logsOf('omega')[0]?.consumedCount, 2);
  });

  it('uncheck pela fila: não desconta duas vezes; sem registro → 200 (nada a desfazer)', async () => {
    const account = addUser(true, { supplementStack: [stackItem('omega', { dosage: '3', dailyTargetCount: 3, addedAt: day(-5) })] });
    addSupplementLog(account, today(), 'omega', 3);
    const undo = randomUUID();
    assert.equal((await check(account, 'omega', { localDate: today(), clientRequestId: undo }, 'DELETE')).status, 200);
    assert.equal((await check(account, 'omega', { localDate: today(), clientRequestId: undo }, 'DELETE')).status, 200);
    assert.equal(logsOf('omega')[0]?.consumedCount, 2);
    const none = await check(account, 'omega', { localDate: day(-2), clientRequestId: randomUUID() }, 'DELETE');
    assert.equal(none.status, 200);
  });

  it('fora da janela → 400 date-out-of-window; corpo inválido → 400', async () => {
    const account = addUser(true, { supplementStack: [stackItem('a')] });
    const far = await check(account, 'a', { localDate: day(-(BACKDATE_MAX_DAYS + 1)), clientRequestId: randomUUID() });
    assert.equal(far.status, 400);
    assert.equal(far.body.code, FOOD_LOG_ERROR_CODES.dateOutOfWindow);
    const future = await check(account, 'a', { localDate: day(2), clientRequestId: randomUUID() });
    assert.equal(future.status, 400);
    const invalid = await check(account, 'a', { localDate: 'ontem' });
    assert.equal(invalid.status, 400);
    assert.equal(logsOf('a').length, 0);
  });

  it('build antigo (sem corpo): hoje, como antes; uncheck sem registro continua 404', async () => {
    const account = addUser(true, { supplementStack: [stackItem('a')] });
    assert.equal((await check(account, 'a')).status, 201);
    assert.equal(logsOf('a')[0]?.logDate, today());
    assert.equal(logsOf('a')[0]?.requestIds, undefined);
    assert.equal((await check(account, 'a', undefined, 'DELETE')).status, 200);
    assert.equal(logsOf('a').length, 0);
    assert.equal((await check(account, 'a', undefined, 'DELETE')).status, 404);
  });

  it('removido do stack → 404 supplement/not-found (a fila descarta)', async () => {
    const account = addUser(true);
    const result = await check(account, 'gone', { localDate: today(), clientRequestId: randomUUID() });
    assert.equal(result.status, 404);
    assert.equal(result.body.code, 'supplement/not-found');
  });

  it('GET do stack devolve os ids de hoje (o app não soma duas vezes o que a fila já mandou)', async () => {
    const account = addUser(true, { supplementStack: [stackItem('a', { dosage: '2', dailyTargetCount: 2 })] });
    const id = randomUUID();
    await check(account, 'a', { localDate: today(), clientRequestId: id });
    const result = await call(account, '/supplement-stack');
    const [item] = (result.body.data?.stack ?? []) as Array<Doc>;
    assert.deepEqual(item?.todayRequestIds, [id]);
  });
});
