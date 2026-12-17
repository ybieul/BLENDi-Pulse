// CP-N3.3 (Tarefa 0) — Ajustes aditivos da API da dieta para as telas do
// N3.3 (servidor Express real com o errorHandler; DietPlan, UserFood,
// SavedMeal e User em memória):
// • servingLabel no item de porção (dieta e refeição salva), null quando a
//   porção sumiu, ausente em g/ml;
// • 404 'dietPlan/not-found' com data.revision quando a conta JÁ teve dieta
//   (GET /diet-plan e ?date=), sem data quando nunca teve;
// • 400 de item sem conta com reason (dieta e refeição salva);
// • POST /user-foods/:id/unarchive: 200, já ativo 200 igual, grátis com a cota
//   cheia 403 { limit, max }, Pro passa, alheio/inexistente 404, id inválido 400.
// Respostas conferidas com os schemas do shared.
// Rodar com: pnpm --filter @blendi/api test
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it, mock } from 'node:test';

import {
  DIET_DEFAULT_DAY_TYPE_ID,
  DIET_PLAN_ERROR_CODES,
  DIET_QUOTA_LIMIT_KEYS,
  FREE_USER_FOODS,
  PLAN_PRO_REQUIRED_CODE,
  USER_FOOD_ERROR_CODES,
  addDays,
  dietPlanResponseSchema,
  readDietFieldIssues,
  readDietPlanNotFoundRevision,
  readDietQuotaErrorData,
  savedMealResponseSchema,
  todayLocalDate,
  userFoodResponseSchema,
  type LocalDate,
} from '@blendi/shared';
import express from 'express';
import mongoose from 'mongoose';

import {
  callApi,
  captureConsole,
  installDietFakes,
  startTestServer,
  type ApiResult,
  type DietFakeDb,
  type TestServer,
} from '../services/dietTestFakes';

const captureServerEventMock = mock.fn();
mock.module('../services/analytics.service', {
  namedExports: { captureServerEvent: captureServerEventMock },
});

const SP = 'America/Sao_Paulo';
const SECRET_FOOD = 'Iogurte-Secreto-CPN33';

let db: DietFakeDb;
let server: TestServer;
let generateAccessToken: (userId: string, email: string) => string;

type Doc = Record<string, unknown>;
type User = Doc & { _id: mongoose.Types.ObjectId };
let me: { user: User; token: string };
let yogurt: Doc & { _id: mongoose.Types.ObjectId };

function addUser(overrides: Doc = {}): { user: User; token: string } {
  const user = { _id: new mongoose.Types.ObjectId(), timezone: SP, dailyCalorieTarget: 2000, dailyProteinTarget: 150, isPro: false, ...overrides };
  db.users.push({ ...user });
  return { user, token: generateAccessToken(String(user._id), 'cpn33-adj@test.blendi.local') };
}

const today = (): LocalDate => todayLocalDate(SP, new Date());

const call = (path: string, init: { method?: string; body?: unknown; token?: string } = {}) =>
  callApi(server.baseUrl, path, { ...init, token: init.token ?? me.token });

