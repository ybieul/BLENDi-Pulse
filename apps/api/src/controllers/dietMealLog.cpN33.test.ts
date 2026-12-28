// CP-N3.3 — POST /diet-plan/meals/:mealId/log e GET /diet-plan/day (servidor
// Express real com o parser de corpo da rota e o errorHandler; FoodLog,
// DietPlan, UserFood, User, XP e streak em memória — dietMarkingTestFakes):
// comi / pulei / comi diferente, versão do DIA (não a de hoje), refeição e
// opção inexistentes 404, janela, sem dieta 404 (± data.revision), trocar a
// marcação (decisão 1) com e sem troca de status, idempotência (clientRequestId
// e markRequestIds), fila fora de ordem por clientMarkedAt (S2), 409 de id de
// outra refeição/origem, grátis × Pro (403 { feature }, G2, ex-Pro), opção do
// toque (última comida / referência), porções com soma dos itens = total e
// nenhuma quantidade 0 (S4), XP sem duplicar entre comi ↔ pulei (S8), corrida
// da 1ª marcação (S3), item sem conta 400 com reason e opção vazia (S13),
// dieta desativada no dia em que começou (S14), DELETE 204 e PATCH 409 da
// marcação; o dia da dieta (ordem, toque, cadeados, marcação, outro tipo de
// dia, unmatchedMarks, 404, data além da folga). Toda resposta conferida com
// os schemas do shared; nada da dieta no log.
// Rodar com: pnpm --filter @blendi/api test
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, describe, it, mock } from 'node:test';

import {
  DIET_DEFAULT_DAY_TYPE_ID,
  DIET_MARK_REQUEST_IDS_MAX,
  DIET_PLAN_ERROR_CODES,
  DIET_PRO_FEATURE_KEYS,
  FUTURE_DATE_SLACK_DAYS,
  PLAN_PRO_REQUIRED_CODE,
  addDays,
  dietDayResponseSchema,
  dietMealLogResponseSchema,
  localDateWeekday,
  localHour,
  mealSlotForLocalHour,
  readDietFieldIssues,
  readDietPlanNotFoundRevision,
  readDietProFeatureErrorData,
  sumNutrients,
  todayLocalDate,
  type LocalDate,
} from '@blendi/shared';
import express from 'express';
import mongoose from 'mongoose';

import { callApi, captureConsole, startTestServer, type ApiResult, type TestServer } from '../services/dietTestFakes';
import { installDietMarkingFakes, type DietMarkingFakeDb } from '../services/dietMarkingTestFakes';
import { FOOD_LOG_ERROR_CODES } from '../services/foodLog.service';

const captureServerEventMock = mock.fn();
mock.module('../services/analytics.service', {
  namedExports: { captureServerEvent: captureServerEventMock },
});

const SP = 'America/Sao_Paulo';
const SECRET_MEAL = 'Café-Secreto-CPN33';
const SECRET_FOOD = 'Aveia-Secreta-CPN33';

let db: DietMarkingFakeDb;
let server: TestServer;
let logged: string[];
let generateAccessToken: (userId: string, email: string) => string;

type Doc = Record<string, unknown>;
type User = Doc & { _id: mongoose.Types.ObjectId };
let me: { user: User; token: string };
let oats: Doc & { _id: mongoose.Types.ObjectId };

function addUser(overrides: Doc = {}): { user: User; token: string } {
  const user = {
    _id: new mongoose.Types.ObjectId(),
    timezone: SP,
    goal: 'Muscle',
    dailyCalorieTarget: 2000,
    dailyProteinTarget: 150,
    dailyHydrationTarget: 2500,
    blendCount: 0,
    currentStreak: 0,
    longestStreak: 0,
    totalXP: 0,
    isPro: false,
    ...overrides,
  };
  db.nutrition.users.push({ ...user });
  return { user, token: generateAccessToken(String(user._id), 'cpn33@test.blendi.local') };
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
    calories: 380,
    protein: 14,
    carbs: 60,
    fat: 7,
    servings: [],
    origin: 'manual',
    aiSuggested: false,
    normalizedName: 'aveia secreta cpn33',
    archivedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
  db.diet.userFoods.push(doc);
  return doc;
}

const totalItem = (id: string, overrides: Doc = {}) => ({ id, kind: 'total', name: 'Fruta', calories: 60, protein: 1, carbs: 15, fat: 0, ...overrides });

