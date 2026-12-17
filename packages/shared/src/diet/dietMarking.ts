// packages/shared/src/diet/dietMarking.ts
// CP-N3.3 — Marcar refeição da dieta: funções PURAS usadas pela API (que grava)
// e pelo app (card "Hoje", Diário e marcação sem internet). A mesma conta nos
// dois lados: o valor que o app mostra para um pendente é o que o servidor
// grava quando ele chega.
//
// ── Opção que o toque marca (decisão 2 + G2) ─────────────────────────────────
// • Pro: a ÚLTIMA opção comida naquela refeição (se ainda existe na versão);
//   senão a opção de referência; senão a primeira.
// • Grátis: sempre a opção de MENOR rótulo existente (A; sem A, B; sem B, C)
//   — freeMarkableOption. Marcar outra no grátis → 403 na API.
//
// ── Snapshot (buildDietMealLogSnapshot) ──────────────────────────────────────
// Parte dos valores do item INTEIRO (já com roundNutrient, como a resposta da
// dieta e computeItemNutrients) e aplica a porção:
// • valores do item = roundNutrient(valor inteiro × porção);
// • quantity = quantidade do plano × porção com DIET_QUANTITY_DECIMALS casas;
//   se arredondar para 0 (o FoodLog exige > 0), fica a quantidade do plano;
//   porção inteira não mexe na quantidade;
// • resolvedGrams/resolvedMl × porção com 1 casa; somem se derem 0;
// • totais = sumNutrients dos itens (a soma dos itens É o total);
// • opção "só total" (formato 2) vira UM item com o nome da refeição;
// • item sem conta → erro 'unresolved' com o motivo por item (o app leva ao
//   "Comi diferente"); opção sem nada → 'option_empty'.
//
// Nada aqui lança por dado ruim (só roundNutrient com número não finito, que
// os tipos não deixam chegar).

import { isBlendPortionFraction, mealSlotForLocalHour, type FoodUnit, type MealSlot } from '../calorieCounter';
import { HOURS_PER_DAY, MINUTES_PER_HOUR, MS_PER_MINUTE, toLocalDate, wallMinutesFromLocalDate, type LocalDate } from '../dates/localDate';
import { FREE_DIET_OPTIONS_PER_MEAL } from '../planLimits';
import { DIET_MEAL_TIME_PATTERN, type DietItemResponse, type SavedMealResponse } from '../schemas/diet';
import { roundNutrient, stripFloatNoise, sumNutrients, type NutrientTotals } from '../schemas/nutrition';
import {
  DIET_MARK_CLIENT_CLOCK_SLACK_MINUTES,
  DIET_OPTION_LABELS,
  DIET_PORTION_FULL,
  DIET_QUANTITY_DECIMALS,
  HOME_TODAY_CARD_MAX_MEALS,
  MEAL_ON_TIME_WINDOW_MINUTES,
  type DietItemProblemCode,
  type DietOptionLabel,
  type DietPortionFraction,
} from './dietConstants';
import { evaluateDietItem, type DietFood, type DietItemLike } from './dietMath';

/** Porção válida da marcação (DIET_PORTION_FRACTIONS = a lista do blend). */
export function isDietPortionFraction(value: unknown): value is DietPortionFraction {
  return isBlendPortionFraction(value);
}

// ─── Opção que o toque marca ──────────────────────────────────────────────────

export interface DietMarkableOptionLike {
  id: string;
  label: DietOptionLabel;
}

export interface DietMarkableMealLike<O extends DietMarkableOptionLike = DietMarkableOptionLike> {
  referenceOptionId: string;
  options: ReadonlyArray<O>;
}

function labelRank(label: DietOptionLabel): number {
  const index = (DIET_OPTION_LABELS as readonly string[]).indexOf(label);
  return index === -1 ? DIET_OPTION_LABELS.length : index;
}

/** Opções na ordem dos rótulos (A, B, C), estável. */
function byLabel<O extends DietMarkableOptionLike>(options: ReadonlyArray<O>): O[] {
  return options
    .map((option, index) => ({ option, index }))
    .sort((a, b) => labelRank(a.option.label) - labelRank(b.option.label) || a.index - b.index)
    .map(entry => entry.option);
}

/** Ids das opções que o grátis pode marcar: as FREE_DIET_OPTIONS_PER_MEAL de menor rótulo (G2). */
export function freeMarkableOptionIds(meal: Pick<DietMarkableMealLike, 'options'>): string[] {
  return byLabel(meal.options)
    .slice(0, FREE_DIET_OPTIONS_PER_MEAL)
    .map(option => option.id);
}

