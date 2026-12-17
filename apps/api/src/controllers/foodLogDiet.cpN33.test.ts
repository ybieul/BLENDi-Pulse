// CP-N3.3 — O resto do FoodLog que conversa com a dieta (servidor Express real
// com o errorHandler; FoodLog, DietPlan, UserFood, SavedMeal e User em
// memória — dietMarkingTestFakes):
// • cópia com vínculo (G1/S6): a marcação copiada conta como marcada no
//   destino só se a refeição (e a opção) existe na versão do destino e ainda
//   não está marcada; senão vira 'copy' SEM dietMealId/dietOptionId (no
//   registro e nos itens); duas da mesma refeição no lote → só a 1ª; corrida
//   com a marcação do destino → lote refeito sem vínculo (nunca cai);
// • POST /food-logs manual não grava dietMealId/dietOptionId nos itens (T3);
// • POST /food-logs { userFoodId, ... } (Tarefa 2): conta do servidor,
//   arquivado ok, alheio/inexistente 404, unidade sem conta 400 com reason,
//   reenvio e conflito de id;
// • POST /saved-meals/:id/log: porção, total único com o nome atual, item sem
//   conta 400 com reason, 404, reenvio;
// • DELETE de 'user_food' e 'saved_meal' 204 (T1), PATCH 409.
// Toda resposta conferida com o schema do shared; nada de nome/id no log.
// Rodar com: pnpm --filter @blendi/api test
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, describe, it, mock } from 'node:test';

import {
  DIET_DEFAULT_DAY_TYPE_ID,
  USER_FOOD_ERROR_CODES,
  addDays,
  copyFoodLogsResponseSchema,
  dietMealLogResponseSchema,
  foodLogResponseSchema,
  readDietFieldIssues,
  sumNutrients,
  todayLocalDate,
  type LocalDate,
} from '@blendi/shared';
import express from 'express';
import mongoose from 'mongoose';

import { callApi, captureConsole, startTestServer, type ApiResult, type TestServer } from '../services/dietTestFakes';
import { installDietMarkingFakes, type DietMarkingFakeDb } from '../services/dietMarkingTestFakes';
import { DIET_MARK_UNIQUE_INDEX_NAME } from '../models/FoodLog';
import { FOOD_LOG_ERROR_CODES, isDietMarkKeyError, isDuplicateKeyError } from '../services/foodLog.service';

const captureServerEventMock = mock.fn();
mock.module('../services/analytics.service', {
  namedExports: { captureServerEvent: captureServerEventMock },
});

const SP = 'America/Sao_Paulo';
const SECRET_MEAL = 'Marmita-Secreta-CPN33';
const SECRET_FOOD = 'Arroz-Secreto-CPN33';

let db: DietMarkingFakeDb;
let server: TestServer;
let logged: string[];
let generateAccessToken: (userId: string, email: string) => string;

type Doc = Record<string, unknown>;
type User = Doc & { _id: mongoose.Types.ObjectId };
let me: { user: User; token: string };
let rice: Doc & { _id: mongoose.Types.ObjectId };

function addUser(overrides: Doc = {}): { user: User; token: string } {
  const user = {
    _id: new mongoose.Types.ObjectId(),
    timezone: SP,
    goal: 'Muscle',
    dailyCalorieTarget: 2000,
    dailyProteinTarget: 150,
    dailyHydrationTarget: 2500,
    blendCount: 0,
    totalXP: 0,
    isPro: true,
    ...overrides,
  };
  db.nutrition.users.push({ ...user });
  return { user, token: generateAccessToken(String(user._id), 'cpn33-food@test.blendi.local') };
}

const today = (): LocalDate => todayLocalDate(SP, new Date());
const yesterday = (): LocalDate => addDays(today(), -1);

const call = (path: string, init: { method?: string; body?: unknown; token?: string } = {}) =>
  callApi(server.baseUrl, path, { ...init, token: init.token ?? me.token });

