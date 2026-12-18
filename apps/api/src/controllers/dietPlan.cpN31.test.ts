// CP-N3.1 — /diet-plan (servidor Express real com o parser de corpo PRÓPRIO
// da rota e o errorHandler; DietPlan, UserFood e User em memória; PostHog
// simulado): versões (mesmo dia regrava a mesma versão com revision+1; outro
// dia cria N+1 e fecha a anterior), ?date= (inclusive antes da primeira e
// além da folga), desativar e reativar no mesmo dia, fuso que "volta no
// tempo" sem intervalo invertido, baseRevision divergente → 409, E11000 →
// 409, ids estáveis entre versões, diet_created só na primeira versão,
// limites da decisão 7 nas bordas, dieta máxima dentro do limite de corpo e
// 413 acima dele, IDOR, alimento arquivado e PATCH do alimento refletidos na
// leitura (o que quebra a conta volta unresolved, sem 500). CP-N3.3: o 400 de
// item sem conta leva o código do motivo (reason). Toda resposta de
// sucesso conferida com dietPlanResponseSchema; nada da dieta no log.
// Rodar com: pnpm --filter @blendi/api test
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it, mock } from 'node:test';

import {
  DIET_DAY_TYPES_MAX,
  DIET_DEFAULT_DAY_TYPE_ID,
  DIET_ITEMS_PER_OPTION_MAX,
  DIET_MEALS_MAX,
  DIET_OPTIONS_PER_MEAL_MAX,
  DIET_OPTION_LABELS,
  DIET_PLAN_BODY_MAX_BYTES,
  FUTURE_DATE_SLACK_DAYS,
  WEEKDAYS,
  addDays,
  buildLargestDietPlanInput,
  dietPlanResponseSchema,
  todayLocalDate,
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
const SECRET_MEAL = 'Café-Secreto-CPN31';
const SECRET_FOOD = 'Aveia-Secreta-CPN31';
/** Limite padrão de corpo da API (index.ts) — a dieta máxima não cabe nele. */
const DEFAULT_BODY_LIMIT_BYTES = 50 * 1024;

let db: DietFakeDb;
let server: TestServer;
let logged: string[];
let generateAccessToken: (userId: string, email: string) => string;

type Doc = Record<string, unknown>;
type User = Doc & { _id: mongoose.Types.ObjectId };
let me: { user: User; token: string };
let oats: Doc & { _id: mongoose.Types.ObjectId };

function addUser(overrides: Doc = {}): { user: User; token: string } {
  const user = { _id: new mongoose.Types.ObjectId(), timezone: SP, dailyCalorieTarget: 2000, dailyProteinTarget: 150, isPro: false, ...overrides };
  db.users.push({ ...user });
  return { user, token: generateAccessToken(String(user._id), 'cpn31@test.blendi.local') };
}

const today = (): LocalDate => todayLocalDate(SP, new Date());

const call = (path: string, init: { method?: string; body?: unknown; rawBody?: string; token?: string } = {}) =>
  callApi(server.baseUrl, path, { ...init, token: init.token ?? me.token });

function storedFood(userId: mongoose.Types.ObjectId, overrides: Doc = {}): Doc & { _id: mongoose.Types.ObjectId } {
  const doc = {
    _id: new mongoose.Types.ObjectId(),
    userId,
    name: SECRET_FOOD,
    base: 'per_100g',
    calories: 380,
    protein: 14,
    carbs: 60,
    fat: 7,
    servings: [],
    origin: 'manual',
    aiSuggested: false,
    normalizedName: 'aveia secreta cpn31',
    archivedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
  db.userFoods.push(doc);
  return doc;
}

const totalItem = (id: string) => ({ id, kind: 'total', name: 'Fruta', calories: 60, protein: 1, carbs: 15, fat: 0 });

function planBody(overrides: Doc = {}): Doc {
  return {
    author: 'nutritionist',
    source: 'manual',
    dayTypes: [{ id: DIET_DEFAULT_DAY_TYPE_ID, name: 'Todos os dias', weekdays: [] }],
    meals: [
      {
        id: 'breakfast',
        name: SECRET_MEAL,
        time: '07:30',
        mealSlot: 'breakfast',
        referenceOptionId: 'opt_a',
        options: [
          { id: 'opt_a', label: 'a', items: [{ id: 'oats', kind: 'food', userFoodId: String(oats._id), quantity: 50, unit: 'g' }, totalItem('fruit')] },
          { id: 'opt_b', label: 'b', totals: { calories: 400, protein: 30, carbs: 40, fat: 10 } },
        ],
      },
    ],
    ...overrides,
  };
}

function planOf(result: ApiResult) {
  assert.equal(result.status, 200, JSON.stringify(result.body).slice(0, 500));
  const parsed = dietPlanResponseSchema.safeParse(result.body?.data);
  assert.ok(parsed.success, JSON.stringify(parsed.success ? null : parsed.error.issues.slice(0, 5)));
  return parsed.data.dietPlan;
}

const put = (body: unknown, token?: string) => call('/diet-plan', { method: 'PUT', body, token });
const plansOf = (userId: mongoose.Types.ObjectId) =>
  db.dietPlans.filter(doc => String(doc.userId) === String(userId)).sort((a, b) => Number(a.version) - Number(b.version));

/** "A versão foi salva N dias atrás": move o início (e o fim) da versão no banco. */
function shiftVersion(version: number, activeFrom: LocalDate, activeTo?: LocalDate): void {
  const doc = plansOf(me.user._id).find(item => item.version === version);
  assert.ok(doc);
  doc.activeFrom = activeFrom;
  if (activeTo !== undefined) doc.activeTo = activeTo;
}

before(async () => {
  db = installDietFakes();
  logged = captureConsole();
  ({ generateAccessToken } = await import('../services/auth.service.js'));
  const { dietPlanRouter } = await import('../routes/dietPlan.js');
  const { userFoodsRouter } = await import('../routes/userFoods.js');
  const { dietPlanJsonParser } = await import('../middlewares/dietPlanBody.js');
  const { errorHandler } = await import('../middlewares/errorHandler.js');
  server = await startTestServer(app => {
    app.use('/diet-plan', dietPlanJsonParser, dietPlanRouter);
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
  oats = storedFood(me.user._id);
});

describe('CP-N3.1 — PUT /diet-plan: versões', () => {
  it('primeira dieta: versão 1, revision 1, ativa desde hoje, formato DERIVADO, totais do servidor; diet_created { format, source }', async () => {
    const plan = planOf(await put({ ...planBody(), format: 'goals_only' }));
    assert.equal(plan.version, 1);
    assert.equal(plan.revision, 1);
    assert.equal(plan.status, 'active');
    assert.equal(plan.activeFrom, today());
    assert.equal(plan.activeTo, null);
    assert.equal(plan.format, 'mixed');
    // 50 g de 380 kcal/100 g + fruta (60 kcal).
    const [meal] = plan.meals;
    assert.deepEqual(meal?.options[0]?.totals, { calories: 250, protein: 8, carbs: 45, fat: 3.5 });
    assert.equal(meal?.options[0]?.totalsSource, 'items');
    assert.deepEqual(meal?.options[1]?.declaredTotals, { calories: 400, protein: 30, carbs: 40, fat: 10 });
    assert.equal(meal?.options[1]?.items, null);
    assert.deepEqual(meal?.totals, { calories: 250, protein: 8, carbs: 45, fat: 3.5 });
    assert.deepEqual(plan.dayTotals, [
      {
        dayTypeId: DIET_DEFAULT_DAY_TYPE_ID,
        mealIds: ['breakfast'],
        mealsTotals: { calories: 250, protein: 8, carbs: 45, fat: 3.5 },
        // CP-N3.4 — todas as refeições do tipo de dia com conteúdo (decisão 6).
        mealsComplete: true,
        declaredTargets: null,
        totals: { calories: 250, protein: 8, carbs: 45, fat: 3.5 },
        source: 'meals',
      },
    ]);
    assert.deepEqual(plan.dayTypes[0]?.effectiveWeekdays, [...WEEKDAYS]);
    assert.equal(captureServerEventMock.mock.callCount(), 1);
    assert.deepEqual(captureServerEventMock.mock.calls[0]?.arguments, [
      String(me.user._id),
      'diet_created',
      { format: 'mixed', source: 'manual' },
    ]);
  });

  it('salvar 2× no MESMO dia: a mesma versão (mesmo número e _id), revision + 1, sem novo diet_created', async () => {
    const first = planOf(await put(planBody()));
    const second = planOf(await put(planBody({ declaredTargets: { calories: 2000, protein: 150, carbs: 200, fat: 60 } })));
    assert.equal(second.id, first.id);
    assert.equal(second.version, 1);
    assert.equal(second.revision, 2);
    assert.deepEqual(second.declaredTargets, { calories: 2000, protein: 150, carbs: 200, fat: 60 });
    // Regravar sem metas apaga as metas.
    const third = planOf(await put(planBody()));
    assert.equal(third.declaredTargets, null);
    assert.equal(plansOf(me.user._id).length, 1);
    assert.equal(captureServerEventMock.mock.callCount(), 1);
  });

  it('dia seguinte: versão N+1 desde hoje; a anterior vira superseded com activeTo = hoje; ids estáveis', async () => {
    planOf(await put(planBody()));
    shiftVersion(1, addDays(today(), -3));
    const v2 = planOf(await put(planBody({ meals: [{ ...(planBody().meals as Doc[])[0], name: 'Café reforçado' }] })));
    assert.equal(v2.version, 2);
    assert.equal(v2.revision, 2);
    assert.equal(v2.activeFrom, today());
    const [v1doc, v2doc] = plansOf(me.user._id);
    assert.equal(v1doc?.status, 'superseded');
    assert.equal(v1doc?.activeTo, today());
    assert.equal(v2doc?.status, 'active');
    // Ids de refeição/opção/item iguais nas duas versões.
    const ids = (doc: Doc | undefined) =>
      JSON.stringify((doc?.meals as Array<{ id: string; options: Array<{ id: string; items?: Array<{ id: string }> }> }>).map(meal => [meal.id, meal.options.map(option => [option.id, (option.items ?? []).map(item => item.id)])]));
    assert.equal(ids(v1doc), ids(v2doc));
    assert.equal(planOf(await call('/diet-plan')).version, 2);
    assert.equal(captureServerEventMock.mock.callCount(), 1);
  });

  it('fuso que "volta no tempo" (a última começa amanhã): regrava a última, nada de intervalo invertido', async () => {
    planOf(await put(planBody()));
    shiftVersion(1, addDays(today(), 1));
    const plan = planOf(await put(planBody()));
    assert.equal(plan.version, 1);
    assert.equal(plan.activeFrom, addDays(today(), 1));
    assert.equal(plansOf(me.user._id).length, 1);
    // DELETE também não inverte: activeTo = max(hoje, activeFrom).
    assert.equal((await call('/diet-plan', { method: 'DELETE' })).status, 204);
    const [doc] = plansOf(me.user._id);
    assert.equal(doc?.activeTo, addDays(today(), 1));
  });

  it('desativada com activeTo além de hoje (fuso): a versão nova traz o activeTo dela para hoje', async () => {
    planOf(await put(planBody()));
    shiftVersion(1, addDays(today(), -5));
    const v1 = plansOf(me.user._id)[0] as Doc;
    v1.status = 'deactivated';
    v1.activeTo = addDays(today(), 1);
    const v2 = planOf(await put(planBody()));
    assert.equal(v2.version, 2);
    assert.equal(plansOf(me.user._id)[0]?.activeTo, today());
    assert.equal(plansOf(me.user._id)[0]?.status, 'deactivated');
  });

  it('baseRevision divergente → 409 dietPlan/revision-conflict (nada gravado); igual → grava; sem dieta, 0 vale', async () => {
    planOf(await put(planBody({ baseRevision: 0 })));
    const stale = await put(planBody({ baseRevision: 0 }));
    assert.equal(stale.status, 409);
    assert.equal(stale.body?.code, 'dietPlan/revision-conflict');
    assert.equal(plansOf(me.user._id)[0]?.revision, 1);
    assert.equal(planOf(await put(planBody({ baseRevision: 1 }))).revision, 2);
  });

  // O fake não simula WriteConflict nem a repetição do withTransaction. No
  // Mongo real, dois PUT simultâneos quase sempre viram WriteConflict → o
  // segundo é repetido, vê a versão nova e regrava (200; sem baseRevision,
  // vence o último). Este teste garante só o caminho de defesa: se um E11000
  // escapar, vira 409 sem a chave, nunca 500.
  it('E11000 (dois PUT criando a mesma versão) → 409 dietPlan/conflict, transação desfeita, sem a chave na resposta', async () => {
    planOf(await put(planBody()));
    shiftVersion(1, addDays(today(), -2));
    db.beforeNextCreate.DietPlan = () => {
      db.dietPlans.push({
        _id: new mongoose.Types.ObjectId(),
        userId: me.user._id,
        version: 2,
        revision: 9,
        activeFrom: addDays(today(), -1),
        activeTo: today(),
        status: 'superseded',
      });
    };
    const result = await put(planBody());
    assert.equal(result.status, 409);
    assert.equal(result.body?.code, 'dietPlan/conflict');
    assert.ok(!JSON.stringify(result.body).includes(String(me.user._id)));
    // Desfeito: a versão 1 continua ativa, sem activeTo.
    const [v1] = plansOf(me.user._id);
    assert.equal(plansOf(me.user._id).length, 1);
    assert.equal(v1?.status, 'active');
    assert.equal(v1?.activeTo, undefined);
    assert.ok(db.calls.transactions >= 2);
  });
});

describe('CP-N3.1 — GET /diet-plan e ?date=', () => {
  it('sem dieta → 404 dietPlan/not-found', async () => {
    const result = await call('/diet-plan');
    assert.equal(result.status, 404);
    assert.equal(result.body?.code, 'dietPlan/not-found');
  });

  it('?date= devolve a versão que valia; antes da primeira → 404; folga do futuro aceita; além dela → 400', async () => {
    planOf(await put(planBody()));
    shiftVersion(1, addDays(today(), -5));
    planOf(await put(planBody({ declaredTargets: { calories: 1800, protein: 140, carbs: 180, fat: 50 } })));
    // v1: [hoje-5, hoje); v2: [hoje, …).
    const at = async (date: LocalDate) => call(`/diet-plan?date=${date}`);
    assert.equal(planOf(await at(addDays(today(), -5))).version, 1);
    assert.equal(planOf(await at(addDays(today(), -1))).version, 1);
    assert.equal(planOf(await at(today())).version, 2);
    assert.equal(planOf(await at(addDays(today(), FUTURE_DATE_SLACK_DAYS))).version, 2);
    const before = await at(addDays(today(), -6));
    assert.equal(before.status, 404);
    assert.equal(before.body?.code, 'dietPlan/not-found');
    const future = await at(addDays(today(), FUTURE_DATE_SLACK_DAYS + 1));
    assert.equal(future.status, 400);
    assert.equal(future.body?.code, 'dietPlan/date-out-of-window');
    for (const bad of ['2026-02-30', 'ontem', '']) {
      assert.equal((await call(`/diet-plan?date=${bad}`)).status, 400, bad);
    }
    assert.equal((await call(`/diet-plan?date=${today()}&date=${today()}`)).status, 400);
  });

  it('dieta de outra pessoa nunca aparece', async () => {
    planOf(await put(planBody()));
    const other = addUser();
    assert.equal((await call('/diet-plan', { token: other.token })).status, 404);
    assert.equal((await call(`/diet-plan?date=${today()}`, { token: other.token })).status, 404);
  });
});

describe('CP-N3.1 — DELETE /diet-plan', () => {
  it('desativa (204): sem dieta no GET, histórico guardado, idempotente; ?date= de ontem ainda acha', async () => {
    planOf(await put(planBody()));
    shiftVersion(1, addDays(today(), -3));
    assert.equal((await call('/diet-plan', { method: 'DELETE' })).status, 204);
    const [doc] = plansOf(me.user._id);
    assert.equal(doc?.status, 'deactivated');
    assert.equal(doc?.activeTo, today());
    assert.equal(doc?.revision, 2);
    assert.equal((await call('/diet-plan')).status, 404);
    assert.equal(planOf(await call(`/diet-plan?date=${addDays(today(), -1)}`)).status, 'deactivated');
    assert.equal((await call(`/diet-plan?date=${today()}`)).status, 404);
    assert.equal((await call('/diet-plan', { method: 'DELETE' })).status, 204);
    assert.equal(plansOf(me.user._id).length, 1);
  });

  it('PUT depois de desativar no MESMO dia reativa a mesma versão; diet_created não repete', async () => {
    planOf(await put(planBody()));
    assert.equal((await call('/diet-plan', { method: 'DELETE' })).status, 204);
    const [doc] = plansOf(me.user._id);
    assert.equal(doc?.activeTo, today());
    // O DELETE somou 1 à revision: o aparelho que ainda tinha a revision 1
    // recebe 409 em vez de ressuscitar em silêncio a dieta apagada.
    const stale = await put(planBody({ baseRevision: 1 }));
    assert.equal(stale.status, 409);
    assert.equal(stale.body?.code, 'dietPlan/revision-conflict');
    assert.equal(plansOf(me.user._id)[0]?.status, 'deactivated');
    // Depois do próprio DELETE, o app manda sem baseRevision.
    const plan = planOf(await put(planBody()));
    assert.equal(plan.version, 1);
    assert.equal(plan.status, 'active');
    assert.equal(plan.activeTo, null);
    assert.equal(plansOf(me.user._id).length, 1);
    assert.equal(captureServerEventMock.mock.callCount(), 1);
  });

  it('PUT dias depois de desativar: versão N+1; diet_created não repete (mesmo histórico)', async () => {
    planOf(await put(planBody()));
    shiftVersion(1, addDays(today(), -4));
    assert.equal((await call('/diet-plan', { method: 'DELETE' })).status, 204);
    shiftVersion(1, addDays(today(), -4), addDays(today(), -2));
    const plan = planOf(await put(planBody()));
    assert.equal(plan.version, 2);
    assert.equal(plansOf(me.user._id)[0]?.activeTo, addDays(today(), -2));
    assert.equal((await call(`/diet-plan?date=${addDays(today(), -1)}`)).status, 404);
    assert.equal(captureServerEventMock.mock.callCount(), 1);
  });
});

describe('CP-N3.1 — alimentos na dieta', () => {
  it('IDOR: alimento de OUTRA pessoa (ou inexistente) → 400 no caminho do item, nada gravado', async () => {
    const foreign = storedFood(addUser().user._id);
    const body = planBody();
    const meal = (body.meals as Doc[])[0] as { options: Array<{ items?: Doc[] }> };
    (meal.options[0] as { items: Doc[] }).items[0] = { id: 'oats', kind: 'food', userFoodId: String(foreign._id), quantity: 50, unit: 'g' };
    const result = await put(body);
    assert.equal(result.status, 400);
    assert.deepEqual(result.body?.errors, [{ field: 'meals.0.options.0.items.0', message: 'errors.validation.invalid_option', reason: 'food_missing' }]);
    assert.equal(db.dietPlans.length, 0);
    assert.equal(captureServerEventMock.mock.callCount(), 0);
  });

  it('item que não dá conta no PUT (ml num per_100g sem densidade) → 400', async () => {
    const body = planBody();
    const meal = (body.meals as Doc[])[0] as { options: Array<{ items: Doc[] }> };
    (meal.options[0] as { items: Doc[] }).items[0] = { id: 'oats', kind: 'food', userFoodId: String(oats._id), quantity: 50, unit: 'ml' };
    const result = await put(body);
    assert.equal(result.status, 400);
    assert.deepEqual(result.body?.errors, [{ field: 'meals.0.options.0.items.0', message: 'errors.validation.invalid_option', reason: 'needs_density' }]);
  });

  it('alimento ARQUIVADO: a dieta continua somando com ele (marcado) e o PUT o aceita', async () => {
    planOf(await put(planBody()));
    assert.equal((await call(`/user-foods/${String(oats._id)}`, { method: 'DELETE' })).status, 204);
    const plan = planOf(await call('/diet-plan'));
    assert.equal(plan.hasArchivedFood, true);
    const item = plan.meals[0]?.options[0]?.items?.[0];
    assert.ok(item?.kind === 'food' && item.food?.archived === true && item.unresolved === null);
    assert.equal(plan.meals[0]?.totals?.calories, 250);
    assert.equal(planOf(await put(planBody())).hasArchivedFood, true);
  });

  it('PATCH do alimento vale na dieta (decisão 3); o que quebra a conta volta unresolved na leitura, sem 500', async () => {
    planOf(await put(planBody()));
    assert.equal((await call(`/user-foods/${String(oats._id)}`, { method: 'PATCH', body: { calories: 400 } })).status, 200);
    assert.equal(planOf(await call('/diet-plan')).meals[0]?.totals?.calories, 260);

    // Peso da unidade some: o item pedido em "unit" deixa de dar conta.
    assert.equal((await call(`/user-foods/${String(oats._id)}`, { method: 'PATCH', body: { unitWeightGrams: 40 } })).status, 200);
    const body = planBody();
    const meal = (body.meals as Doc[])[0] as { options: Array<{ items: Doc[] }> };
    (meal.options[0] as { items: Doc[] }).items[0] = { id: 'oats', kind: 'food', userFoodId: String(oats._id), quantity: 1, unit: 'unit' };
    planOf(await put(body));
    assert.equal((await call(`/user-foods/${String(oats._id)}`, { method: 'PATCH', body: { unitWeightGrams: null } })).status, 200);
    const plan = planOf(await call('/diet-plan'));
    assert.deepEqual(plan.unresolvedItems, [
      { mealId: 'breakfast', optionId: 'opt_a', itemIndex: 0, itemId: 'oats', userFoodId: String(oats._id), unresolved: 'needs_unit_weight' },
    ]);
    assert.equal(plan.meals[0]?.totals?.calories, 60);
    // Alimento apagado junto com... (não existe mais): food_missing, sem 500.
    db.userFoods.length = 0;
    const missing = planOf(await call('/diet-plan'));
    const item = missing.meals[0]?.options[0]?.items?.[0];
    assert.ok(item?.kind === 'food' && item.unresolved === 'food_missing' && item.food === null);
  });
});

describe('CP-N3.1 — limites da decisão 7 (bordas) e corpo do PUT', () => {
  const meal = (index: number, options = 1, items = 1): Doc => ({
    id: `m${index}`,
    name: `Refeição ${index}`,
    referenceOptionId: `m${index}o0`,
    options: Array.from({ length: options }, (_, optionIndex) => ({
      id: `m${index}o${optionIndex}`,
      label: DIET_OPTION_LABELS[optionIndex] ?? 'a',
      items: Array.from({ length: items }, (_, itemIndex) => totalItem(`m${index}o${optionIndex}i${itemIndex}`)),
    })),
  });
  const dayTypes = (count: number) => [
    { id: DIET_DEFAULT_DAY_TYPE_ID, name: 'Todos', weekdays: [] },
    ...Array.from({ length: count - 1 }, (_, index) => ({ id: `t${index}`, name: `Tipo ${index}`, weekdays: [WEEKDAYS[index]] })),
  ];

  it(`refeições: ${DIET_MEALS_MAX} passa, +1 → 400`, async () => {
    planOf(await put(planBody({ meals: Array.from({ length: DIET_MEALS_MAX }, (_, index) => meal(index)) })));
    assert.equal((await put(planBody({ meals: Array.from({ length: DIET_MEALS_MAX + 1 }, (_, index) => meal(index)) }))).status, 400);
  });

  it(`opções: ${DIET_OPTIONS_PER_MEAL_MAX} passa (B/C guardadas também no grátis), +1 → 400`, async () => {
    planOf(await put(planBody({ meals: [meal(0, DIET_OPTIONS_PER_MEAL_MAX)] })));
    const over = meal(0, DIET_OPTIONS_PER_MEAL_MAX);
    (over.options as Doc[]).push({ id: 'extra', label: 'a', items: [totalItem('x')] });
    assert.equal((await put(planBody({ meals: [over] }))).status, 400);
  });

  it(`itens: ${DIET_ITEMS_PER_OPTION_MAX} passa, +1 → 400`, async () => {
    planOf(await put(planBody({ meals: [meal(0, 1, DIET_ITEMS_PER_OPTION_MAX)] })));
    assert.equal((await put(planBody({ meals: [meal(0, 1, DIET_ITEMS_PER_OPTION_MAX + 1)] }))).status, 400);
  });

  it(`tipos de dia: ${DIET_DAY_TYPES_MAX} passa (todos os planos), +1 → 400; sem o padrão → 400`, async () => {
    const plan = planOf(await put(planBody({ dayTypes: dayTypes(DIET_DAY_TYPES_MAX) })));
    assert.equal(plan.dayTypes.length, DIET_DAY_TYPES_MAX);
    assert.equal(plan.dayTotals.length, DIET_DAY_TYPES_MAX);
    assert.equal((await put(planBody({ dayTypes: dayTypes(DIET_DAY_TYPES_MAX + 1) }))).status, 400);
    assert.equal((await put(planBody({ dayTypes: [{ id: 'x', name: 'X', weekdays: [1] }] }))).status, 400);
  });

  it('corpo inválido (author ausente, formato ignorado) → 400 validation/invalid-input', async () => {
    const result = await put({ ...planBody(), author: undefined });
    assert.equal(result.status, 400);
    assert.equal(result.body?.code, 'validation/invalid-input');
  });

  it('dieta MÁXIMA (buildLargestDietPlanInput) passa no limite de corpo da rota; acima dele → 413', async () => {
    const largest = JSON.stringify(buildLargestDietPlanInput());
    const size = Buffer.byteLength(largest);
    assert.ok(size > DEFAULT_BODY_LIMIT_BYTES, `${size}`);
    assert.ok(size <= DIET_PLAN_BODY_MAX_BYTES, `${size}`);
    const plan = planOf(await call('/diet-plan', { method: 'PUT', rawBody: largest }));
    assert.equal(plan.meals.length, DIET_MEALS_MAX);
    assert.equal(plan.format, 'mixed');

    const padding = 'x'.repeat(DIET_PLAN_BODY_MAX_BYTES - size + 1);
    const tooLarge = JSON.stringify({ ...buildLargestDietPlanInput(), padding });
    assert.ok(Buffer.byteLength(tooLarge) > DIET_PLAN_BODY_MAX_BYTES);
    const result = await call('/diet-plan', { method: 'PUT', rawBody: tooLarge });
    assert.equal(result.status, 413);
    assert.equal(result.body?.code, 'request/payload-too-large');
  });

  it('formato derivado: só metas → goals_only; só totais → meal_totals; só itens → foods', async () => {
    const goals = planOf(await put(planBody({ meals: [], declaredTargets: { calories: 2000, protein: 150, carbs: 200, fat: 60 } })));
    assert.equal(goals.format, 'goals_only');
    assert.equal(goals.dayTotals[0]?.source, 'declared_targets');
    const totals = planBody();
    ((totals.meals as Doc[])[0] as { options: Doc[] }).options = [{ id: 'opt_a', label: 'a', totals: { calories: 400, protein: 30, carbs: 40, fat: 10 } }];
    assert.equal(planOf(await put(totals)).format, 'meal_totals');
    const foods = planBody();
    ((foods.meals as Doc[])[0] as { options: Doc[] }).options = [{ id: 'opt_a', label: 'a', items: [totalItem('x')] }];
    assert.equal(planOf(await put(foods)).format, 'foods');
  });
});

describe('CP-N3.1 — dieta fora do log e do PostHog', () => {
  it('nome de refeição/alimento e metas não vão para log; PostHog só recebe format e source', async () => {
    planOf(await put(planBody({ declaredTargets: { calories: 1999, protein: 151, carbs: 201, fat: 61 } })));
    await put({ ...planBody(), author: 'x' });
    await call(`/diet-plan?date=${addDays(today(), FUTURE_DATE_SLACK_DAYS + 3)}`);
    await call('/diet-plan', { method: 'DELETE' });
    const text = logged.join('\n');
    for (const secret of [SECRET_MEAL, SECRET_FOOD, '1999']) assert.ok(!text.includes(secret), secret);
    for (const call of captureServerEventMock.mock.calls) {
      const properties = call.arguments[2] as Doc;
      assert.deepEqual(Object.keys(properties).sort(), ['format', 'source']);
    }
  });
});
