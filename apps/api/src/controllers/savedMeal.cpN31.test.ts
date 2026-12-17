// CP-N3.1 — /saved-meals (servidor Express real com o errorHandler;
// SavedMeal, UserFood e User em memória): CRUD com totais do servidor,
// dono/estranho/id inválido, alimento de outra pessoa (IDOR) → 400, item que
// não dá conta → 400, cota do grátis (5 → 403 plan/pro-required com data),
// Pro sem cota, ex-Pro acima da cota continua usando, teto total, reenvio do
// clientRequestId, alimento arquivado continua somando (marcado), PATCH do
// alimento reflete na refeição (decisão 3) e o que quebra a conta volta como
// `unresolved` sem 500. Respostas conferidas com os schemas do shared.
// Rodar com: pnpm --filter @blendi/api test
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, describe, it, mock } from 'node:test';

import {
  FREE_SAVED_MEALS,
  PLAN_PRO_REQUIRED_CODE,
  SAVED_MEALS_TOTAL_MAX,
  savedMealListResponseSchema,
  savedMealResponseSchema,
} from '@blendi/shared';
import express from 'express';
import mongoose from 'mongoose';

import { errorHandler } from '../middlewares/errorHandler';
import { savedMealsRouter } from '../routes/savedMeals';
import { userFoodsRouter } from '../routes/userFoods';
import { generateAccessToken } from '../services/auth.service';
import {
  callApi,
  captureConsole,
  installDietFakes,
  startTestServer,
  type ApiResult,
  type DietFakeDb,
  type TestServer,
} from '../services/dietTestFakes';

const SECRET_MEAL = 'Marmita-Secreta-CPN31';
const SECRET_FOOD = 'Arroz-Secreto-CPN31';

let db: DietFakeDb;
let server: TestServer;
let logged: string[];

type Doc = Record<string, unknown>;
type User = Doc & { _id: mongoose.Types.ObjectId };

function addUser(overrides: Doc = {}): { user: User; token: string } {
  const user = { _id: new mongoose.Types.ObjectId(), timezone: 'America/Sao_Paulo', dailyCalorieTarget: 2000, dailyProteinTarget: 150, isPro: false, ...overrides };
  db.users.push({ ...user });
  return { user, token: generateAccessToken(String(user._id), 'cpn31@test.blendi.local') };
}

let me: { user: User; token: string };
let rice: Doc & { _id: mongoose.Types.ObjectId };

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
    densityGPerMl: 0.8,
    servings: [],
    origin: 'manual',
    aiSuggested: false,
    normalizedName: 'arroz secreto cpn31',
    archivedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
  db.userFoods.push(doc);
  return doc;
}

