// CP-N3.4 — Contas puras das metas no app: leitura dos erros do PUT, campos
// do modo manual, o que a tela Metas mostra (modos, avisos, dieta), média das
// metas do histórico, invalidação única e o rascunho da dieta sem derivados.
import { QueryClient } from '@tanstack/react-query';

// Só o módulo (o histórico importa o serviço de nutrição): nada vai à rede.
jest.mock('../../../config/api', () => ({ api: {} }));

import { AxiosError } from 'axios';
import {
  TARGETS_ERROR_CODES,
  type NutritionTargets,
  type ResolvedTargetsResponse,
  type TargetsStateResponse,
} from '@blendi/shared';

import { QUERY_KEYS } from '../../../config/cache.config';
import { goalChangeInvalidationKeys } from '../../../utils/diaryInvalidation.utils';
import { DietServiceError, toDietServiceError } from '../../diet/api/dietServiceError';
import { afterUserFoodChanged, applyDeletedDietPlan, applySavedDietPlan } from '../../diet/hooks/dietInvalidation';
import { withoutDerived } from '../../diet/model/dietDraft';
import { averageTargetOf, historyTargetsByDate } from '../hooks/useHistoryTargets';
import {
  EMPTY_MANUAL_TARGETS_TEXTS,
  manualTargetsChanged,
  manualTargetsToTexts,
  readManualTargetsForm,
} from './manualTargetsForm';
import { readTargetsSaveError, targetsSaveErrorKey } from './targetsSaveError';
import {
  availableTargetModes,
  belowFloorKcal,
  dietBasisWarnings,
  hasLockedDietDayTypes,
  isTypedBelowFloor,
  visibleDietDayTypes,
  weeklyLossWarning,
} from './targetsView';

function httpError(status: number, code: string, data?: unknown): DietServiceError {
  const config = { headers: {} } as never;
  return toDietServiceError(
    new AxiosError(`Request failed with status code ${status}`, 'ERR_BAD_REQUEST', config, {}, {
      status,
      statusText: '',
      headers: {},
      config,
      data: { success: false, code, data },
    }),
  );
}

function resolved(calories: number, extra: Partial<ResolvedTargetsResponse> = {}): ResolvedTargetsResponse {
  return {
    targets: { calories, protein: 150, carbs: 200, fat: 60, hydrationMl: 2500 },
    source: 'diet_plan',
    effectiveMode: 'diet',
    dayTypeId: null,
    derived: { calories: false, protein: false, carbs: false, fat: false },
    floorKcal: 1500,
    warnings: [],
    blocked: false,
    ...extra,
  };
}

type Diet = NonNullable<TargetsStateResponse['previews']['diet']>;
const DAY = { calories: 1800, protein: 140, carbs: 180, fat: 60 };
const DIET: Diet = {
  author: 'self',
  declared: resolved(1800),
  calculated: resolved(1950),
  dayTypes: [
    { dayTypeId: 'all_days', name: 'Todos', declared: DAY, calculated: DAY, differencePercent: 0, mealsComplete: true, aboveCap: false },
    { dayTypeId: 'train', name: 'Treino', declared: DAY, calculated: DAY, differencePercent: 0, mealsComplete: true, aboveCap: false },
  ],
  todayDayTypeId: 'train',
};

describe('CP-N3.4 — erros do PUT /users/me/targets', () => {
  it('409 do piso traz o piso e as calorias', () => {
    expect(readTargetsSaveError(httpError(409, TARGETS_ERROR_CODES.floorConfirmationRequired, { floorKcal: 1200, calories: 1000 }))).toEqual({
      kind: 'floorConfirmation',
      floorKcal: 1200,
      calories: 1000,
    });
  });

  it('400 menor, 403 consentimento, 409 dieta com e sem motivo conhecido', () => {
    expect(targetsSaveErrorKey({ kind: 'minorBlocked' })).toBe('targets.errors.minorBlocked');
    expect(readTargetsSaveError(httpError(400, TARGETS_ERROR_CODES.minorDeficitBlocked))).toEqual({ kind: 'minorBlocked' });
    expect(readTargetsSaveError(httpError(403, TARGETS_ERROR_CODES.healthDataConsentDeclined))).toEqual({ kind: 'consentDeclined' });
    expect(readTargetsSaveError(httpError(409, TARGETS_ERROR_CODES.dietUnavailable, { reason: 'dietAboveCap' }))).toEqual({
      kind: 'dietUnavailable',
      reason: 'dietAboveCap',
    });
    const unknownReason = readTargetsSaveError(httpError(409, TARGETS_ERROR_CODES.dietUnavailable, { reason: 'outro' }));
    expect(unknownReason).toEqual({ kind: 'dietUnavailable', reason: null });
    expect(targetsSaveErrorKey({ kind: 'dietUnavailable', reason: null })).toBe('targets.errors.dietUnavailable');
  });

  it('sem rede, tempo esgotado e erro que não é do serviço', () => {
    const network = toDietServiceError(new AxiosError('Network Error', 'ERR_NETWORK', { headers: {} } as never));
    expect(readTargetsSaveError(network)).toEqual({ kind: 'offline' });
    const timeout = toDietServiceError(new AxiosError('timeout', 'ECONNABORTED', { headers: {} } as never));
    expect(readTargetsSaveError(timeout)).toEqual({ kind: 'timeout' });
    expect(readTargetsSaveError(new Error('x')).kind).toBe('other');
  });
});

