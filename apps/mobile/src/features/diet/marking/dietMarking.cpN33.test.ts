// CP-N3.3 — Núcleo da marcação no app (Tarefas 3, 4, 5, 7 e 8; M4, M5, M7):
//   • dia montado no aparelho pela dieta guardada (offline) e fora da versão
//     ativa → sem dia (marcar offline pede internet);
//   • grátis com referência B gravada: o toque marca A, B fica com cadeado;
//   • precedência da marcação: no ar > fila > servidor;
//   • marcar: offline → fila; offline fora da versão → "Precisa de internet";
//     pendente da mesma refeição é SUBSTITUÍDO; rede caiu no POST → fila com
//     o MESMO id; recusa definitiva sobe e nada vai para a fila;
//   • desmarcar pendente tira da fila sem DELETE; desmarcar do servidor
//     offline → "Precisa de internet";
//   • Desfazer: da fila (a substituída volta), 1ª marcação → DELETE,
//     substituição → reenvia o estado anterior (G3) com id novo;
//   • toque duplo (trava) e a cadeia serial (o Desfazer espera o POST);
//   • slot do pendente (Rodada 2): substituição mantém o slot; sem horário e
//     sem slot → hora do toque;
//   • eventos: meal_marked { option, on_time } / meal_skipped, sem nome;
//   • Meus alimentos: offline → fila (meal_logged { source }).

type MockStores = Map<string, Map<string, string>>;
function mockAllStores(): MockStores {
  const holder = globalThis as { __cpN33MarkStores?: MockStores };
  holder.__cpN33MarkStores ??= new Map();
  return holder.__cpN33MarkStores;
}

jest.mock('../../../config/storage', () => ({
  createAppStorage: (namespace: string) => {
    const store = () => {
      const stores = mockAllStores();
      if (!stores.has(namespace)) stores.set(namespace, new Map());
      return stores.get(namespace) as Map<string, string>;
    };
    return {
      getString: (key: string) => store().get(key),
      set: (key: string, value: string | number | boolean) => {
        store().set(key, String(value));
      },
      delete: (key: string) => {
        store().delete(key);
      },
    };
  },
}));
jest.mock('expo-crypto', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- factory do jest.mock não pode usar import
  const nodeCrypto = require('crypto') as typeof import('crypto');
  return { getRandomBytes: (count: number) => new Uint8Array(nodeCrypto.randomBytes(count)) };
});
jest.mock('../../../config/api', () => {
  const axiosModule = jest.requireActual<typeof import('axios')>('axios');
  return { api: axiosModule.default.create() };
});
jest.mock('../../../services/analytics.service', () => ({ trackEvent: jest.fn() }));
jest.mock('../../../services/timezone.service', () => ({ getDeviceTimezone: () => 'America/Sao_Paulo' }));
jest.mock('../../../services/nutrition.service', () => ({ deleteFoodLog: jest.fn(() => Promise.resolve()), getNutritionDay: jest.fn() }));
jest.mock('../../../utils/diaryInvalidation.utils', () => ({
  DIET_DAY_SUBKEY: 'day',
  invalidateAfterDiaryChange: jest.fn(() => Promise.resolve()),
}));
jest.mock('../../../utils/offlineSubmit.utils', () => ({ isOfflineNow: jest.fn(() => false) }));
jest.mock('../../../utils/queueSyncRequest.utils', () => ({ requestQueueSync: jest.fn() }));
jest.mock('../../../locales/i18n', () => ({ __esModule: true, default: { language: 'pt-BR', t: (key: string) => key } }));
jest.mock('../../../utils/toast.events', () => ({ showToast: jest.fn(), showPersistentToast: jest.fn() }));
jest.mock('../../../store/auth.store', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- factory do jest.mock não pode usar import
  const { create } = require('zustand') as typeof import('zustand');
  return { useAuthStore: create(() => ({ user: { id: 'user-A' } })) };
});

import { AxiosError, type AxiosAdapter } from 'axios';
import { QueryClient } from '@tanstack/react-query';
import {
  DIET_DEFAULT_DAY_TYPE_ID,
  DIET_PLAN_ERROR_CODES,
  type DietDayResponse,
  type DietPlanResponse,
  type FoodLogResponse,
  type LocalDate,
  type UserFoodResponse,
} from '@blendi/shared';

