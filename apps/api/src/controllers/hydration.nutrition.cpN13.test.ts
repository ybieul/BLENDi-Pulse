// CP-N1.3 — Água no diário e /nutrition com água e suplementos (servidor
// Express real com o errorHandler; HydrationLog, SupplementLog, FoodLog,
// DailyTarget e User em memória; XP e missões simulados):
// • mesma meta de carbo e água no perfil, no /nutrition e no /hydration-logs
//   para uma conta sem carbo salvo;
// • água: reenvio do mesmo id → 1 registro e 200 sem efeitos repetidos;
//   build antigo → hoje; localDate fora da janela → 400; dia certo em SP e
//   Auckland; /today e /history pelo localDate gravado;
// • /nutrition/day e /history com água e suplementos (uma consulta agregada
//   por coleção no histórico), conferidos com os schemas do shared;
// • nenhuma quantidade de água nos logs.
// Rodar com: pnpm --filter @blendi/api test
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, afterEach, before, beforeEach, describe, it, mock } from 'node:test';

import {
  addDays,
  nutritionDaySchema,
  nutritionHistorySchema,
  nutritionTargetsSchema,
  resolveDailyTargets,
  todayLocalDate,
  type LocalDate,
} from '@blendi/shared';
import express from 'express';
import mongoose from 'mongoose';

import { installNutritionFakes, type FakeDb } from '../services/nutritionTestFakes';

// ─── XP e missões simulados (antes de importar o controller) ─────────────────

const xpCalls: string[] = [];
const awardedXpKeys = new Set<string>();
const missionCalls: string[] = [];