describe('CP-N3.4 — campos do modo manual', () => {
  it('kcal vazio com os 3 macros → kcal derivado (4/4/9), sem aviso de mismatch', () => {
    const result = readManualTargetsForm({ calories: '', protein: '150', carbs: '200', fat: '60' }, 0);
    expect(result.kind).toBe('ok');
    if (result.kind !== 'ok') return;
    expect(result.input).toEqual({ protein: 150, carbs: 200, fat: 60 });
    expect(result.completed?.calories).toBe(1940);
    expect(result.completed?.derived.calories).toBe(true);
    expect(result.mismatch).toBe(false);
  });

  it('só kcal → os macros saem derivados; os 4 que não batem → mismatch (só aviso)', () => {
    const onlyCalories = readManualTargetsForm({ ...EMPTY_MANUAL_TARGETS_TEXTS, calories: '2000' }, 150);
    expect(onlyCalories.kind === 'ok' && onlyCalories.completed?.derived).toEqual({ calories: false, protein: true, carbs: true, fat: true });
    const mismatch = readManualTargetsForm({ calories: '1000', protein: '150', carbs: '200', fat: '60' }, 0);
    expect(mismatch.kind === 'ok' && mismatch.mismatch).toBe(true);
  });

  it('decimal ou texto → erro no campo; nada preenchido → completed null', () => {
    expect(readManualTargetsForm({ ...EMPTY_MANUAL_TARGETS_TEXTS, protein: '12,5' }, 0)).toEqual({
      kind: 'invalid',
      errors: { protein: 'errors.validation.integer' },
    });
    const empty = readManualTargetsForm(EMPTY_MANUAL_TARGETS_TEXTS, 0);
    expect(empty.kind === 'invalid' || empty.completed === null).toBe(true);
  });

  it('gravado → textos; mudou só quando o número muda', () => {
    const saved = manualTargetsToTexts({ calories: 1800, protein: null, carbs: null, fat: null }, String);
    expect(saved).toEqual({ calories: '1800', protein: '', carbs: '', fat: '' });
    expect(manualTargetsChanged({ ...saved, calories: '01800' }, saved)).toBe(false);
    expect(manualTargetsChanged({ ...saved, protein: '120' }, saved)).toBe(true);
  });
});

