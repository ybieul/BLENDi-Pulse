// CP-N1.2 — Blend no diário (servidor Express real com o errorHandler;
// BlendLog, FoodLog, DailyTarget e User em memória, com transação que desfaz
// de verdade; XP e missões simulados para contar as chamadas):
// gravação dupla atômica, reenvio sem duplicar nem repetir efeitos, corrida,
// porção, refeição pela hora (SP e Auckland), build antigo, janela, teto de
// 100 por dia (blend e manual), apagar pelos dois caminhos, conciliação e
// nada de receita/macros nos logs.
// Rodar com: pnpm --filter @blendi/api test
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, afterEach, before, beforeEach, describe, it, mock } from 'node:test';

import {
  DAILY_FOOD_LOG_MAX,
  addDays,
  foodLogSchema,
  nutritionDaySchema,
  toLocalDate,
  todayLocalDate,
  type LocalDate,
} from '@blendi/shared';
import express from 'express';
import mongoose from 'mongoose';

import { installNutritionFakes, type FakeDb } from '../services/nutritionTestFakes';

// ─── XP e missões simulados (antes de importar o controller) ─────────────────

const xpCalls: string[] = [];
const missionCalls: string[] = [];

mock.module('../services/xp.service', {
  namedExports: {
    // CP-N1.4b — tirar XP (fora do escopo deste teste).
    revokeXP: async () => ({ revoked: false, amount: 0, newTotalXP: 0 }),
    awardXP: async (_userId: string, type: string) => {
      xpCalls.push(type);
      return { awarded: type === 'blend', amount: type === 'blend' ? 10 : 0, newTotalXP: 10, leveledUp: false, newLevel: null };
    },
  },
});
mock.module('../services/missionProgress.service', {
  namedExports: {
    updateMissionProgress: async (_userId: string, missionType: string) => {
      missionCalls.push(missionType);
    },
  },
});

const SP = 'America/Sao_Paulo';
const AKL = 'Pacific/Auckland';
const SECRET_RECIPE = 'Receita-Secreta-QWZ';

let db: FakeDb;
let server: Server;
let baseUrl: string;
const logged: string[] = [];

type ServiceModule = typeof import('../services/blendFoodLog.service.js');
type JobsModule = typeof import('../jobs/nutrition.jobs.js');
let service: ServiceModule;
let jobs: JobsModule;

interface UserFixture {
  _id: mongoose.Types.ObjectId;
  timezone: string;
  goal: string;
  dailyCalorieTarget: number;
  dailyProteinTarget: number;
  dailyHydrationTarget: number;
  blendCount: number;
  currentStreak: number;
  longestStreak: number;
}

let user: UserFixture;
let token: string;
let generateAccessToken: (sub: string, email: string) => string;

function addUser(overrides: Partial<UserFixture> = {}): { user: UserFixture; token: string } {
  const created: UserFixture = {
    _id: new mongoose.Types.ObjectId(),
    timezone: SP,
    goal: 'Muscle',
    dailyCalorieTarget: 2000,
    dailyProteinTarget: 150,
    dailyHydrationTarget: 2500,
    blendCount: 4,
    currentStreak: 2,
    longestStreak: 7,
    ...overrides,
  };
  db.users.push({ ...created });
  return { user: created, token: generateAccessToken(String(created._id), 'cpn12@test.blendi.local') };
}

const today = (timezone = SP): LocalDate => todayLocalDate(timezone, new Date());

before(async () => {
  db = installNutritionFakes();
  for (const level of ['log', 'info', 'warn', 'error', 'debug'] as const) {
    mock.method(console, level, (...args: unknown[]) => {
      logged.push(args.map(arg => (typeof arg === 'string' ? arg : JSON.stringify(arg))).join(' '));
    });
  }

  // debug ligado: a linha blend/missing-client-id é debug.
  const { configureLogger } = await import('../utils/logger.js');
  configureLogger({ minLevel: 'debug' });
  ({ generateAccessToken } = await import('../services/auth.service.js'));
  const { blendLogsRouter } = await import('../routes/blendLogs.js');
  const { foodLogsRouter } = await import('../routes/foodLogs.js');
  const { nutritionRouter } = await import('../routes/nutrition.js');
  const { errorHandler } = await import('../middlewares/errorHandler.js');
  service = await import('../services/blendFoodLog.service.js');
  jobs = await import('../jobs/nutrition.jobs.js');

  const app = express();
  app.use(express.json({ limit: '1mb' }));
  app.use('/blend-logs', blendLogsRouter);
  app.use('/food-logs', foodLogsRouter);
  app.use('/nutrition', nutritionRouter);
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
  xpCalls.length = 0;
  missionCalls.length = 0;
  ({ user, token } = addUser());
});

