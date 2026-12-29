// CP-N1.5 — Fim do "blend antigo", histórico de suplementos preservado, meta 0
// e os TESTES DE GARANTIA do contador (plano mestre, seção 10.1):
//
//   • soma (propriedade, gerador determinístico com semente — sem biblioteca):
//     diário (FoodLog) = /nutrition/day = /nutrition/history = relatório
//     semanal, e "meta de calorias batida" igual no XP, no /nutrition e no
//     relatório;
//   • fuso (fixtures): SP, Nova York (8/mar e 1/nov/2026), Auckland,
//     Kolkata (+5:30) e UTC; 23:59:59 e 00:00:00 locais; dias de 23 h e 25 h;
//     viagem SP → NY; 30 dias atrás aceito e 31 recusado;
//   • contrato: respostas reais validadas pelos schemas do shared.
//
// Servidor Express real com o errorHandler; FoodLog, BlendLog, HydrationLog,
// SupplementLog, DailyTarget, ActivityDay, XPLog, DailyMission, WeeklyReport e
// User em memória (nutritionTestFakes); serviços REAIS; missões simuladas;
// relógio simulado. Rodar com: pnpm --filter @blendi/api test
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, afterEach, before, beforeEach, describe, it, mock } from 'node:test';

import {
  BACKDATE_MAX_DAYS,
  BLEND_PORTION_FRACTIONS,
  USER_GOAL_VALUES,
  addDays,
  computeStreak,
  endOfLocalDayUtcExclusive,
  foodLogSchema,
  localDateRange,
  nutritionDaySchema,
  nutritionHistorySchema,
  nutritionTargetsSchema,
  roundNutrient,
  startOfLocalDayUtc,
  todayLocalDate,
  weekStartLocalDate,
  type LocalDate,
  type NutritionDayResponse,
  type NutritionHistoryResponse,
  type WeeklyReportData,
} from '@blendi/shared';
import express from 'express';
import mongoose from 'mongoose';

import { WeeklyReportModel } from '../models/WeeklyReport';
import { installNutritionFakes, type FakeDb } from './nutritionTestFakes';

// ─── Missões simuladas (antes de importar os controllers) ───────────────────

mock.module('./missionProgress.service', {
  namedExports: { updateMissionProgress: async () => undefined },
});

const SP = 'America/Sao_Paulo';
const NY = 'America/New_York';
const AKL = 'Pacific/Auckland';
const KOL = 'Asia/Kolkata';
const UTC = 'UTC';
const ZONES = [SP, NY, AKL, KOL, UTC] as const;
const SECRET = 'Comida-Secreta-N15';

type Doc = Record<string, unknown>;
let db: FakeDb;
let server: Server;
let baseUrl: string;
const logged: string[] = [];
let generateAccessToken: (sub: string, email: string) => string;
let generateWeeklyReport: typeof import('./weeklyReportGenerator.service.js').generateWeeklyReport;
let onDayChanged: typeof import('./dayEffects.service.js').onDayChanged;
let getEligibleDayTotals: typeof import('./nutrition.service.js').getEligibleDayTotals;

interface Account {
  _id: mongoose.Types.ObjectId;
  token: string;
}

const STACK = [
  { supplementId: 'sup-a', name: 'Creatina', dosage: '1', dailyTargetCount: 1, timing: 'morning', isActive: true, order: 0 },
  { supplementId: 'sup-b', name: 'Ômega', dosage: '2', dailyTargetCount: 2, timing: 'evening', isActive: true, order: 1 },
];

function addAccount(overrides: Doc = {}): Account {
  const _id = new mongoose.Types.ObjectId();
  db.users.push({
    _id,
    email: 'cpn15@test.blendi.local',
    timezone: SP,
    goal: 'Muscle',
    weightGoal: 'gain',
    dailyCalorieTarget: 2000,
    dailyProteinTarget: 150,
    dailyHydrationTarget: 2500,
    blendCount: 0,
    currentStreak: 0,
    longestStreak: 0,
    totalXP: 0,
    isPro: true,
    locale: 'pt-BR',
    supplementStack: STACK.map(item => ({ ...item })),
    ...overrides,
  });
  return { _id, token: generateAccessToken(String(_id), 'cpn15@test.blendi.local') };
}

const stored = (account: Account) => db.users.find(doc => String(doc._id) === String(account._id)) as Doc;
const tzOf = (account: Account) => String(stored(account).timezone);
const mine = (account: Account) => (doc: Doc) => String(doc.userId) === String(account._id);

function setClock(instant: Date): Date {
  mock.timers.reset();
  mock.timers.enable({ apis: ['Date'], now: instant });
  return instant;
}

/** Instante da hora de parede `hh:mm:ss` do dia `localDate` em `timeZone` (só horas que existem). */
function wallClock(localDate: LocalDate, timeZone: string, seconds: number): Date {
  return new Date(startOfLocalDayUtc(localDate, timeZone).getTime() + seconds * 1000);
}

// ─── Servidor ────────────────────────────────────────────────────────────────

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
  ({ onDayChanged } = await import('./dayEffects.service.js'));
  ({ getEligibleDayTotals } = await import('./nutrition.service.js'));
  const { blendLogsRouter } = await import('../routes/blendLogs.js');
  const { foodLogsRouter } = await import('../routes/foodLogs.js');
  const { hydrationLogsRouter } = await import('../routes/hydrationLogs.js');
  const { nutritionRouter } = await import('../routes/nutrition.js');
  const { supplementStackRouter } = await import('../routes/supplementStack.js');
  const { supplementLogsRouter } = await import('../routes/supplementLogs.js');
  const { errorHandler } = await import('../middlewares/errorHandler.js');

  const app = express();
  app.use(express.json({ limit: '1mb' }));
  app.use('/blend-logs', blendLogsRouter);
  app.use('/food-logs', foodLogsRouter);
  app.use('/hydration-logs', hydrationLogsRouter);
  app.use('/nutrition', nutritionRouter);
  app.use('/supplement-stack', supplementStackRouter);
  app.use('/supplement-logs', supplementLogsRouter);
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
  setClock(new Date('2026-12-09T18:00:00Z'));
});

afterEach(() => {
  mock.timers.reset();
  // Nenhum dado de registro, meta ou saúde nos logs.
  assert.deepEqual(logged.filter(line => line.includes(SECRET)), []);
});

