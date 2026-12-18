// CP-N3.2 (telas do agente A) — Contas puras de exibição da Minha dieta e das
// metas: refeições por horário e tipo de dia, diferença em % das metas,
// cadeado de B/C e de tipos de dia (grátis), dia da semana sem repetir entre
// tipos, refeição em branco e metas "os 4 ou nenhum" (D12).

import {
  DIET_DEFAULT_DAY_TYPE_ID,
  DIET_OPTION_LABELS,
  FREE_DIET_OPTIONS_PER_MEAL,
  percentDifference,
} from '@blendi/shared';

import type { DietDraftDayType, DietDraftMeal } from './dietDraft';
import {
  isBlankDraftMeal,
  isEmptyDraftPlan,
  isProLockedDayType,
  isProLockedOptionLabel,
  mealTimeFromParts,
  mealTimeParts,
  mealsForDayType,
  targetDifferences,
  targetsForDayType,
  toggleWeekday,
  weekdayOwners,
} from './dietPlanView';
import { DIET_TARGETS_CALORIES_REQUIRED_MESSAGE, DIET_TARGETS_INVALID_MESSAGE, readTargetsForm, targetsToTexts } from './dietTargetsForm';

function meal(id: string, time: string | null, dayTypeIds: string[] = []): DietDraftMeal {
  return {
    id,
    name: id,
    time,
    mealSlot: null,
    dayTypeIds,
    referenceOptionId: `${id}-a`,
    options: [{ id: `${id}-a`, label: 'a', mode: 'foods', items: [], totals: null }],
  };
}

const ALL: DietDraftDayType = { id: DIET_DEFAULT_DAY_TYPE_ID, name: 'Todos', weekdays: [], declaredTargets: null };
const TRAINING: DietDraftDayType = { id: 'training', name: 'Treino', weekdays: [1, 3], declaredTargets: null };
const REST: DietDraftDayType = { id: 'rest', name: 'Descanso', weekdays: [2], declaredTargets: null };

describe('CP-N3.2 — dietPlanView', () => {
  it('refeições do tipo de dia por horário; sem horário no fim, na ordem do rascunho', () => {
    const meals = [meal('jantar', '19:30'), meal('livre', null), meal('cafe', '07:00'), meal('treino', '17:00', ['training']), meal('lanche', null)];
    expect(mealsForDayType({ meals }, DIET_DEFAULT_DAY_TYPE_ID).map(m => m.id)).toEqual(['cafe', 'jantar', 'livre', 'lanche']);
    expect(mealsForDayType({ meals }, 'training').map(m => m.id)).toEqual(['cafe', 'treino', 'jantar', 'livre', 'lanche']);
  });

  it('diferença em % = percentDifference; sem meta ou sem total, nada', () => {
    const totals = { calories: 2200, protein: 150, carbs: 200, fat: 70 };
    const targets = { calories: 2000, protein: 150, carbs: 250, fat: 70 };
    const diff = targetDifferences(totals, targets);
    expect(diff).toEqual({
      calories: percentDifference(2200, 2000),
      protein: percentDifference(150, 150),
      carbs: percentDifference(200, 250),
      fat: percentDifference(70, 70),
    });
    expect(targetDifferences(null, targets)).toBeNull();
    expect(targetDifferences(totals, null)).toBeNull();
    // Meta do tipo vence a da dieta.
    const typed = { ...TRAINING, declaredTargets: targets };
    expect(targetsForDayType({ dayTypes: [ALL, typed], declaredTargets: totals }, 'training')).toBe(targets);
    expect(targetsForDayType({ dayTypes: [ALL, typed], declaredTargets: totals }, DIET_DEFAULT_DAY_TYPE_ID)).toBe(totals);
  });

  it('cadeado do grátis: opções além de FREE_DIET_OPTIONS_PER_MEAL e tipos além de "Todos os dias"', () => {
    expect(DIET_OPTION_LABELS.map(isProLockedOptionLabel)).toEqual(DIET_OPTION_LABELS.map((_, i) => i >= FREE_DIET_OPTIONS_PER_MEAL));
    expect(isProLockedDayType(DIET_DEFAULT_DAY_TYPE_ID)).toBe(false);
    expect(isProLockedDayType('training')).toBe(true);
  });

  it('dia da semana não se repete entre tipos', () => {
    const types = [ALL, TRAINING, REST];
    expect(weekdayOwners(types)).toEqual(new Map([[1, 'training'], [3, 'training'], [2, 'rest']]));
    expect(toggleWeekday(types, 'rest', 1)).toBeNull(); // segunda é do Treino
    expect(toggleWeekday(types, 'rest', 5)).toEqual([2, 5]);
    expect(toggleWeekday(types, 'training', 3)).toEqual([1]);
  });

  it('refeição em branco e dieta vazia', () => {
    expect(isBlankDraftMeal({ ...meal('x', null), name: '  ' })).toBe(true);
    expect(isBlankDraftMeal({ ...meal('x', null), name: 'Almoço' })).toBe(false);
    expect(isBlankDraftMeal(meal('x', '12:00'))).toBe(false);
    expect(isEmptyDraftPlan({ meals: [], declaredTargets: null, dayTypes: [ALL] })).toBe(true);
    expect(isEmptyDraftPlan({ meals: [], declaredTargets: { calories: 1, protein: 1, carbs: 1, fat: 1 }, dayTypes: [ALL] })).toBe(false);
  });

  it("horário 'HH:MM' 24 h nas rodas", () => {
    expect(mealTimeFromParts(7, 5)).toBe('07:05');
    expect(mealTimeFromParts(19, 30)).toBe('19:30');
    expect(mealTimeParts('19:30', { hour: 0, minute: 0 })).toEqual({ hour: 19, minute: 30 });
    expect(mealTimeParts(null, { hour: 8, minute: 15 })).toEqual({ hour: 8, minute: 15 });
  });
});