/** A opção que o grátis marca: a de MENOR rótulo existente (A, senão B, senão C). null sem opções. */
export function freeMarkableOption<O extends DietMarkableOptionLike>(meal: { options: ReadonlyArray<O> }): O | null {
  return byLabel(meal.options)[0] ?? null;
}

/** A opção existe na refeição e o plano pode marcá-la (Pro: qualquer uma; grátis: G2). */
export function isOptionMarkable(
  meal: Pick<DietMarkableMealLike, 'options'>,
  optionId: string,
  isPro: boolean
): boolean {
  if (!meal.options.some(option => option.id === optionId)) return false;
  return isPro || freeMarkableOptionIds(meal).includes(optionId);
}

/**
 * Opção que o TOQUE marca (decisão 2 + G2). `lastEatenOptionId`: a opção do
 * último registro "comi" daquela refeição (a API deriva do FoodLog; o app,
 * da resposta de GET /diet-plan/day). Opção que não existe mais na versão é
 * ignorada. null só numa refeição sem opções (o schema não deixa).
 */
export function resolveTapOption<O extends DietMarkableOptionLike>(
  meal: DietMarkableMealLike<O>,
  lastEatenOptionId: string | null | undefined,
  isPro: boolean
): O | null {
  if (!isPro) return freeMarkableOption(meal);
  const find = (id: string | null | undefined) => (id ? meal.options.find(option => option.id === id) : undefined);
  return find(lastEatenOptionId) ?? find(meal.referenceOptionId) ?? meal.options[0] ?? null;
}

// ─── Snapshot do registro ─────────────────────────────────────────────────────

/** Item de origem da marcação: alimento ou "só total", com os valores do item INTEIRO. */
export interface DietMealLogSourceItem {
  kind: 'food' | 'total';
  /** Nome do alimento (item com alimento) ou do item "só total". */
  name: string;
  userFoodId?: string | null;
  quantity?: number | null;
  unit?: FoodUnit | null;
  servingId?: string | null;
  /** Valores do item inteiro (roundNutrient); null = sem conta. */
  nutrients: NutrientTotals | null;
  resolvedGrams?: number | null;
  resolvedMl?: number | null;
  /** Motivo de não ter conta (null/ausente = tem conta). */
  unresolved?: DietItemProblemCode | null;
}

/** Opção (ou refeição salva) como fonte do registro: itens OU totais informados (formato 2). */
export interface DietMealLogSource {
  items: ReadonlyArray<DietMealLogSourceItem> | null;
  totals: NutrientTotals | null;
}

/** Item como vai para o FoodLog (os campos opcionais só aparecem com valor). */
export interface DietMealLogItem extends NutrientTotals {
  name: string;
  quantity?: number;
  unit?: FoodUnit;
  resolvedGrams?: number;
  resolvedMl?: number;
  userFoodId?: string;
  servingId?: string;
  dietMealId?: string;
  dietOptionId?: string;
}

export interface DietMealLogItemProblem {
  itemIndex: number;
  reason: DietItemProblemCode;
}

export type DietMealLogSnapshot =
  | { ok: true; items: DietMealLogItem[]; totals: NutrientTotals }
  | { ok: false; error: 'option_empty' }
  | { ok: false; error: 'unresolved'; problems: DietMealLogItemProblem[] };

export interface BuildDietMealLogSnapshotInput {
  /** Nome do item quando a opção é "só total" (formato 2): o nome da refeição. */
  mealName: string;
  source: DietMealLogSource;
  /** Porção (DIET_PORTION_FRACTIONS); ausente = inteira. */
  fraction?: DietPortionFraction;
  /** Vínculo gravado em cada item (marcação da dieta). */
  dietMealId?: string;
  dietOptionId?: string;
}

/** Quantidade com DIET_QUANTITY_DECIMALS casas (sem lixo de ponto flutuante). */
function roundQuantity(value: number): number {
  const scale = 10 ** DIET_QUANTITY_DECIMALS;
  return Math.round(stripFloatNoise(value * scale)) / scale;
}

function scaleTotals(values: NutrientTotals, fraction: number): NutrientTotals {
  return {
    calories: roundNutrient(values.calories * fraction),
    protein: roundNutrient(values.protein * fraction),
    carbs: roundNutrient(values.carbs * fraction),
    fat: roundNutrient(values.fat * fraction),
  };
}

function scaledPositive(value: number | null | undefined, fraction: number): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  const scaled = roundNutrient(value * fraction);
  return scaled > 0 ? scaled : undefined;
}