import { api } from '../../../config/api';
import { trackEvent } from '../../../services/analytics.service';
import { deleteFoodLog, getNutritionDay } from '../../../services/nutrition.service';
import { useAuthStore } from '../../../store/auth.store';
import { isOfflineNow } from '../../../utils/offlineSubmit.utils';
import { getPendingDietMeals, getPendingLogs, setPendingLogOwnerResolver } from '../../../utils/pendingBlends.utils';
import { DietServiceError } from '../api/dietServiceError';
import { dietQueryKeys } from '../hooks/dietQueryKeys';
import { buildDietDayView, buildLocalDietDay, findDayOption } from './dietDayView';
import { logUserFoodOrQueue } from './dietLogActions';
import {
  isDietMarkOfflineError,
  markDietMealOrQueue,
  pendingMarkSlot,
  trackDietMarkAction,
  settleLateDietMark,
  undoDietMark,
  unmarkDietMeal,
  type DietMarkRequest,
  type DietMarkTarget,
} from './dietMarkActions';
import { acquireDietTapLock, releaseDietTapLock, resetDietMarkStore, runDietMarkSerial } from './dietMarkStore';

const TODAY = '2026-12-16' as LocalDate;
const STAMP = '2026-12-16T12:00:00.000Z';
const TOTALS = { calories: 500, protein: 30, carbs: 50, fat: 15 };

function option(id: string, label: 'a' | 'b' | 'c') {
  return { id, label, items: null, declaredTotals: TOTALS, totals: TOTALS, totalsSource: 'totals' as const };
}

function planFixture(overrides: Partial<DietPlanResponse> = {}): DietPlanResponse {
  return {
    id: 'd'.repeat(24),
    version: 1,
    revision: 3,
    activeFrom: TODAY,
    activeTo: null,
    status: 'active',
    author: 'nutritionist',
    source: 'manual',
    format: 'meal_totals',
    declaredTargets: null,
    dayTypes: [{ id: DIET_DEFAULT_DAY_TYPE_ID, name: 'Todos os dias', weekdays: [], effectiveWeekdays: [1, 2, 3, 4, 5, 6, 7], declaredTargets: null }],
    meals: [
      {
        id: 'm1',
        name: 'Almoço',
        time: '12:00',
        mealSlot: null,
        dayTypeIds: [],
        // Referência B gravada quando a conta era Pro.
        referenceOptionId: 'o2',
        options: [option('o1', 'a'), option('o2', 'b')],
        totals: TOTALS,
      },
    ],
    dayTotals: [],
    unresolvedItems: [],
    hasArchivedFood: false,
    createdAt: STAMP,
    updatedAt: STAMP,
    ...overrides,
  };
}

function markedLog(overrides: Partial<FoodLogResponse> = {}): FoodLogResponse {
  return {
    id: 'l'.repeat(24),
    localDate: TODAY,
    mealSlot: 'lunch',
    source: 'diet_plan',
    status: 'eaten',
    items: [{ name: 'Almoço', calories: 500, protein: 30, carbs: 50, fat: 15 }],
    totals: TOTALS,
    clientRequestId: 'c'.repeat(8) + '-0000-4000-8000-' + 'c'.repeat(12),
    dietMealId: 'm1',
    dietOptionId: 'o1',
    portionFraction: 1,
    createdAt: STAMP,
    updatedAt: STAMP,
    ...overrides,
  } as FoodLogResponse;
}

const target: DietMarkTarget = { localDate: TODAY, mealId: 'm1', mealName: 'Almoço', mealSlot: 'lunch', mealTime: '12:00' };

function eatenRequest(overrides: Partial<DietMarkRequest> = {}): DietMarkRequest {
  return {
    target,
    action: { status: 'eaten', optionId: 'o1', optionLabel: 'a', portionFraction: 1 },
    totals: TOTALS,
    canQueue: true,
    markedAt: new Date(STAMP),
    ...overrides,
  };
}

// ─── Servidor falso ──────────────────────────────────────────────────────────

type Reply = { status: number; code?: string; data?: unknown } | 'network' | 'timeout';
let replies: Reply[] = [];
const sent: Array<{ url: string; body: Record<string, unknown> }> = [];