interface ApiResult<T = Record<string, unknown>> {
  status: number;
  body: { success?: boolean; code?: string; data?: T } | null;
}

async function call<T = Record<string, unknown>>(
  account: Account,
  path: string,
  init: { method?: string; body?: unknown } = {}
): Promise<ApiResult<T>> {
  const headers: Record<string, string> = { Authorization: `Bearer ${account.token}` };
  if (init.body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${baseUrl}${path}`, {
    method: init.method ?? 'GET',
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

// ─── Registros pela API (como o app manda) ──────────────────────────────────

interface Macros {
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
}

async function postFood(account: Account, localDate: string, items: Macros[]) {
  const result = await call<{ foodLog: unknown }>(account, '/food-logs', {
    method: 'POST',
    body: { localDate, mealSlot: 'lunch', clientRequestId: randomUUID(), items: items.map(item => ({ name: SECRET, ...item })) },
  });
  if (result.status === 201) {
    // Contrato: POST /food-logs → foodLogSchema.
    const parsed = foodLogSchema.safeParse(result.body?.data?.foodLog);
    assert.ok(parsed.success, JSON.stringify(parsed.error?.issues));
  }
  return result;
}

const BLEND_RESPONSE_KEYS = ['log', 'currentStreak', 'longestStreak', 'blendCount', 'xpAwarded', 'leveledUp', 'newLevel', 'totalBlends'];
const BLEND_LOG_KEYS = ['id', 'recipeName', 'protein', 'carbs', 'fat', 'calories', 'blendiModel', 'durationSeconds', 'rating', 'createdAt'];

async function postBlend(account: Account, fields: Doc) {
  const result = await call<Record<string, unknown>>(account, '/blend-logs', {
    method: 'POST',
    body: {
      recipeName: SECRET,
      protein: 30,
      carbs: 40,
      fat: 8,
      calories: 350,
      blendiModel: 'ProPlus',
      durationSeconds: 60,
      clientRequestId: randomUUID(),
      ...fields,
    },
  });
  assert.equal(result.status, 201, JSON.stringify(result.body));
  // Contrato (sem schema de resposta no shared): as chaves de sempre.
  assert.deepEqual(Object.keys(result.body?.data ?? {}), BLEND_RESPONSE_KEYS);
  const log = result.body?.data?.log as Doc;
  for (const key of BLEND_LOG_KEYS.filter(key => key !== 'rating')) assert.ok(key in log, key);
  return result;
}

async function postWater(account: Account, amountMl: number, localDate?: LocalDate) {
  const result = await call<Record<string, unknown>>(account, '/hydration-logs', {
    method: 'POST',
    body: { amountMl, clientRequestId: randomUUID(), ...(localDate && { localDate }) },
  });
  if (result.status === 201) {
    // Contrato (sem schema de resposta no shared): as chaves de sempre.
    assert.deepEqual(Object.keys(result.body?.data ?? {}), ['log', 'totalMl', 'goalMl', 'xpAwarded', 'leveledUp', 'newLevel']);
    // CP-N4.5: + loggedAt (a hora que vale; aditivo — o app antigo ignora).
    assert.deepEqual(Object.keys(result.body?.data?.log as Doc), ['id', 'amountMl', 'createdAt', 'loggedAt']);
  }
  return result;
}

// ─── Registros direto no banco (o que a API ainda não grava) ────────────────

/** "Pulei" (refeição da dieta pulada): aparece no dia, não soma. */
function seedSkipped(account: Account, localDate: LocalDate, macros: Macros, eligible: boolean) {
  db.foodLogs.push({
    _id: new mongoose.Types.ObjectId(),
    userId: account._id,
    localDate,
    mealSlot: 'dinner',
    source: 'manual',
    status: 'skipped',
    clientRequestId: randomUUID(),
    items: [{ _id: new mongoose.Types.ObjectId(), name: SECRET, ...macros }],
    totals: { ...macros },
    streakEligible: eligible,
    createdAt: new Date(),
    updatedAt: new Date(),
  });
}

function seedSupplement(account: Account, logDate: string, supplementId: string, consumedCount: number, extra: Doc = {}) {
  db.supplementLogs.push({
    _id: new mongoose.Types.ObjectId(),
    userId: account._id,
    supplementId,
    supplementName: supplementId,
    logDate,
    consumedCount,
    createdAt: new Date(),
    ...extra,
  });
}

function seedTarget(account: Account, localDate: string, values: Doc) {
  db.dailyTargets.push({
    userId: account._id,
    localDate,
    calories: 2000,
    protein: 150,
    carbs: 200,
    fat: 60,
    hydrationMl: 2500,
    goal: 'Muscle',
    source: 'user_profile',
    ...values,
  });
}

// ─── A garantia: todos os números batem ─────────────────────────────────────

const sum = (values: readonly number[]) => values.reduce((acc, value) => acc + value, 0);
const round2 = (value: number) => Number(value.toFixed(2));

async function getDay(account: Account, localDate: string): Promise<NutritionDayResponse> {
  const result = await call<NutritionDayResponse>(account, `/nutrition/day?date=${localDate}`);
  assert.equal(result.status, 200, JSON.stringify(result.body));
  const parsed = nutritionDaySchema.safeParse(result.body?.data);
  assert.ok(parsed.success, `contrato /nutrition/day: ${JSON.stringify(parsed.error?.issues)}`);
  return result.body?.data as NutritionDayResponse;
}

async function getHistory(account: Account, from: string, to: string): Promise<NutritionHistoryResponse> {
  const result = await call<NutritionHistoryResponse>(account, `/nutrition/history?from=${from}&to=${to}`);
  assert.equal(result.status, 200, JSON.stringify(result.body));
  const parsed = nutritionHistorySchema.safeParse(result.body?.data);
  assert.ok(parsed.success, `contrato /nutrition/history: ${JSON.stringify(parsed.error?.issues)}`);
  return result.body?.data as NutritionHistoryResponse;
}

/** Diário (FoodLog no banco) = /nutrition/day, dia a dia. */
async function assertDiaryEqualsDay(account: Account, localDate: LocalDate, label: string): Promise<NutritionDayResponse> {
  const day = await getDay(account, localDate);
  const logs = db.foodLogs.filter(mine(account)).filter(log => log.localDate === localDate);
  assert.deepEqual(
    day.logs.map(log => log.id).sort(),
    logs.map(log => String(log._id)).sort(),
    `${label}: os registros do diário`
  );
  const counted = logs.filter(log => log.status !== 'skipped').flatMap(log => log.items as Macros[]);
  for (const key of ['calories', 'protein', 'carbs', 'fat'] as const) {
    assert.equal(day.totals[key], roundNutrient(sum(counted.map(item => item[key]))), `${label}: soma dos itens (${key})`);
  }
  const water = db.hydrationLogs.filter(mine(account)).filter(log => log.localDate === localDate);
  assert.equal(day.hydration.totalMl, sum(water.map(log => Number(log.amountMl))), `${label}: água`);
  const supplements = db.supplementLogs.filter(mine(account)).filter(log => log.logDate === localDate);
  assert.equal(day.supplements.taken, sum(supplements.map(log => Number(log.consumedCount ?? 1))), `${label}: suplementos`);
  return day;
}

/** Dias ativos esperados: qualquer registro elegível com dia gravado (blend entra pelo FoodLog). */
function expectedActiveDays(account: Account): LocalDate[] {
  const eligible = (doc: Doc) => doc.streakEligible !== false;
  return [
    ...new Set([
      ...db.foodLogs.filter(mine(account)).filter(eligible).map(doc => String(doc.localDate)),
      ...db.hydrationLogs.filter(mine(account)).filter(eligible).map(doc => String(doc.localDate)),
      ...db.supplementLogs.filter(mine(account)).filter(eligible).map(doc => String(doc.logDate)),
    ]),
  ].sort() as LocalDate[];
}

/**
 * Para os dias `days` (todos dentro de [from, to]): diário = /nutrition/day =
 * /nutrition/history (e soma dos dias = summary); relatório de cada semana
 * tocada = histórico da semana; streak e dias ativos pelos registros.
 */
async function assertEverythingAgrees(account: Account, days: readonly LocalDate[], label: string) {
  const sorted = [...new Set(days)].sort() as LocalDate[];
  const from = sorted[0];
  const to = sorted[sorted.length - 1];
  const history = await getHistory(account, from, to);
  assert.deepEqual(history.days.map(day => day.localDate), localDateRange(from, to), `${label}: um item por dia`);

  for (const localDate of sorted) {
    const day = await assertDiaryEqualsDay(account, localDate, `${label} ${localDate}`);
    const item = history.days.find(entry => entry.localDate === localDate);
    assert.ok(item);
    assert.deepEqual(item.totals, day.totals, `${label} ${localDate}: totais dia × histórico`);
    assert.deepEqual(item.targets, day.targets, `${label} ${localDate}: meta dia × histórico`);
    assert.equal(item.calorieGoal.hit, day.calorieGoal.hit, `${label} ${localDate}: meta de calorias dia × histórico`);
    assert.equal(item.hydrationTotalMl, day.hydration.totalMl, `${label} ${localDate}: água dia × histórico`);
    assert.equal(item.supplementsTaken, day.supplements.taken, `${label} ${localDate}: suplementos dia × histórico`);
    assert.equal(item.logCount, day.logs.filter(log => log.status !== 'skipped').length, `${label} ${localDate}: logCount`);

    // Contrato: /nutrition/targets = a meta do dia.
    const targets = await call(account, `/nutrition/targets?date=${localDate}`);
    assert.equal(targets.status, 200);
    assert.ok(nutritionTargetsSchema.safeParse(targets.body?.data).success, 'contrato /nutrition/targets');
    assert.deepEqual(targets.body?.data, day.targets, `${label} ${localDate}: /targets × /day`);
  }

  // Soma dos dias = resumo do período.
  for (const key of ['calories', 'protein', 'carbs', 'fat'] as const) {
    assert.equal(history.summary.totals[key], roundNutrient(sum(history.days.map(day => day.totals[key]))), `${label}: resumo ${key}`);
  }
  assert.equal(history.summary.goalHitDays, history.days.filter(day => day.calorieGoal.hit).length, `${label}: goalHitDays`);
  assert.equal(history.summary.loggedDays, history.days.filter(day => day.logCount > 0).length, `${label}: loggedDays`);
  assert.equal(history.summary.hydration.totalMl, sum(history.days.map(day => day.hydrationTotalMl)), `${label}: água do período`);

  // Relatório de cada semana tocada = histórico da semana.
  for (const weekStart of new Set(sorted.map(weekStartLocalDate))) {
    await assertReportEqualsHistory(account, weekStart, label);
  }

  // Streak e dias ativos pelos registros.
  const active = expectedActiveDays(account);
  const activityDays = db.activityDays.filter(mine(account)).map(doc => String(doc.localDate));
  for (const localDate of sorted) {
    assert.equal(activityDays.includes(localDate), active.includes(localDate), `${label} ${localDate}: dia ativo`);
  }
  const today = todayLocalDate(tzOf(account), new Date());
  assert.equal(stored(account).currentStreak ?? 0, computeStreak(active, today).current, `${label}: streak`);
}

async function assertReportEqualsHistory(account: Account, weekStart: LocalDate, label: string): Promise<WeeklyReportData> {
  const weekEnd = addDays(weekStart, 6);
  const data = await generateWeeklyReport(String(account._id), weekStart, weekEnd, new Date());
  const history = await getHistory(account, weekStart, weekEnd);
  const where = `${label} semana ${weekStart}`;

  assert.equal(data.nutrition.avgProteinPerDay, round2(sum(history.days.map(day => day.totals.protein)) / 7), `${where}: proteína`);
  assert.equal(
    data.nutrition.proteinGoalHitDays,
    history.days.filter(day => day.targets.protein > 0 && day.totals.protein >= day.targets.protein).length,
    `${where}: dias com meta de proteína`
  );
  assert.equal(data.nutrition.calorieGoalHitDays, history.summary.goalHitDays, `${where}: dias com meta de calorias`);
  assert.equal(data.nutrition.loggedDays, history.summary.loggedDays, `${where}: dias registrados`);
  assert.equal(data.nutrition.avgCalories, history.summary.averages?.calories ?? 0, `${where}: média de calorias`);
  assert.deepEqual(data.hydration.dailyBreakdown, history.days.map(day => day.hydrationTotalMl), `${where}: água por dia`);
  assert.equal(data.hydration.totalMl, history.summary.hydration.totalMl, `${where}: água total`);
  assert.equal(
    data.hydration.goalHitDays,
    history.days.filter(day => day.targets.hydrationMl > 0 && day.hydrationTotalMl >= day.targets.hydrationMl).length,
    `${where}: dias com meta de água`
  );
  const weekBlends = db.blendLogs.filter(mine(account)).filter(blend => {
    const localDate = blend.localDate as string | undefined;
    return typeof localDate === 'string' && localDate >= weekStart && localDate <= weekEnd;
  });
  assert.equal(data.nutrition.blendCount, weekBlends.length, `${where}: blendCount`);
  assert.equal(data.gamification.blendDaysInWeek, new Set(weekBlends.map(blend => blend.localDate)).size, `${where}: dias com blend`);
  const activeInWeek = db.activityDays
    .filter(mine(account))
    .filter(doc => String(doc.localDate) >= weekStart && String(doc.localDate) <= weekEnd);
  assert.equal(data.gamification.activeDaysInWeek, activeInWeek.length, `${where}: dias ativos`);
  assert.ok(data.supplements.adherenceRate >= 0 && data.supplements.adherenceRate <= 1, `${where}: adesão em [0, 1]`);

  // Contrato do relatório gravado (sem schema no shared: o do Mongoose, que o job usa).
  const error = new WeeklyReportModel({
    userId: account._id,
    weekStartDate: weekStart,
    weekEndDate: weekEnd,
    isProAtGeneration: true,
    data,
    generatorVersion: 2,
  }).validateSync();
  assert.equal(error, undefined, `${where}: relatório válido no schema`);
  return data;
}

/** "Meta de calorias batida" do XP (todos os registros elegíveis) = /nutrition = relatório. */
async function assertCalorieGoalSameEverywhere(account: Account, days: readonly LocalDate[], label: string) {
  for (const doc of [...db.foodLogs, ...db.hydrationLogs].filter(mine(account))) doc.streakEligible = true;
  const user = stored(account) as unknown as Parameters<typeof getEligibleDayTotals>[0];
  for (const weekStart of new Set(days.map(weekStartLocalDate))) {
    const weekDays = localDateRange(weekStart, addDays(weekStart, 6));
    const history = await getHistory(account, weekStart, addDays(weekStart, 6));
    const data = await generateWeeklyReport(String(account._id), weekStart, addDays(weekStart, 6), new Date());
    let xpHits = 0;
    for (const localDate of weekDays) {
      const xp = await getEligibleDayTotals(user, localDate);
      const day = history.days.find(entry => entry.localDate === localDate);
      assert.equal(xp.calorieGoalHit, day?.calorieGoal.hit, `${label} ${localDate}: XP × histórico`);
      if (days.includes(localDate)) {
        const single = await getDay(account, localDate);
        assert.equal(xp.calorieGoalHit, single.calorieGoal.hit, `${label} ${localDate}: XP × /nutrition/day`);
      }
      if (xp.calorieGoalHit) xpHits += 1;
    }
    assert.equal(data.nutrition.calorieGoalHitDays, xpHits, `${label} semana ${weekStart}: relatório × XP`);
  }
}

// ═════════════════════════════════════════════════════════════════════════════
// Tarefa 1 — Fim do "blend antigo"
// ═════════════════════════════════════════════════════════════════════════════

function seedLegacyBlend(account: Account, createdAt: Date, calories = 999): Doc {
  const doc: Doc = {
    _id: new mongoose.Types.ObjectId(),
    userId: account._id,
    recipeName: SECRET,
    protein: 77,
    carbs: 1,
    fat: 1,
    calories,
    blendiModel: 'Lite',
    durationSeconds: 30,
    rating: 5,
    createdAt,
  };
  db.blendLogs.push(doc);
  return doc;
}

describe('CP-N1.5 — blend sem localDate ignorado em todo lugar', () => {
  it('GET /blend-logs/history pelo dia GRAVADO: blend de ontem enviado hoje fica em ontem; sem localDate fica de fora', async () => {
    const account = addAccount();
    setClock(new Date('2026-12-09T12:00:00-03:00'));
    await postBlend(account, { localDate: '2026-12-08', portionFraction: 0.5, protein: 40, calories: 400 });
    await postBlend(account, { localDate: '2026-12-09', protein: 20, calories: 200 });
    // Criado HOJE 00:30 em SP, mas sem localDate: antes entrava em 09/12.
    seedLegacyBlend(account, new Date('2026-12-09T03:30:00Z'));

    const result = await call<Record<string, unknown>>(
      account,
      '/blend-logs/history?from=2026-12-07T00:00:00.000Z&to=2026-12-09T23:59:59.999Z&page=1&limit=20'
    );
    assert.equal(result.status, 200, JSON.stringify(result.body));
    const data = result.body?.data as {
      logs: Array<{ calories: number }>;
      summary: Record<string, number>;
      dailyBreakdown: Array<{ date: string; count: number; protein: number; calories: number }>;
      total: number;
      page: number;
      totalPages: number;
    };
    assert.deepEqual(Object.keys(data), ['logs', 'summary', 'dailyBreakdown', 'total', 'page', 'totalPages'], 'mesmo formato');
    assert.equal(data.total, 2);
    assert.deepEqual(data.logs.map(log => log.calories), [200, 400], 'do dia mais recente para o mais antigo');
    assert.deepEqual(
      data.dailyBreakdown.map(day => [day.date, day.count, day.calories]),
      [['2026-12-09', 1, 200], ['2026-12-08', 1, 400], ['2026-12-07', 0, 0]]
    );
    // Valores da RECEITA inteira (como antes), não a parte bebida.
    assert.equal(data.summary.totalProtein, 60);
    assert.equal(data.summary.blendCount, 2);
  });

  it('GET /blend-logs/history: blend no fim do dia em Auckland fica no dia gravado (sem $dateToString pelo fuso)', async () => {
    const account = addAccount({ timezone: AKL });
    // 09/12 23:50 em Auckland (NZDT, +13) = 09/12 10:50 UTC.
    setClock(new Date('2026-12-09T10:50:00Z'));
    await postBlend(account, { calories: 300 });
    const result = await call<{ dailyBreakdown: Array<{ date: string; count: number }> }>(
      account,
      '/blend-logs/history?from=2026-12-09T00:00:00.000Z&to=2026-12-10T23:59:59.999Z'
    );
    assert.deepEqual(result.body?.data?.dailyBreakdown.map(day => [day.date, day.count]), [['2026-12-10', 0], ['2026-12-09', 1]]);
  });

  it('DELETE de blend sem localDate: apaga só o BlendLog e não roda o ponto único (nenhum dia muda)', async () => {
    const account = addAccount({ currentStreak: 3, longestStreak: 5, lastStreakDate: '2026-12-08', blendCount: 7, totalXP: 120 });
    const legacy = seedLegacyBlend(account, new Date('2026-12-08T15:00:00Z'));
    db.activityDays.push({ _id: new mongoose.Types.ObjectId(), userId: account._id, localDate: '2026-12-08', createdAt: new Date() });
    const before = db.calls.streakUpdates;

    const result = await call(account, `/blend-logs/${String(legacy._id)}`, { method: 'DELETE' });
    assert.equal(result.status, 204);
    assert.equal(db.blendLogs.length, 0);
    assert.equal(db.calls.streakUpdates, before, 'nenhum recálculo de streak');
    assert.equal(db.activityDays.length, 1, 'o dia não foi tocado');
    assert.equal(stored(account).currentStreak, 3);
    assert.equal(stored(account).blendCount, 7);
    assert.equal(stored(account).totalXP, 120);
  });

  it('dados de teste antigos: somem de hoje, do histórico de blends e do relatório; streak, XP e blendCount da conta não mudam', async () => {
    const account = addAccount({ currentStreak: 2, longestStreak: 4, lastStreakDate: '2026-12-09', blendCount: 9, totalXP: 300 });
    setClock(new Date('2026-12-09T15:00:00-03:00'));
    seedLegacyBlend(account, new Date('2026-12-09T13:00:00Z')); // hoje 10:00 SP
    seedLegacyBlend(account, new Date('2026-12-02T13:00:00Z')); // semana fechada

    const today = await call<{ blendCount: number }>(account, '/blend-logs/today');
    assert.equal(today.body?.data?.blendCount, 0);
    const history = await call<{ total: number }>(account, '/blend-logs/history?from=2026-11-30T00:00:00.000Z&to=2026-12-09T23:59:59.999Z');
    assert.equal(history.body?.data?.total, 0);
    const data = await generateWeeklyReport(String(account._id), '2026-11-30', '2026-12-06', new Date());
    assert.equal(data.nutrition.blendCount, 0);
    assert.equal(data.nutrition.highlightRecipe, undefined);
    assert.equal(data.gamification.blendDaysInWeek, 0);
    assert.deepEqual(
      [stored(account).currentStreak, stored(account).blendCount, stored(account).totalXP],
      [2, 9, 300],
      'ler não muda a conta'
    );
  });

  it('nenhum ramo de "blend antigo" sobrou no código da API (fora o script já rodado)', async () => {
    const { readFileSync, readdirSync } = await import('node:fs');
    const { join } = await import('node:path');
    const root = join(__dirname, '..');
    // Todo arquivo que lê BlendLog (o script backfill-activity-days, já rodado, fica como está).
    const files = ['controllers', 'services', 'jobs']
      .flatMap(dir => readdirSync(join(root, dir)).map(file => join(dir, file)))
      .filter(file => file.endsWith('.ts') && !file.includes('.test.') && !file.endsWith('TestFakes.ts'))
      .filter(file => !file.endsWith('activityBackfill.service.ts'))
      .filter(file => readFileSync(join(root, file), 'utf8').includes('BlendLogModel'));
    assert.ok(files.length >= 4, 'achou os leitores de BlendLog');
    const offenders = files.filter(file => {
      const code = readFileSync(join(root, file), 'utf8')
        .split('\n')
        .filter(line => !/^\s*(\/\/|\*|\/\*)/.test(line))
        .join('\n');
      return /localDate:\s*null/.test(code) || /\$dateToString/.test(code) || /createdAt:\s*\{\s*\$gte/.test(code);
    });
    assert.deepEqual(offenders, []);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// Tarefa 2 — Suplemento removido mantém o histórico
// ═════════════════════════════════════════════════════════════════════════════

describe('CP-N1.5 — DELETE /supplement-stack/:id mantém o histórico', () => {
  const TODAY = '2026-12-09' as LocalDate;
  const MON = '2026-11-30' as LocalDate; // semana fechada

  function seedOmega(account: Account, logDate: string, consumedCount: number, eligible = true) {
    seedSupplement(account, logDate, 'sup-b', consumedCount, {
      supplementName: 'Ômega',
      snapshotDosage: '2',
      snapshotDailyTargetCount: 2,
      streakEligible: eligible,
    });
  }

  it('os registros ficam e continuam contando no dia, no histórico, nos dias ativos e no relatório; sai do planejado dos dias sem registro', async () => {
    const account = addAccount();
    setClock(new Date('2026-12-09T15:00:00-03:00'));
    seedSupplement(account, TODAY, 'sup-a', 1, { supplementName: 'Creatina', snapshotDosage: '1', snapshotDailyTargetCount: 1, streakEligible: true });
    seedOmega(account, TODAY, 2);
    seedOmega(account, MON, 2);
    await onDayChanged({ userId: account._id, timeZone: SP, localDates: [TODAY, MON], now: new Date() });
    assert.deepEqual(db.activityDays.map(doc => doc.localDate).sort(), [MON, TODAY]);

    const removed = await call<{ stack: Array<{ supplementId: string }> }>(account, '/supplement-stack/sup-b', { method: 'DELETE' });
    assert.equal(removed.status, 200, JSON.stringify(removed.body));
    assert.deepEqual(Object.keys(removed.body?.data ?? {}), ['stack'], 'mesmo formato');
    assert.deepEqual(removed.body?.data?.stack.map(item => item.supplementId), ['sup-a']);

    assert.equal(db.supplementLogs.length, 3, 'nenhum registro apagado');
    assert.deepEqual(db.activityDays.map(doc => doc.localDate).sort(), [MON, TODAY], 'os dias continuam ativos');
    // O stack ficou completo (sup-a tomado) → XP de suplementos de hoje, como no N1.4c.
    assert.ok(db.xpLogs.some(log => log.xpType === 'supplementGoal' && log.logDate === TODAY));

    // /nutrition/day: hoje o removido ainda conta (tomado e planejado pelo snapshot).
    const today = await getDay(account, TODAY);
    assert.deepEqual(today.supplements, { taken: 3, planned: 3 });
    // Dia sem registro dele: só o stack atual no planejado.
    const yesterday = await getDay(account, '2026-12-08');
    assert.deepEqual(yesterday.supplements, { taken: 0, planned: 1 });
    const history = await getHistory(account, MON, TODAY);
    assert.equal(history.days.find(day => day.localDate === MON)?.supplementsTaken, 2);
    assert.equal(history.days.find(day => day.localDate === TODAY)?.supplementsTaken, 3);

    // Relatório da semana fechada: na segunda, planejados = Creatina (stack) +
    // Ômega (registrado) → 1 de 2; os outros dias, 0 de 1.
    const data = await generateWeeklyReport(String(account._id), MON, '2026-12-06', new Date());
    assert.equal(data.supplements.adherenceRate, round2(0.5 / 7));
    assert.equal(data.supplements.perfectDays, 0);
    assert.deepEqual(data.supplements.bySupplementName, { 'Ômega': round2(1 / 7), Creatina: 0 });
    assert.equal(data.supplements.topSupplement, 'Creatina', 'top/bottom só entre os ativos');

    // /supplement-logs/history continua mostrando o Ômega na segunda.
    const supplementHistory = await call<{ history: Array<{ date: string; checkedSupplements: Array<{ name: string }> }> }>(
      account,
      `/supplement-logs/history?from=${MON}T00:00:00.000Z&to=${MON}T23:59:59.999Z`
    );
    assert.equal(supplementHistory.status, 200, JSON.stringify(supplementHistory.body));
    assert.deepEqual(supplementHistory.body?.data?.history[0]?.checkedSupplements.map(item => item.name), ['Ômega']);

    // GET /supplement-stack de hoje: só o stack atual (sem erro com o registro órfão).
    const stack = await call<{ stack: Array<{ supplementId: string; checkedToday: boolean }> }>(account, '/supplement-stack');
    assert.deepEqual(stack.body?.data?.stack.map(item => [item.supplementId, item.checkedToday]), [['sup-a', true]]);
  });

  it('semana só com o removido: o relatório não zera nem passa de 1 (dia com ele registrado = 1 de 1)', async () => {
    const account = addAccount({ supplementStack: [] });
    seedOmega(account, MON, 2, false);
    seedOmega(account, '2026-12-01', 1, false); // dose incompleta
    const data = await generateWeeklyReport(String(account._id), MON, '2026-12-06', new Date());
    assert.equal(data.supplements.adherenceRate, round2(1 / 7));
    assert.equal(data.supplements.perfectDays, 1);
    assert.equal(data.supplements.topSupplement, '');
    assert.equal(data.supplements.bottomSupplement, '');
  });

  it('a exclusão de conta continua apagando os registros de suplemento', async () => {
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const source = readFileSync(join(__dirname, '..', 'controllers', 'user.controller.ts'), 'utf8');
    assert.match(source, /SupplementLogModel\.deleteMany\(\{ userId \}, \{ session \}\)/);
    const stackSource = readFileSync(join(__dirname, '..', 'controllers', 'supplementStack.controller.ts'), 'utf8');
    assert.doesNotMatch(stackSource, /SupplementLogModel\.deleteMany/, 'remover da lista não apaga histórico');
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// Tarefa 3 — Meta 0 não conta
// ═════════════════════════════════════════════════════════════════════════════

describe('CP-N1.5 — meta de calorias 0 nunca conta como batida', () => {
  for (const goal of ['Muscle', 'WeightLoss'] as const) {
    it(`${goal}: dia com meta 0 e 0 kcal → não bate no histórico, no dia, no XP e no relatório`, async () => {
      const account = addAccount({ goal, dailyCalorieTarget: 0 });
      seedTarget(account, '2026-12-01', { calories: 0, goal });
      seedTarget(account, '2026-12-02', { calories: 2000, goal });
      await postFood(account, '2026-12-02', [{ calories: 2000, protein: 10, carbs: 0, fat: 0 }]); // 100%: bate nos dois goals

      const history = await getHistory(account, '2026-12-01', '2026-12-02');
      assert.deepEqual(history.days.map(day => day.calorieGoal.hit), [false, true]);
      assert.equal(history.summary.goalHitDays, 1);
      assert.equal((await getDay(account, '2026-12-01')).calorieGoal.hit, false);
      const user = stored(account) as unknown as Parameters<typeof getEligibleDayTotals>[0];
      assert.equal((await getEligibleDayTotals(user, '2026-12-01' as LocalDate)).calorieGoalHit, false);
      const data = await generateWeeklyReport(String(account._id), '2026-11-30', '2026-12-06', new Date());
      assert.equal(data.nutrition.calorieGoalHitDays, 1);
    });
  }

  it('uma função só para a regra (nutrition.calorieGoalFor), usada pelo dia, histórico, XP e relatório', async () => {
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const nutrition = readFileSync(join(__dirname, 'nutrition.service.ts'), 'utf8');
    assert.equal(nutrition.match(/isWithinCalorieGoalXpRange\(/g)?.length, 1, 'a faixa só é conferida em calorieGoalFor');
    // CP-N3.4 (B1): o piso entra no MESMO ponto — uma conferência só, e
    // ninguém mais decide "meta batida" por conta própria.
    assert.equal(nutrition.match(/isBelowFloorKcal\(/g)?.length, 1, 'o piso só é conferido em calorieGoalFor');
    const report = readFileSync(join(__dirname, 'weeklyReportGenerator.service.ts'), 'utf8');
    assert.doesNotMatch(report, /isWithinCalorieGoalXpRange|getCalorieGoalXpRange|isBelowFloorKcal/);
    const goals = readFileSync(join(__dirname, 'dayGoals.service.ts'), 'utf8');
    assert.doesNotMatch(goals, /isWithinCalorieGoalXpRange|getCalorieGoalXpRange|isBelowFloorKcal/);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// Tarefa 4 — Soma (propriedade, gerador com semente)
// ═════════════════════════════════════════════════════════════════════════════

/** mulberry32: gerador determinístico (a mesma semente gera a mesma conta). */
function seededRandom(seed: number) {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (min: number, max: number) => min + Math.floor(next() * (max - min + 1));
  const pick = <T>(values: readonly T[]): T => values[int(0, values.length - 1)];
  /** Gramas com 1 casa (como o app manda). */
  const grams = (max: number) => int(0, max * 10) / 10;
  return { next, int, pick, grams };
}

const SEEDS = [1, 2, 3, 5, 8, 13, 21, 34, 55, 89];

/** O que as sementes exercitaram (conferido no fim: o gerador não pode ficar "fácil"). */
const coverage = { zones: new Set<string>(), calorieHits: 0, zeroTargetDays: 0, skipped: 0, partialBlends: 0, removedSupplement: 0, water: 0 };

describe('CP-N1.5 — soma: diário = /nutrition/day = /nutrition/history = relatório (propriedade)', () => {
  for (const seed of SEEDS) {
    it(`semente ${seed}`, async () => {
      const rnd = seededRandom(seed);
      const timezone = rnd.pick(ZONES);
      const goal = rnd.pick(USER_GOAL_VALUES);
      // O relógio antes da conta: o token não pode nascer "no futuro".
      const now = setClock(new Date(Date.UTC(2026, 11, 9, rnd.int(0, 23), rnd.int(0, 59))));
      const account = addAccount({
        timezone,
        goal,
        dailyCalorieTarget: rnd.pick([0, 1500, 1800, 2200]),
        dailyProteinTarget: rnd.pick([0, 90, 140]),
        dailyHydrationTarget: rnd.pick([0, 1500, 2500]),
      });
      const today = todayLocalDate(timezone, now);
      // Semana fechada inteira + a semana atual até hoje.
      const firstDay = weekStartLocalDate(addDays(today, -7));
      const days = localDateRange(firstDay, today);
      const touched = new Set<LocalDate>();
      const seededDays = new Set<LocalDate>();

      for (const localDate of days) {
        if (rnd.next() < 0.25) continue; // dia vazio
        touched.add(localDate);
        // Meta própria do dia (às vezes 0), gravada antes do primeiro registro.
        if (rnd.next() < 0.3) {
          seedTarget(account, localDate, {
            calories: rnd.pick([0, 1600, 2000]),
            protein: rnd.pick([0, 100, 160]),
            hydrationMl: rnd.pick([0, 2000]),
            goal: rnd.pick(USER_GOAL_VALUES),
          });
        }
        for (let action = rnd.int(1, 5); action > 0; action -= 1) {
          const kind = rnd.pick(['food', 'food', 'blend', 'water', 'skip', 'supplement', 'aim'] as const);
          if (kind === 'food') {
            const items = Array.from({ length: rnd.int(1, 3) }, () => ({
              calories: rnd.int(0, 900),
              protein: rnd.grams(60),
              carbs: rnd.grams(90),
              fat: rnd.grams(40),
            }));
            assert.equal((await postFood(account, localDate, items)).status, 201);
          } else if (kind === 'aim') {
            // Mira na faixa da meta (90–100%) para exercitar "meta batida".
            const day = await getDay(account, localDate);
            const missing = Math.round(day.targets.calories * 0.95 - day.totals.calories);
            if (missing > 0 && missing <= 5000) {
              assert.equal((await postFood(account, localDate, [{ calories: missing, protein: 0, carbs: 0, fat: 0 }])).status, 201);
            }
          } else if (kind === 'blend') {
            await postBlend(account, {
              localDate,
              mealSlot: 'breakfast',
              portionFraction: rnd.pick(BLEND_PORTION_FRACTIONS),
              protein: rnd.grams(50),
              carbs: rnd.grams(60),
              fat: rnd.grams(20),
              calories: rnd.int(100, 700),
              ...(rnd.next() < 0.5 && { rating: rnd.int(1, 5) }),
            });
          } else if (kind === 'water') {
            assert.equal((await postWater(account, rnd.int(100, 900), localDate)).status, 201);
          } else if (kind === 'skip') {
            seedSkipped(account, localDate, { calories: rnd.int(100, 800), protein: rnd.grams(40), carbs: 0, fat: 0 }, localDate === today);
            seededDays.add(localDate);
          } else {
            const supplementId = rnd.pick(['sup-a', 'sup-b', 'sup-removido']);
            if (!db.supplementLogs.some(log => mine(account)(log) && log.logDate === localDate && log.supplementId === supplementId)) {
              seedSupplement(account, localDate, supplementId, rnd.int(1, 2), {
                snapshotDosage: '2',
                snapshotDailyTargetCount: 2,
                streakEligible: localDate === today,
              });
              seededDays.add(localDate);
            }
          }
        }
      }
      // O que foi gravado direto no banco passa pelo ponto único, como a API faria.
      if (seededDays.size > 0) {
        await onDayChanged({ userId: account._id, timeZone: timezone, localDates: [...seededDays], now: new Date() });
      }

      const checked = touched.size > 0 ? [...touched] : [today];
      await assertEverythingAgrees(account, [firstDay, today, ...checked], `semente ${seed} (${timezone}, ${goal})`);
      await assertCalorieGoalSameEverywhere(account, [...days], `semente ${seed}`);

      const history = await getHistory(account, firstDay, today);
      coverage.zones.add(timezone);
      coverage.calorieHits += history.summary.goalHitDays;
      coverage.zeroTargetDays += history.days.filter(day => day.targets.calories === 0).length;
      coverage.skipped += db.foodLogs.filter(log => mine(account)(log) && log.status === 'skipped').length;
      coverage.partialBlends += db.blendLogs.filter(log => mine(account)(log) && log.portionFraction !== 1).length;
      coverage.removedSupplement += db.supplementLogs.filter(log => mine(account)(log) && log.supplementId === 'sup-removido').length;
      coverage.water += db.hydrationLogs.filter(mine(account)).length;
    });
  }

  it('as sementes exercitaram todos os casos (fusos, meta batida, meta 0, "Pulei", porções, suplemento removido, água)', () => {
    assert.ok(coverage.zones.size >= 3, `fusos: ${[...coverage.zones].join(', ')}`);
    for (const [key, value] of Object.entries(coverage)) {
      if (key !== 'zones') assert.ok(Number(value) > 0, `${key}: ${String(value)}`);
    }
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// Tarefa 4 — Fuso (fixtures)
// ═════════════════════════════════════════════════════════════════════════════

/** Um registro de cada tipo no instante `at` (dia decidido pelo fuso da conta, como no app). */
async function recordEverythingAt(account: Account, at: Date) {
  setClock(at);
  const localDate = todayLocalDate(tzOf(account), at);
  assert.equal((await postFood(account, localDate, [{ calories: 500, protein: 30.5, carbs: 50, fat: 10 }])).status, 201);
  await postBlend(account, { portionFraction: 0.75 }); // sem localDate: hoje no fuso da conta
  assert.equal((await postWater(account, 300)).status, 201); // idem
  return localDate;
}

describe('CP-N1.5 — fuso: 23:59:59 e 00:00:00 locais', () => {
  for (const timezone of ZONES) {
    it(`${timezone}: 23:59:59 fica no dia, 00:00:00 no seguinte — diário, /nutrition, streak e relatório concordam`, async () => {
      const account = addAccount({ timezone });
      const day = '2026-12-06' as LocalDate; // domingo: os dois lados caem em semanas diferentes
      const next = addDays(day, 1);
      const lastSecond = new Date(endOfLocalDayUtcExclusive(day, timezone).getTime() - 1000);
      const midnight = startOfLocalDayUtc(next, timezone);

      assert.equal(await recordEverythingAt(account, lastSecond), day);
      assert.equal(await recordEverythingAt(account, midnight), next);

      assert.deepEqual(
        db.foodLogs.map(log => log.localDate).sort(),
        [day, day, next, next],
        'comida + blend em cada dia'
      );
      assert.deepEqual(db.hydrationLogs.map(log => log.localDate).sort(), [day, next]);
      await assertEverythingAgrees(account, [day, next], timezone);
      assert.equal(stored(account).currentStreak, 2);
    });
  }
});

describe('CP-N1.5 — fuso: dias de 23 h e 25 h (Nova York, 2026)', () => {
  for (const [rawDay, hours] of [['2026-03-08', 23], ['2026-11-01', 25]] as const) {
    const day = rawDay as LocalDate;
    it(`${day} tem ${hours} h: primeiro e último segundo no mesmo dia; tudo concorda`, async () => {
      const account = addAccount({ timezone: NY });
      const start = startOfLocalDayUtc(day, NY);
      const end = endOfLocalDayUtcExclusive(day, NY);
      assert.equal((end.getTime() - start.getTime()) / 3_600_000, hours);

      assert.equal(await recordEverythingAt(account, start), day);
      // 01:30 existe duas vezes em 1/nov (EDT e EST): os dois instantes são do mesmo dia.
      assert.equal(await recordEverythingAt(account, wallClock(day, NY, 5 * 3600)), day);
      assert.equal(await recordEverythingAt(account, new Date(end.getTime() - 1000)), day);
      assert.equal(await recordEverythingAt(account, end), addDays(day, 1));

      await assertEverythingAgrees(account, [addDays(day, -1), day, addDays(day, 1)], `NY ${day}`);
      const history = await getHistory(account, day, day);
      assert.equal(history.days[0].logCount, 6, '3 comidas + 3 blends no dia');
      assert.equal(history.days[0].hydrationTotalMl, 900);
      assert.equal(stored(account).currentStreak, 2);
    });
  }
});

describe('CP-N1.5 — fuso: viagem SP → NY (o fuso da conta muda no meio)', () => {
  it('registros dos dois lados ficam nos dias certos; streak e relatório concordam', async () => {
    const account = addAccount({ timezone: SP });
    const day = '2026-12-07' as LocalDate;

    // Segunda 09:00 em SP.
    assert.equal(await recordEverythingAt(account, new Date('2026-12-07T09:00:00-03:00')), day);
    // Voo; o app manda o fuso novo (PATCH /auth/timezone grava o texto, só isso).
    stored(account).timezone = NY;
    // Segunda 21:30 em NY = terça 23:30 UTC... = terça 00:30 em SP: continua SEGUNDA na conta.
    assert.equal(await recordEverythingAt(account, new Date('2026-12-07T21:30:00-05:00')), day);
    // Terça 08:00 em NY.
    assert.equal(await recordEverythingAt(account, new Date('2026-12-08T08:00:00-05:00')), addDays(day, 1));

    const history = await getHistory(account, day, addDays(day, 1));
    assert.deepEqual(history.days.map(entry => entry.logCount), [4, 2]);
    assert.deepEqual(history.days.map(entry => entry.hydrationTotalMl), [600, 300]);
    await assertEverythingAgrees(account, [day, addDays(day, 1)], 'viagem SP → NY');
    assert.equal(stored(account).currentStreak, 2);
  });
});

describe('CP-N1.5 — fuso: janela de 30 dias', () => {
  for (const timezone of ZONES) {
    it(`${timezone}: 30 dias atrás aceito (não conta para o streak), 31 recusado — tudo concorda`, async () => {
      const account = addAccount({ timezone });
      const now = setClock(new Date('2026-12-09T12:00:00Z'));
      const today = todayLocalDate(timezone, now);
      const oldest = addDays(today, -BACKDATE_MAX_DAYS);
      const tooOld = addDays(today, -(BACKDATE_MAX_DAYS + 1));

      assert.equal((await postFood(account, oldest, [{ calories: 700, protein: 40, carbs: 60, fat: 20 }])).status, 201);
      assert.equal((await postWater(account, 500, oldest)).status, 201);
      await postBlend(account, { localDate: oldest, portionFraction: 0.25 });

      const refusedFood = await postFood(account, tooOld, [{ calories: 700, protein: 40, carbs: 60, fat: 20 }]);
      assert.equal(refusedFood.status, 400);
      assert.equal(refusedFood.body?.code, 'foodLog/date-out-of-window');
      assert.equal((await postWater(account, 500, tooOld)).status, 400);
      const refusedBlend = await call(account, '/blend-logs', {
        method: 'POST',
        body: { recipeName: SECRET, protein: 1, carbs: 1, fat: 1, calories: 10, blendiModel: 'Lite', durationSeconds: 30, clientRequestId: randomUUID(), localDate: tooOld },
      });
      assert.equal(refusedBlend.status, 400);
      assert.equal(db.foodLogs.filter(log => log.localDate === tooOld).length, 0);
      assert.equal(db.blendLogs.filter(log => log.localDate === tooOld).length, 0);

      await assertEverythingAgrees(account, [tooOld, oldest], `${timezone} janela`);
      assert.equal(db.activityDays.length, 0, 'registro atrasado não deixa dia ativo');
      assert.equal(stored(account).currentStreak ?? 0, 0);
    });
  }
});