function storedFood(userId: mongoose.Types.ObjectId, overrides: Doc = {}): Doc & { _id: mongoose.Types.ObjectId } {
  const doc = {
    _id: new mongoose.Types.ObjectId(),
    userId,
    name: SECRET_FOOD,
    base: 'per_100g',
    calories: 130,
    protein: 2,
    carbs: 28,
    fat: 0.4,
    servings: [{ id: 'cup', label: '1 xícara', grams: 160 }],
    origin: 'manual',
    aiSuggested: false,
    normalizedName: 'arroz secreto cpn33',
    archivedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
  db.diet.userFoods.push(doc);
  return doc;
}

function planBody(overrides: Doc = {}): Doc {
  return {
    author: 'self',
    source: 'manual',
    dayTypes: [{ id: DIET_DEFAULT_DAY_TYPE_ID, name: 'Todos os dias', weekdays: [] }],
    meals: [
      {
        id: 'lunch',
        name: SECRET_MEAL,
        time: '12:00',
        mealSlot: 'lunch',
        referenceOptionId: 'opt_a',
        options: [
          { id: 'opt_a', label: 'a', items: [{ id: 'rice', kind: 'food', userFoodId: String(rice._id), quantity: 1, unit: 'serving', servingId: 'cup' }] },
          { id: 'opt_b', label: 'b', totals: { calories: 500, protein: 30, carbs: 60, fat: 12 } },
        ],
      },
      {
        id: 'dinner',
        name: 'Jantar',
        time: '19:00',
        referenceOptionId: 'opt_a',
        options: [{ id: 'opt_a', label: 'a', totals: { calories: 400, protein: 25, carbs: 40, fat: 10 } }],
      },
    ],
    ...overrides,
  };
}

async function putPlan(body: Doc = planBody()): Promise<void> {
  const result = await call('/diet-plan', { method: 'PUT', body });
  assert.equal(result.status, 200, JSON.stringify(result.body).slice(0, 500));
}

const plansOf = (userId = me.user._id) =>
  db.diet.dietPlans.filter(doc => String(doc.userId) === String(userId)).sort((a, b) => Number(a.version) - Number(b.version));

function shiftVersion(version: number, activeFrom: LocalDate): void {
  const doc = plansOf().find(item => item.version === version);
  assert.ok(doc);
  doc.activeFrom = activeFrom;
}

async function markOn(mealId: string, localDate: LocalDate, body: Doc = {}) {
  const result = await call(`/diet-plan/meals/${mealId}/log`, {
    method: 'POST',
    body: { localDate, clientRequestId: randomUUID(), ...body },
  });
  assert.equal(result.status, 201, JSON.stringify(result.body).slice(0, 500));
  const parsed = dietMealLogResponseSchema.safeParse(result.body?.data);
  assert.ok(parsed.success);
  return parsed.data.foodLog;
}

function logOf(result: ApiResult, status = 201) {
  assert.equal(result.status, status, JSON.stringify(result.body).slice(0, 600));
  const parsed = foodLogResponseSchema.safeParse(result.body?.data);
  assert.ok(parsed.success, JSON.stringify(parsed.success ? null : parsed.error.issues.slice(0, 5)));
  return parsed.data.foodLog;
}

function copiedOf(result: ApiResult, status = 201) {
  assert.equal(result.status, status, JSON.stringify(result.body).slice(0, 600));
  const parsed = copyFoodLogsResponseSchema.safeParse(result.body?.data);
  assert.ok(parsed.success, JSON.stringify(parsed.success ? null : parsed.error.issues.slice(0, 5)));
  return parsed.data;
}

const copy = (body: Doc = {}) =>
  call('/food-logs/copy', { method: 'POST', body: { fromDate: yesterday(), toDate: today(), clientRequestId: randomUUID(), ...body } });

const logsOn = (localDate: LocalDate) =>
  db.nutrition.foodLogs.filter(doc => String(doc.userId) === String(me.user._id) && doc.localDate === localDate);

/** Nenhum vínculo com a dieta no registro nem nos itens. */
function assertUnlinked(doc: Doc | undefined): void {
  assert.ok(doc);
  assert.equal(doc.source, 'copy');
  assert.equal(doc.dietMealId ?? null, null);
  assert.equal(doc.dietOptionId ?? null, null);
  assert.equal(doc.dietPlanId ?? null, null);
  for (const item of doc.items as Doc[]) {
    assert.equal(item.dietMealId ?? null, null);
    assert.equal(item.dietOptionId ?? null, null);
  }
}

function legacyMark(localDate: LocalDate, overrides: Doc = {}): Doc {
  const doc = {
    _id: new mongoose.Types.ObjectId(),
    userId: me.user._id,
    localDate,
    mealSlot: 'lunch',
    source: 'diet_plan',
    status: 'eaten',
    items: [{ _id: new mongoose.Types.ObjectId(), name: SECRET_MEAL, calories: 100, protein: 10, carbs: 10, fat: 2, dietMealId: 'lunch', dietOptionId: 'opt_a' }],
    totals: { calories: 100, protein: 10, carbs: 10, fat: 2 },
    clientRequestId: randomUUID(),
    streakEligible: true,
    dietMealId: 'lunch',
    dietOptionId: 'opt_a',
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
  db.nutrition.foodLogs.push(doc);
  return doc;
}

before(async () => {
  db = installDietMarkingFakes();
  logged = captureConsole();
  ({ generateAccessToken } = await import('../services/auth.service.js'));
  const { dietPlanRouter } = await import('../routes/dietPlan.js');
  const { foodLogsRouter } = await import('../routes/foodLogs.js');
  const { savedMealsRouter } = await import('../routes/savedMeals.js');
  const { userFoodsRouter } = await import('../routes/userFoods.js');
  const { dietPlanJsonParser } = await import('../middlewares/dietPlanBody.js');
  const { errorHandler } = await import('../middlewares/errorHandler.js');
  server = await startTestServer(app => {
    app.use('/diet-plan', dietPlanJsonParser, dietPlanRouter);
    app.use('/food-logs', express.json({ limit: '50kb' }), foodLogsRouter);
    app.use('/saved-meals', express.json({ limit: '50kb' }), savedMealsRouter);
    app.use('/user-foods', express.json({ limit: '50kb' }), userFoodsRouter);
    app.use(errorHandler);
  });
});

after(async () => {
  await server.close();
  mock.restoreAll();
});

beforeEach(() => {
  db.reset();
  logged.length = 0;
  captureServerEventMock.mock.resetCalls();
  me = addUser();
  rice = storedFood(me.user._id);
});

describe('CP-N3.3 — cópia com vínculo à dieta (G1/S6)', () => {
  it('marcação copiada para um dia em que a refeição existe e não está marcada → conta como marcada (diet_plan, versão do DESTINO)', async () => {
    await putPlan();
    shiftVersion(1, addDays(today(), -10));
    await putPlan(planBody({ declaredTargets: { calories: 2000, protein: 150, carbs: 200, fat: 60 } }));
    const source = await markOn('lunch', yesterday(), { optionId: 'opt_b' });
    const { foodLogs, count } = copiedOf(await copy());
    assert.equal(count, 1);
    const [copied] = foodLogs;
    assert.equal(copied?.source, 'diet_plan');
    assert.equal(copied?.dietMealId, 'lunch');
    assert.equal(copied?.dietOptionId, 'opt_b');
    assert.equal(copied?.portionFraction, 1);
    assert.equal(copied?.copiedFromId, source.id);
    // Versão do dia de destino (hoje = v2), não a da origem.
    assert.equal(source.dietPlanVersion, 1);
    assert.equal(copied?.dietPlanVersion, 2);
    assert.deepEqual(copied?.totals, source.totals);
    // E aparece marcada no dia.
    const day = await call('/diet-plan/day');
    const lunch = (day.body?.data as { day: { meals: Array<{ id: string; mark: { foodLogId: string } | null }> } }).day.meals.find(meal => meal.id === 'lunch');
    assert.equal(lunch?.mark?.foodLogId, copied?.id);
  });

  it('refeição já marcada no destino → cópia comum, sem vínculo nenhum', async () => {
    await putPlan();
    shiftVersion(1, addDays(today(), -10));
    await markOn('lunch', yesterday());
    await markOn('lunch', today(), { status: 'skipped' });
    copiedOf(await copy());
    const copies = logsOn(today()).filter(doc => doc.copiedFromId);
    assert.equal(copies.length, 1);
    assertUnlinked(copies[0]);
    assert.equal(logsOn(today()).filter(doc => doc.source === 'diet_plan').length, 1);
  });

  it('refeição que não existe na versão do destino, ou opção que sumiu → cópia comum sem vínculo', async () => {
    await putPlan();
    shiftVersion(1, addDays(today(), -10));
    await markOn('dinner', yesterday());
    await markOn('lunch', yesterday(), { optionId: 'opt_b' });
    // v2 (hoje): sem o jantar, e o almoço só com a opção A.
    const meals = (planBody().meals as Array<Doc & { options: Doc[] }>)
      .filter(meal => meal.id !== 'dinner')
      .map(meal => ({ ...meal, options: meal.options.filter(option => option.id === 'opt_a') }));
    await putPlan(planBody({ meals }));
    const { count } = copiedOf(await copy());
    assert.equal(count, 2);
    for (const doc of logsOn(today())) assertUnlinked(doc);
  });

  it('sem dieta no destino → cópia comum sem vínculo', async () => {
    await putPlan();
    shiftVersion(1, addDays(today(), -10));
    await markOn('lunch', yesterday());
    plansOf()[0]!.activeTo = today();
    copiedOf(await copy());
    assertUnlinked(logsOn(today())[0]);
  });

  it('duas marcações da MESMA refeição no lote (dado antigo) → só a 1ª fica marcada', async () => {
    await putPlan();
    shiftVersion(1, addDays(today(), -10));
    legacyMark(yesterday(), { createdAt: new Date(Date.now() - 2000) });
    legacyMark(yesterday(), { createdAt: new Date(Date.now() - 1000) });
    const { foodLogs } = copiedOf(await copy());
    assert.deepEqual(foodLogs.map(log => log.source).sort(), ['copy', 'diet_plan']);
    assertUnlinked(logsOn(today()).find(doc => doc.source === 'copy'));
  });

  it('registro comum com dietMealId legado nos itens → a cópia tira os ids', async () => {
    await putPlan();
    legacyMark(yesterday(), { source: 'manual', dietMealId: undefined, dietOptionId: undefined });
    copiedOf(await copy());
    assertUnlinked(logsOn(today())[0]);
  });

  it('S3/S6: a refeição é marcada no destino durante a cópia (E11000 da marcação) → lote refeito sem vínculo, nunca cai', async () => {
    await putPlan();
    shiftVersion(1, addDays(today(), -10));
    await markOn('lunch', yesterday());
    const plan = plansOf()[0] as Doc;
    db.nutrition.raceOnNextCreate = {
      userId: me.user._id,
      localDate: today(),
      mealSlot: 'lunch',
      source: 'diet_plan',
      status: 'skipped',
      items: [{ name: SECRET_MEAL, calories: 0, protein: 0, carbs: 0, fat: 0 }],
      totals: { calories: 0, protein: 0, carbs: 0, fat: 0 },
      clientRequestId: randomUUID(),
      streakEligible: true,
      dietPlanId: plan._id,
      dietPlanVersion: 1,
      dietPlanRevision: 1,
      dietMealId: 'lunch',
      clientMarkedAt: new Date(),
    };
    const { count } = copiedOf(await copy());
    assert.equal(count, 1);
    const marks = logsOn(today()).filter(doc => doc.source === 'diet_plan');
    assert.equal(marks.length, 1);
    assert.equal(marks[0]?.status, 'skipped');
    assertUnlinked(logsOn(today()).find(doc => doc.copiedFromId));
  });

  it('a cópia com vínculo é apagável (desmarcar) e reenviar o lote devolve as mesmas', async () => {
    await putPlan();
    shiftVersion(1, addDays(today(), -10));
    await markOn('lunch', yesterday());
    const clientRequestId = randomUUID();
    const first = copiedOf(await copy({ clientRequestId }));
    const replay = copiedOf(await copy({ clientRequestId }), 200);
    assert.deepEqual(replay.foodLogs.map(log => log.id), first.foodLogs.map(log => log.id));
    const removed = await call(`/food-logs/${first.foodLogs[0]?.id}`, { method: 'DELETE' });
    assert.equal(removed.status, 204);
  });
});

describe('CP-N3.3 — E11000 do índice da marcação no formato do driver (revisão)', () => {
  const bulk = (indexName: string, topCode = true) =>
    Object.assign(new Error(`E11000 duplicate key error collection: test.foodlogs index: ${indexName} dup key: { }`), {
      name: 'MongoBulkWriteError',
      ...(topCode && { code: 11000 }),
      writeErrors: [{ index: 0, code: 11000, errmsg: `E11000 duplicate key error collection: test.foodlogs index: ${indexName} dup key: { }` }],
    });

  it('MongoBulkWriteError (sem keyPattern/keyValue) é reconhecido pelo NOME do índice', () => {
    assert.equal(DIET_MARK_UNIQUE_INDEX_NAME, 'diet_mark_unique');
    assert.equal(isDietMarkKeyError(bulk(DIET_MARK_UNIQUE_INDEX_NAME)), true);
    // Código só em writeErrors (outras versões do driver).
    assert.equal(isDuplicateKeyError(bulk(DIET_MARK_UNIQUE_INDEX_NAME, false)), true);
    assert.equal(isDietMarkKeyError(bulk(DIET_MARK_UNIQUE_INDEX_NAME, false)), true);
    assert.equal(isDietMarkKeyError(bulk('userId_1_clientRequestId_1')), false);
    assert.equal(isDietMarkKeyError(bulk('diet_mark_unique_old')), false);
    // create/findOneAndUpdate: keyPattern.
    assert.equal(isDietMarkKeyError(Object.assign(new Error('E11000'), { code: 11000, keyPattern: { userId: 1, dietMealId: 1, localDate: 1 } })), true);
    assert.equal(isDietMarkKeyError(new Error(`index: ${DIET_MARK_UNIQUE_INDEX_NAME}`)), false);
  });

  it('o índice único da marcação tem o nome explícito no schema', async () => {
    const { FoodLogModel } = await import('../models/FoodLog.js');
    const named = FoodLogModel.schema.indexes().find(([keys]) => 'dietMealId' in keys);
    assert.equal(named?.[1].name, DIET_MARK_UNIQUE_INDEX_NAME);
    assert.equal(named?.[1].unique, true);
  });
});

describe('CP-N3.3 — POST /food-logs manual (T3)', () => {
  it('dietMealId/dietOptionId mandados nos itens NÃO são gravados', async () => {
    const result = await call('/food-logs', {
      method: 'POST',
      body: {
        localDate: today(),
        mealSlot: 'lunch',
        clientRequestId: randomUUID(),
        items: [{ name: 'X', calories: 10, protein: 1, carbs: 1, fat: 0, dietMealId: 'lunch', dietOptionId: 'opt_a' }],
      },
    });
    const log = logOf(result);
    assert.equal(log.source, 'manual');
    const [stored] = logsOn(today());
    assert.equal((stored?.items as Doc[])[0]?.dietMealId, undefined);
    assert.equal((stored?.items as Doc[])[0]?.dietOptionId, undefined);
    assert.equal(log.items[0]?.dietMealId ?? null, null);
  });
});

describe('CP-N3.3 — POST /food-logs { userFoodId } (Tarefa 2)', () => {
  const body = (overrides: Doc = {}) => ({
    userFoodId: String(rice._id),
    quantity: 150,
    unit: 'g',
    mealSlot: 'lunch',
    localDate: today(),
    clientRequestId: randomUUID(),
    ...overrides,
  });

  it('o servidor faz a conta pelo alimento; source user_food; reenvio 200 com o mesmo', async () => {
    const input = body();
    const log = logOf(await call('/food-logs', { method: 'POST', body: input }));
    assert.equal(log.source, 'user_food');
    assert.equal(log.items.length, 1);
    assert.equal(log.items[0]?.name, SECRET_FOOD);
    assert.equal(log.items[0]?.quantity, 150);
    assert.equal(log.items[0]?.resolvedGrams, 150);
    assert.deepEqual(log.totals, { calories: 195, protein: 3, carbs: 42, fat: 0.6 });
    assert.deepEqual(log.totals, sumNutrients(log.items));
    const replay = logOf(await call('/food-logs', { method: 'POST', body: input }), 200);
    assert.equal(replay.id, log.id);
    assert.equal(logsOn(today()).length, 1);
  });

  it('porção (serving) com servingId; arquivado pode ser registrado', async () => {
    rice.archivedAt = new Date();
    const log = logOf(await call('/food-logs', { method: 'POST', body: body({ quantity: 1, unit: 'serving', servingId: 'cup' }) }));
    assert.equal(log.items[0]?.resolvedGrams, 160);
    assert.equal(log.items[0]?.servingId, 'cup');
    assert.equal(log.items[0]?.unit, 'serving');
  });

  it('alimento de outra pessoa ou inexistente → 404 (mesma resposta)', async () => {
    const other = addUser();
    const alien = storedFood(other.user._id);
    for (const userFoodId of [String(alien._id), String(new mongoose.Types.ObjectId())]) {
      const result = await call('/food-logs', { method: 'POST', body: body({ userFoodId }) });
      assert.equal(result.status, 404);
      assert.equal(result.body?.code, USER_FOOD_ERROR_CODES.notFound);
    }
    assert.equal(logsOn(today()).length, 0);
  });

  it('unidade sem conta → 400 com o campo e o motivo; corpo inválido → 400', async () => {
    const ml = await call('/food-logs', { method: 'POST', body: body({ unit: 'ml' }) });
    assert.equal(ml.status, 400);
    assert.deepEqual(readDietFieldIssues(ml.body?.errors).map(issue => [issue.field, issue.reason]), [['unit', 'needs_density']]);
    const serving = await call('/food-logs', { method: 'POST', body: body({ quantity: 1, unit: 'serving', servingId: 'bowl' }) });
    assert.equal(serving.status, 400);
    assert.deepEqual(readDietFieldIssues(serving.body?.errors).map(issue => [issue.field, issue.reason]), [['servingId', 'serving_not_found']]);
    for (const invalid of [body({ quantity: 0 }), body({ unit: 'serving' }), body({ servingId: 'cup' }), body({ userFoodId: 'abc' })]) {
      assert.equal((await call('/food-logs', { method: 'POST', body: invalid })).status, 400, JSON.stringify(invalid));
    }
    assert.equal(logsOn(today()).length, 0);
  });

  it('id de um registro de outra origem → 409', async () => {
    const clientRequestId = randomUUID();
    logOf(
      await call('/food-logs', {
        method: 'POST',
        body: { localDate: today(), mealSlot: 'lunch', clientRequestId, items: [{ name: 'X', calories: 1, protein: 0, carbs: 0, fat: 0 }] },
      })
    );
    const conflict = await call('/food-logs', { method: 'POST', body: body({ clientRequestId }) });
    assert.equal(conflict.status, 409);
    assert.equal(conflict.body?.code, FOOD_LOG_ERROR_CODES.clientRequestIdConflict);
  });

  it('DELETE → 204; PATCH → 409 not-editable', async () => {
    const log = logOf(await call('/food-logs', { method: 'POST', body: body() }));
    const patch = await call(`/food-logs/${log.id}`, { method: 'PATCH', body: { mealSlot: 'dinner' } });
    assert.equal(patch.status, 409);
    assert.equal(patch.body?.code, FOOD_LOG_ERROR_CODES.notEditable);
    assert.equal((await call(`/food-logs/${log.id}`, { method: 'DELETE' })).status, 204);
    assert.equal(logsOn(today()).length, 0);
  });
});

describe('CP-N3.3 — POST /saved-meals/:id/log', () => {
  async function savedMeal(items: Doc[], name = SECRET_MEAL): Promise<string> {
    const result = await call('/saved-meals', { method: 'POST', body: { name, mealSlot: 'lunch', items } });
    assert.equal(result.status, 201, JSON.stringify(result.body));
    return (result.body?.data as { savedMeal: { id: string } }).savedMeal.id;
  }
  const logBody = (overrides: Doc = {}) => ({ localDate: today(), mealSlot: 'dinner', clientRequestId: randomUUID(), ...overrides });

  it('registra a refeição inteira (retrato) com source saved_meal; reenvio 200', async () => {
    const id = await savedMeal([
      { kind: 'food', userFoodId: String(rice._id), quantity: 100, unit: 'g' },
      { kind: 'total', name: 'Suco', calories: 100, protein: 1, carbs: 20, fat: 0 },
    ]);
    const input = logBody();
    const log = logOf(await call(`/saved-meals/${id}/log`, { method: 'POST', body: input }));
    assert.equal(log.source, 'saved_meal');
    assert.equal(log.mealSlot, 'dinner');
    assert.equal(log.items.length, 2);
    assert.deepEqual(log.totals, { calories: 230, protein: 3, carbs: 48, fat: 0.4 });
    const replay = logOf(await call(`/saved-meals/${id}/log`, { method: 'POST', body: input }), 200);
    assert.equal(replay.id, log.id);
    // Apagável (T1).
    assert.equal((await call(`/food-logs/${log.id}`, { method: 'DELETE' })).status, 204);
  });

  it('porção: valores × fração, soma dos itens = total, quantidade nunca 0', async () => {
    const id = await savedMeal([{ kind: 'food', userFoodId: String(rice._id), quantity: 0.01, unit: 'serving', servingId: 'cup' }]);
    for (const portionFraction of [0.25, 0.5, 0.75]) {
      const log = logOf(await call(`/saved-meals/${id}/log`, { method: 'POST', body: logBody({ portionFraction }) }));
      assert.ok(Number(log.items[0]?.quantity) > 0);
      assert.deepEqual(log.totals, sumNutrients(log.items));
    }
    const invalid = await call(`/saved-meals/${id}/log`, { method: 'POST', body: logBody({ portionFraction: 0.3 }) });
    assert.equal(invalid.status, 400);
  });

  it('refeição só com um total → 1 item com o nome ATUAL da refeição salva', async () => {
    const id = await savedMeal([{ kind: 'total', name: 'Marmita', calories: 500, protein: 30, carbs: 50, fat: 15 }], 'Nome antigo');
    const renamed = await call(`/saved-meals/${id}`, { method: 'PATCH', body: { name: 'Nome novo' } });
    assert.equal(renamed.status, 200, JSON.stringify(renamed.body));
    const log = logOf(await call(`/saved-meals/${id}/log`, { method: 'POST', body: logBody() }));
    assert.equal(log.items.length, 1);
    assert.equal(log.items[0]?.name, 'Nome novo');
  });

  it('alimento apagado → 400 items.<i> com reason; refeição alheia/inexistente 404; id inválido 400', async () => {
    const id = await savedMeal([
      { kind: 'total', name: 'Suco', calories: 100, protein: 1, carbs: 20, fat: 0 },
      { kind: 'food', userFoodId: String(rice._id), quantity: 100, unit: 'g' },
    ]);
    db.diet.userFoods.splice(0, db.diet.userFoods.length);
    const unresolved = await call(`/saved-meals/${id}/log`, { method: 'POST', body: logBody() });
    assert.equal(unresolved.status, 400);
    assert.deepEqual(readDietFieldIssues(unresolved.body?.errors).map(issue => [issue.field, issue.reason]), [['items.1', 'food_missing']]);
    const other = addUser();
    assert.equal((await call(`/saved-meals/${id}/log`, { method: 'POST', body: logBody(), token: other.token })).status, 404);
    assert.equal((await call(`/saved-meals/${String(new mongoose.Types.ObjectId())}/log`, { method: 'POST', body: logBody() })).status, 404);
    assert.equal((await call('/saved-meals/abc/log', { method: 'POST', body: logBody() })).status, 400);
    assert.equal(logsOn(today()).length, 0);
  });
});

describe('CP-N3.3 — nada no log', () => {
  it('registrar alimento/refeição salva e copiar não escrevem nome nem id no log', async () => {
    await putPlan();
    shiftVersion(1, addDays(today(), -10));
    const mark = await markOn('lunch', yesterday());
    await call('/food-logs', { method: 'POST', body: { userFoodId: String(rice._id), quantity: 100, unit: 'ml', mealSlot: 'lunch', localDate: today(), clientRequestId: randomUUID() } });
    copiedOf(await copy());
    const text = logged.join('\n');
    for (const secret of [SECRET_MEAL, SECRET_FOOD, mark.id, String(rice._id), String(me.user._id)]) {
      assert.ok(!text.includes(secret), `vazou: ${secret}`);
    }
  });
});
