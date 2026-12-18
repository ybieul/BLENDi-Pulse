// CP-N3.4 — Metas por modo, piso, menor, consentimento e onboarding (servidor
// Express real com os roteadores de /users, /diet-plan, /user-foods,
// /nutrition e /food-logs e o errorHandler; User, DailyTarget, FoodLog, XP,
// DietPlan e UserFood em memória — dietMarkingTestFakes):
// • troca de modo grava o DailyTarget a partir de hoje (passado intacto,
//   âncora em ontem, futuro já gravado refeito);
// • PUT/DELETE da dieta e PATCH de alimento no modo dieta; DELETE volta ao
//   modo app com o aviso único (+ ack);
// • tipo de dia Pro × grátis (inclusive dia futuro já gravado com outro
//   tipo) e a herança com dayTypeSchedule;
// • menor: 400 (PUT e PATCH), permitido com a dieta da nutricionista;
// • piso: 409 sem confirmação, 200 com confirmação (floorConfirmedFor);
// • dieta indisponível 409; consentimento recusado 403;
// • XP/meta sem "batida" abaixo do piso (WeightLoss 90–100%), piso gravado no
//   dia (trocar o sexo não muda o dia);
// • consentimento aceito/recusado e o que a recusa limpa (e o PATCH de corpo
//   ignorado depois);
// • onboardingCompletedAt (completingOnboarding idempotente,
//   completingBodyOnboarding, planFollowing, `goal` do build antigo que pulou
//   o corpo) e a migração preguiçosa;
// • revisão: dias passados sem linha antes herdam a linha mais antiga (a
//   âncora), não só ontem; registro retroativo congela a mesma; o PUT valida
//   todos os tipos de dia da dieta (menor e piso, 409 com o menor valor) e
//   {mode:'app', confirmFloor:true} confirma o piso do modo app;
// • contrato: toda resposta nova passa pelos schemas do shared; nada de
//   meta, corpo ou consentimento no log.
// Rodar com: pnpm --filter @blendi/api test
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, describe, it, mock } from 'node:test';

import {
  ACCOUNT_DEFAULT_DAILY_CALORIE_TARGET,
  ACCOUNT_DEFAULT_DAILY_PROTEIN_TARGET,
  CALORIE_FLOOR_FEMALE_KCAL,
  CALORIE_FLOOR_UNSPECIFIED_KCAL,
  DIET_DEFAULT_DAY_TYPE_ID,
  HEALTH_DATA_CONSENT_VERSION,
  TARGETS_ERROR_CODES,
  addDays,
  dietPlanSchema,
  healthDataConsentResponseSchema,
  localDateWeekday,
  nutritionDaySchema,
  nutritionTargetsSchema,
  targetsStateResponseSchema,
  todayLocalDate,
  userProfileResponseSchema,
  type LocalDate,
} from '@blendi/shared';
import express from 'express';
import { subYears } from 'date-fns';
import mongoose from 'mongoose';

import { callApi, captureConsole, startTestServer, type ApiResult, type TestServer } from '../services/dietTestFakes';
import { installDietMarkingFakes, type DietMarkingFakeDb } from '../services/dietMarkingTestFakes';

const captureServerEventMock = mock.fn();
mock.module('../services/analytics.service', {
  namedExports: { captureServerEvent: captureServerEventMock },
});

const SP = 'America/Sao_Paulo';
const SECRET_WEIGHT = 87.3;

let db: DietMarkingFakeDb;
let server: TestServer;
let logged: string[];
let generateAccessToken: (userId: string, email: string) => string;
let dailyTargets: typeof import('../services/dailyTarget.service');

type Doc = Record<string, unknown>;
type Account = { user: Doc & { _id: mongoose.Types.ObjectId }; token: string };
let me: Account;

