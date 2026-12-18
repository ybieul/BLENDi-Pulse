// CP-N0.3a — Cota diária do Pulse AI com aiUsageResetDate ausente (achado A4
// do CP-N0.3). O perfil trocava o campo ausente por `new Date()`: parecia
// "hoje" para sempre, o reset nunca rodava e a cota (mensagens e prévia)
// nunca zerava. Agora ausente/nulo conta como "outro dia".
// Rodar com: pnpm --filter @blendi/api test
import assert from 'node:assert/strict';
import { before, beforeEach, describe, it, mock } from 'node:test';
import type { NextFunction, Request, Response } from 'express';

// ─── "Banco" em memória do usuário ───────────────────────────────────────────

interface FakeUserDoc {
  _id: string;
  timezone: string;
  dailyAiUsage?: number;
  dailyAiPreviewUsage?: number;
  aiUsageResetDate?: Date | null;
  isPro?: boolean;
  goal: string;
  locale: string;
  unitSystem: string;
  blendiModel: string;
  dailyProteinTarget: number;
  dailyCalorieTarget: number;
}

const USER_ID = 'user-cpN03a';
let userDoc: FakeUserDoc;
const updateOneCalls: Array<{ filter: Record<string, unknown>; update: Record<string, Record<string, unknown>> }> = [];

function chain(resolve: () => unknown) {
  const query: Record<string, unknown> = {};
  for (const method of ['select', 'sort', 'limit', 'lean']) query[method] = () => query;
  query.exec = async () => resolve();
  return query;
}

/** Semântica do MongoDB para o filtro de data: `null` casa com ausente ou nulo. */
function resetDateMatches(stored: Date | null | undefined, wanted: unknown): boolean {
  if (wanted === undefined) return true;
  if (wanted === null) return stored === undefined || stored === null;
  return stored instanceof Date && wanted instanceof Date && stored.getTime() === wanted.getTime();
}

// CP-N3.4 (item 15) — metas de HOJE no prompt: sem DailyTarget neste teste,
// valem as metas do perfil que o controller já resolveu (o fallback).
mock.module('../services/promptTargets.service', {
  namedExports: { todayTargetsForPrompt: async (_user: unknown, fallback: unknown) => fallback },
});
mock.module('../models/User', {
  namedExports: {
    UserModel: {
      findById: () => chain(() => ({ ...userDoc })),
      updateOne: (filter: Record<string, unknown>, update: Record<string, Record<string, unknown>>) => {
        updateOneCalls.push({ filter, update });
        return chain(() => {
          if (filter._id !== USER_ID || !resetDateMatches(userDoc.aiUsageResetDate, filter.aiUsageResetDate)) {
            return { matchedCount: 0 };
          }
          Object.assign(userDoc, update.$set ?? {});
          return { matchedCount: 1 };
        });
      },
    },
  },
});

mock.module('../models/BlendLog', { namedExports: { BlendLogModel: { find: () => chain(() => []) } } });
mock.module('../models/Conversation', { namedExports: { ConversationModel: {} } });
mock.module('../config/env', { namedExports: { env: { AI_PROVIDER: 'google', AI_MODEL: 'gemini-test' } } });
mock.module('../services/aiProvider.service', {
  namedExports: { AiProviderRequestError: class extends Error {}, callAi: async () => ({ content: '{}' }) },
});
mock.module('../services/cache.service', {
  namedExports: {
    generateCacheKey: () => 'k',
    getFromCache: async () => null,
    setInCache: async () => undefined,
    deleteFromCache: async () => undefined,
    invalidateUserCache: async () => 0,
  },
});
mock.module('../services/xp.service', { namedExports: { awardXP: async () => ({ awarded: false }) } });
mock.module('../services/missionProgress.service', { namedExports: { updateMissionProgress: async () => undefined } });

type ControllerModule = typeof import('./pulseAi.controller.js');
let getUsage: ControllerModule['getUsage'];
let isAiUsageFromToday: ControllerModule['isAiUsageFromToday'];

before(async () => {
  ({ getUsage, isAiUsageFromToday } = await import('./pulseAi.controller.js'));
});