mock.module('../services/xp.service', {
  namedExports: {
    // CP-N1.4b — tirar XP (fora do escopo deste teste).
    revokeXP: async () => ({ revoked: false, amount: 0, newTotalXP: 0 }),
    // CP-N2.3: como o real (chave única userId+tipo+dia no XPLog): a mesma
    // meta no mesmo dia não dá XP duas vezes — o reenvio agora recalcula o dia.
    awardXP: async (userId: string, type: string, _timezone: string, _amount?: number, options?: { logDate?: string }) => {
      const key = `${userId}:${type}:${options?.logDate ?? ''}`;
      if (awardedXpKeys.has(key)) return { awarded: false, amount: 0, newTotalXP: 15, leveledUp: false, newLevel: null };
      awardedXpKeys.add(key);
      xpCalls.push(type);
      return { awarded: true, amount: 15, newTotalXP: 15, leveledUp: false, newLevel: null };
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
/** Quantidade "marcada": não pode aparecer em nenhum log. */
const SECRET_AMOUNT = 1737;

let db: FakeDb;
let server: Server;
let baseUrl: string;
const logged: string[] = [];
let generateAccessToken: (sub: string, email: string) => string;
let serializeUserProfile: typeof import('../utils/userProfile.utils.js').serializeUserProfile;

interface UserFixture {
  _id: mongoose.Types.ObjectId;
  timezone: string;
  goal: string;
  dailyCalorieTarget: number;
  dailyProteinTarget: number;
  dailyCarbTarget?: number;
  dailyFatTarget?: number;
  dailyHydrationTarget?: number;
  supplementStack?: Array<Record<string, unknown>>;
}

let user: UserFixture;
let token: string;

function addUser(overrides: Partial<UserFixture> = {}): { user: UserFixture; token: string } {
  const created: UserFixture = {
    _id: new mongoose.Types.ObjectId(),
    timezone: SP,
    goal: 'Muscle',
    dailyCalorieTarget: 2000,
    dailyProteinTarget: 150,
    ...overrides,
  };
  db.users.push({ ...created });
  return { user: created, token: generateAccessToken(String(created._id), 'cpn13@test.blendi.local') };
}

const today = (timezone = SP): LocalDate => todayLocalDate(timezone, new Date());

before(async () => {
  db = installNutritionFakes();
  for (const level of ['log', 'info', 'warn', 'error', 'debug'] as const) {
    mock.method(console, level, (...args: unknown[]) => {
      logged.push(args.map(arg => (typeof arg === 'string' ? arg : JSON.stringify(arg))).join(' '));
    });
  }
  const { configureLogger } = await import('../utils/logger.js');
  configureLogger({ minLevel: 'debug' });
  ({ generateAccessToken } = await import('../services/auth.service.js'));
  ({ serializeUserProfile } = await import('../utils/userProfile.utils.js'));
  const { hydrationLogsRouter } = await import('../routes/hydrationLogs.js');
  const { nutritionRouter } = await import('../routes/nutrition.js');
  const { errorHandler } = await import('../middlewares/errorHandler.js');

  const app = express();
  app.use(express.json({ limit: '1mb' }));
  app.use('/hydration-logs', hydrationLogsRouter);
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
  awardedXpKeys.clear();
  missionCalls.length = 0;
  ({ user, token } = addUser());
});

afterEach(() => {
  mock.timers.reset();
});

interface ApiResult {
  status: number;
  body: { success?: boolean; code?: string; errors?: unknown; data?: Record<string, unknown> } | null;
}

async function call(path: string, init: { method?: string; body?: unknown; auth?: string } = {}): Promise<ApiResult> {
  const headers: Record<string, string> = { Authorization: `Bearer ${init.auth ?? token}` };
  if (init.body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${baseUrl}${path}`, {
    method: init.method ?? 'GET',
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

const postWater = (body: unknown, auth?: string) => call('/hydration-logs', { method: 'POST', body, auth });

/** Registro de água gravado direto no banco falso (dia e hora escolhidos). */
function storeWater(localDate: string | undefined, amountMl: number, createdAt = new Date(), owner = user) {
  db.hydrationLogs.push({
    _id: new mongoose.Types.ObjectId(),
    userId: owner._id,
    amountMl,
    ...(localDate !== undefined && { localDate }),
    createdAt,
  });
}

// ─── Mesma meta em todas as respostas ────────────────────────────────────────

describe('CP-N1.3 — mesma meta de carbo e água em todas as respostas', () => {
  it('conta sem carbo, gordura e água salvos: perfil, /nutrition e /hydration-logs dizem o mesmo', async () => {
    const expected = resolveDailyTargets(user);
    assert.equal(expected.carbs, 199);
    assert.equal(expected.hydrationMl, 2500);

    const profile = serializeUserProfile(db.users[0] as never);
    assert.equal(profile.dailyCarbTarget, expected.carbs);
    assert.equal(profile.dailyFatTarget, expected.fat);
    assert.equal(profile.dailyHydrationTarget, expected.hydrationMl);

    const day = await call('/nutrition/day');
    assert.equal(day.status, 200);
    const parsedDay = nutritionDaySchema.parse(day.body?.data);
    assert.equal(parsedDay.targets.carbs, expected.carbs);
    assert.equal(parsedDay.targets.hydrationMl, expected.hydrationMl);
    assert.equal(parsedDay.hydration.targetMl, expected.hydrationMl);

    const targets = nutritionTargetsSchema.parse((await call('/nutrition/targets')).body?.data);
    assert.equal(targets.carbs, expected.carbs);

    const water = await call('/hydration-logs/today');
    assert.equal((water.body?.data as { goalMl: number }).goalMl, expected.hydrationMl);
  });

  it('meta gravada antes do CP-N1.3 com carbo null: derivada na leitura com as metas daquele dia', async () => {
    db.dailyTargets.push({
      userId: user._id,
      localDate: today(),
      calories: 1800,
      protein: 120,
      carbs: null,
      fat: 60,
      hydrationMl: 3000,
      goal: 'Muscle',
      source: 'user_profile',
    });
    const day = nutritionDaySchema.parse((await call('/nutrition/day')).body?.data);
    assert.equal(day.targets.resolution, 'day');
    // (1800 − 480 − 540) ÷ 4 = 195
    assert.equal(day.targets.carbs, 195);
    assert.equal(day.remaining.carbs, 195);
    assert.equal(db.dailyTargets[0]?.carbs, null, 'o documento antigo não é reescrito');
  });
});

// ─── Água no diário ──────────────────────────────────────────────────────────

describe('CP-N1.3 — POST /hydration-logs com id do envio e dia local', () => {
  it('reenvio do mesmo id (até em maiúsculas): 1 registro, 200 e nenhum efeito repetido (o dia é recalculado de novo, sem XP a mais)', async () => {
    const id = randomUUID();
    const first = await postWater({ amountMl: 2500, clientRequestId: id, localDate: today() });
    assert.equal(first.status, 201);
    assert.deepEqual(xpCalls, ['hydrationGoal']);
    assert.equal((first.body?.data as { xpAwarded: number }).xpAwarded, 15);

    const again = await postWater({ amountMl: 2500, clientRequestId: id.toUpperCase(), localDate: today() });
    assert.equal(again.status, 200);
    assert.equal(db.hydrationLogs.length, 1);
    assert.equal(db.hydrationLogs[0]?.clientRequestId, id.toLowerCase());
    assert.equal(db.hydrationLogs[0]?.localDate, today());
    assert.deepEqual(xpCalls, ['hydrationGoal'], 'XP não é pedido de novo');
    const data = again.body?.data as { log: { id: string }; totalMl: number; xpAwarded: number; goalMl: number };
    assert.equal(data.log.id, (first.body?.data as { log: { id: string } }).log.id);
    assert.equal(data.totalMl, 2500);
    assert.equal(data.xpAwarded, 0);
    assert.equal(data.goalMl, 2500);
  });

  it('dois envios iguais ao mesmo tempo: o índice único segura e os dois respondem o mesmo registro', async () => {
    const id = randomUUID();
    const [a, b] = await Promise.all([
      postWater({ amountMl: 300, clientRequestId: id }),
      postWater({ amountMl: 300, clientRequestId: id }),
    ]);
    assert.deepEqual([a.status, b.status].sort(), [200, 201]);
    assert.equal(db.hydrationLogs.length, 1);
  });

  it('build antigo (só amountMl ou corpo vazio): grava hoje no fuso da conta, sem proteção contra duplicar', async () => {
    assert.equal((await postWater({ amountMl: 300 })).status, 201);
    assert.equal((await postWater({ amountMl: 300 })).status, 201);
    assert.equal((await postWater({})).status, 201);
    assert.equal(db.hydrationLogs.length, 3);
    assert.ok(db.hydrationLogs.every(log => log.localDate === today() && log.clientRequestId === undefined));
    assert.equal(db.hydrationLogs[2]?.amountMl, 250, 'sem amountMl = o copo da ação rápida');
  });

  it('localDate fora da janela: 400 foodLog/date-out-of-window e nada gravado', async () => {
    for (const localDate of [addDays(today(), -31), addDays(today(), 2)]) {
      const result = await postWater({ amountMl: 300, clientRequestId: randomUUID(), localDate });
      assert.equal(result.status, 400, localDate);
      assert.equal(result.body?.code, 'foodLog/date-out-of-window');
    }
    assert.equal(db.hydrationLogs.length, 0);
    assert.deepEqual(xpCalls, []);
  });

  it('água de um dia passado (dentro da janela) grava no dia dele e não mexe na meta de hoje', async () => {
    // CP-N2.2a: anteontem, não ontem. Ontem antes das 12h locais ainda conta
    // (STREAK_GRACE_HOUR) e dá XP de verdade — com "ontem" o teste dependia da
    // hora em que rodava (falhava toda manhã). O caso de ontem está abaixo,
    // com relógio fixo.
    const dayBefore = addDays(today(), -2);
    const result = await postWater({ amountMl: 3000, clientRequestId: randomUUID(), localDate: dayBefore });
    assert.equal(result.status, 201);
    assert.equal(db.hydrationLogs[0]?.localDate, dayBefore);
    assert.equal((result.body?.data as { totalMl: number }).totalMl, 0, 'o total da resposta é o de hoje');
    assert.deepEqual(xpCalls, []);
    assert.deepEqual(missionCalls, []);
  });

  it('água de ontem: às 11h locais dá XP de meta de água (tolerância do meio-dia); às 13h não dá', async () => {
    // 08/12 em SP (UTC−3): 14:00 UTC = 11:00 locais; 16:00 UTC = 13:00 locais.
    for (const [instant, expectedXp] of [
      ['2026-12-08T14:00:00Z', ['hydrationGoal']],
      ['2026-12-08T16:00:00Z', []],
    ] as const) {
      db.reset();
      xpCalls.length = 0;
      ({ user, token } = addUser());
      mock.timers.enable({ apis: ['Date'], now: new Date(instant) });
      const result = await postWater({ amountMl: 3000, clientRequestId: randomUUID(), localDate: '2026-12-07' });
      mock.timers.reset();
      assert.equal(result.status, 201, instant);
      assert.equal(db.hydrationLogs[0]?.localDate, '2026-12-07', instant);
      assert.deepEqual(xpCalls, expectedXp, instant);
    }
  });

  it('primeiro registro de água do dia grava a meta do dia (mesma regra do FoodLog)', async () => {
    await postWater({ amountMl: 300, clientRequestId: randomUUID() });
    assert.equal(db.dailyTargets.length, 1);
    assert.equal(db.dailyTargets[0]?.localDate, today());
    assert.equal(db.dailyTargets[0]?.carbs, 199);
  });

  it('dia certo em SP e em Auckland (mesmo instante do servidor)', async () => {
    // 2026-12-08 16:00 UTC = 13:00 de 08/12 em SP = 05:00 de 09/12 em Auckland.
    mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-08T16:00:00Z') });
    const sp = addUser({ timezone: SP });
    const akl = addUser({ timezone: AKL });
    assert.equal((await postWater({ amountMl: 300 }, sp.token)).status, 201);
    assert.equal((await postWater({ amountMl: 300 }, akl.token)).status, 201);
    const byOwner = (owner: UserFixture) => db.hydrationLogs.find(log => String(log.userId) === String(owner._id));
    assert.equal(byOwner(sp.user)?.localDate, '2026-12-08');
    assert.equal(byOwner(akl.user)?.localDate, '2026-12-09');
    // Auckland pode registrar "ontem" dela (08/12), que em SP ainda é hoje.
    const backdated = await postWater({ amountMl: 300, clientRequestId: randomUUID(), localDate: '2026-12-08' }, akl.token);
    assert.equal(backdated.status, 201);
  });

  it('validação: amountMl com a resposta de antes; id inválido com o campo', async () => {
    for (const amountMl of [0, 5001, 1.5, '300']) {
      const result = await postWater({ amountMl });
      assert.equal(result.status, 400);
      assert.equal(result.body?.code, 'validation/invalid-input');
      assert.deepEqual(result.body?.errors, [{ field: 'amountMl', message: 'errors.validation.integer' }]);
    }
    const badId = await postWater({ amountMl: 300, clientRequestId: 'nao-e-uuid' });
    assert.equal(badId.status, 400);
    assert.deepEqual(badId.body?.errors, [{ field: 'clientRequestId', message: 'errors.validation.invalid_option' }]);
    assert.equal(db.hydrationLogs.length, 0);
  });

  it('nenhuma quantidade de água nos logs', async () => {
    await postWater({ amountMl: SECRET_AMOUNT, clientRequestId: randomUUID() });
    await call('/hydration-logs/today');
    await call('/nutrition/day');
    assert.ok(!logged.some(line => line.includes(String(SECRET_AMOUNT))), logged.join('\n'));
  });
});

describe('CP-N1.3 — GET /hydration-logs/today e /history pelo localDate gravado', () => {
  it('/today soma o dia gravado, não o dia do createdAt', async () => {
    const yesterday = addDays(today(), -1);
    // Gravado ontem (createdAt) mas lançado para hoje: conta hoje.
    storeWater(today(), 400, new Date(Date.now() - 26 * 60 * 60 * 1000));
    // Gravado agora mas lançado para ontem: não conta hoje.
    storeWater(yesterday, 900);
    // Sem localDate (antes do backfill): fica de fora.
    storeWater(undefined, 700);
    const result = await call('/hydration-logs/today');
    const data = result.body?.data as { totalMl: number; goalMl: number; logs: Array<Record<string, unknown>> };
    assert.equal(data.totalMl, 400);
    assert.equal(data.logs.length, 1);
    // CP-N4.5: + loggedAt (a hora que vale; aditivo).
    assert.deepEqual(Object.keys(data.logs[0] ?? {}).sort(), ['amountMl', 'createdAt', 'id', 'loggedAt']);
  });

  it('/history: mesmo formato, dias pelo localDate, paginação e média do período', async () => {
    const day = (offset: number) => addDays(today(), offset);
    storeWater(day(0), 500);
    storeWater(day(-1), 1000);
    storeWater(day(-1), 250);
    storeWater(day(-5), 100); // fora do intervalo
    const result = await call(`/hydration-logs/history?from=${day(-2)}&to=${day(0)}&limit=2`);
    assert.equal(result.status, 200);
    const data = result.body?.data as {
      logs: unknown[];
      summary: { totalMl: number; averageDailyMl: number };
      dailyBreakdown: Array<{ date: string; totalMl: number }>;
      dailyHydrationTarget: number;
      total: number;
      page: number;
      totalPages: number;
    };
    assert.deepEqual(data.dailyBreakdown, [
      { date: day(0), totalMl: 500 },
      { date: day(-1), totalMl: 1250 },
      { date: day(-2), totalMl: 0 },
    ]);
    assert.deepEqual(data.summary, { totalMl: 1750, averageDailyMl: 583.33 });
    assert.equal(data.total, 3);
    assert.equal(data.logs.length, 2);
    assert.equal(data.totalPages, 2);
    assert.equal(data.dailyHydrationTarget, 2500);
  });
});

// ─── /nutrition com água e suplementos ───────────────────────────────────────

describe('CP-N1.3 — /nutrition/day e /history com água e suplementos', () => {
  function withStack(): void {
    ({ user, token } = addUser({
      dailyHydrationTarget: 2000,
      supplementStack: [
        { supplementId: 's1', name: 'Creatina', dosage: '1', dailyTargetCount: 2, isActive: true, order: 0, timing: 'morning' },
        { supplementId: 's2', name: 'Ômega', dosage: '2', isActive: true, order: 1, timing: 'evening' },
        { supplementId: 's3', name: 'Parado', dosage: '1', dailyTargetCount: 5, isActive: false, order: 2, timing: 'morning' },
      ],
    }));
  }

  function storeSupplement(logDate: string, supplementId: string, consumedCount?: number): void {
    db.supplementLogs.push({
      _id: new mongoose.Types.ObjectId(),
      userId: user._id,
      supplementId,
      supplementName: 'x',
      logDate,
      ...(consumedCount !== undefined && { consumedCount }),
      createdAt: new Date(),
    });
  }

  it('/day: água do dia (total, meta, quanto falta, meta batida) e doses tomadas × planejadas', async () => {
    withStack();
    storeWater(today(), 1200);
    storeWater(today(), 300);
    storeWater(addDays(today(), -1), 999);
    storeSupplement(today(), 's1', 2);
    storeSupplement(today(), 's2'); // registro antigo sem consumedCount = 1
    storeSupplement(addDays(today(), -1), 's1', 2);

    const result = await call('/nutrition/day');
    assert.equal(result.status, 200);
    const day = nutritionDaySchema.parse(result.body?.data);
    // CP-N2.1: entries (os registros do dia) conferidos nos testes do Diário.
    assert.deepEqual({ ...day.hydration, entries: undefined }, { totalMl: 1500, targetMl: 2000, remainingMl: 500, goalHit: false, entries: undefined });
    // planejado: 2 (dailyTargetCount) + 2 (dosage "2") — o inativo não conta.
    assert.deepEqual(day.supplements, { taken: 3, planned: 4 });

    storeWater(today(), 600);
    const hit = nutritionDaySchema.parse((await call('/nutrition/day')).body?.data);
    // CP-N2.1: entries (os registros do dia) conferidos nos testes do Diário.
    assert.deepEqual({ ...hit.hydration, entries: undefined }, { totalMl: 2100, targetMl: 2000, remainingMl: -100, goalHit: true, entries: undefined });
  });

  it('/day sem stack nem registros: zeros', async () => {
    const day = nutritionDaySchema.parse((await call('/nutrition/day')).body?.data);
    // CP-N2.1: entries (os registros do dia) conferidos nos testes do Diário.
    assert.deepEqual({ ...day.hydration, entries: undefined }, { totalMl: 0, targetMl: 2500, remainingMl: 2500, goalHit: false, entries: undefined });
    assert.deepEqual(day.supplements, { taken: 0, planned: 0 });
  });

  it('/history: água e doses por dia, média de água por dia registrado, uma consulta por coleção', async () => {
    withStack();
    const day = (offset: number) => addDays(today(), offset);
    storeWater(day(0), 1000);
    storeWater(day(-2), 500);
    storeWater(day(-2), 500);
    storeWater(day(-9), 4000); // fora do intervalo
    storeSupplement(day(0), 's1', 2);
    storeSupplement(day(-1), 's2', 1);

    const result = await call(`/nutrition/history?from=${day(-3)}&to=${day(0)}`);
    assert.equal(result.status, 200);
    const history = nutritionHistorySchema.parse(result.body?.data);
    const byDay = new Map(history.days.map(item => [item.localDate, item]));
    assert.equal(byDay.get(day(0))?.hydrationTotalMl, 1000);
    assert.equal(byDay.get(day(-2))?.hydrationTotalMl, 1000);
    assert.equal(byDay.get(day(-3))?.hydrationTotalMl, 0);
    assert.equal(byDay.get(day(0))?.supplementsTaken, 2);
    assert.equal(byDay.get(day(-1))?.supplementsTaken, 1);
    assert.deepEqual(history.summary.hydration, { loggedDays: 2, totalMl: 2000, averageDailyMl: 1000 });
    assert.equal(db.calls.hydrationAggregate, 1);
    // CP-N4.2: a 1ª leitura de um stack antigo (sem addedAt) faz UMA consulta
    // a mais (a data do primeiro registro de cada um) e grava; as seguintes, não.
    assert.equal(db.calls.supplementAggregate, 2);
    db.calls.hydrationAggregate = 0;
    db.calls.supplementAggregate = 0;
    assert.equal((await call(`/nutrition/history?from=${day(-3)}&to=${day(0)}`)).status, 200);
    assert.equal(db.calls.hydrationAggregate, 1);
    assert.equal(db.calls.supplementAggregate, 1);
  });

  it('/history sem água: média null', async () => {
    const result = await call(`/nutrition/history?from=${addDays(today(), -6)}&to=${today()}`);
    const history = nutritionHistorySchema.parse(result.body?.data);
    assert.deepEqual(history.summary.hydration, { loggedDays: 0, totalMl: 0, averageDailyMl: null });
  });
});