/** Café (07:30, A = aveia + fruta, B = só totais, referência A), almoço (12:00), lanche sem horário. */
function planBody(overrides: Doc = {}): Doc {
  return {
    author: 'nutritionist',
    source: 'manual',
    dayTypes: [{ id: DIET_DEFAULT_DAY_TYPE_ID, name: 'Todos os dias', weekdays: [] }],
    meals: [
      {
        id: 'lunch',
        name: 'Almoço',
        time: '12:00',
        mealSlot: 'lunch',
        referenceOptionId: 'opt_a',
        options: [{ id: 'opt_a', label: 'a', items: [totalItem('rice', { name: 'Arroz', calories: 300, protein: 20, carbs: 40, fat: 5 })] }],
      },
      {
        id: 'snack',
        name: 'Lanche',
        referenceOptionId: 'opt_a',
        options: [{ id: 'opt_a', label: 'a', totals: { calories: 150, protein: 10, carbs: 10, fat: 5 } }],
      },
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

async function putPlan(body: Doc = planBody(), token?: string): Promise<void> {
  const result = await call('/diet-plan', { method: 'PUT', body, token });
  assert.equal(result.status, 200, JSON.stringify(result.body).slice(0, 500));
}

const plansOf = (userId: mongoose.Types.ObjectId) =>
  db.diet.dietPlans.filter(doc => String(doc.userId) === String(userId)).sort((a, b) => Number(a.version) - Number(b.version));

/** "A versão começou N dias atrás": move o início (e o fim) da versão no banco. */
function shiftVersion(version: number, activeFrom: LocalDate, activeTo?: LocalDate | null, userId = me.user._id): void {
  const doc = plansOf(userId).find(item => item.version === version);
  assert.ok(doc);
  doc.activeFrom = activeFrom;
  if (activeTo !== undefined) doc.activeTo = activeTo;
}

function markBody(overrides: Doc = {}): Doc {
  return { localDate: today(), clientRequestId: randomUUID(), ...overrides };
}

const mark = (mealId: string, body: Doc = markBody(), token?: string) =>
  call(`/diet-plan/meals/${mealId}/log`, { method: 'POST', body, token });

function marked(result: ApiResult, status = 201) {
  assert.equal(result.status, status, JSON.stringify(result.body).slice(0, 600));
  const parsed = dietMealLogResponseSchema.safeParse(result.body?.data);
  assert.ok(parsed.success, JSON.stringify(parsed.success ? null : parsed.error.issues.slice(0, 5)));
  return parsed.data;
}

async function dayOf(path = '/diet-plan/day', token?: string) {
  const result = await call(path, { token });
  assert.equal(result.status, 200, JSON.stringify(result.body).slice(0, 600));
  const parsed = dietDayResponseSchema.safeParse(result.body?.data);
  assert.ok(parsed.success, JSON.stringify(parsed.success ? null : parsed.error.issues.slice(0, 5)));
  return parsed.data.day;
}

const marksOf = (userId = me.user._id) =>
  db.nutrition.foodLogs.filter(doc => String(doc.userId) === String(userId) && doc.source === 'diet_plan');
const storedUser = () => db.nutrition.users.find(doc => String(doc._id) === String(me.user._id)) as Doc;
const proteinXp = () => db.nutrition.xpLogs.filter(log => String(log.userId) === String(me.user._id) && log.xpType === 'proteinGoal');

/** Soma dos itens = total do registro (S4) e nenhuma quantidade 0. */
function assertConsistent(log: { items: Array<Doc>; totals: Doc }): void {
  const sum = sumNutrients(log.items as Array<{ calories: number; protein: number; carbs: number; fat: number }>);
  assert.deepEqual(
    { calories: log.totals.calories, protein: log.totals.protein, carbs: log.totals.carbs, fat: log.totals.fat },
    sum
  );
  for (const item of log.items) if (item.quantity !== undefined) assert.ok(Number(item.quantity) > 0);
}

before(async () => {
  db = installDietMarkingFakes();
  logged = captureConsole();
  ({ generateAccessToken } = await import('../services/auth.service.js'));
  const { dietPlanRouter } = await import('../routes/dietPlan.js');
  const { foodLogsRouter } = await import('../routes/foodLogs.js');
  const { dietPlanJsonParser } = await import('../middlewares/dietPlanBody.js');
  const { errorHandler } = await import('../middlewares/errorHandler.js');
  server = await startTestServer(app => {
    app.use('/diet-plan', dietPlanJsonParser, dietPlanRouter);
    app.use('/food-logs', express.json({ limit: '50kb' }), foodLogsRouter);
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

describe('CP-N3.3 — marcar: comi / pulei / comi diferente', () => {
  it('comi (sem optionId): opção de referência inteira; vínculo com a versão; 201 created; previous null', async () => {
    await putPlan();
    const data = marked(await mark('breakfast'));
    assert.equal(data.outcome, 'created');
    assert.equal(data.previous, null);
    const log = data.foodLog;
    assert.equal(log.source, 'diet_plan');
    assert.equal(log.status, 'eaten');
    assert.equal(log.mealSlot, 'breakfast');
    assert.equal(log.dietMealId, 'breakfast');
    assert.equal(log.dietOptionId, 'opt_a');
    assert.equal(log.portionFraction, 1);
    assert.equal(log.dietPlanVersion, 1);
    assert.equal(log.dietPlanRevision, 1);
    assert.equal(log.dietPlanId, String(plansOf(me.user._id)[0]?._id));
    assert.deepEqual(log.totals, { calories: 250, protein: 8, carbs: 45, fat: 3.5 });
    assert.equal(log.items.length, 2);
    assert.equal(log.items[0]?.quantity, 50);
    assert.equal(log.items[0]?.unit, 'g');
    assertConsistent(log);
    // Retrato: os campos da marcação gravados no registro.
    const [stored] = marksOf();
    assert.equal(stored?.clientRequestId, log.clientRequestId);
    assert.ok(stored?.clientMarkedAt instanceof Date);
  });

  it('opção só com totais (B, Pro): 1 item com o nome da refeição e os totais declarados', async () => {
    me = addUser({ isPro: true });
    oats = storedFood(me.user._id);
    await putPlan();
    const log = marked(await mark('breakfast', markBody({ optionId: 'opt_b' }))).foodLog;
    assert.equal(log.items.length, 1);
    assert.equal(log.items[0]?.name, SECRET_MEAL);
    assert.deepEqual(log.totals, { calories: 400, protein: 30, carbs: 40, fat: 10 });
    assert.equal(log.dietOptionId, 'opt_b');
  });

  it('pulei: 1 item zerado, sem opção nem porção, status skipped', async () => {
    await putPlan();
    const log = marked(await mark('breakfast', markBody({ status: 'skipped' }))).foodLog;
    assert.equal(log.status, 'skipped');
    assert.deepEqual(log.totals, { calories: 0, protein: 0, carbs: 0, fat: 0 });
    assert.equal(log.items.length, 1);
    assert.equal(log.dietOptionId ?? null, null);
    assert.equal(log.portionFraction ?? null, null);
  });

  it('comi diferente (G4): itens mistos (alimento da pessoa + total) calculados pelo servidor; opção base guardada', async () => {
    await putPlan();
    const log = marked(
      await mark(
        'breakfast',
        markBody({
          status: 'deviated',
          optionId: 'opt_a',
          items: [
            { kind: 'food', userFoodId: String(oats._id), quantity: 100, unit: 'g' },
            { kind: 'total', name: 'Pão', calories: 150, protein: 5, carbs: 28, fat: 2 },
          ],
        })
      )
    ).foodLog;
    assert.equal(log.status, 'deviated');
    assert.equal(log.dietOptionId, 'opt_a');
    assert.equal(log.portionFraction ?? null, null);
    assert.deepEqual(log.totals, { calories: 530, protein: 19, carbs: 88, fat: 9 });
    assertConsistent(log);
  });

  it('corpo inválido: deviated sem itens, itens fora de deviated, porção com pulei, opção com pulei, porção fora da lista → 400', async () => {
    await putPlan();
    for (const body of [
      markBody({ status: 'deviated' }),
      markBody({ items: [{ kind: 'total', name: 'X', calories: 1, protein: 0, carbs: 0, fat: 0 }] }),
      markBody({ status: 'skipped', portionFraction: 0.5 }),
      markBody({ status: 'skipped', optionId: 'opt_a' }),
      markBody({ portionFraction: 0.3 }),
      markBody({ portionFraction: 0 }),
      markBody({ clientMarkedAt: 'ontem' }),
      { localDate: today() },
    ]) {
      const result = await mark('breakfast', body);
      assert.equal(result.status, 400, JSON.stringify(body));
    }
    const invalidMeal = await mark('x'.repeat(200));
    assert.equal(invalidMeal.status, 400);
    assert.equal(marksOf().length, 0);
  });
});

describe('CP-N3.3 — marcar: versão do dia, 404, janela', () => {
  it('usa a versão do DIA marcado: ontem com a v1 (refeição que a v2 tirou), hoje com a v2', async () => {
    await putPlan();
    shiftVersion(1, addDays(today(), -10));
    const v2Meals = (planBody().meals as Doc[]).filter(meal => meal.id !== 'snack');
    await putPlan(planBody({ meals: v2Meals }));
    assert.equal(plansOf(me.user._id).length, 2);

    const yesterdayLog = marked(await mark('snack', markBody({ localDate: yesterday() }))).foodLog;
    assert.equal(yesterdayLog.dietPlanVersion, 1);
    const todayLog = marked(await mark('breakfast')).foodLog;
    assert.equal(todayLog.dietPlanVersion, 2);
    // A refeição que só existe na v1 não existe hoje.
    const gone = await mark('snack');
    assert.equal(gone.status, 404);
    assert.equal(gone.body?.code, DIET_PLAN_ERROR_CODES.mealNotFound);
  });

  it('refeição e opção inexistentes → 404 com o código próprio', async () => {
    await putPlan();
    const meal = await mark('dinner');
    assert.equal(meal.status, 404);
    assert.equal(meal.body?.code, DIET_PLAN_ERROR_CODES.mealNotFound);
    for (const status of ['eaten', 'deviated'] as const) {
      const body = markBody({
        status,
        optionId: 'opt_z',
        ...(status === 'deviated' && { items: [{ kind: 'total', name: 'X', calories: 1, protein: 0, carbs: 0, fat: 0 }] }),
      });
      const option = await mark('breakfast', body);
      assert.equal(option.status, 404, status);
      assert.equal(option.body?.code, DIET_PLAN_ERROR_CODES.optionNotFound);
    }
    assert.equal(marksOf().length, 0);
  });

  it('sem dieta: 404 sem data; depois de desativada, 404 com data.revision (o app sabe a revision)', async () => {
    const none = await mark('breakfast');
    assert.equal(none.status, 404);
    assert.equal(none.body?.code, DIET_PLAN_ERROR_CODES.notFound);
    assert.equal(readDietPlanNotFoundRevision(none.body?.data), null);

    await putPlan();
    shiftVersion(1, addDays(today(), -3));
    const deleted = await call('/diet-plan', { method: 'DELETE' });
    assert.equal(deleted.status, 204);
    // Desativada hoje: o dia de hoje já não tem dieta (activeTo = hoje).
    const after = await mark('breakfast');
    assert.equal(after.status, 404);
    assert.equal(readDietPlanNotFoundRevision(after.body?.data), 2);
    // Ontem ainda tem (histórico).
    marked(await mark('breakfast', markBody({ localDate: yesterday() })));
  });

  it('dia antes da primeira versão → 404; fora da janela de registro → 400 antes de olhar a dieta', async () => {
    await putPlan();
    const before = await mark('breakfast', markBody({ localDate: yesterday() }));
    assert.equal(before.status, 404);
    assert.equal(before.body?.code, DIET_PLAN_ERROR_CODES.notFound);
    const old = await mark('breakfast', markBody({ localDate: addDays(today(), -400) }));
    assert.equal(old.status, 400);
    assert.equal(old.body?.code, FOOD_LOG_ERROR_CODES.dateOutOfWindow);
    const future = await mark('breakfast', markBody({ localDate: addDays(today(), 5) }));
    assert.equal(future.status, 400);
    assert.equal(future.body?.code, FOOD_LOG_ERROR_CODES.dateOutOfWindow);
    assert.equal(marksOf().length, 0);
  });

  it('S14: dieta que começou hoje e foi desativada hoje → /day 404 e marcar 404, mas a marcação de hoje ainda apaga (204)', async () => {
    await putPlan();
    const log = marked(await mark('breakfast')).foodLog;
    const deleted = await call('/diet-plan', { method: 'DELETE' });
    assert.equal(deleted.status, 204);
    const day = await call('/diet-plan/day');
    assert.equal(day.status, 404);
    assert.equal(day.body?.code, DIET_PLAN_ERROR_CODES.notFound);
    assert.equal(readDietPlanNotFoundRevision(day.body?.data), 2);
    assert.equal((await mark('breakfast')).status, 404);
    const removed = await call(`/food-logs/${log.id}`, { method: 'DELETE' });
    assert.equal(removed.status, 204);
    assert.equal(marksOf().length, 0);
  });
});

describe('CP-N3.3 — marcar de novo (decisão 1) e idempotência (S2)', () => {
  it('trocar a opção/porção e o status atualiza o MESMO registro; previous = estado anterior; clientRequestId do 1º fica', async () => {
    me = addUser({ isPro: true });
    oats = storedFood(me.user._id);
    await putPlan();
    const first = marked(await mark('breakfast')).foodLog;
    const second = marked(await mark('breakfast', markBody({ optionId: 'opt_b' })), 200);
    assert.equal(second.outcome, 'replaced');
    assert.equal(second.foodLog.id, first.id);
    assert.equal(second.foodLog.clientRequestId, first.clientRequestId);
    assert.equal(second.foodLog.dietOptionId, 'opt_b');
    assert.equal(second.previous?.dietOptionId, 'opt_a');
    assert.deepEqual(second.previous?.totals, first.totals);

    const third = marked(await mark('breakfast', markBody({ status: 'skipped' })), 200);
    assert.equal(third.foodLog.status, 'skipped');
    assert.equal(third.foodLog.dietOptionId ?? null, null);
    assert.equal(third.foodLog.portionFraction ?? null, null);
    assert.equal(third.previous?.status, 'eaten');

    const fourth = marked(await mark('breakfast', markBody({ portionFraction: 0.5 })), 200);
    assert.equal(fourth.foodLog.status, 'eaten');
    assert.equal(fourth.foodLog.portionFraction, 0.5);
    assert.equal(marksOf().length, 1);
    assert.equal((marksOf()[0]?.markRequestIds as string[]).length, 3);
  });

  it('reenvio do mesmo id (1ª marcação ou substituição) → 200 unchanged com o estado ATUAL, nada aplicado', async () => {
    await putPlan();
    const firstBody = markBody();
    marked(await mark('breakfast', firstBody));
    const skipBody = markBody({ status: 'skipped' });
    marked(await mark('breakfast', skipBody), 200);

    const replayFirst = marked(await mark('breakfast', firstBody), 200);
    assert.equal(replayFirst.outcome, 'unchanged');
    assert.equal(replayFirst.foodLog.status, 'skipped');
    assert.equal(replayFirst.previous, null);
    const replaySkip = marked(await mark('breakfast', { ...skipBody }), 200);
    assert.equal(replaySkip.outcome, 'unchanged');
    assert.equal(marksOf().length, 1);
    assert.equal((marksOf()[0]?.markRequestIds as string[]).length, 1);
  });

  it(`markRequestIds guarda só os últimos ${DIET_MARK_REQUEST_IDS_MAX}`, async () => {
    await putPlan();
    marked(await mark('breakfast'));
    const ids: string[] = [];
    for (let index = 0; index < DIET_MARK_REQUEST_IDS_MAX + 2; index += 1) {
      const body = markBody({ status: index % 2 === 0 ? 'skipped' : 'eaten' });
      ids.push(String(body.clientRequestId));
      marked(await mark('breakfast', body), 200);
    }
    assert.deepEqual(marksOf()[0]?.markRequestIds, ids.slice(-DIET_MARK_REQUEST_IDS_MAX));
  });

  it('S2: a fila manda fora de ordem — o toque mais antigo (clientMarkedAt) não sobrescreve o mais novo', async () => {
    await putPlan();
    const now = Date.now();
    const older = markBody({ status: 'skipped', clientMarkedAt: new Date(now - 60_000).toISOString() });
    const newer = markBody({ clientMarkedAt: new Date(now - 30_000).toISOString() });
    marked(await mark('breakfast', newer));
    const late = marked(await mark('breakfast', older), 200);
    assert.equal(late.outcome, 'unchanged');
    assert.equal(late.foodLog.status, 'eaten');
    // O id do envio atrasado não entrou (nada aplicado), mas um envio novo aplica.
    assert.equal(marksOf()[0]?.markRequestIds, undefined);
    const latest = marked(await mark('breakfast', markBody({ status: 'skipped' })), 200);
    assert.equal(latest.outcome, 'replaced');
    assert.equal(latest.foodLog.status, 'skipped');
  });

  it('clientMarkedAt no futuro (relógio do aparelho adiantado) vale como agora: não trava as próximas marcações', async () => {
    await putPlan();
    marked(await mark('breakfast', markBody({ clientMarkedAt: new Date(Date.now() + 86_400_000).toISOString() })));
    const stored = marksOf()[0]?.clientMarkedAt as Date;
    assert.ok(stored.getTime() <= Date.now());
    const next = marked(await mark('breakfast', markBody({ status: 'skipped' })), 200);
    assert.equal(next.outcome, 'replaced');
  });

  it('409: id de OUTRA refeição ou de outro tipo de registro', async () => {
    await putPlan();
    const body = markBody();
    marked(await mark('breakfast', body));
    const other = await mark('lunch', body);
    assert.equal(other.status, 409);
    assert.equal(other.body?.code, FOOD_LOG_ERROR_CODES.clientRequestIdConflict);

    const manualId = randomUUID();
    const manual = await call('/food-logs', {
      method: 'POST',
      body: {
        localDate: today(),
        mealSlot: 'lunch',
        clientRequestId: manualId,
        items: [{ name: 'X', calories: 10, protein: 1, carbs: 1, fat: 0 }],
      },
    });
    assert.equal(manual.status, 201, JSON.stringify(manual.body));
    const conflict = await mark('lunch', markBody({ clientRequestId: manualId }));
    assert.equal(conflict.status, 409);
    assert.equal(conflict.body?.code, FOOD_LOG_ERROR_CODES.clientRequestIdConflict);
    assert.equal(marksOf().length, 1);
  });

  it('S3: outra marcação da mesma refeição/dia grava no meio → vira substituição (200), sem duplicar', async () => {
    await putPlan();
    const plan = plansOf(me.user._id)[0] as Doc;
    db.nutrition.raceOnNextCreate = {
      userId: me.user._id,
      localDate: today(),
      mealSlot: 'breakfast',
      source: 'diet_plan',
      status: 'skipped',
      items: [{ name: SECRET_MEAL, calories: 0, protein: 0, carbs: 0, fat: 0 }],
      totals: { calories: 0, protein: 0, carbs: 0, fat: 0 },
      clientRequestId: randomUUID(),
      streakEligible: true,
      dietPlanId: plan._id,
      dietPlanVersion: 1,
      dietPlanRevision: 1,
      dietMealId: 'breakfast',
      clientMarkedAt: new Date(Date.now() - 60_000),
    };
    const result = marked(await mark('breakfast'), 200);
    assert.equal(result.outcome, 'replaced');
    assert.equal(result.foodLog.status, 'eaten');
    assert.equal(result.previous?.status, 'skipped');
    assert.equal(marksOf().length, 1);
  });

  it('DELETE da marcação → 204 (desmarcar); PATCH → 409 not-editable', async () => {
    await putPlan();
    const log = marked(await mark('breakfast')).foodLog;
    const patch = await call(`/food-logs/${log.id}`, { method: 'PATCH', body: { mealSlot: 'lunch' } });
    assert.equal(patch.status, 409);
    assert.equal(patch.body?.code, FOOD_LOG_ERROR_CODES.notEditable);
    const removed = await call(`/food-logs/${log.id}`, { method: 'DELETE' });
    assert.equal(removed.status, 204);
    assert.equal(marksOf().length, 0);
    // Marcar de novo depois de desmarcar cria outra vez.
    marked(await mark('breakfast'));
  });
});

describe('CP-N3.3 — grátis × Pro (decisão 2, G2, S10)', () => {
  it('grátis: B → 403 plan/pro-required { feature: diet_option }; A ok', async () => {
    await putPlan();
    const denied = await mark('breakfast', markBody({ optionId: 'opt_b' }));
    assert.equal(denied.status, 403);
    assert.equal(denied.body?.code, PLAN_PRO_REQUIRED_CODE);
    assert.deepEqual(readDietProFeatureErrorData(denied.body?.data), { feature: DIET_PRO_FEATURE_KEYS.dietOption });
    marked(await mark('breakfast', markBody({ optionId: 'opt_a' })));
  });

  it('grátis pode pular e comer diferente sobre qualquer opção (só "comi" a opção é Pro)', async () => {
    await putPlan();
    marked(await mark('breakfast', markBody({ status: 'skipped' })));
    const deviated = marked(
      await mark(
        'breakfast',
        markBody({ status: 'deviated', optionId: 'opt_b', items: [{ kind: 'total', name: 'X', calories: 10, protein: 1, carbs: 1, fat: 0 }] })
      ),
      200
    );
    assert.equal(deviated.foodLog.dietOptionId, 'opt_b');
  });

  it('G2: refeição só com B e C → o grátis marca a de menor rótulo (B); C → 403', async () => {
    const body = planBody({
      meals: [
        {
          id: 'dinner',
          name: 'Jantar',
          time: '19:00',
          referenceOptionId: 'opt_c',
          options: [
            { id: 'opt_c', label: 'c', totals: { calories: 500, protein: 40, carbs: 50, fat: 10 } },
            { id: 'opt_b', label: 'b', totals: { calories: 450, protein: 35, carbs: 45, fat: 9 } },
          ],
        },
      ],
    });
    await putPlan(body);
    const tap = marked(await mark('dinner')).foodLog;
    assert.equal(tap.dietOptionId, 'opt_b');
    const denied = await mark('dinner', markBody({ optionId: 'opt_c' }));
    assert.equal(denied.status, 403);
    const day = await dayOf();
    const dinner = day.meals.find(meal => meal.id === 'dinner');
    assert.equal(dinner?.tapOptionId, 'opt_b');
    assert.deepEqual(dinner?.options.map(option => [option.id, option.markable]), [['opt_c', false], ['opt_b', true]]);
  });

  it('Pro: B ok; o toque marca a ÚLTIMA opção comida (até o dia), senão a de referência', async () => {
    me = addUser({ isPro: true });
    oats = storedFood(me.user._id);
    await putPlan();
    shiftVersion(1, addDays(today(), -10));
    // Sem histórico: referência.
    const fresh = marked(await mark('breakfast', markBody({ localDate: addDays(today(), -3) }))).foodLog;
    assert.equal(fresh.dietOptionId, 'opt_a');
    marked(await mark('breakfast', markBody({ localDate: yesterday(), optionId: 'opt_b' })));
    // Pulei depois não conta como "comida".
    marked(await mark('breakfast', markBody({ localDate: addDays(today(), -2), status: 'skipped' })));
    const tap = marked(await mark('breakfast')).foodLog;
    assert.equal(tap.dietOptionId, 'opt_b');
    // Um dia ANTES do B: a última comida até aquele dia é a A.
    const earlier = marked(await mark('breakfast', markBody({ localDate: addDays(today(), -4) }))).foodLog;
    assert.equal(earlier.dietOptionId, 'opt_a');
  });

  it('ex-Pro com referência B e última comida B: o toque marca A (a do grátis); /day mostra o cadeado', async () => {
    me = addUser({ isPro: true });
    oats = storedFood(me.user._id);
    const meals = (planBody().meals as Doc[]).map(meal => (meal.id === 'breakfast' ? { ...meal, referenceOptionId: 'opt_b' } : meal));
    await putPlan(planBody({ meals }));
    shiftVersion(1, addDays(today(), -10));
    marked(await mark('breakfast', markBody({ localDate: yesterday() })));
    assert.equal(marksOf()[0]?.dietOptionId, 'opt_b');
    storedUser().isPro = false;

    const tap = marked(await mark('breakfast')).foodLog;
    assert.equal(tap.dietOptionId, 'opt_a');
    const breakfast = (await dayOf(`/diet-plan/day?date=${yesterday()}`)).meals.find(meal => meal.id === 'breakfast');
    assert.equal(breakfast?.tapOptionId, 'opt_a');
    assert.equal(breakfast?.options.find(option => option.id === 'opt_b')?.markable, false);
    assert.equal(breakfast?.mark?.optionId, 'opt_b');
  });
});

describe('CP-N3.3 — porções (S4) e item sem conta (S13)', () => {
  it('meia porção: valores × 0,5, quantidade × 0,5, soma dos itens = total', async () => {
    await putPlan();
    const log = marked(await mark('breakfast', markBody({ portionFraction: 0.5 }))).foodLog;
    assert.equal(log.portionFraction, 0.5);
    assert.equal(log.items[0]?.quantity, 25);
    assert.equal(log.items[0]?.calories, 95);
    assertConsistent(log);
  });

  it('todas as porções: nenhuma quantidade 0 (quantidade mínima volta à do plano) e soma = total', async () => {
    const scoop = storedFood(me.user._id, { servings: [{ id: 'scoop', label: 'Scoop', grams: 100 }] });
    const meals = [
      {
        id: 'breakfast',
        name: SECRET_MEAL,
        time: '07:30',
        referenceOptionId: 'opt_a',
        options: [
          {
            id: 'opt_a',
            label: 'a',
            items: [
              { id: 'tiny', kind: 'food', userFoodId: String(scoop._id), quantity: 0.01, unit: 'serving', servingId: 'scoop' },
              { id: 'oats', kind: 'food', userFoodId: String(oats._id), quantity: 33, unit: 'g' },
              totalItem('fruit', { calories: 33, protein: 0.3, carbs: 7.7, fat: 0.1 }),
            ],
          },
        ],
      },
    ];
    await putPlan(planBody({ meals }));
    for (const portionFraction of [0.25, 0.5, 0.75, 1]) {
      const result = await mark('breakfast', markBody({ portionFraction }));
      const log = marked(result, portionFraction === 0.25 ? 201 : 200).foodLog;
      assert.equal(log.portionFraction, portionFraction);
      // 0,01 × 0,25 arredonda a 0 nas casas da quantidade: fica a do plano.
      if (portionFraction === 0.25 || portionFraction === 1) assert.equal(log.items[0]?.quantity, 0.01);
      assert.equal(log.items[0]?.servingId, 'scoop');
      assertConsistent(log);
    }
  });

  it('S13: alimento apagado/sem conta → 400 com o item e o motivo; opção vazia → 400 option-empty', async () => {
    await putPlan();
    db.diet.userFoods.splice(0, db.diet.userFoods.length);
    const unresolved = await mark('breakfast');
    assert.equal(unresolved.status, 400);
    const issues = readDietFieldIssues(unresolved.body?.errors);
    assert.deepEqual(issues.map(issue => [issue.field, issue.reason]), [['items.0', 'food_missing']]);

    // Opção vazia (gravada antes de alguma regra): sem itens e sem totais.
    const plan = plansOf(me.user._id)[0] as { meals: Array<{ id: string; options: Array<Doc> }> };
    const breakfast = plan.meals.find(meal => meal.id === 'breakfast');
    assert.ok(breakfast);
    breakfast.options[0] = { id: 'opt_a', label: 'a', items: [] };
    const empty = await mark('breakfast');
    assert.equal(empty.status, 400);
    assert.equal(empty.body?.code, DIET_PLAN_ERROR_CODES.optionEmpty);
    assert.equal(marksOf().length, 0);
  });
});

describe('CP-N3.3 — toque velho da fila antes de opção/Pro (revisão)', () => {
  it('ex-Pro: o toque ANTIGO em B (mais velho que a marcação gravada) → 200 unchanged, não 403; um toque novo em B → 403', async () => {
    me = addUser({ isPro: true });
    oats = storedFood(me.user._id);
    await putPlan();
    const now = Date.now();
    marked(await mark('breakfast', markBody({ optionId: 'opt_b', clientMarkedAt: new Date(now - 30_000).toISOString() })));
    storedUser().isPro = false;
    const stale = marked(await mark('breakfast', markBody({ optionId: 'opt_b', status: 'eaten', clientMarkedAt: new Date(now - 60_000).toISOString() })), 200);
    assert.equal(stale.outcome, 'unchanged');
    assert.equal(stale.foodLog.dietOptionId, 'opt_b');
    const fresh = await mark('breakfast', markBody({ optionId: 'opt_b' }));
    assert.equal(fresh.status, 403);
  });

  it('opção apagada depois: o toque antigo nela → 200 unchanged, não 404', async () => {
    me = addUser({ isPro: true });
    oats = storedFood(me.user._id);
    await putPlan();
    const now = Date.now();
    marked(await mark('breakfast', markBody({ clientMarkedAt: new Date(now - 30_000).toISOString() })));
    const meals = (planBody().meals as Array<Doc & { options: Doc[] }>).map(meal => ({
      ...meal,
      options: meal.options.filter(option => option.id !== 'opt_b'),
    }));
    await putPlan(planBody({ meals }));
    const stale = marked(await mark('breakfast', markBody({ optionId: 'opt_b', clientMarkedAt: new Date(now - 60_000).toISOString() })), 200);
    assert.equal(stale.outcome, 'unchanged');
    const fresh = await mark('breakfast', markBody({ optionId: 'opt_b' }));
    assert.equal(fresh.status, 404);
    assert.equal(fresh.body?.code, DIET_PLAN_ERROR_CODES.optionNotFound);
  });
});

describe('CP-N3.3 — refeição sem horário e sem mealSlot (revisão)', () => {
  it('marcação: hora local do toque no fuso da conta; a substituição mantém o slot; /day de outro dia sem marcação → other', async () => {
    await putPlan();
    shiftVersion(1, addDays(today(), -10));
    const day = addDays(today(), -2);
    const first = marked(await mark('snack', markBody({ localDate: day, clientMarkedAt: `${day}T08:00:00-03:00` }))).foodLog;
    assert.equal(first.mealSlot, 'breakfast');
    const replaced = marked(await mark('snack', markBody({ localDate: day, status: 'skipped', clientMarkedAt: `${day}T13:00:00-03:00` })), 200);
    assert.equal(replaced.outcome, 'replaced');
    assert.equal(replaced.foodLog.mealSlot, 'breakfast');
    // Refeição com horário não usa a hora do toque.
    const lunch = marked(await mark('lunch', markBody({ localDate: day, clientMarkedAt: `${day}T20:00:00-03:00` }))).foodLog;
    assert.equal(lunch.mealSlot, 'lunch');

    const past = await dayOf(`/diet-plan/day?date=${addDays(today(), -3)}`);
    assert.equal(past.meals.find(meal => meal.id === 'snack')?.mealSlot, 'other');
    const marked2 = await dayOf(`/diet-plan/day?date=${day}`);
    assert.equal(marked2.meals.find(meal => meal.id === 'snack')?.mealSlot, 'breakfast');
  });

  it('sem clientMarkedAt: a hora do servidor (agora) no fuso da conta', async () => {
    await putPlan();
    const log = marked(await mark('snack')).foodLog;
    assert.equal(log.mealSlot, mealSlotForLocalHour(localHour(new Date(), SP)));
  });
});

describe('CP-N3.3 — XP e streak (S8)', () => {
  it('comi ↔ pulei ↔ comi no mesmo dia: XP da meta de proteína nunca em dobro; reenvio não dá XP de novo', async () => {
    me = addUser({ dailyProteinTarget: 5 });
    oats = storedFood(me.user._id);
    await putPlan();
    const eatenBody = markBody();
    marked(await mark('breakfast', eatenBody));
    assert.equal(proteinXp().length, 1);
    const xpAfterFirst = Number(storedUser().totalXP);
    assert.ok(xpAfterFirst > 0);
    assert.ok(db.nutrition.activityDays.some(day => day.localDate === today()));

    // Trocar porção (continua batendo a meta): nada novo.
    marked(await mark('breakfast', markBody({ portionFraction: 0.75 })), 200);
    assert.equal(proteinXp().length, 1);
    assert.equal(Number(storedUser().totalXP), xpAfterFirst);

    // Pulei: a meta deixa de bater → o XP sai.
    marked(await mark('breakfast', markBody({ status: 'skipped' })), 200);
    assert.equal(proteinXp().length, 0);
    assert.equal(Number(storedUser().totalXP), 0);

    // Comi de novo: volta UMA vez.
    marked(await mark('breakfast', markBody()), 200);
    assert.equal(proteinXp().length, 1);
    assert.equal(Number(storedUser().totalXP), xpAfterFirst);

    // Reenvio do primeiro: nada.
    const replay = marked(await mark('breakfast', eatenBody), 200);
    assert.equal(replay.outcome, 'unchanged');
    assert.equal(proteinXp().length, 1);
    assert.equal(Number(storedUser().totalXP), xpAfterFirst);
  });
});

describe('CP-N3.3 — GET /diet-plan/day', () => {
  it('refeições por horário (sem horário no fim), opção do toque, cadeados, marcação e versão', async () => {
    await putPlan();
    const log = marked(await mark('lunch', markBody({ status: 'skipped' }))).foodLog;
    const day = await dayOf();
    assert.equal(day.localDate, today());
    assert.equal(day.dietPlan.version, 1);
    assert.equal(day.dayTypeId, DIET_DEFAULT_DAY_TYPE_ID);
    assert.equal(day.isPro, false);
    assert.deepEqual(day.meals.map(meal => meal.id), ['breakfast', 'lunch', 'snack']);
    const [breakfast, lunch, snack] = day.meals;
    assert.equal(breakfast?.tapOptionId, 'opt_a');
    assert.equal(breakfast?.mealSlot, 'breakfast');
    assert.deepEqual(breakfast?.options.map(option => option.markable), [true, false]);
    assert.equal(breakfast?.mark, null);
    assert.equal(lunch?.mark?.status, 'skipped');
    assert.equal(lunch?.mark?.foodLogId, log.id);
    assert.equal(lunch?.mark?.clientRequestId, log.clientRequestId);
    assert.equal(snack?.time, null);
    // Sem horário e sem mealSlot, não marcada, HOJE: a hora local de agora.
    assert.equal(snack?.mealSlot, mealSlotForLocalHour(localHour(new Date(), SP)));
    assert.deepEqual(day.unmatchedMarks, []);
    // Não grava nada.
    assert.equal(marksOf().length, 1);
  });

  it('Pro: tudo marcável; tap = última comida; data de ontem lê a versão de ontem', async () => {
    me = addUser({ isPro: true });
    oats = storedFood(me.user._id);
    await putPlan();
    shiftVersion(1, addDays(today(), -10));
    marked(await mark('breakfast', markBody({ localDate: yesterday(), optionId: 'opt_b' })));
    const day = await dayOf();
    assert.equal(day.isPro, true);
    const breakfast = day.meals.find(meal => meal.id === 'breakfast');
    assert.equal(breakfast?.lastEatenOptionId, 'opt_b');
    assert.equal(breakfast?.tapOptionId, 'opt_b');
    assert.deepEqual(breakfast?.options.map(option => option.markable), [true, true]);
    const past = await dayOf(`/diet-plan/day?date=${yesterday()}`);
    assert.equal(past.localDate, yesterday());
    assert.equal(past.meals.find(meal => meal.id === 'breakfast')?.mark?.optionId, 'opt_b');
  });

  it('refeição de OUTRO tipo de dia aparece só se marcada (inDayType false); marcação de refeição removida vai em unmatchedMarks', async () => {
    me = addUser({ isPro: true });
    oats = storedFood(me.user._id);
    const weekday = localDateWeekday(today());
    const dayTypes = [
      { id: DIET_DEFAULT_DAY_TYPE_ID, name: 'Descanso', weekdays: [] },
      { id: 'training', name: 'Treino', weekdays: [weekday] },
    ];
    const meals = [
      ...(planBody().meals as Doc[]),
      { id: 'rest_meal', name: 'Descanso', time: '15:00', dayTypeIds: [DIET_DEFAULT_DAY_TYPE_ID], referenceOptionId: 'opt_a', options: [{ id: 'opt_a', label: 'a', totals: { calories: 100, protein: 5, carbs: 10, fat: 2 } }] },
      { id: 'pre_workout', name: 'Pré-treino', time: '17:00', dayTypeIds: ['training'], referenceOptionId: 'opt_a', options: [{ id: 'opt_a', label: 'a', totals: { calories: 200, protein: 10, carbs: 30, fat: 2 } }] },
    ];
    await putPlan(planBody({ dayTypes, meals }));
    let day = await dayOf();
    assert.equal(day.dayTypeId, 'training');
    assert.ok(!day.meals.some(meal => meal.id === 'rest_meal'));
    assert.equal(day.meals.find(meal => meal.id === 'pre_workout')?.inDayType, true);

    // Tipo de dia nunca bloqueia a marcação.
    marked(await mark('rest_meal'));
    day = await dayOf();
    const rest = day.meals.find(meal => meal.id === 'rest_meal');
    assert.equal(rest?.inDayType, false);
    assert.equal(rest?.mark?.status, 'eaten');
    assert.deepEqual(day.meals.map(meal => meal.id), ['breakfast', 'lunch', 'rest_meal', 'pre_workout', 'snack']);

    // A refeição sai da dieta no mesmo dia: a marcação vai para unmatchedMarks.
    await putPlan(planBody({ dayTypes, meals: meals.filter(meal => meal.id !== 'rest_meal') }));
    day = await dayOf();
    assert.ok(!day.meals.some(meal => meal.id === 'rest_meal'));
    assert.deepEqual(day.unmatchedMarks.map(item => [item.mealId, item.status]), [['rest_meal', 'eaten']]);
  });

  it('CP-N4.2 — grátis: o card usa o tipo de dia das metas (all_days), não o do calendário; voltar ao Pro volta ao calendário', async () => {
    me = addUser({ isPro: true });
    oats = storedFood(me.user._id);
    const weekday = localDateWeekday(today());
    const dayTypes = [
      { id: DIET_DEFAULT_DAY_TYPE_ID, name: 'Descanso', weekdays: [] },
      { id: 'training', name: 'Treino', weekdays: [weekday] },
    ];
    const meals = [
      ...(planBody().meals as Doc[]),
      { id: 'rest_meal', name: 'Descanso', time: '15:00', dayTypeIds: [DIET_DEFAULT_DAY_TYPE_ID], referenceOptionId: 'opt_a', options: [{ id: 'opt_a', label: 'a', totals: { calories: 100, protein: 5, carbs: 10, fat: 2 } }] },
      { id: 'pre_workout', name: 'Pré-treino', time: '17:00', dayTypeIds: ['training'], referenceOptionId: 'opt_a', options: [{ id: 'opt_a', label: 'a', totals: { calories: 200, protein: 10, carbs: 30, fat: 2 } }] },
    ];
    await putPlan(planBody({ dayTypes, meals }));
    assert.equal((await dayOf()).dayTypeId, 'training');

    storedUser().isPro = false;
    const free = await dayOf();
    assert.equal(free.dayTypeId, DIET_DEFAULT_DAY_TYPE_ID);
    assert.equal(free.meals.find(meal => meal.id === 'rest_meal')?.inDayType, true);
    assert.ok(!free.meals.some(meal => meal.id === 'pre_workout'));

    storedUser().isPro = true;
    assert.equal((await dayOf()).dayTypeId, 'training');
  });

  it('404 sem dieta no dia (antes da 1ª versão); data além da folga → 400; data inválida → 400', async () => {
    const none = await call('/diet-plan/day');
    assert.equal(none.status, 404);
    await putPlan();
    const before = await call(`/diet-plan/day?date=${yesterday()}`);
    assert.equal(before.status, 404);
    assert.equal(before.body?.code, DIET_PLAN_ERROR_CODES.notFound);
    assert.equal(readDietPlanNotFoundRevision(before.body?.data), 1);
    const far = await call(`/diet-plan/day?date=${addDays(today(), FUTURE_DATE_SLACK_DAYS + 1)}`);
    assert.equal(far.status, 400);
    assert.equal(far.body?.code, DIET_PLAN_ERROR_CODES.dateOutOfWindow);
    const invalid = await call('/diet-plan/day?date=amanha');
    assert.equal(invalid.status, 400);
    marked(await mark('breakfast'));
    // Dentro da folga: a versão ativa vale no futuro próximo.
    const tomorrow = await dayOf(`/diet-plan/day?date=${addDays(today(), 1)}`);
    assert.equal(tomorrow.meals.find(meal => meal.id === 'breakfast')?.mark, null);
  });

  it('outra conta não vê nem marca a dieta de ninguém', async () => {
    await putPlan();
    marked(await mark('breakfast'));
    const other = addUser();
    assert.equal((await call('/diet-plan/day', { token: other.token })).status, 404);
    assert.equal((await mark('breakfast', markBody(), other.token)).status, 404);
    assert.equal(marksOf(other.user._id).length, 0);
  });
});

describe('CP-N3.3 — nada da dieta no log', () => {
  it('marcar, erros e o dia não escrevem nome, valor nem id no log', async () => {
    await putPlan();
    const log = marked(await mark('breakfast')).foodLog;
    await mark('breakfast', markBody({ optionId: 'opt_b' }));
    await mark('dinner');
    db.diet.userFoods.splice(0, db.diet.userFoods.length);
    await mark('breakfast', markBody({ status: 'skipped' }));
    await dayOf();
    const text = logged.join('\n');
    for (const secret of [SECRET_MEAL, SECRET_FOOD, log.id, log.clientRequestId, String(me.user._id), 'opt_b']) {
      assert.ok(!text.includes(secret), `vazou: ${secret}`);
    }
  });
});
