// CP-N1.4c — Relatório semanal pelo diário, refeito quando a semana muda, e
// os ajustes do N1.4b (servidor Express real com o errorHandler; FoodLog,
// BlendLog, HydrationLog, SupplementLog, DailyTarget, ActivityDay, XPLog,
// DailyMission, WeeklyReport e User em memória; gerador, job e xp.service
// REAIS; missões e push simulados; relógio simulado em São Paulo).
// Rodar com: pnpm --filter @blendi/api test
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { after, afterEach, before, beforeEach, describe, it, mock } from 'node:test';

import express from 'express';
import mongoose from 'mongoose';

import { WEEKLY_REPORT_GENERATOR_VERSION } from '@blendi/shared';

import { WeeklyReportModel } from '../models/WeeklyReport';
import { installNutritionFakes, type FakeDb } from './nutritionTestFakes';

// ─── Missões e push simulados (antes de importar os controllers) ─────────────

const missionCalls: string[] = [];
let db: FakeDb;

mock.module('./missionProgress.service', {
  namedExports: {
    updateMissionProgress: async (_userId: string, missionType: string) => {
      missionCalls.push(missionType);
    },
  },
});
const pushes: unknown[] = [];
mock.module('./pushNotification.service', {
  namedExports: {
    sendNotificationBatch: async (messages: Array<{ to: string }>) => {
      pushes.push(...messages);
      return { successfulTokens: messages.map(message => message.to), invalidTokens: [] };
    },
    cleanInvalidTokens: async () => undefined,
  },
});

const SP = 'America/Sao_Paulo'; // UTC−3
const SECRET = 'Comida-Secreta-QWZ';
// Semana fechada (segunda a domingo) e a semana atual.
const WEEK = '2026-11-30';
const WEEK_END = '2026-12-06';
const D = {
  mon: '2026-11-30',
  tue: '2026-12-01',
  wed: '2026-12-02',
  thu: '2026-12-03',
  fri: '2026-12-04',
  sat: '2026-12-05',
  sun: '2026-12-06',
} as const;
const TODAY = '2026-12-09'; // quarta da semana atual
const YESTERDAY = '2026-12-08';

let server: Server;
let baseUrl: string;
const logged: string[] = [];
let generateAccessToken: (sub: string, email: string) => string;
let generateWeeklyReport: typeof import('./weeklyReportGenerator.service.js').generateWeeklyReport;
let jobs: typeof import('../jobs/notifications.jobs.js');
let onDayChanged: typeof import('./dayEffects.service.js').onDayChanged;
let onTodayChangedSafely: typeof import('./dayEffects.service.js').onTodayChangedSafely;

type Doc = Record<string, unknown>;
interface UserFixture {
  _id: mongoose.Types.ObjectId;
  timezone: string;
  [key: string]: unknown;
}
let user: UserFixture;
let token: string;

const STACK = [
  { supplementId: 'sup-a', name: 'Creatina', dosage: '1', dailyTargetCount: 1, timing: 'morning', isActive: true, order: 0 },
  { supplementId: 'sup-b', name: 'Ômega', dosage: '2', dailyTargetCount: 2, timing: 'evening', isActive: true, order: 1 },
];

function addUser(overrides: Partial<UserFixture> = {}): void {
  user = {
    _id: new mongoose.Types.ObjectId(),
    email: 'cpn14c@test.blendi.local',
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
  };
  db.users.push(user);
  token = generateAccessToken(String(user._id), 'cpn14c@test.blendi.local');
}

/** Relógio: `local` é a hora de parede em São Paulo (UTC−3). */
function setClockSP(local: string): Date {
  const instant = new Date(`${local}:00-03:00`);
  mock.timers.reset();
  mock.timers.enable({ apis: ['Date'], now: instant });
  return instant;
}
const sp = (local: string) => new Date(`${local}:00-03:00`);

const stored = () => db.users.find(doc => String(doc._id) === String(user._id)) as Doc;
/** CP-N4.4 — um dia de atividade da conta (o job só gera para quem teve atividade recente). */
const markActive = (localDate: string) =>
  db.activityDays.push({ _id: new mongoose.Types.ObjectId(), userId: new mongoose.Types.ObjectId(String(user._id)), localDate });
const xpKeys = () => db.xpLogs.map(log => `${String(log.xpType)}@${String(log.logDate)}`).sort();

// ─── Registros semeados direto no banco em memória ──────────────────────────