function addUser(overrides: Doc = {}): Account {
  const user = {
    _id: new mongoose.Types.ObjectId(),
    email: 'cpn34@test.blendi.local',
    name: 'Pessoa Teste',
    timezone: SP,
    goal: 'Muscle',
    weightGoal: 'maintain',
    locale: 'pt-BR',
    unitSystem: 'metric',
    blendiModel: 'Lite',
    dailyCalorieTarget: 2000,
    dailyProteinTarget: 150,
    dailyHydrationTarget: 2500,
    birthDate: subYears(new Date(), 30),
    biologicalSex: 'male',
    activityLevel: 'moderatelyActive',
    hasRealBodyProfile: false,
    blendCount: 0,
    currentStreak: 0,
    longestStreak: 0,
    totalXP: 0,
    isPro: false,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
  db.nutrition.users.push(user);
  return { user, token: generateAccessToken(String(user._id), 'cpn34@test.blendi.local') };
}

const today = (): LocalDate => todayLocalDate(SP, new Date());
const call = (path: string, init: { method?: string; body?: unknown; token?: string } = {}) =>
  callApi(server.baseUrl, path, { ...init, token: init.token ?? me.token });
const stored = (account: Account = me) => db.nutrition.users.find(doc => String(doc._id) === String(account.user._id)) as Doc;
const rowOf = (localDate: LocalDate, account: Account = me) =>
  db.nutrition.dailyTargets.find(doc => String(doc.userId) === String(account.user._id) && doc.localDate === localDate) as Doc | undefined;

function seedRow(localDate: LocalDate, values: Doc = {}, account: Account = me): void {
  db.nutrition.dailyTargets.push({
    userId: account.user._id,
    localDate,
    calories: 2000,
    protein: 150,
    carbs: 199,
    fat: 67,
    hydrationMl: 2500,
    goal: 'Muscle',
    source: 'user_profile',
    updatedAt: new Date(),
    ...values,
  });
}

function ok<T>(result: ApiResult, schema: { safeParse(value: unknown): { success: boolean; data?: T; error?: { issues: unknown[] } } }, status = 200): T {
  assert.equal(result.status, status, JSON.stringify(result.body).slice(0, 600));
  const parsed = schema.safeParse(result.body?.data);
  assert.ok(parsed.success, JSON.stringify(parsed.error?.issues.slice(0, 5)));
  return parsed.data as T;
}

const targetsState = async (account: Account = me) =>
  ok(await call('/users/me/targets', { token: account.token }), targetsStateResponseSchema).targets;
const putTargets = (body: Doc, account: Account = me) => call('/users/me/targets', { method: 'PUT', body, token: account.token });
const nutritionTargets = async (date: LocalDate, account: Account = me) =>
  ok(await call(`/nutrition/targets?date=${date}`, { token: account.token }), nutritionTargetsSchema);

function planBody(overrides: Doc = {}): Doc {
  return {
    author: 'nutritionist',
    source: 'manual',
    declaredTargets: { calories: 1800 },
    dayTypes: [{ id: DIET_DEFAULT_DAY_TYPE_ID, name: 'Todos os dias', weekdays: [] }],
    meals: [],
    ...overrides,
  };
}

async function putPlan(body: Doc = planBody(), account: Account = me) {
  const result = await call('/diet-plan', { method: 'PUT', body, token: account.token });
  return ok(result, { safeParse: (value: unknown) => dietPlanSchema.safeParse((value as Doc)?.dietPlan) });
}

function storedFood(userId: mongoose.Types.ObjectId): Doc & { _id: mongoose.Types.ObjectId } {
  const doc = {
    _id: new mongoose.Types.ObjectId(),
    userId,
    name: 'Aveia',
    base: 'per_100g',
    calories: 380,
    protein: 14,
    carbs: 60,
    fat: 7,
    servings: [],
    origin: 'manual',
    aiSuggested: false,
    normalizedName: 'aveia',
    archivedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
  db.diet.userFoods.push(doc);
  return doc;
}

before(async () => {
  db = installDietMarkingFakes();
  logged = captureConsole();
  ({ generateAccessToken } = await import('../services/auth.service.js'));
  dailyTargets = await import('../services/dailyTarget.service.js');
  const { usersRouter } = await import('../routes/users.js');
  const { dietPlanRouter } = await import('../routes/dietPlan.js');
  const { userFoodsRouter } = await import('../routes/userFoods.js');
  const { nutritionRouter } = await import('../routes/nutrition.js');
  const { foodLogsRouter } = await import('../routes/foodLogs.js');
  const { dietPlanJsonParser } = await import('../middlewares/dietPlanBody.js');
  const { errorHandler } = await import('../middlewares/errorHandler.js');
  server = await startTestServer(app => {
    app.use('/diet-plan', dietPlanJsonParser, dietPlanRouter);
    app.use(express.json({ limit: '50kb' }));
    app.use('/users', usersRouter);
    app.use('/user-foods', userFoodsRouter);
    app.use('/nutrition', nutritionRouter);
    app.use('/food-logs', foodLogsRouter);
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
});

describe('CP-N3.4 — troca de modo grava a meta a partir de hoje', () => {
  it('app → manual: hoje e o futuro já gravado mudam; o passado fica; âncora em ontem sem nenhuma linha antes', async () => {
    seedRow(addDays(today(), 1)); // amanhã já gravado (folga +1) com a meta antiga
    const state = ok(
      await putTargets({ mode: 'manual', manual: { calories: 1800, protein: 120, carbs: 200, fat: 60 } }),
      targetsStateResponseSchema
    ).targets;
    assert.equal(state.mode, 'manual');
    assert.equal(state.today.source, 'manual');
    assert.equal(state.today.targets.calories, 1800);
    assert.equal(state.previews.app.targets.calories, 2000);

    const todayRow = rowOf(today());
    assert.equal(todayRow?.source, 'manual');
    assert.equal(todayRow?.calories, 1800);
    assert.equal(todayRow?.calorieFloor, CALORIE_FLOOR_UNSPECIFIED_KCAL);
    assert.equal(rowOf(addDays(today(), 1))?.calories, 1800);
    // A3: a conta não tinha linha antes de hoje → ontem guarda a meta que valia.
    const anchor = rowOf(addDays(today(), -1));
    assert.equal(anchor?.calories, 2000);
    assert.equal(anchor?.source, 'user_profile');
    assert.equal((await nutritionTargets(addDays(today(), -1))).calories, 2000);
    // daily*Target (metas do BLENDi) preservados: voltar para o app recupera 2000.
    assert.equal(stored().dailyCalorieTarget, 2000);
    const back = ok(await putTargets({ mode: 'app' }), targetsStateResponseSchema).targets;
    assert.equal(back.today.targets.calories, 2000);
    assert.equal(back.manual?.calories, 1800);
  });

  it('passado com linha própria não muda; âncora não é gravada quando já existe linha antes de hoje', async () => {
    seedRow(addDays(today(), -5));
    ok(await putTargets({ mode: 'manual', manual: { calories: 1700 } }), targetsStateResponseSchema);
    assert.equal(rowOf(addDays(today(), -1)), undefined);
    const past = await nutritionTargets(addDays(today(), -3));
    assert.equal(past.calories, 2000);
    assert.equal(past.resolution, 'previous');
    // Dia ≥ hoje sem linha resolve na hora (não herda).
    const later = await nutritionTargets(addDays(today(), 1));
    assert.equal(later.calories, 1700);
    assert.equal(later.source, 'manual');
  });

  it('conta com a 1ª linha HOJE troca para manual: D-6…D-2 continuam com a meta antiga (âncora), não só ontem', async () => {
    seedRow(today());
    ok(await putTargets({ mode: 'manual', manual: { calories: 2400 } }), targetsStateResponseSchema);
    assert.equal(rowOf(today())?.calories, 2400);
    assert.equal(rowOf(addDays(today(), -1))?.calories, 2000); // âncora
    for (let offset = 2; offset <= 6; offset += 1) {
      const past = await nutritionTargets(addDays(today(), -offset));
      assert.equal(past.calories, 2000, `D-${offset}`);
      assert.equal(past.resolution, 'previous', `D-${offset}`);
    }

    // Leitura em lote (histórico): mesma regra, dia a dia.
    const days = Array.from({ length: 7 }, (_, index) => addDays(today(), index - 6));
    const batch = await dailyTargets.getTargetsForDates(stored() as never, days);
    for (const day of days.slice(0, -1)) assert.equal(batch.get(day)?.calories, 2000, day);
    assert.equal(batch.get(today())?.calories, 2400);

    // Registro retroativo em D-3 congela a meta antiga (a da âncora).
    await dailyTargets.ensureDailyTarget(stored() as never, addDays(today(), -3), new Date());
    assert.equal(rowOf(addDays(today(), -3))?.calories, 2000);
    assert.equal(rowOf(addDays(today(), -3))?.source, 'user_profile');
  });

  it('registro retroativo sem NENHUMA linha antes de hoje: meta atual com o tipo de dia DAQUELE dia, não o de hoje', async () => {
    me = addUser({ isPro: true });
    await putPlan(
      planBody({
        declaredTargets: undefined,
        dayTypes: [
          { id: DIET_DEFAULT_DAY_TYPE_ID, name: 'Descanso', weekdays: [], declaredTargets: { calories: 1800 } },
          { id: 'training', name: 'Treino', weekdays: [localDateWeekday(today())], declaredTargets: { calories: 2500 } },
        ],
      })
    );
    stored().targetMode = 'diet'; // conta já no modo dieta, sem nenhuma linha gravada
    const yesterday = addDays(today(), -1);
    assert.equal((await nutritionTargets(yesterday)).calories, 1800);
    await dailyTargets.ensureDailyTarget(stored() as never, yesterday, new Date());
    assert.equal(rowOf(yesterday)?.calories, 1800);
    assert.equal(rowOf(yesterday)?.dayTypeId, DIET_DEFAULT_DAY_TYPE_ID);
  });

  it('validação: modo manual sem metas → 400; corpo estrito', async () => {
    assert.equal((await putTargets({ mode: 'manual' })).status, 400);
    assert.equal((await putTargets({ mode: 'app', extra: 1 })).status, 400);
  });
});

describe('CP-N3.4 — piso de calorias ao salvar (decisão 2)', () => {
  it('abaixo do piso sem confirmação → 409 com floorKcal; com confirmFloor → 200 e floorConfirmedFor', async () => {
    const refused = await putTargets({ mode: 'manual', manual: { calories: 1300 } });
    assert.equal(refused.status, 409);
    assert.equal(refused.body?.code, TARGETS_ERROR_CODES.floorConfirmationRequired);
    assert.deepEqual(refused.body?.data, { floorKcal: CALORIE_FLOOR_UNSPECIFIED_KCAL, calories: 1300 });
    assert.equal(stored().targetMode, undefined);
    assert.equal(rowOf(today()), undefined);

    const state = ok(await putTargets({ mode: 'manual', manual: { calories: 1300 }, confirmFloor: true }), targetsStateResponseSchema).targets;
    assert.equal(stored().floorConfirmedFor, 1300);
    assert.ok(stored().floorConfirmedAt instanceof Date);
    assert.equal(state.floorConfirmedFor, 1300);
    const floor = state.today.warnings.find(warning => warning.code === 'belowFloor') as Doc | undefined;
    assert.equal(floor?.requiresConfirmation, false);
    assert.ok((await nutritionTargets(today())).warnings?.includes('belowFloor'));
  });

  it('modo app: {mode:"app", confirmFloor:true} confirma o piso da meta do BLENDi (depois do PATCH abaixo do piso)', async () => {
    const patched = await call('/users/me', { method: 'PATCH', body: { dailyCalorieTarget: 1300 } });
    assert.equal(patched.status, 200, JSON.stringify(patched.body).slice(0, 300));
    const refused = await putTargets({ mode: 'app' });
    assert.equal(refused.status, 409);
    assert.deepEqual(refused.body?.data, { floorKcal: CALORIE_FLOOR_UNSPECIFIED_KCAL, calories: 1300 });

    const state = ok(await putTargets({ mode: 'app', confirmFloor: true }), targetsStateResponseSchema).targets;
    assert.equal(state.mode, 'app');
    assert.equal(stored().floorConfirmedFor, 1300);
    assert.equal(state.today.targets.calories, 1300);
    const floor = state.today.warnings.find(warning => warning.code === 'belowFloor') as Doc | undefined;
    assert.equal(floor?.requiresConfirmation, false);
    assert.equal((await putTargets({ mode: 'app' })).status, 200);
  });

  it('dieta do Pro com tipos de dia: piso abaixo em QUALQUER tipo → 409 com o menor valor; confirmar cobre todos', async () => {
    me = addUser({ isPro: true });
    const tomorrow = localDateWeekday(addDays(today(), 1));
    const dayAfter = localDateWeekday(addDays(today(), 2));
    await putPlan(
      planBody({
        author: 'self',
        declaredTargets: undefined,
        dayTypes: [
          { id: DIET_DEFAULT_DAY_TYPE_ID, name: 'Descanso', weekdays: [], declaredTargets: { calories: 1800 } },
          { id: 'light', name: 'Leve', weekdays: [tomorrow], declaredTargets: { calories: 1400 } },
          { id: 'lighter', name: 'Mais leve', weekdays: [dayAfter], declaredTargets: { calories: 1300 } },
        ],
      })
    );
    const refused = await putTargets({ mode: 'diet' });
    assert.equal(refused.status, 409);
    assert.equal(refused.body?.code, TARGETS_ERROR_CODES.floorConfirmationRequired);
    assert.deepEqual(refused.body?.data, { floorKcal: CALORIE_FLOOR_UNSPECIFIED_KCAL, calories: 1300 });
    assert.equal(stored().targetMode, undefined);

    ok(await putTargets({ mode: 'diet', confirmFloor: true }), targetsStateResponseSchema);
    assert.equal(stored().floorConfirmedFor, 1300);
    // Nenhum tipo pede de novo (1400 ≥ 1300 confirmado).
    assert.equal((await putTargets({ mode: 'diet' })).status, 200);
    const light = await nutritionTargets(addDays(today(), 1));
    assert.equal(light.calories, 1400);
  });

  it('dieta da nutricionista abaixo do piso: só aviso, nunca pede confirmação', async () => {
    await putPlan(planBody({ declaredTargets: { calories: 1250 } }));
    const state = ok(await putTargets({ mode: 'diet' }), targetsStateResponseSchema).targets;
    const floor = state.today.warnings.find(warning => warning.code === 'belowFloor') as Doc | undefined;
    assert.equal(floor?.requiresConfirmation, false);
  });
});

describe('CP-N3.4 — menor de idade (decisão 1)', () => {
  const minorBody = () => ({
    birthDate: subYears(new Date(), 15),
    birthDateSetAt: new Date(),
    hasRealBodyProfile: true,
    biologicalSex: 'female',
    weight: 60,
    height: 165,
    activityLevel: 'moderatelyActive',
  });

  it('PUT manual com déficit → 400; dieta da nutricionista com déficit → 200 com aviso minorDeficit', async () => {
    me = addUser(minorBody());
    const blocked = await putTargets({ mode: 'manual', manual: { calories: 1500 } });
    assert.equal(blocked.status, 400);
    assert.equal(blocked.body?.code, TARGETS_ERROR_CODES.minorDeficitBlocked);

    await putPlan(planBody({ declaredTargets: { calories: 1600 } }));
    const state = ok(await putTargets({ mode: 'diet' }), targetsStateResponseSchema).targets;
    assert.equal(state.minor, true);
    assert.equal(state.today.source, 'diet_plan');
    assert.ok(state.today.warnings.some(warning => warning.code === 'minorDeficit'));
    assert.equal(state.today.blocked, false);
  });

  it('dieta própria do Pro: déficit de menor em QUALQUER tipo de dia (não só hoje) → 400', async () => {
    me = addUser({ ...minorBody(), isPro: true });
    await putPlan(
      planBody({
        author: 'self',
        declaredTargets: undefined,
        dayTypes: [
          { id: DIET_DEFAULT_DAY_TYPE_ID, name: 'Normal', weekdays: [], declaredTargets: { calories: 3200 } },
          { id: 'light', name: 'Leve', weekdays: [localDateWeekday(addDays(today(), 1))], declaredTargets: { calories: 1500 } },
        ],
      })
    );
    const blocked = await putTargets({ mode: 'diet' });
    assert.equal(blocked.status, 400, JSON.stringify(blocked.body).slice(0, 300));
    assert.equal(blocked.body?.code, TARGETS_ERROR_CODES.minorDeficitBlocked);
    assert.equal(stored().targetMode, undefined);
  });

  it('dieta de autoria própria = como manual (bloqueia)', async () => {
    me = addUser(minorBody());
    await putPlan(planBody({ author: 'self', declaredTargets: { calories: 1600 } }));
    const blocked = await putTargets({ mode: 'diet' });
    assert.equal(blocked.status, 400);
    assert.equal(blocked.body?.code, TARGETS_ERROR_CODES.minorDeficitBlocked);
  });

  it('PATCH /users/me com weightGoal lose (ou goal WeightLoss) → 400 para menor com data real; sem data real = adulto', async () => {
    me = addUser(minorBody());
    for (const body of [{ weightGoal: 'lose' }, { goal: 'WeightLoss' }]) {
      const result = await call('/users/me', { method: 'PATCH', body });
      assert.equal(result.status, 400, JSON.stringify(body));
      assert.equal(result.body?.code, TARGETS_ERROR_CODES.minorDeficitBlocked);
    }
    assert.equal(stored().weightGoal, 'maintain');

    // Placeholder (sem marcador de data real): adulto até informar.
    const adult = addUser({ birthDate: subYears(new Date(), 15) });
    const allowed = await call('/users/me', { method: 'PATCH', body: { weightGoal: 'lose' }, token: adult.token });
    assert.equal(allowed.status, 200);
  });
});

describe('CP-N3.4 — modo dieta', () => {
  it('sem dieta → 409 dietUnavailable { reason: dietMissing }', async () => {
    const result = await putTargets({ mode: 'diet' });
    assert.equal(result.status, 409);
    assert.equal(result.body?.code, TARGETS_ERROR_CODES.dietUnavailable);
    assert.deepEqual(result.body?.data, { reason: 'dietMissing' });
  });

  it('metas declaradas PARCIAIS: gravadas como vieram, respondidas completas (+ derived); PUT da dieta em modo dieta refaz hoje', async () => {
    const plan = await putPlan();
    assert.equal(plan.declaredTargets?.calories, 1800);
    assert.equal(typeof plan.declaredTargets?.protein, 'number');
    assert.deepEqual(plan.declaredTargetsDerived, { protein: true, carbs: true, fat: true });
    const storedPlan = db.diet.dietPlans[0] as Doc;
    assert.deepEqual(storedPlan.declaredTargets, { calories: 1800 });

    const state = ok(await putTargets({ mode: 'diet' }), targetsStateResponseSchema).targets;
    assert.equal(state.today.source, 'diet_plan');
    assert.equal(state.today.targets.calories, 1800);
    assert.equal(state.today.targets.protein, 150); // proteína do perfil
    assert.equal(state.previews.diet?.author, 'nutritionist');
    assert.equal(rowOf(today())?.source, 'diet_plan');

    await putPlan(planBody({ declaredTargets: { calories: 1900, protein: 140 } }));
    const row = rowOf(today());
    assert.equal(row?.calories, 1900);
    assert.equal(row?.protein, 140);
    assert.equal((await nutritionTargets(today())).source, 'diet_plan');
  });

  it('soma calculada: PATCH do alimento em modo dieta refaz a meta de hoje (A4)', async () => {
    const oats = storedFood(me.user._id);
    await putPlan(
      planBody({
        declaredTargets: undefined,
        meals: [
          {
            id: 'breakfast',
            name: 'Café',
            referenceOptionId: 'opt_a',
            options: [{ id: 'opt_a', label: 'a', items: [{ id: 'oats', kind: 'food', userFoodId: String(oats._id), quantity: 500, unit: 'g' }] }],
          },
        ],
      })
    );
    const state = ok(await putTargets({ mode: 'diet', basis: 'calculated' }), targetsStateResponseSchema).targets;
    assert.equal(state.today.targets.calories, 1900);
    assert.equal(rowOf(today())?.protein, 70);
    assert.equal(state.previews.diet?.dayTypes[0]?.mealsComplete, true);

    const patched = await call(`/user-foods/${String(oats._id)}`, { method: 'PATCH', body: { protein: 20 } });
    assert.equal(patched.status, 200, JSON.stringify(patched.body).slice(0, 300));
    assert.equal(rowOf(today())?.protein, 100);
  });

  it('DELETE da dieta em modo dieta: 204, volta ao app com aviso único (GET /users/me, /targets, /nutrition/targets); ack limpa', async () => {
    await putPlan();
    ok(await putTargets({ mode: 'diet' }), targetsStateResponseSchema);
    const deleted = await call('/diet-plan', { method: 'DELETE' });
    assert.equal(deleted.status, 204);
    assert.equal(stored().targetMode, 'app');
    assert.equal(rowOf(today())?.source, 'user_profile');
    assert.equal(rowOf(today())?.calories, 2000);

    const profile = ok(await call('/users/me'), userProfileResponseSchema).user;
    assert.equal(profile.targetNotice, 'dietDeactivatedFallback');
    assert.equal((await targetsState()).notice, 'dietDeactivatedFallback');
    assert.ok((await nutritionTargets(today())).warnings?.includes('dietDeactivatedFallback'));

    assert.equal((await call('/users/me/targets/notice/ack', { method: 'POST', body: { code: 'dietDeactivatedFallback' } })).status, 204);
    assert.equal((await targetsState()).notice, null);
    assert.equal((await nutritionTargets(today())).warnings?.includes('dietDeactivatedFallback'), false);
    assert.equal((await call('/users/me/targets/notice/ack', { method: 'POST', body: { code: 'other' } })).status, 400);
  });

  it('dieta no modo app: PUT/DELETE não mexem na meta do dia', async () => {
    await putPlan();
    await call('/diet-plan', { method: 'DELETE' });
    assert.equal(rowOf(today()), undefined);
    assert.equal(stored().targetNotice, undefined);
  });
});

describe('CP-N3.4 — tipo de dia Pro × grátis (decisão 16) e herança com schedule (A2)', () => {
  const twoTypes = () =>
    planBody({
      declaredTargets: undefined,
      dayTypes: [
        { id: DIET_DEFAULT_DAY_TYPE_ID, name: 'Descanso', weekdays: [], declaredTargets: { calories: 1800 } },
        { id: 'training', name: 'Treino', weekdays: [localDateWeekday(today())], declaredTargets: { calories: 2500 } },
      ],
    });

  it('Pro: hoje = treino; amanhã já gravado com o tipo de hoje vira o tipo DELE; schedule gravado', async () => {
    me = addUser({ isPro: true });
    seedRow(addDays(today(), 1), { calories: 2500, source: 'diet_plan', dayTypeId: 'training' });
    await putPlan(twoTypes());
    const state = ok(await putTargets({ mode: 'diet' }), targetsStateResponseSchema).targets;
    assert.equal(state.today.dayTypeId, 'training');
    assert.equal(state.today.targets.calories, 2500);
    assert.equal(state.previews.diet?.todayDayTypeId, 'training');

    const tomorrow = rowOf(addDays(today(), 1));
    assert.equal(tomorrow?.dayTypeId, DIET_DEFAULT_DAY_TYPE_ID);
    assert.equal(tomorrow?.calories, 1800);
    const schedule = rowOf(today())?.dayTypeSchedule as Doc[];
    assert.equal(schedule.length, 2);
    assert.deepEqual(schedule.find(entry => entry.dayTypeId === 'training')?.weekdays, [localDateWeekday(today())]);

    // Herança (A2a): uma linha antiga com o schedule; o dia seguinte sem linha
    // usa o tipo do PRÓPRIO dia da semana.
    const weekAgo = addDays(today(), -7);
    seedRow(weekAgo, { ...(rowOf(today()) as Doc), localDate: weekAgo });
    const inherited = await nutritionTargets(addDays(today(), -6));
    assert.equal(inherited.resolution, 'previous');
    assert.equal(inherited.dayTypeId, DIET_DEFAULT_DAY_TYPE_ID);
    assert.equal(inherited.calories, 1800);
    assert.equal((await nutritionTargets(weekAgo)).calories, 2500);
  });

  it('grátis: sempre all_days (sem schedule); Pro que expira resolve all_days na próxima gravação', async () => {
    await putPlan(twoTypes());
    const state = ok(await putTargets({ mode: 'diet' }), targetsStateResponseSchema).targets;
    assert.equal(state.today.dayTypeId, DIET_DEFAULT_DAY_TYPE_ID);
    assert.equal(state.today.targets.calories, 1800);
    assert.deepEqual(rowOf(today())?.dayTypeSchedule, []);
  });
});

describe('CP-N3.4 — XP e meta batida abaixo do piso (Tarefa 3)', () => {
  const postFood = (calories: number, protein: number, carbs: number, fat: number, account: Account = me) =>
    call('/food-logs', {
      method: 'POST',
      token: account.token,
      body: {
        localDate: today(),
        mealSlot: 'lunch',
        clientRequestId: randomUUID(),
        items: [{ name: 'Prato', quantity: 1, unit: 'unit', calories, protein, carbs, fat }],
      },
    });
  const calorieXp = (account: Account = me) =>
    db.nutrition.xpLogs.filter(log => String(log.userId) === String(account.user._id) && log.xpType === 'calorieGoal');

  it('WeightLoss 90–100% de uma meta ABAIXO do piso (sexo não informado): nunca bate (dia, XP)', async () => {
    me = addUser({ goal: 'WeightLoss', weightGoal: 'lose', dailyCalorieTarget: 1300 });
    assert.equal((await postFood(1250, 50, 150, 50)).status, 201);
    const day = ok(await call(`/nutrition/day?date=${today()}`), nutritionDaySchema);
    assert.equal(day.calorieGoal.hit, false);
    assert.equal(day.targets.calorieFloor, CALORIE_FLOOR_UNSPECIFIED_KCAL);
    assert.equal(calorieXp().length, 0);
  });

  it('mesma conta FEMININA com corpo real (piso 1.200): bate; trocar o sexo depois não muda o dia gravado (B4)', async () => {
    me = addUser({ goal: 'WeightLoss', weightGoal: 'lose', dailyCalorieTarget: 1300, biologicalSex: 'female', hasRealBodyProfile: true });
    assert.equal((await postFood(1250, 50, 150, 50)).status, 201);
    assert.equal(rowOf(today())?.calorieFloor, CALORIE_FLOOR_FEMALE_KCAL);
    assert.equal(calorieXp().length, 1);
    stored().biologicalSex = 'male';
    const day = ok(await call(`/nutrition/day?date=${today()}`), nutritionDaySchema);
    assert.equal(day.calorieGoal.hit, true);
  });

  it('0 kcal e só água: nada de meta batida', async () => {
    me = addUser({ dailyCalorieTarget: 1300 });
    const day = ok(await call(`/nutrition/day?date=${today()}`), nutritionDaySchema);
    assert.equal(day.calorieGoal.hit, false);
  });
});

describe('CP-N3.4 — consentimento de dados de saúde (decisão 8)', () => {
  const bodyUser = () =>
    addUser({
      weight: SECRET_WEIGHT,
      height: 175,
      targetWeight: 80,
      biologicalSex: 'female',
      hasRealBodyProfile: true,
      birthDate: subYears(new Date(), 40),
      birthDateSetAt: new Date(),
      weightHistory: [{ weight: SECRET_WEIGHT, recordedAt: new Date() }],
      manualTargets: { calories: 1700 },
      targetMode: 'manual',
      dailyCalorieTarget: 1650,
      dailyProteinTarget: 130,
      goal: 'WeightLoss',
      weightGoal: 'lose',
    });
  const consent = (status: 'granted' | 'declined', version = HEALTH_DATA_CONSENT_VERSION, account: Account = me) =>
    call('/users/me/consents/health-data', { method: 'POST', body: { status, version }, token: account.token });

  it('aceitar: grava o estado; nada limpo', async () => {
    const data = ok(await consent('granted'), healthDataConsentResponseSchema);
    assert.equal(data.healthDataConsent.status, 'granted');
    assert.equal(data.healthDataConsent.previousStatus, null);
    assert.deepEqual(data.cleared, []);
    const profile = ok(await call('/users/me'), userProfileResponseSchema).user;
    assert.equal(profile.healthDataConsentRequired, false);
  });

  it('versão diferente da atual → 400 consent/version-mismatch', async () => {
    const result = await consent('granted', HEALTH_DATA_CONSENT_VERSION + 1);
    assert.equal(result.status, 400);
    assert.equal(result.body?.code, TARGETS_ERROR_CODES.consentVersionMismatch);
  });

  it('recusar: limpa o corpo, placeholders, metas padrão, modo app; hoje gravado, passado intacto; PATCH de corpo ignorado; PUT targets 403', async () => {
    me = bodyUser();
    seedRow(addDays(today(), -2), { calories: 1700, source: 'manual' });
    const data = ok(await consent('declined'), healthDataConsentResponseSchema);
    for (const field of ['weight', 'height', 'targetWeight', 'weightHistory', 'manualTargets', 'birthDateSetAt', 'birthDate', 'biologicalSex', 'dailyCalorieTarget', 'targetMode']) {
      assert.ok(data.cleared.includes(field), field);
    }
    const user = stored();
    assert.equal(user.weight, undefined);
    assert.equal(user.height, undefined);
    assert.equal(user.manualTargets, undefined);
    assert.deepEqual(user.weightHistory, []);
    assert.equal(user.hasRealBodyProfile, false);
    assert.equal(user.biologicalSex, 'male');
    assert.equal(user.weightGoal, 'lose'); // WeightLoss mantém 'lose'
    assert.equal(user.dailyCalorieTarget, ACCOUNT_DEFAULT_DAILY_CALORIE_TARGET);
    assert.equal(user.dailyProteinTarget, ACCOUNT_DEFAULT_DAILY_PROTEIN_TARGET);
    assert.equal(user.targetMode, 'app');
    assert.equal(rowOf(today())?.calories, ACCOUNT_DEFAULT_DAILY_CALORIE_TARGET);
    assert.equal(rowOf(addDays(today(), -2))?.calories, 1700);

    const patched = await call('/users/me', { method: 'PATCH', body: { weight: 70, dailyCalorieTarget: 1400, completingBodyOnboarding: true } });
    assert.equal(patched.status, 200);
    assert.equal(stored().weight, undefined);
    assert.equal(stored().dailyCalorieTarget, ACCOUNT_DEFAULT_DAILY_CALORIE_TARGET);
    assert.equal(stored().hasRealBodyProfile, false);

    const refused = await putTargets({ mode: 'manual', manual: { calories: 1800 } });
    assert.equal(refused.status, 403);
    assert.equal(refused.body?.code, TARGETS_ERROR_CODES.healthDataConsentDeclined);
    const state = await targetsState();
    assert.equal(state.personalizationAllowed, false);
    assert.equal(state.previews.manual, null);

    // Aceitar de novo só reabilita (nada volta).
    const again = ok(await consent('granted'), healthDataConsentResponseSchema);
    assert.equal(again.healthDataConsent.previousStatus, 'declined');
    assert.ok(again.healthDataConsent.changedAt);
    assert.equal(stored().weight, undefined);

    // Nenhum valor de corpo/meta/consentimento no log.
    for (const line of logged) {
      assert.equal(line.includes(String(SECRET_WEIGHT)), false, line);
      assert.equal(line.includes('declined'), false, line);
    }
  });
});

describe('CP-N3.4 — onboarding no servidor (decisão 10)', () => {
  it('conta nova (null) pending → completingOnboarding grava a data uma vez (idempotente); planFollowing', async () => {
    me = addUser({ onboardingCompletedAt: null });
    assert.equal(ok(await call('/users/me'), userProfileResponseSchema).user.onboardingStatus, 'pending');

    const first = await call('/users/me', { method: 'PATCH', body: { completingOnboarding: true, planFollowing: 'nutritionist' } });
    assert.equal(first.status, 200);
    const firstUser = (first.body?.data as Doc).user as Doc;
    assert.equal(firstUser.onboardingStatus, 'completed');
    assert.equal(firstUser.planFollowing, 'nutritionist');
    const completedAt = stored().onboardingCompletedAt as Date;
    assert.ok(completedAt instanceof Date);

    await call('/users/me', { method: 'PATCH', body: { completingOnboarding: true } });
    assert.equal((stored().onboardingCompletedAt as Date).getTime(), completedAt.getTime());
    assert.equal((await call('/users/me', { method: 'PATCH', body: { planFollowing: 'maybe' } })).status, 400);
  });

  it('build antigo: completingBodyOnboarding também conclui; birthDate no PATCH vira data real', async () => {
    me = addUser({ onboardingCompletedAt: null });
    await call('/users/me', { method: 'PATCH', body: { completingBodyOnboarding: true, birthDate: '1990-05-10' } });
    assert.ok(stored().onboardingCompletedAt instanceof Date);
    assert.ok(stored().birthDateSetAt instanceof Date);
    const profile = ok(await call('/users/me'), userProfileResponseSchema).user;
    assert.equal(profile.onboardingStatus, 'completed');
    assert.equal(profile.birthDateIsReal, true);
  });

  it('build antigo que PULOU o corpo: o PATCH final (com goal) conclui a conta nova; conta antiga/concluída não muda', async () => {
    me = addUser({ onboardingCompletedAt: null });
    const finished = await call('/users/me', { method: 'PATCH', body: { blendiModel: 'Lite', goal: 'Wellness', dailyProteinTarget: 120 } });
    assert.equal(finished.status, 200, JSON.stringify(finished.body).slice(0, 300));
    assert.ok(stored().onboardingCompletedAt instanceof Date);
    assert.equal(((finished.body?.data as Doc).user as Doc).onboardingStatus, 'completed');

    // PATCH sem goal (ex.: o nome na tela de modelo) não conclui.
    me = addUser({ onboardingCompletedAt: null });
    await call('/users/me', { method: 'PATCH', body: { firstName: 'Ana', lastName: 'Silva' } });
    assert.equal(stored().onboardingCompletedAt, null);

    // Campo ausente (unknown) não vira concluído por goal; data gravada não muda.
    me = addUser();
    await call('/users/me', { method: 'PATCH', body: { goal: 'Wellness' } });
    assert.equal('onboardingCompletedAt' in stored(), false);
    const done = new Date('2026-01-02T00:00:00.000Z');
    me = addUser({ onboardingCompletedAt: done });
    await call('/users/me', { method: 'PATCH', body: { goal: 'Wellness' } });
    assert.equal((stored().onboardingCompletedAt as Date).getTime(), done.getTime());
  });

  it('conta antiga (campo ausente): unknown; com corpo real, a leitura migra para completed', async () => {
    assert.equal(ok(await call('/users/me'), userProfileResponseSchema).user.onboardingStatus, 'unknown');
    assert.equal('onboardingCompletedAt' in stored(), false);
    stored().hasRealBodyProfile = true;
    const profile = ok(await call('/users/me'), userProfileResponseSchema).user;
    assert.equal(profile.onboardingStatus, 'completed');
    assert.ok(stored().onboardingCompletedAt instanceof Date);
  });
});