function scaledQuantity(quantity: number | null | undefined, fraction: number): number | undefined {
  if (typeof quantity !== 'number' || !Number.isFinite(quantity) || quantity <= 0) return undefined;
  if (fraction === DIET_PORTION_FULL) return quantity;
  const scaled = roundQuantity(quantity * fraction);
  // O FoodLog exige quantity > 0: uma fração que arredonda a 0 fica com a do plano.
  return scaled > 0 ? scaled : quantity;
}

/**
 * Itens e totais do registro de uma opção (ou refeição salva / "comi
 * diferente") com a porção aplicada. Regras no cabeçalho.
 */
export function buildDietMealLogSnapshot(input: BuildDietMealLogSnapshotInput): DietMealLogSnapshot {
  const fraction = input.fraction ?? DIET_PORTION_FULL;
  const links = {
    ...(input.dietMealId !== undefined && { dietMealId: input.dietMealId }),
    ...(input.dietOptionId !== undefined && { dietOptionId: input.dietOptionId }),
  };
  const sourceItems = input.source.items ?? [];

  if (sourceItems.length > 0) {
    const problems: DietMealLogItemProblem[] = [];
    sourceItems.forEach((item, itemIndex) => {
      if (item.unresolved || !item.nutrients) {
        problems.push({ itemIndex, reason: item.unresolved ?? 'invalid_food' });
      }
    });
    if (problems.length > 0) return { ok: false, error: 'unresolved', problems };

    const items = sourceItems.map((item): DietMealLogItem => {
      const values = scaleTotals(item.nutrients as NutrientTotals, fraction);
      if (item.kind === 'total') return { name: item.name, ...values, ...links };
      const quantity = scaledQuantity(item.quantity, fraction);
      const resolvedGrams = scaledPositive(item.resolvedGrams, fraction);
      const resolvedMl = scaledPositive(item.resolvedMl, fraction);
      return {
        name: item.name,
        ...(quantity !== undefined && { quantity }),
        ...(item.unit ? { unit: item.unit } : {}),
        ...(resolvedGrams !== undefined && { resolvedGrams }),
        ...(resolvedMl !== undefined && { resolvedMl }),
        ...values,
        ...(item.userFoodId ? { userFoodId: item.userFoodId } : {}),
        ...(item.unit === 'serving' && item.servingId ? { servingId: item.servingId } : {}),
        ...links,
      };
    });
    return { ok: true, items, totals: sumNutrients(items) };
  }

  if (input.source.totals) {
    const item: DietMealLogItem = { name: input.mealName, ...scaleTotals(input.source.totals, fraction), ...links };
    return { ok: true, items: [item], totals: sumNutrients([item]) };
  }
  return { ok: false, error: 'option_empty' };
}

/**
 * "Pulei" (status skipped): UM item com o nome da refeição e tudo 0 (o
 * FoodLog exige ≥ 1 item). Não soma nos anéis (regra de skipped) e conta para
 * o streak (regra existente).
 */
export function buildSkippedDietMealLogItems(mealName: string, dietMealId?: string): DietMealLogItem[] {
  return [
    { name: mealName, calories: 0, protein: 0, carbs: 0, fat: 0, ...(dietMealId !== undefined && { dietMealId }) },
  ];
}

// ─── Conversões para a fonte do snapshot ──────────────────────────────────────

/** Item da resposta da dieta / refeição salva → item de origem do snapshot. */
export function dietItemResponseToLogSource(item: DietItemResponse): DietMealLogSourceItem {
  if (item.kind === 'total') {
    return {
      kind: 'total',
      name: item.name,
      nutrients: item.unresolved
        ? null
        : { calories: item.calories, protein: item.protein, carbs: item.carbs, fat: item.fat },
      unresolved: item.unresolved,
    };
  }
  return {
    kind: 'food',
    name: item.food?.name ?? '',
    userFoodId: item.userFoodId,
    quantity: item.quantity,
    unit: item.unit,
    servingId: item.servingId,
    nutrients: item.nutrients,
    resolvedGrams: item.resolvedGrams,
    resolvedMl: item.resolvedMl,
    unresolved: item.unresolved ?? (item.food ? null : 'food_missing'),
  };
}

/** Opção da resposta da dieta (GET /diet-plan) → fonte do snapshot. */
export function dietOptionResponseToLogSource(option: {
  items: ReadonlyArray<DietItemResponse> | null;
  declaredTotals: NutrientTotals | null;
}): DietMealLogSource {
  return {
    items: option.items && option.items.length > 0 ? option.items.map(dietItemResponseToLogSource) : null,
    totals: option.declaredTotals,
  };
}

