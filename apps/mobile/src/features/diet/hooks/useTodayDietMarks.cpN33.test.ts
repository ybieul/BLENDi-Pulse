// CP-N3.3 (Tarefa 8) — Marcações de hoje para o aviso do editor:
//   • getDietDay (api/dietMealLog.service — a leitura única do dia): GET /diet-plan/day?date=, resposta conferida pelo schema;
//     404 dietPlan/not-found → null; formato errado → erro genérico;
//   • todayDietMarksFromDay / isDietMealMarkedToday / isDietOptionMarkedToday:
//     refeição marcada (comi, pulei, comi diferente, órfã) e opção marcada só
//     quando mark.optionId é ela.

jest.mock('../../../config/api', () => {
  const axiosModule = jest.requireActual<typeof import('axios')>('axios');
  return { api: axiosModule.default.create() };
});

import { AxiosError, type AxiosAdapter, type InternalAxiosRequestConfig } from 'axios';
import { DIET_DEFAULT_DAY_TYPE_ID, DIET_PLAN_ERROR_CODES, type DietDayResponse } from '@blendi/shared';

import { api } from '../../../config/api';
import { getDietDay as fetchDietDay } from '../api/dietMealLog.service';
import { DietServiceError } from '../api/dietServiceError';
import { dietDayQueryKey, isDietMealMarkedToday, isDietOptionMarkedToday, todayDietMarksFromDay } from './useTodayDietMarks';

const TODAY = '2026-12-16' as DietDayResponse['localDate'];
const STAMP = '2026-12-16T12:00:00.000Z';
const TOTALS = { calories: 500, protein: 30, carbs: 50, fat: 15 };

function mark(optionId: string | null, status: 'eaten' | 'skipped' | 'deviated' = 'eaten') {
  return {
    foodLogId: 'l'.repeat(24),
    status,
    optionId,
    portionFraction: status === 'eaten' ? 1 : null,
    totals: TOTALS,
    mealSlot: 'lunch' as const,
    clientRequestId: `req-${optionId ?? 'none'}`,
    updatedAt: STAMP,
  };
}

function meal(id: string, markValue: ReturnType<typeof mark> | null) {
  return {
    id,
    name: 'Refeição',
    time: null,
    mealSlot: 'lunch' as const,
    inDayType: true,
    referenceOptionId: `${id}-a`,
    lastEatenOptionId: null,
    tapOptionId: `${id}-a`,
    options: [
      { id: `${id}-a`, label: 'a' as const, totals: TOTALS, totalsSource: 'totals' as const, markable: true },
      { id: `${id}-b`, label: 'b' as const, totals: TOTALS, totalsSource: 'totals' as const, markable: true },
    ],
    mark: markValue,
  };
}

function day(): DietDayResponse {
  return {
    localDate: TODAY,
    dietPlan: { id: 'd'.repeat(24), version: 2, revision: 5, activeFrom: TODAY, activeTo: null, status: 'active' },
    dayTypeId: DIET_DEFAULT_DAY_TYPE_ID,
    isPro: true,
    meals: [
      meal('eaten', mark('eaten-b')),
      meal('skipped', mark(null, 'skipped')),
      meal('deviated', mark(null, 'deviated')),
      meal('open', null),
    ],
    unmatchedMarks: [{ ...mark('gone-a'), mealId: 'gone' }],
  };
}

describe('CP-N3.3 — marcações de hoje (puras)', () => {
  const marks = todayDietMarksFromDay(day());

  it('refeição com qualquer marcação (comi, pulei, comi diferente, órfã) conta como marcada', () => {
    for (const id of ['eaten', 'skipped', 'deviated', 'gone']) expect(isDietMealMarkedToday(marks, id)).toBe(true);
    expect(isDietMealMarkedToday(marks, 'open')).toBe(false);
    expect(isDietMealMarkedToday(marks, 'nova')).toBe(false);
  });

  it('opção só conta quando a marcação é dela', () => {
    expect(isDietOptionMarkedToday(marks, 'eaten', 'eaten-b')).toBe(true);
    expect(isDietOptionMarkedToday(marks, 'eaten', 'eaten-a')).toBe(false);
    expect(isDietOptionMarkedToday(marks, 'skipped', 'skipped-a')).toBe(false);
    expect(isDietOptionMarkedToday(marks, 'open', 'open-a')).toBe(false);
    expect(isDietOptionMarkedToday(marks, 'gone', 'gone-a')).toBe(true);
  });

  it('sem dado (null/undefined) → nada marcado (não bloqueia)', () => {
    expect(todayDietMarksFromDay(null).size).toBe(0);
    expect(todayDietMarksFromDay(undefined).size).toBe(0);
  });

  it('chave ["dietPlan","day",date]', () => {
    expect(dietDayQueryKey(TODAY)).toEqual(['dietPlan', 'day', TODAY]);
  });
});

describe('CP-N3.3 — getDietDay', () => {
  let reply: { status: number; data?: unknown } = { status: 200 };
  let lastConfig: InternalAxiosRequestConfig | null = null;
  const adapter: AxiosAdapter = config =>
    Promise.resolve().then(() => {
      lastConfig = config;
      const response = { status: reply.status, statusText: '', headers: {}, config, data: reply.data };
      if (reply.status >= 400) throw new AxiosError('fail', 'ERR_BAD_REQUEST', config, {}, response);
      return response;
    });
  beforeAll(() => {
    api.defaults.adapter = adapter;
  });

  it('200 → o dia conferido pelo schema, com a data pedida', async () => {
    reply = { status: 200, data: { success: true, data: { day: day() } } };
    const result = await fetchDietDay(TODAY);
    expect(lastConfig?.url).toBe('/diet-plan/day');
    expect(lastConfig?.params).toEqual({ date: TODAY });
    expect(result?.meals.map(item => item.id)).toEqual(['eaten', 'skipped', 'deviated', 'open']);
  });

  it('404 dietPlan/not-found → null (sem dieta no dia)', async () => {
    reply = { status: 404, data: { success: false, code: DIET_PLAN_ERROR_CODES.notFound, data: { revision: 3 } } };
    await expect(fetchDietDay(TODAY)).resolves.toBeNull();
  });

  it('formato errado → DietServiceError genérico (sem dado da resposta na mensagem)', async () => {
    reply = { status: 200, data: { success: true, data: { day: { localDate: TODAY, meals: 'Almoço secreto' } } } };
    const error = await fetchDietDay(TODAY).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(DietServiceError);
    expect((error as Error).message).not.toContain('Almoço');
  });

  it('outro erro continua erro', async () => {
    reply = { status: 500, data: { success: false, code: 'server/internal' } };
    await expect(fetchDietDay(TODAY)).rejects.toBeInstanceOf(DietServiceError);
  });
});