describe('CP-N3.4 — o que a tela Metas mostra', () => {
  it('consentimento recusado → só o modo app', () => {
    expect(availableTargetModes({ personalizationAllowed: false })).toEqual(['app']);
    expect(availableTargetModes({ personalizationAllowed: true })).toEqual(['app', 'diet', 'manual']);
    expect(availableTargetModes(null)).toEqual(['app', 'diet', 'manual']);
  });

  it('avisos tipados: piso e 1%/semana', () => {
    const warnings = [
      { code: 'belowFloor', floorKcal: 1200 },
      { code: 'weeklyLossAboveLimit', maxWeeklyLossPercent: 1, applied: false },
    ] as ResolvedTargetsResponse['warnings'];
    expect(belowFloorKcal(warnings)).toBe(1200);
    expect(weeklyLossWarning(warnings)).toEqual({ maxWeeklyLossPercent: 1, applied: false });
    expect(belowFloorKcal([])).toBeNull();
    expect(isTypedBelowFloor(1100, 1200)).toBe(true);
    expect(isTypedBelowFloor(1200, 1200)).toBe(false);
    expect(isTypedBelowFloor(null, 1200)).toBe(false);
  });

  it('tipos de dia: Pro vê todos; grátis só o de hoje, com cadeado', () => {
    expect(visibleDietDayTypes(DIET, true)).toHaveLength(2);
    expect(visibleDietDayTypes(DIET, false).map(row => row.dayTypeId)).toEqual(['train']);
    expect(hasLockedDietDayTypes(DIET, false)).toBe(true);
    expect(hasLockedDietDayTypes(DIET, true)).toBe(false);
    expect(hasLockedDietDayTypes({ ...DIET, dayTypes: [DIET.dayTypes[0]] }, false)).toBe(false);
  });

  it('dieta: incompleta (só na soma calculada), teto e base sem meta', () => {
    const incompleteDiet: Diet = {
      ...DIET,
      calculated: null,
      dayTypes: DIET.dayTypes.map(row => ({ ...row, mealsComplete: row.dayTypeId !== 'train', aboveCap: true })),
    };
    expect(dietBasisWarnings(incompleteDiet, 'calculated')).toEqual({ incomplete: true, aboveCap: true, missing: true });
    expect(dietBasisWarnings(incompleteDiet, 'declared')).toEqual({ incomplete: false, aboveCap: true, missing: false });
    expect(dietBasisWarnings(DIET, 'calculated')).toEqual({ incomplete: false, aboveCap: false, missing: false });
  });
});

describe('CP-N3.4 — metas do histórico (sem o 2000 fixo)', () => {
  it('por dia e média só dos dias com meta', () => {
    const target = (calories: number, protein: number): NutritionTargets =>
      ({ calories, protein, carbs: 200, fat: 60, hydrationMl: 2500 }) as NutritionTargets;
    const byDate = historyTargetsByDate({
      days: [
        { localDate: '2026-12-15', targets: target(1800, 120) },
        { localDate: '2026-12-16', targets: target(2200, 0) },
      ],
    } as never);
    expect(byDate.get('2026-12-16')?.calories).toBe(2200);
    expect(averageTargetOf(byDate, 'calories')).toBe(2000);
    expect(averageTargetOf(byDate, 'protein')).toBe(120);
    expect(averageTargetOf(historyTargetsByDate(undefined), 'calories')).toBeNull();
  });
});

describe('CP-N3.4 — invalidação única depois de mudar a meta', () => {
  const clients: QueryClient[] = [];
  afterEach(() => clients.splice(0).forEach(client => client.clear()));

  function spyClient() {
    const queryClient = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
    clients.push(queryClient);
    const spy = jest.spyOn(queryClient, 'invalidateQueries');
    const keys = () => spy.mock.calls.map(([filters]) => filters?.queryKey).filter(Boolean);
    return { queryClient, keys };
  }

  it('as chaves incluem tudo que lê a meta do dia', () => {
    expect(goalChangeInvalidationKeys()).toEqual(
      expect.arrayContaining([
        QUERY_KEYS.userProfile,
        QUERY_KEYS.nutritionDay,
        QUERY_KEYS.nutritionHistory,
        QUERY_KEYS.dailyMissions,
        QUERY_KEYS.weeklyReport,
        QUERY_KEYS.targets,
      ]),
    );
  });

  it.each([
    ['PUT da dieta', (client: QueryClient) => applySavedDietPlan(client, { id: 'p1' } as never)],
    ['DELETE da dieta', (client: QueryClient) => applyDeletedDietPlan(client)],
    ['edição de alimento', (client: QueryClient) => afterUserFoodChanged(client, 'f1')],
  ])('%s também invalida as metas', async (_name, run) => {
    const { queryClient, keys } = spyClient();
    await run(queryClient);
    expect(keys()).toEqual(expect.arrayContaining([QUERY_KEYS.targets, QUERY_KEYS.nutritionDay, QUERY_KEYS.userProfile]));
  });
});

describe('CP-N3.4 — rascunho da dieta guarda só o que a pessoa informou', () => {
  it('tira os derivados; resposta antiga (sem o campo) fica com os 4', () => {
    const completed = { calories: 2000, protein: 150, carbs: 220, fat: 60 };
    expect(withoutDerived(completed, { protein: true, carbs: true, fat: false })).toEqual({ calories: 2000, fat: 60 });
    expect(withoutDerived(completed, undefined)).toEqual(completed);
    expect(withoutDerived(null, undefined)).toBeNull();
  });
});