/**
 * Refeição salva → fonte do snapshot. Refeição com UM item "só total" (o
 * editor do CP-N3.2 grava assim o modo Total, com o nome da refeição no
 * item): o item leva o nome ATUAL da refeição salva (renomear a refeição
 * depois não deixa o registro com o nome antigo).
 */
export function savedMealResponseToLogSource(meal: Pick<SavedMealResponse, 'name' | 'items'>): DietMealLogSource {
  const items = meal.items.map(dietItemResponseToLogSource);
  const [single] = items;
  if (items.length === 1 && single?.kind === 'total') return { items: [{ ...single, name: meal.name }], totals: null };
  return { items, totals: null };
}

/** Alimento com nome (documento do Mongo convertido, ou resposta da API). */
export type DietNamedFood = DietFood & { name: string };

/**
 * Itens de "comi diferente" (alimento + quantidade + unidade, ou "só total" —
 * G4: pode misturar) → fonte do snapshot, com a conta feita pelos alimentos
 * (evaluateDietItem). Alimento ausente → 'food_missing'.
 */
export function dietItemsToLogSource(
  items: ReadonlyArray<DietItemLike>,
  foods: ReadonlyMap<string, DietNamedFood>
): DietMealLogSourceItem[] {
  return items.map(item => {
    const evaluation = evaluateDietItem(item, foods);
    if (item.kind === 'total') {
      return {
        kind: 'total',
        name: item.name ?? '',
        nutrients: evaluation.ok
          ? { calories: evaluation.calories, protein: evaluation.protein, carbs: evaluation.carbs, fat: evaluation.fat }
          : null,
        unresolved: evaluation.ok ? null : evaluation.unresolved,
      };
    }
    const food = foods.get(String(item.userFoodId));
    return {
      kind: 'food',
      name: food?.name ?? '',
      userFoodId: String(item.userFoodId),
      quantity: item.quantity,
      unit: item.unit,
      servingId: item.servingId ?? null,
      nutrients: evaluation.ok
        ? { calories: evaluation.calories, protein: evaluation.protein, carbs: evaluation.carbs, fat: evaluation.fat }
        : null,
      resolvedGrams: evaluation.ok ? (evaluation.resolvedGrams ?? null) : null,
      resolvedMl: evaluation.ok ? (evaluation.resolvedMl ?? null) : null,
      unresolved: evaluation.ok ? null : evaluation.unresolved,
    };
  });
}

/** Item gravado de um registro (resposta do FoodLog) — só o que a volta precisa. */
export interface DietLoggedItemLike extends NutrientTotals {
  name: string;
  quantity?: number;
  unit?: FoodUnit;
  userFoodId?: string;
  servingId?: string;
}

/** Item de "comi diferente" no formato de entrada (o de savedMealItemSchema). */
export type DietDeviationItemInput =
  | { kind: 'food'; userFoodId: string; quantity: number; unit: FoodUnit; servingId?: string }
  | { kind: 'total'; name: string; calories: number; protein: number; carbs: number; fat: number };

/**
 * G3 — Itens de um registro "comi diferente" gravado → os itens para MANDAR de
 * novo (Desfazer depois de uma substituição). Item com alimento, quantidade e
 * unidade volta como alimento; o resto, como "só total" com os valores
 * gravados.
 */
export function loggedItemsToDeviationItems(items: ReadonlyArray<DietLoggedItemLike>): DietDeviationItemInput[] {
  return items.map(item => {
    if (item.userFoodId && item.quantity !== undefined && item.unit && (item.unit !== 'serving' || item.servingId)) {
      return {
        kind: 'food',
        userFoodId: item.userFoodId,
        quantity: item.quantity,
        unit: item.unit,
        ...(item.unit === 'serving' && item.servingId ? { servingId: item.servingId } : {}),
      };
    }
    return { kind: 'total', name: item.name, calories: item.calories, protein: item.protein, carbs: item.carbs, fat: item.fat };
  });
}

// ─── Horário, refeição do Diário e "no horário" ──────────────────────────────

/** 'HH:MM' → minutos desde 00:00; null se ausente ou fora do formato. */
export function parseDietMealTime(time: string | null | undefined): number | null {
  if (typeof time !== 'string') return null;
  // Mesmo formato que o schema aceita (DIET_MEAL_TIME_PATTERN): 'HH:MM'.
  if (!DIET_MEAL_TIME_PATTERN.test(time)) return null;
  const [hours, minutes] = time.split(':');
  return Number(hours) * MINUTES_PER_HOUR + Number(minutes);
}