function storedMeal(userId: mongoose.Types.ObjectId, overrides: Doc = {}): Doc & { _id: mongoose.Types.ObjectId } {
  const doc = {
    _id: new mongoose.Types.ObjectId(),
    userId,
    name: 'Lanche',
    items: [{ kind: 'total', name: 'Suco', calories: 100, protein: 1, carbs: 20, fat: 0 }],
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
  db.savedMeals.push(doc);
  return doc;
}

const body = (overrides: Doc = {}) => ({
  name: SECRET_MEAL,
  mealSlot: 'lunch',
  items: [
    { kind: 'food', userFoodId: String(rice._id), quantity: 150, unit: 'g' },
    { kind: 'total', name: 'Suco', calories: 100, protein: 1, carbs: 20, fat: 0 },
  ],
  ...overrides,
});

function mealOf(result: ApiResult) {
  const parsed = savedMealResponseSchema.safeParse(result.body?.data);
  assert.ok(parsed.success, JSON.stringify(parsed.success ? null : parsed.error.issues) + JSON.stringify(result.body));
  return parsed.data.savedMeal;
}

before(async () => {
  db = installDietFakes();
  logged = captureConsole();
  server = await startTestServer(app => {
    app.use(express.json({ limit: '1mb' }));
    app.use('/saved-meals', savedMealsRouter);
    app.use('/user-foods', userFoodsRouter);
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
  me = addUser();
  rice = storedFood(me.user._id);
});

describe('CP-N3.1 — POST /saved-meals', () => {
  it('cria (201) com os totais do SERVIDOR (150 g de 130 kcal/100 g + item "só total")', async () => {
    const result = await call('/saved-meals', { method: 'POST', body: { ...body(), totals: { calories: 1 } } });
    assert.equal(result.status, 201, JSON.stringify(result.body));
    const meal = mealOf(result);
    assert.equal(meal.name, SECRET_MEAL);
    assert.equal(meal.mealSlot, 'lunch');
    assert.deepEqual(meal.totals, { calories: 295, protein: 4, carbs: 62, fat: 0.6 });
    assert.equal(meal.unresolvedCount, 0);
    assert.equal(meal.hasArchivedFood, false);
    const [food] = meal.items;
    assert.equal(food?.kind, 'food');
    if (food?.kind === 'food') {
      assert.deepEqual(food.nutrients, { calories: 195, protein: 3, carbs: 42, fat: 0.6 });
      assert.equal(food.resolvedGrams, 150);
      assert.deepEqual(food.food, { name: SECRET_FOOD, brand: null, base: 'per_100g', archived: false });
    }
    assert.equal('totals' in (db.savedMeals[0] ?? {}), false);
  });

  it('IDOR: alimento de OUTRA pessoa ou inexistente → 400 no caminho do item, nada gravado', async () => {
    const foreign = storedFood(addUser().user._id);
    for (const userFoodId of [String(foreign._id), new mongoose.Types.ObjectId().toHexString()]) {
      const result = await call('/saved-meals', {
        method: 'POST',
        body: body({ items: [{ kind: 'total', name: 'X', calories: 1, protein: 0, carbs: 0, fat: 0 }, { kind: 'food', userFoodId, quantity: 1, unit: 'g' }] }),
      });
      assert.equal(result.status, 400);
      assert.deepEqual(result.body?.errors, [{ field: 'items.1', message: 'errors.validation.invalid_option', reason: 'food_missing' }]);
    }
    assert.equal(db.savedMeals.length, 0);
  });

  it('item que não dá conta (unidade sem peso da unidade) → 400', async () => {
    const result = await call('/saved-meals', {
      method: 'POST',
      body: body({ items: [{ kind: 'food', userFoodId: String(rice._id), quantity: 1, unit: 'slice' }] }),
    });
    assert.equal(result.status, 400);
    assert.deepEqual(result.body?.errors, [{ field: 'items.0', message: 'errors.validation.invalid_option', reason: 'needs_unit_weight' }]);
  });

  it('alimento ARQUIVADO do próprio usuário é aceito, soma e vem marcado', async () => {
    rice.archivedAt = new Date();
    const meal = mealOf(await call('/saved-meals', { method: 'POST', body: body() }));
    assert.equal(meal.hasArchivedFood, true);
    assert.equal(meal.totals.calories, 295);
    const [food] = meal.items;
    assert.ok(food?.kind === 'food' && food.food?.archived === true);
  });

  it('reenvio do clientRequestId → 200 com a mesma refeição, sem duplicar nem gastar cota', async () => {
    const clientRequestId = randomUUID();
    const first = mealOf(await call('/saved-meals', { method: 'POST', body: body({ clientRequestId }) }));
    for (let index = 0; index < FREE_SAVED_MEALS; index += 1) storedMeal(me.user._id);
    const again = await call('/saved-meals', { method: 'POST', body: body({ clientRequestId }) });
    assert.equal(again.status, 200);
    assert.equal(mealOf(again).id, first.id);
    assert.equal(db.savedMeals.filter(doc => doc.clientRequestId === clientRequestId).length, 1);
  });
});

describe('CP-N3.1 — cota do grátis e teto total das refeições salvas', () => {
  it(`grátis com ${FREE_SAVED_MEALS} → 403 plan/pro-required com data; Pro sem cota`, async () => {
    for (let index = 0; index < FREE_SAVED_MEALS - 1; index += 1) storedMeal(me.user._id);
    assert.equal((await call('/saved-meals', { method: 'POST', body: body() })).status, 201);
    const blocked = await call('/saved-meals', { method: 'POST', body: body() });
    assert.equal(blocked.status, 403);
    assert.equal(blocked.body?.code, PLAN_PRO_REQUIRED_CODE);
    assert.deepEqual(blocked.body?.data, { limit: 'saved_meals', max: FREE_SAVED_MEALS });

    const pro = addUser({ isPro: true });
    for (let index = 0; index < FREE_SAVED_MEALS + 3; index += 1) storedMeal(pro.user._id);
    const proResult = await call('/saved-meals', {
      method: 'POST',
      token: pro.token,
      body: body({ items: [{ kind: 'total', name: 'X', calories: 1, protein: 0, carbs: 0, fat: 0 }] }),
    });
    assert.equal(proResult.status, 201);
  });

  it('ex-Pro com mais que a cota: lista, lê, edita, apaga — só criar bloqueia', async () => {
    for (let index = 0; index < FREE_SAVED_MEALS + 2; index += 1) storedMeal(me.user._id);
    const list = savedMealListResponseSchema.parse((await call('/saved-meals')).body?.data);
    assert.equal(list.total, FREE_SAVED_MEALS + 2);
    const target = String(db.savedMeals[FREE_SAVED_MEALS]?._id);
    assert.equal((await call(`/saved-meals/${target}`)).status, 200);
    assert.equal((await call(`/saved-meals/${target}`, { method: 'PATCH', body: { name: 'Novo' } })).status, 200);
    assert.equal((await call(`/saved-meals/${target}`, { method: 'DELETE' })).status, 204);
    assert.equal((await call('/saved-meals', { method: 'POST', body: body() })).status, 403);
  });

  it(`teto total (${SAVED_MEALS_TOTAL_MAX}, todos os planos) → 409 savedMeal/total-limit`, async () => {
    const pro = addUser({ isPro: true });
    for (let index = 0; index < SAVED_MEALS_TOTAL_MAX; index += 1) storedMeal(pro.user._id);
    const blocked = await call('/saved-meals', {
      method: 'POST',
      token: pro.token,
      body: body({ items: [{ kind: 'total', name: 'X', calories: 1, protein: 0, carbs: 0, fat: 0 }] }),
    });
    assert.equal(blocked.status, 409);
    assert.equal(blocked.body?.code, 'savedMeal/total-limit');
    assert.deepEqual(blocked.body?.data, { max: SAVED_MEALS_TOTAL_MAX });
  });
});

describe('CP-N3.1 — GET/PATCH/DELETE /saved-meals', () => {
  it('lista mais recentes primeiro, paginada, só do próprio usuário', async () => {
    const old = new Date(Date.now() - 60_000);
    storedMeal(me.user._id, { name: 'Antiga', createdAt: old });
    storedMeal(me.user._id, { name: 'Nova' });
    storedMeal(addUser().user._id, { name: 'De outra pessoa' });
    const page1 = savedMealListResponseSchema.parse((await call('/saved-meals?limit=1')).body?.data);
    assert.deepEqual(page1.savedMeals.map(meal => meal.name), ['Nova']);
    assert.deepEqual([page1.total, page1.totalPages], [2, 2]);
    const page2 = savedMealListResponseSchema.parse((await call('/saved-meals?limit=1&page=2')).body?.data);
    assert.deepEqual(page2.savedMeals.map(meal => meal.name), ['Antiga']);
  });

  it('estranho ou inexistente → 404; id mal formado → 400', async () => {
    const foreign = storedMeal(addUser().user._id);
    for (const method of ['GET', 'PATCH', 'DELETE']) {
      const patch = method === 'PATCH' ? { name: 'X' } : undefined;
      const result = await call(`/saved-meals/${String(foreign._id)}`, { method, body: patch });
      assert.equal(result.status, 404, method);
      assert.equal(result.body?.code, 'savedMeal/not-found');
      const invalid = await call('/saved-meals/123', { method, body: patch });
      assert.equal(invalid.status, 400, method);
      assert.equal(invalid.body?.code, 'savedMeal/invalid-id');
    }
    assert.equal(db.savedMeals.length, 1);
  });

  it('PATCH: nome, mealSlot null apaga, items substitui (com a mesma checagem do POST)', async () => {
    const created = mealOf(await call('/saved-meals', { method: 'POST', body: body() }));
    const result = await call(`/saved-meals/${created.id}`, {
      method: 'PATCH',
      body: { name: 'Jantar', mealSlot: null, items: [{ kind: 'food', userFoodId: String(rice._id), quantity: 100, unit: 'g' }] },
    });
    assert.equal(result.status, 200, JSON.stringify(result.body));
    const meal = mealOf(result);
    assert.equal(meal.name, 'Jantar');
    assert.equal(meal.mealSlot, null);
    assert.deepEqual(meal.totals, { calories: 130, protein: 2, carbs: 28, fat: 0.4 });
    const foreign = storedFood(addUser().user._id);
    const idor = await call(`/saved-meals/${created.id}`, {
      method: 'PATCH',
      body: { items: [{ kind: 'food', userFoodId: String(foreign._id), quantity: 1, unit: 'g' }] },
    });
    assert.equal(idor.status, 400);
  });

  it('PATCH do ALIMENTO vale na refeição salva (decisão 3); o que quebra a conta volta unresolved, sem 500', async () => {
    const created = mealOf(
      await call('/saved-meals', {
        method: 'POST',
        body: body({ items: [{ kind: 'food', userFoodId: String(rice._id), quantity: 125, unit: 'ml' }] }),
      })
    );
    assert.equal(created.totals.calories, 130);
    assert.equal((await call(`/user-foods/${String(rice._id)}`, { method: 'PATCH', body: { calories: 260 } })).status, 200);
    assert.equal(mealOf(await call(`/saved-meals/${created.id}`)).totals.calories, 260);

    assert.equal((await call(`/user-foods/${String(rice._id)}`, { method: 'PATCH', body: { densityGPerMl: null } })).status, 200);
    const broken = await call(`/saved-meals/${created.id}`);
    assert.equal(broken.status, 200);
    const meal = mealOf(broken);
    assert.equal(meal.unresolvedCount, 1);
    assert.deepEqual(meal.totals, { calories: 0, protein: 0, carbs: 0, fat: 0 });
    const [item] = meal.items;
    assert.ok(item?.kind === 'food' && item.unresolved === 'needs_density' && item.nutrients === null);
  });

  it('DELETE apaga de verdade (204); depois 404', async () => {
    const created = mealOf(await call('/saved-meals', { method: 'POST', body: body() }));
    assert.equal((await call(`/saved-meals/${created.id}`, { method: 'DELETE' })).status, 204);
    assert.equal(db.savedMeals.length, 0);
    assert.equal((await call(`/saved-meals/${created.id}`, { method: 'DELETE' })).status, 404);
  });

  it('nada da refeição nem do alimento vai para o log', async () => {
    const created = mealOf(await call('/saved-meals', { method: 'POST', body: body() }));
    await call(`/saved-meals/${created.id}`, { method: 'PATCH', body: { items: [] } });
    await call(`/saved-meals/${created.id}`);
    const text = logged.join('\n');
    assert.ok(!text.includes(SECRET_MEAL));
    assert.ok(!text.includes(SECRET_FOOD));
  });
});