const adapter: AxiosAdapter = config =>
  Promise.resolve().then(() => {
    const body = JSON.parse(String(config.data ?? '{}')) as Record<string, unknown>;
    sent.push({ url: String(config.url), body });
    const reply = replies.shift() ?? { status: 201 };
    if (reply === 'network') throw new AxiosError('Network Error', 'ERR_NETWORK', config);
    if (reply === 'timeout') throw new AxiosError('timeout', 'ECONNABORTED', config);
    if (reply.status >= 400) {
      throw new AxiosError('fail', 'ERR_BAD_REQUEST', config, {}, {
        status: reply.status,
        statusText: '',
        headers: {},
        config,
        data: { success: false, code: reply.code },
      });
    }
    const data = reply.data ?? { foodLog: markedLog(), outcome: 'created', previous: null };
    return { status: reply.status, statusText: 'OK', headers: {}, config, data: { success: true, data } };
  });

let queryClient: QueryClient;

beforeAll(() => {
  api.defaults.adapter = adapter;
  setPendingLogOwnerResolver(() => useAuthStore.getState().user?.id);
});

beforeEach(() => {
  mockAllStores().clear();
  replies = [];
  sent.length = 0;
  queryClient = new QueryClient();
  resetDietMarkStore();
  jest.mocked(isOfflineNow).mockReturnValue(false);
  jest.mocked(trackEvent).mockClear();
  jest.mocked(deleteFoodLog).mockClear();
});

afterEach(() => {
  // Sem os timers de gc das entradas do cache (o jest não sairia).
  queryClient.clear();
});

// ─── Dia montado e precedência ───────────────────────────────────────────────

describe('CP-N3.3 — dia da dieta no aparelho', () => {
  it('grátis com referência B: o toque marca A e B fica com cadeado (Tarefa 8)', () => {
    const day = buildLocalDietDay(planFixture(), TODAY, false) as DietDayResponse;
    const view = buildDietDayView({ day, source: 'local', pending: [], sending: new Map() });
    const meal = view.meals[0];
    expect(meal.tapOption?.id).toBe('o1');
    expect(findDayOption(meal.meal, 'o2')?.markable).toBe(false);
    // No Pro, a referência B vale.
    const pro = buildDietDayView({ day: buildLocalDietDay(planFixture(), TODAY, true) as DietDayResponse, source: 'local', pending: [], sending: new Map() });
    expect(pro.meals[0].tapOption?.id).toBe('o2');
  });

  it('marcações do Diário guardado entram no dia; fora da versão ativa → sem dia (M7)', () => {
    const day = buildLocalDietDay(planFixture(), TODAY, true, [markedLog()]) as DietDayResponse;
    expect(day.meals[0].mark?.foodLogId).toBe(markedLog().id);
    expect(buildLocalDietDay(planFixture({ activeFrom: '2026-12-17' as LocalDate }), TODAY, true)).toBeNull();
    expect(buildLocalDietDay(planFixture({ activeTo: TODAY }), TODAY, true)).toBeNull();
  });

  it('precedência: no ar > fila > servidor', async () => {
    const day = buildLocalDietDay(planFixture(), TODAY, true, [markedLog()]) as DietDayResponse;
    jest.mocked(isOfflineNow).mockReturnValue(true);
    await markDietMealOrQueue(eatenRequest({ action: { status: 'skipped' }, totals: { calories: 0, protein: 0, carbs: 0, fat: 0 } }), { queryClient });
    const queued = buildDietDayView({ day, source: 'local', pending: getPendingLogs(), sending: new Map() });
    expect(queued.meals[0].mark).toMatchObject({ phase: 'queued', status: 'skipped', foodLogId: markedLog().id });
    const sending = buildDietDayView({
      day,
      source: 'local',
      pending: getPendingLogs(),
      sending: new Map([[`${TODAY}|m1`, { status: 'eaten' as const, optionId: 'o2', portionFraction: 0.5, totals: TOTALS }]]),
    });
    expect(sending.meals[0].mark).toMatchObject({ phase: 'sending', optionId: 'o2' });
    expect(sending.meals[0].serverMark?.foodLogId).toBe(markedLog().id);
  });
});

// ─── Marcar ──────────────────────────────────────────────────────────────────