function food(localDate: string, totals: Partial<Record<'calories' | 'protein' | 'carbs' | 'fat', number>>, extra: Doc = {}) {
  db.foodLogs.push({
    _id: new mongoose.Types.ObjectId(),
    userId: user._id,
    localDate,
    mealSlot: 'lunch',
    source: 'manual',
    status: 'eaten',
    clientRequestId: randomUUID(),
    items: [{ name: SECRET }],
    totals: { calories: 0, protein: 0, carbs: 0, fat: 0, ...totals },
    createdAt: sp(`${localDate}T12:00`),
    ...extra,
  });
}

function blend(fields: Doc) {
  db.blendLogs.push({
    _id: new mongoose.Types.ObjectId(),
    userId: user._id,
    recipeName: SECRET,
    protein: 30,
    carbs: 20,
    fat: 5,
    calories: 300,
    portionFraction: 1,
    ...fields,
  });
}

function target(localDate: string, values: Doc) {
  db.dailyTargets.push({
    userId: user._id,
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

function water(localDate: string, amountMl: number, createdAt: Date = sp(`${localDate}T10:00`)) {
  db.hydrationLogs.push({ _id: new mongoose.Types.ObjectId(), userId: user._id, localDate, amountMl, createdAt });
}

function supplement(logDate: string, supplementId: string, consumedCount: number, extra: Doc = {}) {
  db.supplementLogs.push({
    _id: new mongoose.Types.ObjectId(),
    userId: user._id,
    supplementId,
    supplementName: supplementId,
    logDate,
    consumedCount,
    createdAt: sp(`${logDate}T08:00`),
    ...extra,
  });
}

const activeDay = (localDate: string) =>
  db.activityDays.push({ _id: new mongoose.Types.ObjectId(), userId: user._id, localDate, createdAt: new Date() });

const report = () => generateWeeklyReport(String(user._id), WEEK, WEEK_END);

/** Relatório gravado como o job grava (create valida o schema). */
async function storeReport(extra: Doc = {}) {
  const data = await report();
  await WeeklyReportModel.create({
    userId: user._id,
    weekStartDate: WEEK,
    weekEndDate: WEEK_END,
    isProAtGeneration: true,
    data,
    generatorVersion: 2,
    ...extra,
  });
  return db.weeklyReports[db.weeklyReports.length - 1] as Doc & { data: Record<string, Doc> };
}

// ─── Servidor ────────────────────────────────────────────────────────────────

before(async () => {
  db = installNutritionFakes();
  const { NotificationLogModel } = await import('../models/NotificationLog.js');
  mock.method(NotificationLogModel, 'exists', async () => null);
  mock.method(NotificationLogModel, 'create', async () => ({}));
  for (const level of ['log', 'info', 'warn', 'error', 'debug'] as const) {
    mock.method(console, level, (...args: unknown[]) => {
      logged.push(args.map(arg => (typeof arg === 'string' ? arg : JSON.stringify(arg))).join(' '));
    });
  }
  const { configureLogger } = await import('../utils/logger.js');
  configureLogger({ minLevel: 'debug' });
  ({ generateAccessToken } = await import('./auth.service.js'));
  ({ generateWeeklyReport } = await import('./weeklyReportGenerator.service.js'));
  ({ onDayChanged, onTodayChangedSafely } = await import('./dayEffects.service.js'));
  jobs = await import('../jobs/notifications.jobs.js');
  const { blendLogsRouter } = await import('../routes/blendLogs.js');
  const { foodLogsRouter } = await import('../routes/foodLogs.js');
  const { supplementStackRouter } = await import('../routes/supplementStack.js');
  const { supplementLogsRouter } = await import('../routes/supplementLogs.js');
  const { usersRouter } = await import('../routes/users.js');
  const { weeklyReportsRouter } = await import('../routes/weeklyReports.js');
  const { errorHandler } = await import('../middlewares/errorHandler.js');

  const app = express();
  app.use(express.json({ limit: '1mb' }));
  app.use('/blend-logs', blendLogsRouter);
  app.use('/food-logs', foodLogsRouter);
  app.use('/supplement-stack', supplementStackRouter);
  app.use('/supplement-logs', supplementLogsRouter);
  app.use('/users', usersRouter);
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
  setClockSP(`${TODAY}T15:00`);
  db.reset();
  logged.length = 0;
  missionCalls.length = 0;
  pushes.length = 0;
  addUser();
});

afterEach(() => {
  mock.timers.reset();
});

interface ApiResult {
  status: number;
  body: { success?: boolean; code?: string; data?: Record<string, unknown> } | null;
}

async function call(path: string, init: { method?: string; body?: unknown } = {}): Promise<ApiResult> {
  const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
  if (init.body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${baseUrl}${path}`, {
    method: init.method ?? 'GET',
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

async function postFood(localDate: string, macros: { protein?: number; calories?: number }) {
  const result = await call('/food-logs', {
    method: 'POST',
    body: {
      localDate,
      mealSlot: 'lunch',
      clientRequestId: randomUUID(),
      items: [{ name: SECRET, calories: macros.calories ?? 100, protein: macros.protein ?? 0, carbs: 0, fat: 0 }],
    },
  });
  assert.equal(result.status, 201, JSON.stringify(result.body));
}

// ─── Tarefa 1 — Relatório pelo diário ────────────────────────────────────────

describe('CP-N1.4c — relatório pelo diário', () => {
  it('comida manual + blend pela metade: proteína pelo diário (a receita inteira bateria, a parte bebida não)', async () => {
    target(D.mon, { protein: 150 });
    // Segunda: 100 de comida + 40 da METADE de um blend de 80 → 140 < 150.
    food(D.mon, { protein: 100, calories: 900 });
    food(D.mon, { protein: 40, calories: 300 }, { source: 'blend' });
    blend({ localDate: D.mon, protein: 80, portionFraction: 0.5, createdAt: sp(`${D.mon}T09:00`) });
    // Terça: só comida manual, 160 → bate.
    food(D.tue, { protein: 160, calories: 1200 });

    const data = await report();
    assert.equal(data.nutrition.proteinGoalHitDays, 1, 'só a terça');
    assert.equal(data.nutrition.avgProteinPerDay, Number((300 / 7).toFixed(2)), 'média de proteína ÷ 7 (regra de antes)');
    assert.deepEqual(data.nutrition.bestDay, { date: D.tue, proteinAmount: 160 });
    assert.equal(data.nutrition.blendCount, 1);
  });

  it('meta diferente em dois dias da mesma semana: cada dia com a sua', async () => {
    target(D.mon, { protein: 150 });
    target(D.wed, { protein: 100 });
    food(D.mon, { protein: 120 }); // 120 < 150
    food(D.tue, { protein: 120 }); // sem meta própria: carrega a de segunda (150)
    food(D.wed, { protein: 120 }); // 120 ≥ 100
    food(D.thu, { protein: 120 }); // carrega a de quarta (100)
    const data = await report();
    assert.equal(data.nutrition.proteinGoalHitDays, 2);
  });

  it('WeightLoss: acima de 100% não conta, 90–100% conta; "Pulei" não soma', async () => {
    target(D.mon, { calories: 2000, goal: 'WeightLoss' });
    food(D.mon, { calories: 2100 }); // 105% → não conta
    food(D.tue, { calories: 1900 }); // 95% → conta
    food(D.wed, { calories: 1500 });
    food(D.wed, { calories: 400, protein: 500 }, { status: 'skipped' }); // pulada: não soma (1500 = 75%)
    const data = await report();
    assert.equal(data.nutrition.calorieGoalHitDays, 1);
    assert.equal(data.nutrition.bestDay.proteinAmount, 0, 'a proteína da refeição pulada não entra');
  });

  it('água e suplementos pelo dia GRAVADO; dose pelo snapshot daquele dia', async () => {
    target(D.mon, { hydrationMl: 2000 });
    // Registrada na terça (fila), mas do dia de segunda.
    water(D.mon, 2000, sp(`${D.tue}T09:00`));
    water(D.tue, 1500);

    // sup-a: snapshot de 1 dose (o stack de hoje diria 1 também) → conta.
    supplement(D.mon, 'sup-a', 1, { snapshotDailyTargetCount: 1, snapshotDosage: '1', createdAt: sp(`${D.wed}T08:00`) });
    // sup-b: snapshot de 1 dose naquele dia (hoje são 2) → conta com 1.
    supplement(D.mon, 'sup-b', 1, { snapshotDailyTargetCount: 1, snapshotDosage: '1' });
    // Terça: registro antigo sem snapshot → o stack de hoje (2 doses) → 1 não basta.
    supplement(D.tue, 'sup-a', 1);
    supplement(D.tue, 'sup-b', 1);

    const data = await report();
    assert.deepEqual(data.hydration.dailyBreakdown, [2000, 1500, 0, 0, 0, 0, 0]);
    assert.equal(data.hydration.totalMl, 3500);
    assert.equal(data.hydration.avgDailyMl, 500);
    assert.equal(data.hydration.goalHitDays, 1, 'segunda bate a meta de 2000 daquele dia; terça não bate 2000');
    assert.equal(data.supplements.perfectDays, 1);
    assert.equal(data.supplements.adherenceRate, Number(((1 + 0.5) / 7).toFixed(2)));
  });

  it('suplemento tomado e depois tirado do stack não leva a adesão acima de 1 (o schema recusaria)', async () => {
    supplement(D.mon, 'sup-a', 1);
    supplement(D.mon, 'sup-b', 2);
    supplement(D.mon, 'sup-removido', 1, { snapshotDosage: '1', snapshotDailyTargetCount: 1 });
    stored().supplementStack = [STACK[0]];
    const data = await report();
    assert.equal(data.supplements.perfectDays, 1);
    assert.ok(data.supplements.adherenceRate <= 1);
    await storeReport(); // create valida o schema
  });

  it('semana só de blends: blendCount, highlightRecipe e blendDaysInWeek pelo localDate (CP-N1.5: sem localDate fica de fora)', async () => {
    blend({ localDate: D.mon, rating: 4, recipeName: 'A', createdAt: sp(`${D.mon}T08:00`) });
    blend({ localDate: D.tue, rating: 5, recipeName: 'B', createdAt: sp(`${D.tue}T08:00`) });
    blend({ localDate: D.wed, rating: 5, recipeName: 'C', protein: 41, createdAt: sp(`${D.wed}T08:00`) }); // empate: o mais recente
    blend({ localDate: D.thu, rating: 5, recipeName: undefined, createdAt: sp(`${D.thu}T08:00`) }); // sem nome: não é destaque
    // Sem localDate (dado de teste antigo): ignorado — seria o destaque (nota 5, o mais recente).
    blend({ rating: 5, recipeName: 'Legado', createdAt: sp(`${D.sun}T23:00`) });
    // Fora da semana.
    blend({ localDate: '2026-12-07', rating: 5, recipeName: 'Fora', createdAt: sp('2026-12-07T08:00') });
    blend({ rating: 5, recipeName: 'Fora-legado', createdAt: sp('2026-11-29T23:30') });

    const data = await report();
    assert.equal(data.nutrition.blendCount, 4);
    assert.equal(data.gamification.blendDaysInWeek, 4);
    assert.deepEqual(data.nutrition.highlightRecipe, { name: 'C', protein: 41, carbs: 20, fat: 5, calories: 300, rating: 5 });
  });

  it('campos novos preenchidos (médias por dia registrado e dias ativos)', async () => {
    food(D.mon, { calories: 1000, protein: 50, carbs: 100, fat: 30 });
    food(D.wed, { calories: 2000, protein: 70, carbs: 200, fat: 50 });
    activeDay(D.mon);
    activeDay(D.wed);
    activeDay(D.thu); // só água, por exemplo
    const data = await report();
    assert.equal(data.nutrition.loggedDays, 2);
    assert.equal(data.nutrition.avgCalories, 1500);
    assert.equal(data.nutrition.avgCarbs, 150);
    assert.equal(data.nutrition.avgFat, 40);
    assert.equal(data.gamification.activeDaysInWeek, 3);
  });

  it('semana vazia: médias 0, sem destaque e o relatório passa no schema', async () => {
    const data = await report();
    assert.equal(data.nutrition.loggedDays, 0);
    assert.equal(data.nutrition.avgCalories, 0);
    assert.equal(data.nutrition.highlightRecipe, undefined);
    assert.deepEqual(data.nutrition.bestDay, { date: D.mon, proteinAmount: 0 });
    await storeReport();
  });

  it('conta Pro sem suplemento ativo: o relatório é gravado (antes o schema recusava topSupplement vazio)', async () => {
    stored().supplementStack = [];
    const doc = await storeReport();
    assert.equal((doc.data.supplements as Doc).topSupplement, '');
  });

  // CP-N4.4 (decisão 3): relatório antigo RECENTE é refeito na leitura (os
  // campos novos passam a vir); o antigo além das 13 semanas é lido como está
  // (weeklyReport.cpN44.test.ts).
  it('relatório antigo (sem os campos novos) continua válido e é lido pela API sem erro', async () => {
    const legacy = {
      userId: user._id,
      weekStartDate: WEEK,
      weekEndDate: WEEK_END,
      isProAtGeneration: true,
      data: {
        nutrition: { blendCount: 2, avgProteinPerDay: 10, proteinGoalHitDays: 0, calorieGoalHitDays: 0, bestDay: { date: D.mon, proteinAmount: 40 } },
        hydration: { totalMl: 0, avgDailyMl: 0, goalHitDays: 0, dailyBreakdown: [0, 0, 0, 0, 0, 0, 0] },
        supplements: { adherenceRate: 0, perfectDays: 0, bySupplementName: {}, topSupplement: '', bottomSupplement: '' },
        gamification: { xpEarned: 10, currentLevel: 1, missionsCompleted: 0, blendDaysInWeek: 1, currentStreak: 1, levelUpOccurred: false },
      },
    };
    await WeeklyReportModel.create(legacy);
    const result = await call(`/weekly-reports?weekStart=${WEEK}`);
    assert.equal(result.status, 200, JSON.stringify(result.body));
    const data = result.body?.data?.data as Record<string, Doc>;
    assert.equal(data.nutrition.loggedDays, 0);
    assert.equal(data.gamification.activeDaysInWeek, 0);
    assert.equal((db.weeklyReports[0] as Doc).generatorVersion, WEEKLY_REPORT_GENERATOR_VERSION);
  });

  it('relatório novo: campos novos chegam na resposta da API; staleAt e versão não', async () => {
    food(D.mon, { calories: 1000, protein: 50 });
    activeDay(D.mon);
    await storeReport({ staleAt: new Date() });
    const result = await call(`/weekly-reports?weekStart=${WEEK}`);
    const body = result.body?.data as Record<string, unknown>;
    const data = body.data as Record<string, Doc>;
    assert.equal(data.nutrition.loggedDays, 1);
    assert.equal(data.gamification.activeDaysInWeek, 1);
    assert.equal('staleAt' in body, false);
    assert.equal('generatorVersion' in body, false);
  });
});

// ─── Streak e dias ativos ────────────────────────────────────────────────────

describe('CP-N1.4c — streak e dias ativos pelos ActivityDay', () => {
  it('um dia sem registro entre dias com registro → streakBrokenOnDate nele', async () => {
    for (const day of [D.mon, D.tue, D.thu, D.fri]) activeDay(day);
    const data = await report();
    assert.equal(data.gamification.streakBrokenOnDate, D.wed);
    assert.equal(data.gamification.activeDaysInWeek, 4);
  });

  it('dia só com água conta como ativo (ActivityDay derivado pelo ponto único)', async () => {
    setClockSP(`${D.tue}T15:00`);
    water(D.tue, 300);
    await onDayChanged({ userId: user._id, timeZone: SP, localDates: [D.tue], now: new Date(), eligibleLocalDate: D.tue });
    setClockSP(`${TODAY}T15:00`);
    const data = await report();
    assert.equal(data.gamification.activeDaysInWeek, 1);
    assert.equal(data.gamification.blendDaysInWeek, 0);
  });
});

// ─── XP pelo dia ─────────────────────────────────────────────────────────────

describe('CP-N1.4c — xpEarned pelo dia do XP', () => {
  it('XP de domingo gravado na segunda de manhã entra na semana de domingo; o da segunda seguinte não', async () => {
    const xp = (logDate: string, amount: number, createdAt: Date) =>
      db.xpLogs.push({ _id: new mongoose.Types.ObjectId(), userId: user._id, xpType: 'proteinGoal', logDate, amount, createdAt });
    xp(D.sun, 8, sp('2026-12-07T08:00')); // domingo, gravado na segunda
    xp(`${D.mon}_blend_abc`, 10, sp(`${D.mon}T09:00`));
    xp(`${D.sun}_k3x9`, 5, sp(`${D.sun}T23:59`));
    xp('2026-12-07', 7, sp(`${D.sun}T23:00`)); // dia seguinte (mesmo gravado no domingo)
    xp('2026-11-29_zz', 3, sp(`${D.mon}T01:00`)); // dia anterior
    const data = await report();
    assert.equal(data.gamification.xpEarned, 8 + 10 + 5);
  });
});

// ─── Tarefa 2 — Regeneração ─────────────────────────────────────────────────

describe('CP-N1.4c — relatório refeito quando a semana muda', () => {
  it('registro atrasado numa semana com relatório → staleAt; registro de hoje não consulta relatório', async () => {
    const doc = await storeReport();
    const updateMany = WeeklyReportModel.updateMany as unknown as { mock: { callCount(): number } };
    const before = updateMany.mock.callCount();

    await postFood(TODAY, { protein: 10 });
    assert.equal(updateMany.mock.callCount(), before, 'semana atual: nenhuma consulta');
    assert.equal(doc.staleAt, undefined);

    await postFood(D.fri, { protein: 10 });
    assert.ok(db.weeklyReports[0]?.staleAt instanceof Date);
  });

  it('semana sem relatório: nada é criado nem refeito', async () => {
    await postFood(D.fri, { protein: 10 });
    assert.equal(db.weeklyReports.length, 0);
    assert.equal(await jobs.regenerateStaleWeeklyReports(new Date()), 0);
    assert.equal(db.weeklyReports.length, 0);
  });

  it('o job refaz o MESMO documento, sem notificação; foto do nível/streak fica', async () => {
    stored().pushToken = 'ExponentPushToken[cpn14c]';
    // CP-N4.4 — o job só gera para conta com atividade recente.
    markActive(D.sun);
    stored().currentStreak = 4;
    stored().lastStreakDate = D.sun;
    setClockSP('2026-12-07T09:30'); // segunda: o job gera e avisa uma vez
    await jobs.runWeeklyReportJob(new Date());
    assert.equal(db.weeklyReports.length, 1);
    assert.equal(pushes.length, 1);
    const doc = db.weeklyReports[0] as Doc & { data: Record<string, Doc> };
    const { _id, createdAt } = doc;
    assert.equal(doc.generatorVersion, WEEKLY_REPORT_GENERATOR_VERSION); // CP-N4.4
    assert.equal(doc.data.gamification.currentStreak, 4);

    // Conta deixa de ser Pro, o streak muda e um registro atrasado chega.
    stored().isPro = false;
    stored().currentStreak = 0;
    stored().totalXP = 99_999;
    setClockSP(`${TODAY}T15:00`);
    await postFood(D.fri, { protein: 160, calories: 2000 });
    assert.ok(doc.staleAt instanceof Date);

    await jobs.runWeeklyReportJob(new Date()); // quarta: só a regeneração
    assert.equal(pushes.length, 1, 'nenhuma notificação a mais');
    assert.equal(db.weeklyReports.length, 1);
    assert.equal(doc._id, _id);
    assert.equal(doc.createdAt, createdAt);
    assert.equal(doc.isProAtGeneration, true);
    assert.equal(doc.staleAt, undefined);
    assert.ok(doc.regeneratedAt instanceof Date);
    assert.equal(doc.data.nutrition.proteinGoalHitDays, 1, 'dado novo');
    assert.equal(doc.data.gamification.currentStreak, 4, 'foto da geração');
    assert.equal(doc.data.gamification.currentLevel, 1, 'foto da geração');
    assert.equal(new WeeklyReportModel(doc).validateSync(), undefined);
  });

  it('staleAt novo durante a regeneração é preservado (e a próxima execução refaz)', async () => {
    const doc = await storeReport({ staleAt: sp(`${TODAY}T10:00`) });
    const newer = sp(`${TODAY}T10:05`);
    db.beforeNextReportUpdate = () => {
      doc.staleAt = newer;
    };
    assert.equal(await jobs.regenerateStaleWeeklyReports(new Date()), 0);
    assert.equal((doc.staleAt as Date).getTime(), newer.getTime());
    assert.equal(doc.regeneratedAt, undefined);

    assert.equal(await jobs.regenerateStaleWeeklyReports(new Date()), 1);
    assert.equal(doc.staleAt, undefined);
  });

  it('conta apagada: a marca sai e nada quebra', async () => {
    const doc = await storeReport({ staleAt: new Date() });
    db.users.length = 0;
    assert.equal(await jobs.regenerateStaleWeeklyReports(new Date()), 0);
    assert.equal(doc.staleAt, undefined);
  });

  it('refazer uma semana atualiza a comparação da semana seguinte; relatório antigo (v1) não é comparado', async () => {
    // Semana anterior gravada pela regra antiga (sem versão).
    db.weeklyReports.push({
      _id: new mongoose.Types.ObjectId(),
      userId: user._id,
      weekStartDate: '2026-11-23',
      weekEndDate: '2026-11-29',
      isProAtGeneration: true,
      data: (await report()),
      createdAt: new Date(),
    });
    food(D.mon, { protein: 70 });
    const doc = await storeReport();
    assert.equal(
      await jobs.buildPreviousWeekComparison(user._id, WEEK, doc.data as never),
      undefined,
      'v1 × v2 não compara'
    );

    // Semana seguinte (v2) comparando com esta.
    const nextData = await report();
    db.weeklyReports.push({
      _id: new mongoose.Types.ObjectId(),
      userId: user._id,
      weekStartDate: '2026-12-07',
      weekEndDate: '2026-12-13',
      isProAtGeneration: true,
      data: nextData,
      generatorVersion: 2,
      previousWeekComparison: { avgProteinPerDayDeltaPercent: 0, avgDailyMlDeltaPercent: 0, adherenceRateDeltaPercent: 0 },
      createdAt: new Date(),
    });
    food(D.tue, { protein: 70 }); // a semana passa a ter o dobro
    doc.staleAt = new Date();
    await jobs.regenerateStaleWeeklyReports(new Date());
    const next = db.weeklyReports.find(item => item.weekStartDate === '2026-12-07') as Doc & {
      previousWeekComparison: { avgProteinPerDayDeltaPercent: number };
    };
    assert.equal(next.previousWeekComparison.avgProteinPerDayDeltaPercent, -50);
  });

  it('semana mais velha que o TTL do XP/missões: xpEarned e missionsCompleted gravados ficam', async () => {
    const { mergeRegeneratedReportData } = await import('./weeklyReportGenerator.service.js');
    const previous = await report();
    previous.gamification.xpEarned = 120;
    previous.gamification.missionsCompleted = 9;
    const fresh = await report();
    const recent = mergeRegeneratedReportData(previous, fresh, WEEK, sp(`${TODAY}T10:00`));
    assert.equal(recent.gamification.xpEarned, 0, 'semana recente: o valor refeito');
    const old = mergeRegeneratedReportData(previous, fresh, WEEK, sp('2027-03-01T10:00'));
    assert.equal(old.gamification.xpEarned, 120);
    assert.equal(old.gamification.missionsCompleted, 9);
  });

  it('geração: segunda às 9h em ponto ou mais tarde no mesmo dia (até 21h); nunca duas vezes', async () => {
    stored().pushToken = 'ExponentPushToken[cpn14c]';
    // CP-N4.4 — o job só gera para conta com atividade recente.
    markActive(D.sun);
    setClockSP('2026-12-07T08:30');
    await jobs.runWeeklyReportJob(new Date());
    assert.equal(db.weeklyReports.length, 0, 'antes das 9h');
    setClockSP('2026-12-07T15:00'); // o tick das 9h se perdeu (deploy)
    await jobs.runWeeklyReportJob(new Date());
    assert.equal(db.weeklyReports.length, 1);
    await jobs.runWeeklyReportJob(new Date());
    assert.equal(db.weeklyReports.length, 1);
    assert.equal(pushes.length, 1);
    setClockSP('2026-12-07T21:30');
    db.weeklyReports.length = 0;
    await jobs.runWeeklyReportJob(new Date());
    assert.equal(db.weeklyReports.length, 0, 'depois das 21h não gera');
  });
});

// ─── Tarefa 3 — Ajustes do N1.4b ─────────────────────────────────────────────

describe('CP-N1.4c — ajustes do N1.4b', () => {
  async function completeStackToday() {
    supplement(TODAY, 'sup-a', 1);
    supplement(TODAY, 'sup-b', 2);
    await onTodayChangedSafely(user._id, SP, new Date());
    assert.ok(xpKeys().includes(`supplementGoal@${TODAY}`));
  }

  const stackBody = (extra: Doc[] = []) => [
    ...STACK.map(({ order: _order, ...item }) => item),
    ...extra,
  ];

  it('PUT do stack que acrescenta um suplemento tira o XP de suplementos; que completa de novo, dá', async () => {
    await completeStackToday();
    const added = await call('/supplement-stack', {
      method: 'PUT',
      body: stackBody([{ name: 'Novo', dosage: '1', timing: 'morning', isActive: true }]),
    });
    assert.equal(added.status, 200, JSON.stringify(added.body));
    assert.deepEqual(Object.keys(added.body?.data ?? {}), ['stack'], 'mesmo formato de resposta');
    assert.ok(!xpKeys().includes(`supplementGoal@${TODAY}`));

    const back = await call('/supplement-stack', { method: 'PUT', body: stackBody() });
    assert.equal(back.status, 200);
    assert.ok(xpKeys().includes(`supplementGoal@${TODAY}`));
  });

  it('DELETE do suplemento que faltava completa o stack → dá o XP (como o PUT)', async () => {
    supplement(TODAY, 'sup-a', 1);
    await onTodayChangedSafely(user._id, SP, new Date());
    assert.ok(!xpKeys().includes(`supplementGoal@${TODAY}`));
    const removed = await call('/supplement-stack/sup-b', { method: 'DELETE' });
    assert.equal(removed.status, 200, JSON.stringify(removed.body));
    assert.ok(xpKeys().includes(`supplementGoal@${TODAY}`));
  });

  it('meta de proteína para cima tira o XP de hoje; para baixo dá', async () => {
    food(TODAY, { protein: 160, calories: 500 }, { streakEligible: true });
    await onTodayChangedSafely(user._id, SP, new Date());
    assert.ok(xpKeys().includes(`proteinGoal@${TODAY}`));

    const up = await call('/users/me', { method: 'PATCH', body: { dailyProteinTarget: 200 } });
    assert.equal(up.status, 200, JSON.stringify(up.body));
    assert.ok(!xpKeys().includes(`proteinGoal@${TODAY}`));

    const down = await call('/users/me', { method: 'PATCH', body: { dailyProteinTarget: 150 } });
    assert.equal(down.status, 200);
    assert.ok(xpKeys().includes(`proteinGoal@${TODAY}`));
  });

  it('PATCH sem mudança de meta não reconfere nada', async () => {
    food(TODAY, { protein: 160 }, { streakEligible: true });
    const result = await call('/users/me', { method: 'PATCH', body: { locale: 'en' } });
    assert.equal(result.status, 200, JSON.stringify(result.body));
    assert.deepEqual(xpKeys(), []);
  });

  it('criação de conta não chama o ponto único (só grava a meta)', () => {
    const root = join(__dirname, '..', 'controllers');
    for (const file of ['auth.controller.ts', 'apple.controller.ts', 'google.controller.ts']) {
      const source = readFileSync(join(root, file), 'utf8');
      assert.ok(!/onTodayChanged|onDayChanged/.test(source), file);
    }
  });

  it('blend elegível de ontem não conclui makeBlend de hoje (dá streak e XP do blend); blend de hoje conclui', async () => {
    setClockSP(`${TODAY}T10:00`); // antes do meio-dia: ontem ainda é elegível
    const BLEND = { recipeName: SECRET, protein: 20, carbs: 10, fat: 2, calories: 200, blendiModel: 'Lite', durationSeconds: 60 };
    const late = await call('/blend-logs', {
      method: 'POST',
      body: { ...BLEND, clientRequestId: randomUUID(), localDate: YESTERDAY, mealSlot: 'lunch', fromFavoriteId: 'fav-1' },
    });
    assert.equal(late.status, 201, JSON.stringify(late.body));
    assert.equal(late.body?.data?.xpAwarded, 10, 'XP do blend');
    assert.deepEqual(missionCalls, []);

    const now = await call('/blend-logs', {
      method: 'POST',
      body: { ...BLEND, clientRequestId: randomUUID(), localDate: TODAY, mealSlot: 'lunch', fromFavoriteId: 'fav-1' },
    });
    assert.equal(now.status, 201);
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(missionCalls.sort(), ['makeBlend', 'makeBlendFromFavorite']);
  });
});

// ─── Tarefa 4 — Histórico de suplementos ─────────────────────────────────────

describe('CP-N1.4c — histórico de suplementos pelo logDate', () => {
  it('registro do dia 1º gravado no dia 3 aparece no dia 1º', async () => {
    supplement(D.tue, 'sup-a', 1, { createdAt: sp(`${D.thu}T23:00`) });
    const result = await call(`/supplement-logs/history?from=${D.mon}T00:00:00.000Z&to=${D.wed}T23:59:59.999Z`);
    assert.equal(result.status, 200, JSON.stringify(result.body));
    const history = result.body?.data?.history as Array<{ date: string; checkedSupplements: Array<{ supplementId: string }> }>;
    assert.deepEqual(history.map(day => day.date), [D.wed, D.tue, D.mon]);
    assert.deepEqual(history[1].checkedSupplements.map(item => item.supplementId), ['sup-a']);
    assert.deepEqual(history[0].checkedSupplements, []);
  });
});

// ─── Logs ────────────────────────────────────────────────────────────────────

describe('CP-N1.4c — logs sem dado de registro', () => {
  it('nada de alimento, receita, dia ou id da conta nos logs desta suíte', async () => {
    food(D.mon, { protein: 50 });
    const doc = await storeReport({ staleAt: sp(`${TODAY}T08:00`) });
    stored().timezone = 'Fuso/Invalido'; // a geração falha
    await jobs.regenerateStaleWeeklyReports(new Date());
    assert.equal((doc.staleAt as Date).getTime(), new Date().getTime(), 'falha: vai para o fim da fila');
    const all = logged.join('\n');
    assert.ok(logged.length > 0, 'a falha foi logada');
    for (const forbidden of [SECRET, String(user._id), WEEK, D.mon]) {
      assert.ok(!all.includes(forbidden), forbidden);
    }
  });
});
