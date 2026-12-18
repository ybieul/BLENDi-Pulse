// apps/mobile/src/features/diet/model/dietPlanView.ts
// CP-N3.2 (telas do agente A) — Contas PURAS de exibição da Minha dieta e
// dos editores (sem React, sem rede; testado em dietScreens.cpN32.test.tsx):
//   • refeições do tipo de dia selecionado, por horário (sem horário no fim);
//   • diferença em % entre o total das refeições e as metas declaradas
//     (decisão 7: só a %; sem meta, nada);
//   • opção B/C com cadeado no grátis (FREE_DIET_OPTIONS_PER_MEAL; decisão 1:
//     o grátis CADASTRA B/C, o cadeado é só de "marcar" — N3.3);
//   • dono de cada dia da semana (impedir dia repetido entre tipos);
//   • refeição "em branco" (criada e abandonada sem nada: sai do rascunho).

import {
  DIET_DEFAULT_DAY_TYPE_ID,
  DIET_OPTION_LABELS,
  FREE_DIET_OPTIONS_PER_MEAL,
  mealAppliesToDayType,
  percentDifference,
  type DietOptionLabel,
  type NutrientTotals,
} from '@blendi/shared';

import type { DietDraftDayType, DietDraftDeclaredTargets, DietDraftMeal, DietDraftOption, DietDraftPlan } from './dietDraft';

/** Refeições que valem no tipo de dia, por horário ('HH:MM' ordena como texto); sem horário vão por último, na ordem do rascunho. */
export function mealsForDayType(plan: Pick<DietDraftPlan, 'meals'>, dayTypeId: string): DietDraftMeal[] {
  return plan.meals
    .map((meal, index) => ({ meal, index }))
    .filter(({ meal }) => mealAppliesToDayType(meal, dayTypeId))
    .sort((a, b) => {
      if (a.meal.time === b.meal.time) return a.index - b.index;
      if (a.meal.time === null) return 1;
      if (b.meal.time === null) return -1;
      return a.meal.time < b.meal.time ? -1 : 1;
    })
    .map(({ meal }) => meal);
}

export type NutrientKey = keyof NutrientTotals;
export const NUTRIENT_KEYS: readonly NutrientKey[] = ['calories', 'protein', 'carbs', 'fat'];

/** Diferença em % de cada nutriente (null = sem meta útil para esse nutriente). */
export type TargetDifferences = Record<NutrientKey, number | null>;

/** Total das refeições × metas declaradas. Sem total ou sem meta: null (a tela não mostra). */
export function targetDifferences(
  mealsTotals: NutrientTotals | null,
  targets: NutrientTotals | null,
): TargetDifferences | null {
  if (!mealsTotals || !targets) return null;
  return {
    calories: percentDifference(mealsTotals.calories, targets.calories),
    protein: percentDifference(mealsTotals.protein, targets.protein),
    carbs: percentDifference(mealsTotals.carbs, targets.carbs),
    fat: percentDifference(mealsTotals.fat, targets.fat),
  };
}

/**
 * Metas que valem no tipo de dia: as do tipo, senão as da dieta (mesma regra
 * do shared). CP-N3.4: como a pessoa informou (P/C/G podem faltar); os
 * valores completados vêm dos totais ao vivo (dayTotals.declaredTargets).
 */
export function targetsForDayType(
  plan: Pick<DietDraftPlan, 'dayTypes' | 'declaredTargets'>,
  dayTypeId: string,
): DietDraftDeclaredTargets | null {
  const type = plan.dayTypes.find(dayType => dayType.id === dayTypeId);
  return type?.declaredTargets ?? plan.declaredTargets ?? null;
}

/** Opção que, no grátis, aparece com cadeado ("Marcar a opção B é Pro"). */
export function isProLockedOptionLabel(label: DietOptionLabel): boolean {
  return DIET_OPTION_LABELS.indexOf(label) >= FREE_DIET_OPTIONS_PER_MEAL;
}

/** Tipo de dia que aparece com cadeado no grátis (todos menos "Todos os dias" — decisão 2). */
export function isProLockedDayType(dayTypeId: string): boolean {
  return dayTypeId !== DIET_DEFAULT_DAY_TYPE_ID;
}

/** Dia da semana (ISO) → id do tipo que já o usa (o padrão não lista dias). */
export function weekdayOwners(dayTypes: ReadonlyArray<DietDraftDayType>): Map<number, string> {
  const owners = new Map<number, string>();
  for (const type of dayTypes) {
    if (type.id === DIET_DEFAULT_DAY_TYPE_ID) continue;
    for (const weekday of type.weekdays) if (!owners.has(weekday)) owners.set(weekday, type.id);
  }
  return owners;
}

/** Liga/desliga um dia num tipo; recusa (devolve null) se outro tipo já o usa. */
export function toggleWeekday(
  dayTypes: ReadonlyArray<DietDraftDayType>,
  dayTypeId: string,
  weekday: number,
): number[] | null {
  const type = dayTypes.find(dayType => dayType.id === dayTypeId);
  if (!type) return null;
  if (type.weekdays.includes(weekday)) return type.weekdays.filter(day => day !== weekday);
  const owner = weekdayOwners(dayTypes).get(weekday);
  if (owner !== undefined && owner !== dayTypeId) return null;
  return [...type.weekdays, weekday].sort((a, b) => a - b);
}

function isBlankOption(option: DietDraftOption): boolean {
  const totals = option.totals;
  const noTotals = !totals || [totals.calories, totals.protein, totals.carbs, totals.fat].every(value => value === null);
  return option.items.length === 0 && noTotals;
}

/** Refeição sem nada (sem nome, horário nem conteúdo, só a opção A): criada e abandonada. */
export function isBlankDraftMeal(meal: DietDraftMeal): boolean {
  return meal.name.trim().length === 0 && meal.time === null && meal.options.length === 1 && isBlankOption(meal.options[0]);
}

/** Dieta sem conteúdo nenhum (nem metas nem refeições): o estado vazio "Cadastre sua dieta". */
export function isEmptyDraftPlan(plan: Pick<DietDraftPlan, 'meals' | 'declaredTargets' | 'dayTypes'>): boolean {
  return plan.meals.length === 0 && plan.declaredTargets === null && plan.dayTypes.every(type => type.declaredTargets === null);
}

/** 'HH:MM' a partir das rodas (24 h — DIET_MEAL_TIME_PATTERN). */
export function mealTimeFromParts(hour: number, minute: number): string {
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

/** Rodas a partir do 'HH:MM' gravado (null = sem horário: usa `fallback`). */
export function mealTimeParts(time: string | null, fallback: { hour: number; minute: number }): { hour: number; minute: number } {
  const match = time ? /^(\d{2}):(\d{2})$/.exec(time) : null;
  return match ? { hour: Number(match[1]), minute: Number(match[2]) } : fallback;
}