describe('CP-N3.3 — markDietMealOrQueue', () => {
  it('offline: vai para a fila com optionId explícito e clientMarkedAt', async () => {
    jest.mocked(isOfflineNow).mockReturnValue(true);
    const outcome = await markDietMealOrQueue(eatenRequest(), { queryClient });
    expect(outcome.status).toBe('queued');
    const [item] = getPendingDietMeals(TODAY, 'm1');
    expect(item.body).toMatchObject({ status: 'eaten', optionId: 'o1', portionFraction: 1, clientMarkedAt: STAMP });
    expect(item.preview.totals).toEqual(TOTALS);
    expect(sent).toHaveLength(0);
  });

  it('offline fora da versão ativa (canQueue false): "Precisa de internet", nada na fila', async () => {
    jest.mocked(isOfflineNow).mockReturnValue(true);
    const error = await markDietMealOrQueue(eatenRequest({ canQueue: false }), { queryClient }).catch((caught: unknown) => caught);
    expect(isDietMarkOfflineError(error)).toBe(true);
    expect(getPendingLogs()).toHaveLength(0);
  });

  it('pendente da mesma refeição é SUBSTITUÍDO (uma marcação por refeição/dia)', async () => {
    jest.mocked(isOfflineNow).mockReturnValue(true);
    await markDietMealOrQueue(eatenRequest(), { queryClient });
    const second = await markDietMealOrQueue(
      eatenRequest({ action: { status: 'eaten', optionId: 'o2', optionLabel: 'b', portionFraction: 0.5 }, markedAt: new Date('2026-12-16T12:05:00.000Z') }),
      { queryClient },
    );
    expect(second.status === 'queued' && second.replaced).toHaveLength(1);
    const pending = getPendingDietMeals(TODAY, 'm1');
    expect(pending).toHaveLength(1);
    expect(pending[0].body).toMatchObject({ optionId: 'o2', portionFraction: 0.5 });
  });

  it('com internet e pendente esperando: a nova também passa pela fila (ordem)', async () => {
    jest.mocked(isOfflineNow).mockReturnValue(true);
    await markDietMealOrQueue(eatenRequest(), { queryClient });
    jest.mocked(isOfflineNow).mockReturnValue(false);
    const outcome = await markDietMealOrQueue(eatenRequest({ action: { status: 'skipped' } }), { queryClient });
    expect(outcome.status).toBe('queued');
    expect(sent).toHaveLength(0);
    expect(getPendingDietMeals(TODAY, 'm1')).toHaveLength(1);
  });

  it('rede caiu no POST: fila com o MESMO clientRequestId', async () => {
    replies = ['network'];
    const outcome = await markDietMealOrQueue(eatenRequest(), { queryClient });
    expect(outcome.status).toBe('queued');
    expect(getPendingDietMeals(TODAY, 'm1')[0].clientRequestId).toBe(String(sent[0].body.clientRequestId));
    expect(sent[0].url).toBe('/diet-plan/meals/m1/log');
  });

  it('recusa definitiva (refeição fora da versão do dia): o erro sobe e nada vai para a fila', async () => {
    replies = [{ status: 404, code: DIET_PLAN_ERROR_CODES.mealNotFound }];
    const error = await markDietMealOrQueue(eatenRequest(), { queryClient }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(DietServiceError);
    expect((error as DietServiceError).hasCode(DIET_PLAN_ERROR_CODES.mealNotFound)).toBe(true);
    expect(getPendingLogs()).toHaveLength(0);
  });

  it('gravado: a marcação entra no dia guardado antes do refetch', async () => {
    const day = buildLocalDietDay(planFixture(), TODAY, true) as DietDayResponse;
    queryClient.setQueryData(dietQueryKeys.dietDay(TODAY), day);
    const outcome = await markDietMealOrQueue(eatenRequest(), { queryClient });
    expect(outcome.status).toBe('saved');
    const cached = queryClient.getQueryData<DietDayResponse>(dietQueryKeys.dietDay(TODAY));
    expect(cached?.meals[0].mark).toMatchObject({ foodLogId: markedLog().id, optionId: 'o1' });
  });
});

// ─── Slot do pendente (Rodada 2) ─────────────────────────────────────────────

describe('CP-N3.3 — slot da marcação na fila', () => {
  it('substituição mantém o slot do pendente anterior; depois o da marcação do servidor', async () => {
    jest.mocked(isOfflineNow).mockReturnValue(true);
    await markDietMealOrQueue(eatenRequest({ target: { ...target, mealSlot: 'dinner' } }), { queryClient });
    expect(pendingMarkSlot({ ...target, mealSlot: 'lunch' }, new Date(STAMP))).toBe('dinner');
    expect(pendingMarkSlot({ ...target, mealId: 'm2', markedSlot: 'afternoon_snack' }, new Date(STAMP))).toBe('afternoon_snack');
  });

  it('refeição sem horário e sem slot: hora local do toque', () => {
    const noTime = { ...target, mealId: 'm9', mealTime: null, mealSlot: 'other' as const, slotFromTapHour: true };
    // 12:00Z = 09:00 em São Paulo → café da manhã.
    expect(pendingMarkSlot(noTime, new Date('2026-12-16T12:00:00.000Z'))).toBe('breakfast');
    expect(pendingMarkSlot({ ...noTime, slotFromTapHour: false }, new Date(STAMP))).toBe('other');
  });
});

// ─── Desmarcar e Desfazer ────────────────────────────────────────────────────

describe('CP-N3.3 — desmarcar e Desfazer', () => {
  it('desmarcar pendente: sai da fila, sem DELETE', async () => {
    jest.mocked(isOfflineNow).mockReturnValue(true);
    await markDietMealOrQueue(eatenRequest(), { queryClient });
    await unmarkDietMeal({ localDate: TODAY, mealId: 'm1', serverFoodLogId: null }, { queryClient });
    expect(getPendingLogs()).toHaveLength(0);
    expect(deleteFoodLog).not.toHaveBeenCalled();
  });

  it('desmarcar a marcação do servidor offline: "Precisa de internet" e a fila não muda', async () => {
    jest.mocked(isOfflineNow).mockReturnValue(true);
    await markDietMealOrQueue(eatenRequest(), { queryClient });
    const error = await unmarkDietMeal({ localDate: TODAY, mealId: 'm1', serverFoodLogId: 'x'.repeat(24) }, { queryClient }).catch(
      (caught: unknown) => caught,
    );
    expect(isDietMarkOfflineError(error)).toBe(true);
    expect(getPendingDietMeals(TODAY, 'm1')).toHaveLength(1);
  });

  it('Desfazer de marcação da fila: sai, e a que ela substituiu volta', async () => {
    jest.mocked(isOfflineNow).mockReturnValue(true);
    const first = await markDietMealOrQueue(eatenRequest(), { queryClient });
    const request = eatenRequest({ action: { status: 'skipped' } });
    const second = await markDietMealOrQueue(request, { queryClient });
    await undoDietMark({ request, outcome: second }, { queryClient });
    const pending = getPendingDietMeals(TODAY, 'm1');
    expect(pending.map(item => item.clientRequestId)).toEqual([first.status === 'queued' ? first.item.clientRequestId : '']);
  });

  it('Desfazer da 1ª marcação gravada → DELETE pelo id', async () => {
    const request = eatenRequest();
    const outcome = await markDietMealOrQueue(request, { queryClient });
    await undoDietMark({ request, outcome }, { queryClient });
    expect(deleteFoodLog).toHaveBeenCalledWith(markedLog().id);
  });

  it('Desfazer de SUBSTITUIÇÃO (G3): reenvia o estado anterior com id novo, sem DELETE', async () => {
    const previous = markedLog({ dietOptionId: 'o1', portionFraction: 0.5, mealSlot: 'lunch' });
    replies = [{ status: 200, data: { foodLog: markedLog({ status: 'skipped', dietOptionId: null }), outcome: 'replaced', previous } }];
    const request = eatenRequest({ action: { status: 'skipped' } });
    const outcome = await markDietMealOrQueue(request, { queryClient });
    await undoDietMark({ request, outcome }, { queryClient });
    expect(sent).toHaveLength(2);
    expect(sent[1].body).toMatchObject({ status: 'eaten', optionId: 'o1', portionFraction: 0.5 });
    expect(sent[1].body.clientRequestId).not.toBe(sent[0].body.clientRequestId);
    expect(deleteFoodLog).not.toHaveBeenCalled();
  });

  it('Desfazer de "comi diferente" substituído volta com os itens (G3)', async () => {
    const previous = markedLog({
      status: 'deviated',
      dietOptionId: 'o1',
      portionFraction: null,
      items: [{ name: 'Pão', calories: 100, protein: 3, carbs: 20, fat: 1 }],
      totals: { calories: 100, protein: 3, carbs: 20, fat: 1 },
    } as Partial<FoodLogResponse>);
    replies = [{ status: 200, data: { foodLog: markedLog(), outcome: 'replaced', previous } }];
    const request = eatenRequest();
    const outcome = await markDietMealOrQueue(request, { queryClient });
    await undoDietMark({ request, outcome }, { queryClient });
    expect(sent[1].body).toMatchObject({ status: 'deviated', items: [{ kind: 'total', name: 'Pão', calories: 100 }] });
  });

  it('o Desfazer espera o POST no ar (cadeia serial por refeição/dia)', async () => {
    const order: string[] = [];
    let release: () => void = () => undefined;
    const first = runDietMarkSerial(`${TODAY}|m1`, () => new Promise<void>(resolve => (release = () => resolve()))).then(() => order.push('post'));
    const undo = runDietMarkSerial(`${TODAY}|m1`, () => Promise.resolve()).then(() => order.push('undo'));
    await Promise.resolve();
    expect(order).toEqual([]);
    release();
    await Promise.all([first, undo]);
    expect(order).toEqual(['post', 'undo']);
  });

  it('toque duplo: a trava segura o segundo até soltar', () => {
    expect(acquireDietTapLock('k')).toBe(true);
    expect(acquireDietTapLock('k')).toBe(false);
    releaseDietTapLock('k');
    expect(acquireDietTapLock('k')).toBe(true);
  });
});

// ─── Eventos e Meus alimentos ────────────────────────────────────────────────

describe('CP-N3.3 — eventos e registrar Meus alimentos', () => {
  it('meal_marked { option, on_time } / meal_skipped / deviated → other — sem nome nem valor', () => {
    trackDietMarkAction(eatenRequest(), new Date('2026-12-16T15:30:00.000Z'));
    trackDietMarkAction(eatenRequest({ action: { status: 'skipped' } }), new Date(STAMP));
    trackDietMarkAction(eatenRequest({ action: { status: 'deviated', optionId: 'o1', items: [] } }), new Date('2026-12-16T18:00:00.000Z'));
    expect(jest.mocked(trackEvent).mock.calls).toEqual([
      ['meal_marked', { option: 'a', on_time: true }],
      ['meal_skipped', {}],
      ['meal_marked', { option: 'other', on_time: false }],
    ]);
  });

  it('auditoria: comi sem letra de opção conhecida → meal_marked { option: other } (não some da métrica)', () => {
    trackDietMarkAction(
      eatenRequest({ action: { status: 'eaten', optionId: 'o-old', optionLabel: null, portionFraction: 1 } }),
      new Date('2026-12-16T15:30:00.000Z'),
    );
    expect(jest.mocked(trackEvent).mock.calls).toEqual([['meal_marked', { option: 'other', on_time: true }]]);
  });

  it('logUserFoodOrQueue offline: fila com o preview do aparelho e meal_logged { source }', async () => {
    jest.mocked(isOfflineNow).mockReturnValue(true);
    const rice = {
      id: 'a'.repeat(24),
      name: 'Arroz',
      brand: null,
      base: 'per_100g',
      calories: 130,
      protein: 2.7,
      carbs: 28,
      fat: 0.3,
      unitWeightGrams: null,
      densityGPerMl: null,
      servings: [],
      state: 'cooked',
      origin: 'label',
      aiSuggested: false,
      archivedAt: null,
      createdAt: STAMP,
      updatedAt: STAMP,
    } as UserFoodResponse;
    const outcome = await logUserFoodOrQueue({ food: rice, quantity: 200, unit: 'g', mealSlot: 'lunch', localDate: TODAY }, { queryClient });
    expect(outcome.status).toBe('queued');
    expect(outcome.status === 'queued' && outcome.item.preview.totals.calories).toBe(260);
    expect(trackEvent).toHaveBeenCalledWith('meal_logged', { source: 'user_food' });
  });
});

// ─── Revisão do núcleo (itens 4 e 8; G3 na chegada tardia) ───────────────────

describe('CP-N3.3 (revisão) — tempo estourado, pendente sem conta e chegada tardia', () => {
  function serverDay(log: FoodLogResponse | null) {
    jest.mocked(getNutritionDay).mockResolvedValue({ logs: log ? [log] : [], hydration: { entries: [] } } as never);
  }

  it('POST estourou o tempo (1ª marcação): Desfazer tira da fila E apaga no servidor o que este toque criou', async () => {
    replies = ['timeout'];
    const request = eatenRequest({ holdForUndo: true, previousServerMark: null });
    const outcome = await markDietMealOrQueue(request, { queryClient });
    expect(outcome.status === 'queued' && outcome.timedOut).toBe(true);
    const id = String(sent[0].body.clientRequestId);
    serverDay(markedLog({ clientRequestId: id }));
    await undoDietMark({ request, outcome }, { queryClient });
    expect(getPendingLogs()).toHaveLength(0);
    expect(deleteFoodLog).toHaveBeenCalledWith(markedLog().id);
  });

  it('POST estourou o tempo sobre uma marcação anterior que mudou: o Desfazer reenvia a anterior (G3), sem DELETE', async () => {
    const previousServerMark = {
      foodLogId: markedLog().id,
      status: 'skipped' as const,
      optionId: null,
      portionFraction: null,
      totals: { calories: 0, protein: 0, carbs: 0, fat: 0 },
      mealSlot: 'lunch' as const,
      clientRequestId: markedLog().clientRequestId,
      updatedAt: '2026-12-16T11:00:00.000Z',
    };
    replies = ['timeout'];
    const request = eatenRequest({ holdForUndo: true, previousServerMark });
    const outcome = await markDietMealOrQueue(request, { queryClient });
    serverDay(markedLog({ updatedAt: '2026-12-16T12:00:01.000Z' }));
    await undoDietMark({ request, outcome }, { queryClient });
    expect(deleteFoodLog).not.toHaveBeenCalled();
    expect(sent[1].body).toMatchObject({ status: 'skipped' });
  });

  it('pendente da mesma refeição e valores sem conta (canQueue false): vai DIRETO e a recusa sobe; a fila fica', async () => {
    jest.mocked(isOfflineNow).mockReturnValue(true);
    await markDietMealOrQueue(eatenRequest(), { queryClient });
    jest.mocked(isOfflineNow).mockReturnValue(false);
    replies = [{ status: 400, code: 'validation/invalid-input' }];
    const error = await markDietMealOrQueue(eatenRequest({ canQueue: false, action: { status: 'eaten', optionId: 'o2', optionLabel: 'b', portionFraction: 1 } }), {
      queryClient,
    }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(DietServiceError);
    expect(sent).toHaveLength(1);
    expect(getPendingDietMeals(TODAY, 'm1')[0].body.optionId).toBe('o1');
  });

  it('pendente da mesma refeição e canQueue false gravado direto: as que esperavam saem', async () => {
    jest.mocked(isOfflineNow).mockReturnValue(true);
    await markDietMealOrQueue(eatenRequest(), { queryClient });
    jest.mocked(isOfflineNow).mockReturnValue(false);
    const outcome = await markDietMealOrQueue(eatenRequest({ canQueue: false }), { queryClient });
    expect(outcome.status).toBe('saved');
    expect(getPendingDietMeals(TODAY, 'm1')).toHaveLength(0);
  });

  it('Desfazer de um envio no ar que chega como SUBSTITUIÇÃO: o anterior volta (G3), não apaga', async () => {
    jest.mocked(isOfflineNow).mockReturnValue(true);
    const request = eatenRequest({ holdForUndo: true });
    const outcome = await markDietMealOrQueue(request, { queryClient });
    if (outcome.status !== 'queued') throw new Error('esperava fila');
    // Simula o envio da fila no ar: liberado e já fora da fila.
    jest.mocked(isOfflineNow).mockReturnValue(false);
    const { releasePendingLog, removePendingLog } = jest.requireActual<typeof import('../../../utils/pendingBlends.utils')>(
      '../../../utils/pendingBlends.utils',
    );
    releasePendingLog(outcome.item.clientRequestId);
    removePendingLog(outcome.item.localId);
    await undoDietMark({ request, outcome }, { queryClient });
    const previous = markedLog({ status: 'eaten', dietOptionId: 'o2', portionFraction: 0.75 });
    await settleLateDietMark(outcome.item, { foodLog: markedLog(), outcome: 'replaced', previous });
    expect(deleteFoodLog).not.toHaveBeenCalled();
    expect(sent[0].body).toMatchObject({ status: 'eaten', optionId: 'o2', portionFraction: 0.75 });
  });
});
