// apps/mobile/src/features/diet/marking/dietDayView.ts
// CP-N3.3 — A dieta de um dia como o card "Hoje" e o Diário mostram (puro,
// sem React — testado em dietMarking.cpN33.test.ts).
//
// Fontes, nesta ordem de precedência para a marcação de cada refeição:
//   1. 'sending' — o toque que está indo ao servidor agora (otimista);
//   2. 'queued'  — a última marcação na fila offline daquele (dia, refeição)
//      ("Aguardando envio"; valores do preview, nunca somam nos anéis — M7);
//   3. 'server'  — a marcação que o GET /diet-plan/day devolveu.
//
// Sem a resposta do servidor (sem internet, sem cache do dia), o dia é
// montado a partir da DIETA ATIVA guardada no aparelho (buildLocalDietDay) —
// só quando ela cobre o dia (activeFrom ≤ dia e sem activeTo — M7). As
// marcações que já estavam no servidor vêm então dos registros do Diário
// guardados (source diet_plan com dietMealId), se houver.
// A opção que o toque marca é a do servidor (tapOptionId — a última comida,
// senão a referência; no grátis a de menor rótulo); montando no aparelho,
// resolveTapOption do shared com a mesma regra (sem "última comida").

import {
  DIET_MARK_STATUSES,
  isOptionMarkable,
  mealAppliesToDayType,
  orderDietMealsByTime,
  resolveDayType,
  resolveDietMealSlot,
  resolveTapOption,
  type DietDayMark,
  type DietDayMeal,
  type DietDayResponse,
  type DietMarkStatus,
  type DietPlanResponse,
  type FoodLogResponse,
  type LocalDate,
  type NutrientTotals,
} from '@blendi/shared';

import { isPendingLogOfCurrentAccount, type PendingDietMealLog, type PendingLog } from '../../../utils/pendingBlends.utils';

export type DietMarkPhase = 'server' | 'queued' | 'sending';

/** O estado da marcação de uma refeição, qualquer que seja a fonte. */
export interface DietEffectiveMark {
  phase: DietMarkPhase;
  status: DietMarkStatus;
  optionId: string | null;
  portionFraction: number | null;
  totals: NutrientTotals;
  /** id do FoodLog no servidor (marcação 'server'). */
  foodLogId: string | null;
  /** clientRequestId do item da fila (marcação 'queued'). */
  pendingClientRequestId: string | null;
}

/** O toque que está no ar (otimista) — guardado em dietMarkStore. */
export interface DietSendingMark {
  status: DietMarkStatus;
  optionId: string | null;
  portionFraction: number | null;
  totals: NutrientTotals;
}

export type DietDayOptionView = DietDayMeal['options'][number];

export interface DietDayMealView {
  meal: DietDayMeal;
  /** A opção que o toque marca agora (null só em refeição sem opções). */
  tapOption: DietDayOptionView | null;
  /** A marcação que vale na tela (null = pendente de marcar / "Planejado"). */
  mark: DietEffectiveMark | null;
  /** A marcação do servidor, mesmo quando outra fonte está por cima (desmarcar precisa dela). */
  serverMark: DietDayMark | null;
}

export interface DietDayView {
  localDate: LocalDate;
  dayTypeId: string;
  isPro: boolean;
  /** 'local' = montado no aparelho pela dieta guardada (sem a resposta do dia). */
  source: 'server' | 'local';
  dietPlan: DietDayResponse['dietPlan'];
  meals: DietDayMealView[];
}

export function dietMarkKey(localDate: LocalDate, mealId: string): string {
  return `${localDate}|${mealId}`;
}

function isMarkStatus(value: unknown): value is DietMarkStatus {
  return (DIET_MARK_STATUSES as readonly unknown[]).includes(value);
}

/** A dieta ativa guardada cobre `localDate`? (M7: só então marca sem internet.) */
export function activePlanCoversDate(plan: DietPlanResponse | null | undefined, localDate: LocalDate): boolean {
  if (!plan) return false;
  return plan.activeFrom <= localDate && (plan.activeTo === null || localDate < plan.activeTo);
}

/** Registro do Diário (source diet_plan) → a marcação do dia, como o servidor devolveria. */
export function dayMarkFromFoodLog(log: FoodLogResponse): DietDayMark | null {
  if (log.source !== 'diet_plan' || !log.dietMealId || !isMarkStatus(log.status)) return null;
  return {
    foodLogId: log.id,
    status: log.status,
    optionId: log.dietOptionId ?? null,
    portionFraction: log.portionFraction ?? null,
    totals: log.totals,
    mealSlot: log.mealSlot,
    clientRequestId: log.clientRequestId,
    updatedAt: log.updatedAt,
  };
}

/**
 * O dia montado no aparelho a partir da dieta ATIVA guardada (sem a resposta
 * do servidor). null se a dieta não cobre o dia. `logs`: registros do Diário
 * do dia já guardados (marcações que o servidor tem).
 */