async function callGetUsage(): Promise<{ status: number; body: { data?: { dailyAiUsage: number } } }> {
  let status = 0;
  let body: unknown;
  const res = {
    status(code: number) {
      status = code;
      return res;
    },
    json(payload: unknown) {
      body = payload;
      return res;
    },
  } as unknown as Response;
  let nextError: unknown;
  await getUsage({ user: { sub: USER_ID } } as unknown as Request, res, ((error: unknown) => {
    nextError = error;
  }) as NextFunction);
  if (nextError) throw nextError;
  return { status, body: body as { data?: { dailyAiUsage: number } } };
}

function baseUser(overrides: Partial<FakeUserDoc> = {}): FakeUserDoc {
  return {
    _id: USER_ID,
    timezone: 'America/Sao_Paulo',
    goal: 'muscle_gain',
    locale: 'pt-BR',
    unitSystem: 'metric',
    blendiModel: 'pro',
    dailyProteinTarget: 150,
    dailyCalorieTarget: 2400,
    isPro: false,
    ...overrides,
  };
}

describe('CP-N0.3a — isAiUsageFromToday', () => {
  const SP = 'America/Sao_Paulo';
  const now = new Date('2026-12-07T15:00:00Z'); // 12:00 em SP

  it('ausente ou nulo → não é de hoje', () => {
    assert.equal(isAiUsageFromToday(undefined, now, SP), false);
    assert.equal(isAiUsageFromToday(null, now, SP), false);
  });

  it('mesmo dia local → é de hoje; dia anterior → não é', () => {
    assert.equal(isAiUsageFromToday(new Date('2026-12-07T03:00:00Z'), now, SP), true); // 00:00 SP
    assert.equal(isAiUsageFromToday(new Date('2026-12-07T02:59:59Z'), now, SP), false); // 23:59 de ontem
  });
});

describe('CP-N0.3a — GET /pulse-ai/usage zera a cota do dia', () => {
  beforeEach(() => {
    updateOneCalls.length = 0;
  });

  it('campo ausente (conta antiga) → uso e prévia zeram e a data passa a ser gravada', async () => {
    userDoc = baseUser({ dailyAiUsage: 3, dailyAiPreviewUsage: 1 });
    delete userDoc.aiUsageResetDate;

    const { status, body } = await callGetUsage();

    assert.equal(status, 200);
    assert.equal(body.data?.dailyAiUsage, 0);
    assert.equal(userDoc.dailyAiPreviewUsage, 0);
    assert.ok((userDoc.aiUsageResetDate as unknown) instanceof Date);
    assert.equal(updateOneCalls[0]?.filter.aiUsageResetDate, null);
  });

  it('depois do reset, a contagem volta a valer no mesmo dia (sem novo reset)', async () => {
    userDoc = baseUser({ dailyAiUsage: 3 });
    delete userDoc.aiUsageResetDate;
    await callGetUsage();

    userDoc.dailyAiUsage = 2; // duas mensagens usadas depois do reset
    updateOneCalls.length = 0;
    const { body } = await callGetUsage();

    assert.equal(body.data?.dailyAiUsage, 2);
    assert.equal(updateOneCalls.length, 0);
  });

  it('campo nulo → também zera', async () => {
    userDoc = baseUser({ dailyAiUsage: 3, aiUsageResetDate: null });
    const { body } = await callGetUsage();
    assert.equal(body.data?.dailyAiUsage, 0);
  });

  it('mesmo dia → mantém o uso', async () => {
    userDoc = baseUser({ dailyAiUsage: 2, aiUsageResetDate: new Date() });
    const { body } = await callGetUsage();
    assert.equal(body.data?.dailyAiUsage, 2);
    assert.equal(updateOneCalls.length, 0);
  });

  it('outro dia → zera e grava a data nova (trava pela data antiga)', async () => {
    const yesterday = new Date(Date.now() - 30 * 60 * 60 * 1000);
    userDoc = baseUser({ dailyAiUsage: 3, dailyAiPreviewUsage: 1, aiUsageResetDate: yesterday });
    const { body } = await callGetUsage();
    assert.equal(body.data?.dailyAiUsage, 0);
    assert.equal(userDoc.dailyAiPreviewUsage, 0);
    assert.equal((updateOneCalls[0]?.filter.aiUsageResetDate as Date).getTime(), yesterday.getTime());
    assert.ok((userDoc.aiUsageResetDate as Date).getTime() > yesterday.getTime());
  });
});