/**
 * MEAL_SLOT de uma refeição da dieta no Diário — REGRA ÚNICA (API e app):
 * 1. o mealSlot da refeição;
 * 2. sem ele, pela hora da refeição (mealSlotForLocalHour);
 * 3. sem horário, pela `fallbackHour` (0–23):
 *    • marcação (POST /diet-plan/meals/:mealId/log e o pendente offline do
 *      app): a hora local do TOQUE (clientMarkedAt resolvido, ou agora) no
 *      fuso da conta. A substituição mantém o slot da 1ª marcação;
 *    • GET /diet-plan/day, refeição ainda não marcada: a hora local de agora
 *      se o dia é HOJE; outro dia → sem fallback;
 *    • a cópia (POST /food-logs/copy) mantém o slot do registro original;
 * 4. sem nada (ou fallbackHour fora de 0–23), 'other'.
 */
export function resolveDietMealSlot(
  meal: { mealSlot?: MealSlot | null; time?: string | null },
  fallbackHour?: number | null
): MealSlot {
  if (meal.mealSlot) return meal.mealSlot;
  const minutes = parseDietMealTime(meal.time);
  if (minutes !== null) return mealSlotForLocalHour(Math.floor(minutes / MINUTES_PER_HOUR));
  if (typeof fallbackHour === 'number' && Number.isInteger(fallbackHour) && fallbackHour >= 0 && fallbackHour < HOURS_PER_DAY) {
    return mealSlotForLocalHour(fallbackHour);
  }
  return 'other';
}

/**
 * Decisão 7 — `on_time` do evento meal_marked: marcado até
 * MEAL_ON_TIME_WINDOW_MINUTES depois do horário da refeição (hora de parede no
 * fuso do aparelho; antes do horário também conta). Refeição SEM horário: true
 * só se marcada no próprio dia. Fuso inválido lança.
 */
export function isMealMarkedOnTime(input: {
  localDate: LocalDate;
  mealTime?: string | null;
  markedAt: Date;
  timeZone: string;
}): boolean {
  const mealMinutes = parseDietMealTime(input.mealTime);
  if (mealMinutes === null) return toLocalDate(input.markedAt, input.timeZone) === input.localDate;
  const elapsed = wallMinutesFromLocalDate(input.localDate, input.markedAt, input.timeZone);
  return elapsed <= mealMinutes + MEAL_ON_TIME_WINDOW_MINUTES;
}

/**
 * Instante do toque que vale na ordem das marcações (S2): o clientMarkedAt
 * do app, se válido e não estiver além de agora + DIET_MARK_CLIENT_CLOCK_SLACK_MINUTES
 * (relógio adiantado); senão, `now`.
 */
export function resolveClientMarkedAt(clientMarkedAt: string | null | undefined, now: Date): Date {
  if (typeof clientMarkedAt !== 'string') return now;
  const instant = new Date(clientMarkedAt);
  const time = instant.getTime();
  if (!Number.isFinite(time)) return now;
  return time <= now.getTime() + DIET_MARK_CLIENT_CLOCK_SLACK_MINUTES * MS_PER_MINUTE ? instant : now;
}

// ─── Ordem das refeições (Diário e card "Hoje") ──────────────────────────────

/** Refeições por horário (crescente); sem horário vão por último, na ordem da dieta. */
export function orderDietMealsByTime<T extends { time?: string | null }>(meals: ReadonlyArray<T>): T[] {
  return meals
    .map((meal, index) => ({ meal, index, minutes: parseDietMealTime(meal.time) }))
    .sort((a, b) => {
      if (a.minutes === null && b.minutes === null) return a.index - b.index;
      if (a.minutes === null) return 1;
      if (b.minutes === null) return -1;
      return a.minutes - b.minutes || a.index - b.index;
    })
    .map(entry => entry.meal);
}

/**
 * Card "Hoje": até `max` (HOME_TODAY_CARD_MAX_MEALS) refeições — as
 * PENDENTES primeiro (sem marcação), por horário; depois as marcadas, por
 * horário. Sem horário vão por último em cada grupo (M12).
 */
export function selectTodayCardMeals<T extends { time?: string | null; mark?: unknown }>(
  meals: ReadonlyArray<T>,
  max: number = HOME_TODAY_CARD_MAX_MEALS
): T[] {
  const ordered = orderDietMealsByTime(meals);
  const pending = ordered.filter(meal => meal.mark === null || meal.mark === undefined);
  const marked = ordered.filter(meal => meal.mark !== null && meal.mark !== undefined);
  return [...pending, ...marked].slice(0, Math.max(0, max));
}