function storedFood(userId: mongoose.Types.ObjectId, overrides: Doc = {}): Doc & { _id: mongoose.Types.ObjectId } {
  const doc = {
    _id: new mongoose.Types.ObjectId(),
    userId,
    name: SECRET_FOOD,
    base: 'per_100g',
    calories: 60,
    protein: 4,
    carbs: 5,
    fat: 3,
    servings: [{ id: 'pot', label: '1 pote', grams: 170 }],
    origin: 'manual',
    aiSuggested: false,
    normalizedName: 'iogurte secreto cpn33',
    archivedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
  db.userFoods.push(doc);
  return doc;
}

const items = () => [
  { kind: 'food', userFoodId: String(yogurt._id), quantity: 1, unit: 'serving', servingId: 'pot' },
  { kind: 'food', userFoodId: String(yogurt._id), quantity: 100, unit: 'g' },
];

function planBody(): Doc {
  return {
    author: 'self',
    source: 'manual',
    dayTypes: [{ id: DIET_DEFAULT_DAY_TYPE_ID, name: 'Todos os dias', weekdays: [] }],
    meals: [
      {
        id: 'snack',
        name: 'Lanche',
        referenceOptionId: 'opt_a',
        options: [{ id: 'opt_a', label: 'a', items: items().map((item, index) => ({ id: `item_${index}`, ...item })) }],
      },
    ],
  };
}

function planOf(result: ApiResult) {
  assert.equal(result.status, 200, JSON.stringify(result.body).slice(0, 500));
  const parsed = dietPlanResponseSchema.safeParse(result.body?.data);
  assert.ok(parsed.success, JSON.stringify(parsed.success ? null : parsed.error.issues.slice(0, 5)));
  return parsed.data.dietPlan;
}

before(async () => {
  db = installDietFakes();
  captureConsole();
  ({ generateAccessToken } = await import('../services/auth.service.js'));
  const { dietPlanRouter } = await import('../routes/dietPlan.js');
  const { userFoodsRouter } = await import('../routes/userFoods.js');
  const { savedMealsRouter } = await import('../routes/savedMeals.js');
  const { dietPlanJsonParser } = await import('../middlewares/dietPlanBody.js');
  const { errorHandler } = await import('../middlewares/errorHandler.js');
  server = await startTestServer(app => {
    app.use('/diet-plan', dietPlanJsonParser, dietPlanRouter);
    app.use('/user-foods', express.json({ limit: '50kb' }), userFoodsRouter);
    app.use('/saved-meals', express.json({ limit: '50kb' }), savedMealsRouter);
    app.use(errorHandler);
  });
});

after(async () => {
  await server.close();
  mock.restoreAll();
});

beforeEach(() => {
  db.reset();
  captureServerEventMock.mock.resetCalls();
  me = addUser();
  yogurt = storedFood(me.user._id);
});

describe('CP-N3.3 — servingLabel no item de porção', () => {
  it('dieta: rótulo da porção em serving; ausente em g; null quando a porção sumiu do alimento', async () => {
    const plan = planOf(await call('/diet-plan', { method: 'PUT', body: planBody() }));
    const [pot, grams] = plan.meals[0]?.options[0]?.items ?? [];
    assert.equal(pot?.kind === 'food' ? pot.servingLabel : 'x', '1 pote');
    assert.equal(grams?.kind === 'food' ? grams.servingLabel : 'x', undefined);

    yogurt.servings = [];
    const after = planOf(await call('/diet-plan'));
    const [gone] = after.meals[0]?.options[0]?.items ?? [];
    assert.equal(gone?.kind === 'food' ? gone.servingLabel : 'x', null);
  });

  it('refeição salva: o mesmo rótulo no item', async () => {
    const result = await call('/saved-meals', { method: 'POST', body: { name: 'Lanche', mealSlot: 'afternoon_snack', items: items() } });
    assert.equal(result.status, 201, JSON.stringify(result.body));
    const parsed = savedMealResponseSchema.safeParse(result.body?.data);
    assert.ok(parsed.success);
    const [pot] = parsed.data.savedMeal.items;
    assert.equal(pot?.kind === 'food' ? pot.servingLabel : 'x', '1 pote');
  });
});

describe('CP-N3.3 — 404 da dieta com data.revision', () => {
  it('nunca teve dieta → sem data; desativada → data.revision (GET e ?date=)', async () => {
    const never = await call('/diet-plan');
    assert.equal(never.status, 404);
    assert.equal(never.body?.code, DIET_PLAN_ERROR_CODES.notFound);
    assert.equal(never.body?.data, undefined);
    assert.equal(readDietPlanNotFoundRevision(never.body?.data), null);

    planOf(await call('/diet-plan', { method: 'PUT', body: planBody() }));
    planOf(await call('/diet-plan', { method: 'PUT', body: planBody() }));
    assert.equal((await call('/diet-plan', { method: 'DELETE' })).status, 204);
    const gone = await call('/diet-plan');
    assert.equal(gone.status, 404);
    assert.equal(readDietPlanNotFoundRevision(gone.body?.data), 3);
    const past = await call(`/diet-plan?date=${addDays(today(), -5)}`);
    assert.equal(past.status, 404);
    assert.equal(readDietPlanNotFoundRevision(past.body?.data), 3);
    // O próximo PUT com essa revision passa (sem 409).
    planOf(await call('/diet-plan', { method: 'PUT', body: { ...planBody(), baseRevision: 3 } }));
  });

  it('o 404 de outra conta não revela a revision de ninguém', async () => {
    planOf(await call('/diet-plan', { method: 'PUT', body: planBody() }));
    const other = addUser();
    const result = await call('/diet-plan', { token: other.token });
    assert.equal(result.status, 404);
    assert.equal(result.body?.data, undefined);
  });
});

describe('CP-N3.3 — reason no 400 de item sem conta', () => {
  it('dieta com porção inexistente → serving_not_found; ml sem densidade → needs_density', async () => {
    const body = planBody() as { meals: Array<{ options: Array<{ items: Doc[] }> }> };
    const option = body.meals[0]!.options[0]!;
    option.items = [
      { id: 'a', kind: 'food', userFoodId: String(yogurt._id), quantity: 1, unit: 'serving', servingId: 'cup' },
      { id: 'b', kind: 'food', userFoodId: String(yogurt._id), quantity: 100, unit: 'ml' },
    ];
    const result = await call('/diet-plan', { method: 'PUT', body });
    assert.equal(result.status, 400);
    assert.deepEqual(
      readDietFieldIssues(result.body?.errors).map(issue => [issue.field, issue.reason]),
      [
        ['meals.0.options.0.items.0', 'serving_not_found'],
        ['meals.0.options.0.items.1', 'needs_density'],
      ]
    );
  });
});

describe('CP-N3.3 — POST /user-foods/:id/unarchive', () => {
  const unarchive = (id: string, token?: string) => call(`/user-foods/${id}/unarchive`, { method: 'POST', token });

  function foodOf(result: ApiResult) {
    assert.equal(result.status, 200, JSON.stringify(result.body));
    const parsed = userFoodResponseSchema.safeParse(result.body?.data);
    assert.ok(parsed.success);
    return parsed.data.userFood;
  }

  it('arquivado → 200 ativo de novo (volta à lista); já ativo → 200 igual', async () => {
    assert.equal((await call(`/user-foods/${String(yogurt._id)}`, { method: 'DELETE' })).status, 204);
    assert.ok(db.userFoods[0]?.archivedAt instanceof Date);
    const food = foodOf(await unarchive(String(yogurt._id)));
    assert.equal(food.archivedAt, null);
    assert.equal(db.userFoods[0]?.archivedAt, null);
    assert.equal(foodOf(await unarchive(String(yogurt._id))).archivedAt, null);
  });

  it(`grátis com ${FREE_USER_FOODS} ativos → 403 { limit: user_foods, max }; Pro passa`, async () => {
    yogurt.archivedAt = new Date();
    for (let index = 0; index < FREE_USER_FOODS; index += 1) storedFood(me.user._id, { normalizedName: `food ${index}` });
    const denied = await unarchive(String(yogurt._id));
    assert.equal(denied.status, 403);
    assert.equal(denied.body?.code, PLAN_PRO_REQUIRED_CODE);
    assert.deepEqual(readDietQuotaErrorData(denied.body?.data), { limit: DIET_QUOTA_LIMIT_KEYS.userFoods, max: FREE_USER_FOODS });
    assert.ok(yogurt.archivedAt instanceof Date);

    const stored = db.users.find(doc => String(doc._id) === String(me.user._id));
    assert.ok(stored);
    stored.isPro = true;
    assert.equal(foodOf(await unarchive(String(yogurt._id))).archivedAt, null);
  });

  it('alheio ou inexistente → 404; id inválido → 400', async () => {
    const other = addUser();
    yogurt.archivedAt = new Date();
    const alien = await unarchive(String(yogurt._id), other.token);
    assert.equal(alien.status, 404);
    assert.equal(alien.body?.code, USER_FOOD_ERROR_CODES.notFound);
    assert.equal((await unarchive(String(new mongoose.Types.ObjectId()))).status, 404);
    assert.equal((await unarchive('abc')).status, 400);
    assert.ok(yogurt.archivedAt instanceof Date);
  });
});