interface ApiResult {
  status: number;
  body: { success?: boolean; code?: string; data?: Record<string, unknown> } | null;
}

async function call(
  path: string,
  init: { method?: string; body?: unknown; auth?: string | false } = {}
): Promise<ApiResult> {
  const headers: Record<string, string> = {};
  if (init.auth !== false) headers.Authorization = `Bearer ${init.auth ?? token}`;
  if (init.body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${baseUrl}${path}`, {
    method: init.method ?? 'GET',
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

const OLD_BUILD_BLEND = {
  recipeName: SECRET_RECIPE,
  protein: 31,
  carbs: 45,
  fat: 9,
  calories: 387,
  blendiModel: 'ProPlus',
  durationSeconds: 60,
};

function newBlend(overrides: Record<string, unknown> = {}) {
  return { ...OLD_BUILD_BLEND, clientRequestId: randomUUID(), localDate: today(), portionFraction: 1, ...overrides };
}

const postBlend = (body: unknown, auth?: string) => call('/blend-logs', { method: 'POST', body, auth });

function insertManual(localDate: LocalDate, owner = user) {
  db.foodLogs.push({
    _id: new mongoose.Types.ObjectId(),
    userId: owner._id,
    localDate,
    mealSlot: 'lunch',
    source: 'manual',
    status: 'eaten',
    items: [{ _id: new mongoose.Types.ObjectId(), name: 'Arroz', calories: 130, protein: 2.7, carbs: 28, fat: 0.3 }],
    totals: { calories: 130, protein: 2.7, carbs: 28, fat: 0.3 },
    clientRequestId: randomUUID(),
    createdAt: new Date(),
    updatedAt: new Date(),
  });
}

/**
 * Efeitos de hoje: blendCount, streak, XP do blend e missão makeBlend.
 * CP-N1.4b: o XP das metas sai do diário inteiro (dayGoals) e é contado nos
 * testes do CP-N1.4b — aqui só o do blend (um dia com 99 registros bate as
 * metas).
 */
function effectCounts() {
  return {
    blendCountInc: db.calls.blendCountInc,
    streakUpdates: db.calls.streakUpdates,
    xp: xpCalls.filter(type => type === 'blend').length,
    makeBlend: missionCalls.filter(type => type === 'makeBlend').length,
  };
}
const ONE_RUN = { blendCountInc: 1, streakUpdates: 1, xp: 1, makeBlend: 1 };
const NO_RUN = { blendCountInc: 0, streakUpdates: 0, xp: 0, makeBlend: 0 };
// CP-N2.3: o reenvio (200) passa de novo pelo ponto único de efeitos (recalcula
// o dia e o streak — idempotente), mas NÃO repete blendCount, XP do blend nem missão.
const ONE_RUN_PLUS_REPLAY = { ...ONE_RUN, streakUpdates: 2 };
const RACE_REPLAY = { ...NO_RUN, streakUpdates: 1 };

describe('CP-N1.2 — POST /blend-logs grava o blend e o registro do diário', () => {
  it('cria BlendLog + FoodLog (source blend, mesmo clientRequestId) numa transação, com a resposta de sempre', async () => {
    const body = newBlend();
    const result = await postBlend(body);
    assert.equal(result.status, 201);

    assert.equal(db.blendLogs.length, 1);
    assert.equal(db.foodLogs.length, 1);
    assert.equal(db.calls.transactions, 1);
    const blend = db.blendLogs[0] as Record<string, unknown>;
    const foodLog = db.foodLogs[0] as Record<string, unknown>;
    assert.equal(String(foodLog.blendLogId), String(blend._id));
    assert.equal(foodLog.source, 'blend');
    assert.equal(foodLog.status, 'eaten');
    assert.equal(foodLog.localDate, today());
    assert.equal(foodLog.clientRequestId, body.clientRequestId);
    assert.equal(blend.clientRequestId, body.clientRequestId);
    assert.equal(blend.localDate, today());
    assert.deepEqual(foodLog.totals, { calories: 387, protein: 31, carbs: 45, fat: 9 });
    const [item] = foodLog.items as Array<Record<string, unknown>>;
    assert.equal(item?.name, SECRET_RECIPE);
    assert.equal(item?.quantity, 1);
    assert.equal(item?.unit, 'serving');

    // Mesmas chaves da resposta de antes do CP-N1.2.
    const data = result.body?.data as Record<string, unknown>;
    assert.deepEqual(Object.keys(data).sort(), [
      'blendCount', 'currentStreak', 'leveledUp', 'log', 'longestStreak', 'newLevel', 'totalBlends', 'xpAwarded',
    ]);
    assert.deepEqual(Object.keys(data.log as object).sort(), [
      'blendiModel', 'calories', 'carbs', 'createdAt', 'durationSeconds', 'fat', 'id', 'protein', 'recipeName',
    ]);
    assert.equal(data.blendCount, 5);
    assert.equal(data.xpAwarded, 10);
    assert.deepEqual(effectCounts(), ONE_RUN);
  });

  it('meta do dia gravada no primeiro registro (fora da transação)', async () => {
    await postBlend(newBlend());
    assert.equal(db.dailyTargets.length, 1);
    assert.equal((db.dailyTargets[0] as Record<string, unknown>).localDate, today());
  });

  it('falha forçada na criação do FoodLog → 500 e nenhum BlendLog fica (transação)', async () => {
    db.failNextFoodLogCreate = new Error('forced failure');
    const result = await postBlend(newBlend());
    assert.equal(result.status, 500);
    assert.equal(db.blendLogs.length, 0);
    assert.equal(db.foodLogs.length, 0);
    assert.deepEqual(effectCounts(), NO_RUN);
  });

  it('/nutrition/day passa a somar o blend (com o manual)', async () => {
    insertManual(today());
    await postBlend(newBlend());
    const day = await call(`/nutrition/day?date=${today()}`);
    assert.equal(day.status, 200);
    const parsed = nutritionDaySchema.parse(day.body?.data);
    assert.equal(parsed.logs.length, 2);
    assert.deepEqual(parsed.totals, { calories: 517, protein: 33.7, carbs: 73, fat: 9.3 });
    for (const log of parsed.logs) foodLogSchema.parse(log);
    assert.ok(parsed.logs.some(log => log.source === 'blend' && log.blendLogId !== null));
  });

  it('nome da receita maior que o item do diário é cortado; sem receita vira "Blend"', async () => {
    await postBlend(newBlend({ recipeName: 'A'.repeat(100) }));
    await postBlend(newBlend({ recipeName: undefined }));
    const names = db.foodLogs.map(doc => ((doc.items as Array<Record<string, unknown>>)[0] as Record<string, unknown>).name);
    assert.equal((names[0] as string).length, 80);
    assert.equal(names[1], 'Blend');
  });
});

describe('CP-N1.2 — reenvio e corrida (idempotência)', () => {
  it('mesmo clientRequestId duas vezes → 1 BlendLog, 1 FoodLog; 2ª resposta 200 no mesmo formato; contagem, XP e missão uma vez só (o dia é recalculado de novo)', async () => {
    const body = newBlend();
    const first = await postBlend(body);
    const second = await postBlend(body);
    assert.equal(first.status, 201);
    assert.equal(second.status, 200);
    assert.equal(db.blendLogs.length, 1);
    assert.equal(db.foodLogs.length, 1);
    assert.deepEqual(effectCounts(), ONE_RUN_PLUS_REPLAY);

    const firstData = first.body?.data as Record<string, unknown>;
    const secondData = second.body?.data as Record<string, unknown>;
    assert.deepEqual(Object.keys(secondData).sort(), Object.keys(firstData).sort());
    assert.equal((secondData.log as Record<string, unknown>).id, (firstData.log as Record<string, unknown>).id);
    assert.equal(secondData.blendCount, 5);
    assert.equal(secondData.totalBlends, 5);
    assert.equal(secondData.xpAwarded, 0);
    assert.equal(secondData.leveledUp, false);
    assert.equal(secondData.newLevel, null);
  });

  it('o id em MAIÚSCULAS (iOS) é o mesmo envio', async () => {
    const id = randomUUID();
    await postBlend(newBlend({ clientRequestId: id }));
    const again = await postBlend(newBlend({ clientRequestId: id.toUpperCase() }));
    assert.equal(again.status, 200);
    assert.equal(db.blendLogs.length, 1);
  });

  it('corrida: o outro envio grava primeiro (chave duplicada) → 200, só o recálculo do dia (sem contagem, XP nem missão)', async () => {
    const body = newBlend();
    db.raceOnNextBlendCreate = {
      userId: user._id,
      ...OLD_BUILD_BLEND,
      clientRequestId: body.clientRequestId,
      localDate: body.localDate,
    };
    const result = await postBlend(body);
    assert.equal(result.status, 200);
    assert.equal(db.blendLogs.length, 1);
    assert.equal(db.foodLogs.length, 1);
    assert.deepEqual(effectCounts(), RACE_REPLAY);
  });

  it('reenvio vale mesmo com a data já fora da janela e com o dia cheio', async () => {
    const body = newBlend();
    await postBlend(body);
    for (let index = 0; index < DAILY_FOOD_LOG_MAX; index += 1) insertManual(today());
    const again = await postBlend({ ...body, localDate: addDays(today(), -40) });
    assert.equal(again.status, 200);
  });

  it('outra pessoa com o mesmo clientRequestId não colide', async () => {
    const body = newBlend();
    await postBlend(body);
    const other = addUser();
    const result = await postBlend(body, other.token);
    assert.equal(result.status, 201);
    assert.equal(db.blendLogs.length, 2);
  });
});

describe('CP-N1.2 — porção, refeição e build antigo', () => {
  it('portionFraction 0.5 → FoodLog com a metade (roundNutrient), BlendLog cheio', async () => {
    await postBlend(newBlend({ protein: 31.3, carbs: 45, fat: 9.1, calories: 387, portionFraction: 0.5 }));
    const blend = db.blendLogs[0] as Record<string, unknown>;
    const foodLog = db.foodLogs[0] as Record<string, unknown>;
    assert.equal(blend.calories, 387);
    assert.equal(blend.protein, 31.3);
    assert.equal(blend.portionFraction, 0.5);
    assert.deepEqual(foodLog.totals, { calories: 193.5, protein: 15.7, carbs: 22.5, fat: 4.6 });
    assert.equal(((foodLog.items as Array<Record<string, unknown>>)[0] as Record<string, unknown>).quantity, 0.5);
  });

  it('build antigo (sem clientRequestId nem localDate) funciona: id do servidor, hoje, porção 1', async () => {
    const result = await postBlend(OLD_BUILD_BLEND);
    assert.equal(result.status, 201);
    const blend = db.blendLogs[0] as Record<string, unknown>;
    assert.match(String(blend.clientRequestId), /^[0-9a-f-]{36}$/);
    assert.equal(blend.localDate, today());
    assert.equal(blend.portionFraction, 1);
    assert.equal((db.foodLogs[0] as Record<string, unknown>).clientRequestId, blend.clientRequestId);
    // Sem proteção contra duplicar (decisão 3): um segundo envio cria outro.
    await postBlend(OLD_BUILD_BLEND);
    assert.equal(db.blendLogs.length, 2);
    assert.ok(logged.some(line => line.includes('blend/missing-client-id')));
  });

  it('localDate fora da janela → 400 foodLog/date-out-of-window, nada gravado', async () => {
    for (const localDate of [addDays(today(), -31), addDays(today(), 2)]) {
      const result = await postBlend(newBlend({ localDate }));
      assert.equal(result.status, 400, localDate);
      assert.equal(result.body?.code, 'foodLog/date-out-of-window');
    }
    assert.equal(db.blendLogs.length, 0);
    assert.deepEqual(effectCounts(), NO_RUN);
  });

  it('retroativo (ontem) → refeição "other"; hoje → refeição pela hora local', async () => {
    await postBlend(newBlend({ localDate: addDays(today(), -1) }));
    await postBlend(newBlend());
    assert.equal((db.foodLogs[0] as Record<string, unknown>).mealSlot, 'other');
    assert.equal(
      (db.foodLogs[1] as Record<string, unknown>).mealSlot,
      service.resolveBlendMealSlot(today(), SP, new Date())
    );
  });

  it('resolveBlendMealSlot pela hora em SP e em Auckland (mesmo instante, refeições diferentes)', () => {
    // 2026-12-08 11:30 UTC = 08:30 em SP (UTC−3) = 00:30 de 09/12 em Auckland (UTC+13).
    const now = new Date('2026-12-08T11:30:00Z');
    assert.equal(service.resolveBlendMealSlot('2026-12-08' as LocalDate, SP, now), 'breakfast');
    assert.equal(service.resolveBlendMealSlot('2026-12-09' as LocalDate, AKL, now), 'supper');
    // 2026-12-08 16:00 UTC = 13:00 em SP (almoço) = 05:00 de 09/12 em Auckland (café).
    const later = new Date('2026-12-08T16:00:00Z');
    assert.equal(service.resolveBlendMealSlot('2026-12-08' as LocalDate, SP, later), 'lunch');
    assert.equal(service.resolveBlendMealSlot('2026-12-09' as LocalDate, AKL, later), 'breakfast');
    // Outro dia → 'other' (retroativo ou "amanhã" pela folga de fuso).
    assert.equal(service.resolveBlendMealSlot('2026-12-07' as LocalDate, SP, later), 'other');
    assert.equal(service.resolveBlendMealSlot('2026-12-09' as LocalDate, SP, later), 'other');
  });

  it('conta em Auckland: o blend de hoje cai no dia e na refeição de Auckland', async () => {
    const akl = addUser({ timezone: AKL });
    const result = await postBlend(newBlend({ localDate: today(AKL) }), akl.token);
    assert.equal(result.status, 201);
    const foodLog = db.foodLogs[0] as Record<string, unknown>;
    assert.equal(foodLog.localDate, today(AKL));
    assert.equal(foodLog.mealSlot, service.resolveBlendMealSlot(today(AKL), AKL, new Date()));
  });

  it('valores acima do teto do item do diário → 400 de validação (não 500 na transação)', async () => {
    const result = await postBlend(newBlend({ calories: 5001 }));
    assert.equal(result.status, 400);
    assert.equal(result.body?.code, 'validation/invalid-input');
    assert.equal(db.blendLogs.length, 0);
  });
});

describe('CP-N1.2a — refeição pela hora em que o blend terminou', () => {
  // 2026-12-08 16:00 UTC = 13:00 em SP (almoço) = 05:00 de 09/12 em Auckland (café).
  const SERVER_NOW = new Date('2026-12-08T16:00:00Z');

  function withServerClock(): void {
    mock.timers.enable({ apis: ['Date'], now: SERVER_NOW });
    // Token emitido no relógio simulado (senão nasceria "no futuro/expirado").
    ({ user, token } = addUser());
  }

  afterEach(() => {
    mock.timers.reset();
  });

  it("mealSlot enviado ('breakfast') é gravado mesmo com o servidor às 13:00 de SP", async () => {
    withServerClock();
    assert.equal(service.resolveBlendMealSlot('2026-12-08' as LocalDate, SP, new Date()), 'lunch');
    const result = await postBlend(newBlend({ localDate: '2026-12-08', mealSlot: 'breakfast' }));
    assert.equal(result.status, 201);
    assert.equal((db.foodLogs[0] as Record<string, unknown>).mealSlot, 'breakfast');
  });

  it('mealSlot enviado vale também em dia retroativo (blend que passou pela fila)', async () => {
    withServerClock();
    await postBlend(newBlend({ localDate: '2026-12-07', mealSlot: 'supper' }));
    assert.equal((db.foodLogs[0] as Record<string, unknown>).mealSlot, 'supper');
  });

  it('sem o campo (build antigo): regra de antes — hora do envio em SP e em Auckland; outro dia → other', async () => {
    withServerClock();
    await postBlend(newBlend({ localDate: '2026-12-08' }));
    const akl = addUser({ timezone: AKL });
    await postBlend(newBlend({ localDate: '2026-12-09' }), akl.token);
    await postBlend(newBlend({ localDate: '2026-12-07' }));
    assert.deepEqual(
      db.foodLogs.map(doc => doc.mealSlot),
      ['lunch', 'breakfast', 'other']
    );
  });

  it('mealSlot inválido → 400 validation/invalid-input, nada gravado', async () => {
    const result = await postBlend(newBlend({ mealSlot: 'brunch' }));
    assert.equal(result.status, 400);
    assert.equal(result.body?.code, 'validation/invalid-input');
    assert.equal(db.blendLogs.length, 0);
    assert.deepEqual(effectCounts(), NO_RUN);
  });

  it('reenvio continua 200 sem efeitos repetidos (a refeição gravada é a do 1º envio)', async () => {
    const body = newBlend({ mealSlot: 'dinner' });
    await postBlend(body);
    const again = await postBlend({ ...body, mealSlot: 'breakfast' });
    assert.equal(again.status, 200);
    assert.equal(db.foodLogs.length, 1);
    assert.equal((db.foodLogs[0] as Record<string, unknown>).mealSlot, 'dinner');
    assert.deepEqual(effectCounts(), ONE_RUN_PLUS_REPLAY);
  });
});

describe('CP-N1.2 — teto de registros por dia', () => {
  it(`blend: ${DAILY_FOOD_LOG_MAX}º aceito, ${DAILY_FOOD_LOG_MAX + 1}º → 409 foodLog/daily-limit`, async () => {
    for (let index = 0; index < DAILY_FOOD_LOG_MAX - 1; index += 1) insertManual(today());
    const hundredth = await postBlend(newBlend());
    assert.equal(hundredth.status, 201);
    const over = await postBlend(newBlend());
    assert.equal(over.status, 409);
    assert.equal(over.body?.code, 'foodLog/daily-limit');
    assert.equal(db.blendLogs.length, 1);
    assert.deepEqual(effectCounts(), ONE_RUN);
  });

  it('manual: 100º aceito, 101º → 409 (blends contam junto)', async () => {
    await postBlend(newBlend());
    for (let index = 0; index < DAILY_FOOD_LOG_MAX - 2; index += 1) insertManual(today());
    const item = { name: 'Banana', quantity: 1, unit: 'unit', calories: 90, protein: 1.1, carbs: 23, fat: 0.3 };
    const manual = (clientRequestId = randomUUID()) =>
      call('/food-logs', { method: 'POST', body: { localDate: today(), mealSlot: 'lunch', clientRequestId, items: [item] } });
    assert.equal((await manual()).status, 201);
    const over = await manual();
    assert.equal(over.status, 409);
    assert.equal(over.body?.code, 'foodLog/daily-limit');
  });

  it('o teto é por dia e por pessoa', async () => {
    for (let index = 0; index < DAILY_FOOD_LOG_MAX; index += 1) insertManual(today());
    assert.equal((await postBlend(newBlend({ localDate: addDays(today(), -1) }))).status, 201);
    const other = addUser();
    assert.equal((await postBlend(newBlend(), other.token)).status, 201);
  });

  it('PATCH que muda a data para um dia cheio → 409; mesmo dia não conta', async () => {
    const yesterday = addDays(today(), -1);
    for (let index = 0; index < DAILY_FOOD_LOG_MAX; index += 1) insertManual(yesterday);
    insertManual(today());
    const target = db.foodLogs[db.foodLogs.length - 1] as Record<string, unknown>;
    const moved = await call(`/food-logs/${String(target._id)}`, { method: 'PATCH', body: { localDate: yesterday } });
    assert.equal(moved.status, 409);
    assert.equal(moved.body?.code, 'foodLog/daily-limit');
    const sameDay = await call(`/food-logs/${String(target._id)}`, { method: 'PATCH', body: { localDate: today(), mealSlot: 'dinner' } });
    assert.equal(sameDay.status, 200);
  });
});

describe('CP-N1.2 — apagar blend', () => {
  async function createOne() {
    const result = await postBlend(newBlend());
    const blendId = String((result.body?.data?.log as Record<string, unknown>).id);
    const foodLogId = String((db.foodLogs[0] as Record<string, unknown>)._id);
    return { blendId, foodLogId };
  }

  it('DELETE /blend-logs/:id apaga o blend e o registro (204); de novo → 404; XP/blendCount/missões intactos', async () => {
    const { blendId } = await createOne();
    const before = effectCounts();
    const deleted = await call(`/blend-logs/${blendId}`, { method: 'DELETE' });
    assert.equal(deleted.status, 204);
    assert.equal(db.blendLogs.length, 0);
    assert.equal(db.foodLogs.length, 0);
    // CP-N1.4a: o streak é recalculado pelos dias que ainda têm registro
    // (era o único de hoje → 0); XP, blendCount e missões não mudam.
    assert.deepEqual(effectCounts(), { ...before, streakUpdates: before.streakUpdates + 1 });
    assert.equal((db.users[0] as Record<string, unknown>).blendCount, 5);
    assert.equal((db.users[0] as Record<string, unknown>).currentStreak, 0);
    assert.equal(db.activityDays.length, 0);

    const again = await call(`/blend-logs/${blendId}`, { method: 'DELETE' });
    assert.equal(again.status, 404);
    assert.equal(again.body?.code, 'blendLog/not-found');
  });

  it('DELETE /food-logs/:id de um blend apaga os dois (204)', async () => {
    const { foodLogId } = await createOne();
    const deleted = await call(`/food-logs/${foodLogId}`, { method: 'DELETE' });
    assert.equal(deleted.status, 204);
    assert.equal(db.blendLogs.length, 0);
    assert.equal(db.foodLogs.length, 0);
  });

  it('de outra pessoa → 404 nos dois caminhos e nada some; id inválido → 404', async () => {
    const { blendId, foodLogId } = await createOne();
    const other = addUser();
    const byBlend = await call(`/blend-logs/${blendId}`, { method: 'DELETE', auth: other.token });
    const byFoodLog = await call(`/food-logs/${foodLogId}`, { method: 'DELETE', auth: other.token });
    assert.equal(byBlend.status, 404);
    assert.equal(byBlend.body?.code, 'blendLog/not-found');
    assert.equal(byFoodLog.status, 404);
    assert.equal(db.blendLogs.length, 1);
    assert.equal(db.foodLogs.length, 1);
    assert.equal((await call('/blend-logs/abc', { method: 'DELETE' })).status, 404);
  });

  it('PATCH em registro de blend: data ou itens → 409 foodLog/not-editable (CP-N2.1: refeição e porção passam)', async () => {
    const { foodLogId } = await createOne();
    const patch = await call(`/food-logs/${foodLogId}`, { method: 'PATCH', body: { localDate: today() } });
    assert.equal(patch.status, 409);
    assert.equal(patch.body?.code, 'foodLog/not-editable');
    const meal = await call(`/food-logs/${foodLogId}`, { method: 'PATCH', body: { mealSlot: 'dinner' } });
    assert.equal(meal.status, 200);
  });

  it('DELETE /blend-logs exige token', async () => {
    const result = await call(`/blend-logs/${new mongoose.Types.ObjectId().toHexString()}`, { method: 'DELETE', auth: false });
    assert.equal(result.status, 401);
  });
});

describe('CP-N1.2 — conciliação (ensureFoodLogForBlend e o job)', () => {
  function insertBlendOnly(overrides: Record<string, unknown> = {}) {
    const createdAt = (overrides.createdAt as Date | undefined) ?? new Date();
    const doc = {
      _id: mongoose.Types.ObjectId.createFromTime(Math.floor(createdAt.getTime() / 1000)),
      userId: user._id,
      ...OLD_BUILD_BLEND,
      blendiModel: 'Lite',
      clientRequestId: randomUUID(),
      // Todo blend novo tem o dia gravado (o do aparelho; aqui, o do createdAt em SP).
      localDate: toLocalDate(createdAt, SP),
      createdAt,
      ...overrides,
    };
    db.blendLogs.push(doc);
    return doc;
  }

  it('cria o que falta (dia gravado; refeição pela hora do createdAt) e não duplica', async () => {
    // 02:30 UTC de 08/12 = 23:30 de 07/12 em SP → ceia (supper) de 07/12.
    const blend = insertBlendOnly({ createdAt: new Date('2026-12-08T02:30:00Z') });
    const owner = db.users[0] as unknown as Parameters<ServiceModule['ensureFoodLogForBlend']>[1];
    assert.deepEqual(await service.ensureFoodLogForBlend(blend, owner), { created: true });
    assert.deepEqual(await service.ensureFoodLogForBlend(blend, owner), { created: false });
    assert.equal(db.foodLogs.length, 1);
    const foodLog = db.foodLogs[0] as Record<string, unknown>;
    assert.equal(foodLog.localDate, '2026-12-07');
    assert.equal(foodLog.mealSlot, 'supper');
    assert.equal(foodLog.source, 'blend');
    assert.equal(foodLog.clientRequestId, blend.clientRequestId);
  });

  it('CP-N1.5: blend sem localDate (dado de teste antigo) é ignorado — nenhum registro, nenhum dia', async () => {
    const blend = insertBlendOnly({ localDate: undefined, clientRequestId: undefined, createdAt: new Date('2026-12-08T02:30:00Z') });
    const owner = db.users[0] as unknown as Parameters<ServiceModule['ensureFoodLogForBlend']>[1];
    assert.deepEqual(await service.ensureFoodLogForBlend(blend, owner), { created: false });
    assert.equal(db.foodLogs.length, 0);
    assert.equal(db.activityDays.length, 0);
  });

  it('blend com localDate e porção: usa o dia do blend e a parte bebida', async () => {
    const clientRequestId = randomUUID();
    const blend = insertBlendOnly({ localDate: '2026-12-01', portionFraction: 0.25, clientRequestId });
    const owner = db.users[0] as unknown as Parameters<ServiceModule['ensureFoodLogForBlend']>[1];
    await service.ensureFoodLogForBlend(blend, owner);
    const foodLog = db.foodLogs[0] as Record<string, unknown>;
    assert.equal(foodLog.localDate, '2026-12-01');
    assert.equal((foodLog.totals as Record<string, number>).calories, 96.8);
    assert.equal(foodLog.clientRequestId, clientRequestId);
  });

  it('job: só os blends das últimas 48 h sem registro; contagens no log, sem receita nem macros', async () => {
    const now = new Date();
    await postBlend(newBlend()); // já tem registro
    insertBlendOnly({ createdAt: new Date(now.getTime() - 60 * 60 * 1000) }); // falta
    insertBlendOnly({ createdAt: new Date(now.getTime() - 47 * 60 * 60 * 1000) }); // falta
    insertBlendOnly({ createdAt: new Date(now.getTime() - 72 * 60 * 60 * 1000) }); // fora da janela
    insertBlendOnly({ userId: new mongoose.Types.ObjectId() }); // conta que não existe → falha
    logged.length = 0;

    await jobs.runBlendFoodLogReconcileJob(now);

    assert.equal(db.foodLogs.length, 3);
    const line = logged.find(entry => entry.includes('nutrition/blend-reconcile'));
    assert.ok(line, 'linha do resumo');
    assert.match(line, /"checked":4/);
    assert.match(line, /"missing":3/);
    assert.match(line, /"created":2/);
    assert.match(line, /"failed":1/);

    // Rodar de novo não cria nada.
    await jobs.runBlendFoodLogReconcileJob(now);
    assert.equal(db.foodLogs.length, 3);
  });

  it('horário do job: 1×/dia às 07:17 UTC', () => {
    assert.equal(jobs.BLEND_FOODLOG_RECONCILE_CRON_EXPRESSION, '17 7 * * *');
    assert.equal(jobs.BLEND_FOODLOG_RECONCILE_JOB_NAME, 'blend-foodlog-reconcile');
  });
});

describe('CP-N1.2 — nada de receita, macros ou id nos logs', () => {
  afterEach(() => {
    const leaks = logged.filter(line =>
      [SECRET_RECIPE, '"calories"', '"protein"', '"carbs"', '"fat"', String(user._id)].some(secret => line.includes(secret))
    );
    assert.deepEqual(leaks, []);
  });

  it('criação, reenvio, erro de validação, teto, falha forçada e apagar', async () => {
    const body = newBlend();
    await postBlend(body);
    await postBlend(body);
    await postBlend(newBlend({ calories: -1 }));
    await postBlend(OLD_BUILD_BLEND);
    // Erro de validação REAL do Mongoose (a mensagem crua traz o nome da receita).
    const failure = new mongoose.Error.ValidationError();
    failure.addError(
      'items.0.name',
      new mongoose.Error.ValidatorError({ message: `Path \`name\` (\`${SECRET_RECIPE}\`) is too long`, path: 'items.0.name', value: SECRET_RECIPE })
    );
    assert.ok(failure.message.includes(SECRET_RECIPE));
    db.failNextFoodLogCreate = failure;
    await postBlend(newBlend());
    for (let index = 0; index < DAILY_FOOD_LOG_MAX; index += 1) insertManual(today());
    await postBlend(newBlend());
    const blendId = String((db.blendLogs[0] as Record<string, unknown>)._id);
    await call(`/blend-logs/${blendId}`, { method: 'DELETE' });
  });
});

describe('CP-N2.2a — favorito certo e BLENDi Burst', () => {
  it('blend com fromFavoriteId conta a missão "blend de favorito"; o mesmo blend sem ele (receita comum) não', async () => {
    assert.equal((await postBlend(newBlend({ fromFavoriteId: 'fav-1' }))).status, 201);
    assert.deepEqual(missionCalls.filter(type => type === 'makeBlendFromFavorite'), ['makeBlendFromFavorite']);

    missionCalls.length = 0;
    // O app limpa o favorito quando chega uma receita que não é favorita: o
    // blend seguinte vai sem o campo.
    assert.equal((await postBlend(newBlend())).status, 201);
    assert.deepEqual(missionCalls, ['makeBlend']);
    assert.equal(db.blendLogs.at(-1)?.fromFavoriteId, undefined);
  });

  it('blendiModel Burst é aceito e gravado', async () => {
    const result = await postBlend(newBlend({ blendiModel: 'Burst' }));
    assert.equal(result.status, 201);
    assert.equal(db.blendLogs.at(-1)?.blendiModel, 'Burst');
    assert.equal(((result.body?.data as { log: { blendiModel: string } }).log).blendiModel, 'Burst');
  });
});