describe('CP-N3.4 — metas declaradas parciais (só kcal obrigatória)', () => {
  const empty = { calories: '', protein: '', carbs: '', fat: '' };

  it('tudo vazio = sem metas', () => {
    expect(readTargetsForm(empty, 1)).toEqual({ kind: 'none' });
  });

  it('macro sem kcal: aponta as kcal', () => {
    const result = readTargetsForm({ ...empty, protein: '150' }, 1);
    expect(result).toEqual({ kind: 'invalid', errors: { calories: DIET_TARGETS_CALORIES_REQUIRED_MESSAGE } });
  });

  it('parcial válido: só o informado vai; os derivados saem marcados (proteína do perfil)', () => {
    const result = readTargetsForm({ ...empty, calories: '2000' }, 1, 120);
    if (result.kind !== 'ok') throw new Error('kcal sozinha é válida');
    expect(result.targets).toEqual({ calories: 2000 });
    expect(result.completed?.derived).toEqual({ calories: false, protein: true, carbs: true, fat: true });
    expect(result.completed?.protein).toBe(120);
    expect(result.mismatch).toBe(false);
  });

  it('os 4 válidos (vírgula aceita); aviso de kcal × macros não bloqueia', () => {
    const ok = readTargetsForm({ calories: '2000', protein: '150', carbs: '200', fat: '66,7' }, 1);
    expect(ok).toEqual(expect.objectContaining({ kind: 'ok', targets: { calories: 2000, protein: 150, carbs: 200, fat: 66.7 }, mismatch: false }));
    const mismatch = readTargetsForm({ calories: '3000', protein: '150', carbs: '200', fat: '60' }, 1);
    expect(mismatch.kind).toBe('ok');
    expect(mismatch.kind === 'ok' && mismatch.mismatch).toBe(true);
  });

  it('texto inválido e fora da faixa do schema', () => {
    expect(readTargetsForm({ calories: 'abc', protein: '1', carbs: '1', fat: '1' }, 1)).toEqual({
      kind: 'invalid',
      errors: { calories: DIET_TARGETS_INVALID_MESSAGE },
    });
    const outOfRange = readTargetsForm({ calories: '1', protein: '150', carbs: '200', fat: '60' }, 1);
    expect(outOfRange.kind === 'invalid' && Object.keys(outOfRange.errors)).toEqual(['calories']);
  });

  it('meta gravada vira texto do campo (parcial: só o informado)', () => {
    expect(targetsToTexts({ calories: 2000, protein: 150, carbs: 200, fat: 66.7 }, String)).toEqual({
      calories: '2000',
      protein: '150',
      carbs: '200',
      fat: '66.7',
    });
    expect(targetsToTexts({ calories: 1800, protein: 130 }, String)).toEqual({ ...empty, calories: '1800', protein: '130' });
    expect(targetsToTexts(null, String)).toEqual(empty);
  });
});