export function buildLocalDietDay(
  plan: DietPlanResponse | null | undefined,
  localDate: LocalDate,
  isPro: boolean,
  logs: ReadonlyArray<FoodLogResponse> = [],
): DietDayResponse | null {
  if (!plan || !activePlanCoversDate(plan, localDate)) return null;
  const marks = new Map<string, DietDayMark>();
  for (const log of logs) {
    const mark = dayMarkFromFoodLog(log);
    if (mark && log.dietMealId) marks.set(log.dietMealId, mark);
  }
  const dayTypeId = resolveDayType({ dayTypes: plan.dayTypes }, localDate);
  const included = orderDietMealsByTime(
    plan.meals.filter(meal => mealAppliesToDayType(meal, dayTypeId) || marks.has(meal.id)),
  );
  return {
    localDate,
    dietPlan: {
      id: plan.id,
      version: plan.version,
      revision: plan.revision,
      activeFrom: plan.activeFrom,
      activeTo: plan.activeTo,
      status: plan.status,
    },
    dayTypeId,
    isPro,
    meals: included.map(meal => {
      const options = meal.options.map(option => ({ id: option.id, label: option.label }));
      const tap = resolveTapOption({ referenceOptionId: meal.referenceOptionId, options }, null, isPro);
      const mark = marks.get(meal.id) ?? null;
      return {
        id: meal.id,
        name: meal.name,
        time: meal.time,
        mealSlot: mark?.mealSlot ?? resolveDietMealSlot({ mealSlot: meal.mealSlot, time: meal.time }),
        inDayType: mealAppliesToDayType(meal, dayTypeId),
        referenceOptionId: meal.referenceOptionId,
        lastEatenOptionId: null,
        tapOptionId: tap?.id ?? meal.referenceOptionId,
        options: meal.options.map(option => ({
          id: option.id,
          label: option.label,
          totals: option.totals,
          totalsSource: option.totalsSource,
          markable: isOptionMarkable({ options }, option.id, isPro),
        })),
        mark,
      };
    }),
    unmatchedMarks: [],
  };
}

/** A última marcação da fila por refeição, no dia (decisão 1: só a última vale). */
export function latestQueuedMarks(pending: ReadonlyArray<PendingLog>, localDate: LocalDate): Map<string, PendingDietMealLog> {
  const latest = new Map<string, PendingDietMealLog>();
  for (const item of pending) {
    if (item.type !== 'diet_meal' || item.localDate !== localDate || !isPendingLogOfCurrentAccount(item)) continue;
    const current = latest.get(item.mealId);
    if (!current || current.queuedAt.localeCompare(item.queuedAt) <= 0) latest.set(item.mealId, item);
  }
  return latest;
}

function effectiveMark(
  serverMark: DietDayMark | null,
  queued: PendingDietMealLog | undefined,
  sending: DietSendingMark | undefined,
): DietEffectiveMark | null {
  if (sending) {
    return { phase: 'sending', ...sending, foodLogId: serverMark?.foodLogId ?? null, pendingClientRequestId: null };
  }
  if (queued) {
    return {
      phase: 'queued',
      status: queued.preview.status,
      optionId: queued.preview.optionId,
      portionFraction: queued.preview.portionFraction,
      totals: queued.preview.totals,
      foodLogId: serverMark?.foodLogId ?? null,
      pendingClientRequestId: queued.clientRequestId,
    };
  }
  if (!serverMark) return null;
  return {
    phase: 'server',
    status: serverMark.status,
    optionId: serverMark.optionId,
    portionFraction: serverMark.portionFraction,
    totals: serverMark.totals,
    foodLogId: serverMark.foodLogId,
    pendingClientRequestId: null,
  };
}

/**
 * A opção que o toque marca agora: a do servidor; no Pro, se a marcação que
 * vale (fila/otimista) é um "comi" de outra opção ainda marcável, essa (é a
 * "última comida" — decisão 2).
 */
function tapOptionFor(meal: DietDayMeal, mark: DietEffectiveMark | null, isPro: boolean): DietDayOptionView | null {
  const byId = (id: string | null | undefined) => (id ? meal.options.find(option => option.id === id) : undefined);
  if (isPro && mark && mark.phase !== 'server' && mark.status === 'eaten') {
    const last = byId(mark.optionId);
    if (last?.markable) return last;
  }
  return byId(meal.tapOptionId) ?? meal.options.find(option => option.markable) ?? null;
}

/**
 * O dia para a tela: refeições do servidor (ou montadas no aparelho) com a
 * marcação que vale. `sending`: dietMarkKey → toque no ar.
 */
export function buildDietDayView(input: {
  day: DietDayResponse;
  source: 'server' | 'local';
  pending: ReadonlyArray<PendingLog>;
  sending: ReadonlyMap<string, DietSendingMark>;
}): DietDayView {
  const { day } = input;
  const queued = latestQueuedMarks(input.pending, day.localDate);
  return {
    localDate: day.localDate,
    dayTypeId: day.dayTypeId,
    isPro: day.isPro,
    source: input.source,
    dietPlan: day.dietPlan,
    meals: day.meals.map(meal => {
      const mark = effectiveMark(meal.mark, queued.get(meal.id), input.sending.get(dietMarkKey(day.localDate, meal.id)));
      return { meal, tapOption: tapOptionFor(meal, mark, day.isPro), mark, serverMark: meal.mark };
    }),
  };
}

/** A opção de uma refeição pelo id (para rótulo e totais). */
export function findDayOption(meal: DietDayMeal, optionId: string | null | undefined): DietDayOptionView | null {
  return optionId ? (meal.options.find(option => option.id === optionId) ?? null) : null;
}

/** Refeições do card / do "+" que ainda não têm marcação (nenhuma fonte). */
export function isMealPending(view: DietDayMealView): boolean {
  return view.mark === null;
}
