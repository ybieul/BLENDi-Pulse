// apps/mobile/src/features/diet/model/dietDraft.ts
// CP-N3.2 — Rascunho da Minha dieta: estado, ações (reducer puro) e saída
// para o PUT /diet-plan. Sem React, sem rede: testado em dietDraft.cpN32.test.ts.
//
// Regras (decisoes.md):
// • B4: o rascunho guarda SEMPRE a dieta inteira (opções B/C, tipos de dia,
//   dayTypeIds) também no plano grátis. O cadeado é só de interação na tela;
//   nada aqui filtra pelo plano.
// • J1/risco a: ids de refeição, opção, item e tipo de dia são UUID gerados
//   no app (generateClientRequestId) e NUNCA reaproveitados — nem os que
//   vieram do servidor, nem os apagados neste rascunho (`usedIds`). O
//   reducer recusa uma ação com id já usado (segunda trava).
// • B6: nova opção pega o primeiro rótulo livre (a/b/c); apagar a opção de
//   referência reatribui; sempre exatamente UMA referência; opção vazia sai
//   sem items/totals; all_days sempre presente com weekdays [].
// • B5: apagar tipo de dia pede o destino das refeições que só valiam nele
//   (parâmetro `resolution`: apagar ou mover para outro tipo).
// • D11: baseRevision = revision do servidor; sem dieta, a R+1 do próprio
//   DELETE; primeira vez 0 (model/dietRevision.ts). `overwrite` = sem baseRevision.
// • Modo da opção ('foods' | 'total'): o rascunho guarda os dois conteúdos
//   (trocar de modo e voltar não perde nada), mas só o do modo atual vai no PUT.

import {
  DIET_DAY_TYPES_MAX,
  DIET_DEFAULT_DAY_TYPE_ID,
  DIET_ITEMS_PER_OPTION_MAX,
  DIET_MEALS_MAX,
  DIET_OPTIONS_PER_MEAL_MAX,
  DIET_OPTION_LABELS,
  caloriesFromMacros,
  dietPlanResponseToInput,
  putDietPlanSchema,
  type DietAuthor,
  type DietDeclaredTargetsDerived,
  type DietDeclaredTargetsInput,
  type DietItemInput,
  type DietOptionLabel,
  type DietPlanResponse,
  type DietSource,
  type FoodUnit,
  type MealSlot,
  type NutrientTotals,
  type PutDietPlanInput,
} from '@blendi/shared';

import { generateClientRequestId } from '../../../utils/clientRequestId.utils';
import { resolveDietBaseRevision } from './dietRevision';

// ─── Tipos ────────────────────────────────────────────────────────────────────

export type DietOptionMode = 'foods' | 'total';

/** Totais digitados no modo "Total da refeição" (null = campo vazio; NaN = texto inválido). */
export interface DietDraftTotals {
  calories: number | null;
  protein: number | null;
  carbs: number | null;
  fat: number | null;
}

export interface DietDraftFoodItem {
  kind: 'food';
  id: string;
  userFoodId: string;
  /** NaN = texto inválido no campo (o schema acusa e o salvar bloqueia). */
  quantity: number;
  unit: FoodUnit;
  servingId?: string;
}

export interface DietDraftTotalItem extends NutrientTotals {
  kind: 'total';
  id: string;
  name: string;
}

export type DietDraftItem = DietDraftFoodItem | DietDraftTotalItem;
/** Item sem id (o rascunho gera). */
export type DietDraftItemInput = Omit<DietDraftFoodItem, 'id'> | Omit<DietDraftTotalItem, 'id'>;

export interface DietDraftOption {
  id: string;
  label: DietOptionLabel;
  mode: DietOptionMode;
  items: DietDraftItem[];
  totals: DietDraftTotals | null;
}

export interface DietDraftMeal {
  id: string;
  name: string;
  /** 'HH:MM' 24 h (DIET_MEAL_TIME_PATTERN) ou null. */
  time: string | null;
  mealSlot: MealSlot | null;
  /** Vazio = vale em todos os tipos de dia. */
  dayTypeIds: string[];
  referenceOptionId: string;
  options: DietDraftOption[];
}

/**
 * CP-N3.4 — Metas declaradas como a PESSOA informou: só as kcal obrigatórias;
 * P/C/G ausentes são derivados pela API (e pela prévia do app). O rascunho
 * nunca guarda um derivado como se fosse informado (senão o próximo PUT o
 * gravaria "de verdade" — ver withoutDerived).
 */
export type DietDraftDeclaredTargets = DietDeclaredTargetsInput;

export interface DietDraftDayType {
  id: string;
  name: string;
  /** ISO (1 = segunda … 7 = domingo). all_days: sempre []. */
  weekdays: number[];
  declaredTargets: DietDraftDeclaredTargets | null;
}

export interface DietDraftPlan {
  /** null = dieta nova ainda sem autor (obrigatório no primeiro salvamento). */
  author: DietAuthor | null;
  source: DietSource;
  declaredTargets: DietDraftDeclaredTargets | null;
  dayTypes: DietDraftDayType[];
  meals: DietDraftMeal[];
}

export interface DietDraftState {
  plan: DietDraftPlan;
  /** Conteúdo de partida (isDirty compara com ele). */
  initial: DietDraftPlan;
  /** Resposta de onde o rascunho partiu (totais híbridos, motivos de unresolved). */
  serverPlan: DietPlanResponse | null;
  /** D11 — baseRevision do próximo PUT. */
  baseRevision: number;
  /** Todos os ids já vistos ou criados (nunca reaproveitar). */
  usedIds: readonly string[];
}

export interface CreateDietDraftOptions {
  /** Nome gravado do tipo padrão numa dieta nova (texto do i18n: "Todos os dias"). */
  allDaysName: string;
  /** D11 — R+1 guardado depois do próprio DELETE (null = nenhum). */
  knownRevisionAfterDelete?: number | null;
  /**
   * CP-N3.4 — autor de uma dieta NOVA (sem dieta no servidor): quem respondeu
   * "Da nutricionista" no onboarding já começa com 'nutritionist'. Faz parte
   * do estado inicial (não conta como alteração). Ausente = sem autor.
   */
  initialAuthor?: DietAuthor | null;
}

// ─── Criação ────────────────────────────────────────────────────────────────

function emptyPlan(allDaysName: string, initialAuthor: DietAuthor | null = null): DietDraftPlan {
  return {
    author: initialAuthor,
    source: 'manual',
    declaredTargets: null,
    dayTypes: [{ id: DIET_DEFAULT_DAY_TYPE_ID, name: allDaysName, weekdays: [], declaredTargets: null }],
    meals: [],
  };
}

function itemFromInput(item: DietItemInput): DietDraftItem {
  if (item.kind === 'total') {
    return { kind: 'total', id: item.id, name: item.name, calories: item.calories, protein: item.protein, carbs: item.carbs, fat: item.fat };
  }
  return {
    kind: 'food',
    id: item.id,
    userFoodId: item.userFoodId,
    quantity: item.quantity,
    unit: item.unit,
    ...(item.servingId !== undefined && { servingId: item.servingId }),
  };
}

/**
 * CP-N3.4 — A resposta traz as metas declaradas COMPLETADAS (os 4 valores) e,
 * em declaredTargetsDerived, quais foram derivadas. O rascunho fica só com o
 * que a pessoa informou (resposta antiga, sem o campo: os 4 como vieram).
 */
export function withoutDerived(
  targets: DietDeclaredTargetsInput | null | undefined,
  derived: DietDeclaredTargetsDerived | null | undefined,
): DietDraftDeclaredTargets | null {
  if (!targets) return null;
  return {
    calories: targets.calories,
    ...(targets.protein !== undefined && !derived?.protein && { protein: targets.protein }),
    ...(targets.carbs !== undefined && !derived?.carbs && { carbs: targets.carbs }),
    ...(targets.fat !== undefined && !derived?.fat && { fat: targets.fat }),
  };
}

/** Resposta do servidor → rascunho (pelo mapeador do shared: nada se perde — B3). */
export function draftPlanFromResponse(response: DietPlanResponse): DietDraftPlan {
  const input = dietPlanResponseToInput(response);
  const derivedByDayType = new Map(response.dayTypes.map(type => [type.id, type.declaredTargetsDerived]));
  return {
    author: input.author,
    source: input.source,
    declaredTargets: withoutDerived(input.declaredTargets, response.declaredTargetsDerived),
    dayTypes: input.dayTypes.map(type => ({
      id: type.id,
      name: type.name,
      weekdays: [...(type.weekdays ?? [])],
      declaredTargets: withoutDerived(type.declaredTargets, derivedByDayType.get(type.id)),
    })),
    meals: (input.meals ?? []).map(meal => ({
      id: meal.id,
      name: meal.name,
      time: meal.time ?? null,
      mealSlot: meal.mealSlot ?? null,
      dayTypeIds: [...(meal.dayTypeIds ?? [])],
      referenceOptionId: meal.referenceOptionId,
      options: meal.options.map(option => ({
        id: option.id,
        label: option.label,
        mode: option.totals !== undefined && option.items === undefined ? 'total' : 'foods',
        items: (option.items ?? []).map(itemFromInput),
        totals: option.totals
          ? { calories: option.totals.calories, protein: option.totals.protein, carbs: option.totals.carbs, fat: option.totals.fat }
          : null,
      })),
    })),
  };
}

function collectIds(plan: DietDraftPlan): string[] {
  return [
    ...plan.dayTypes.map(type => type.id),
    ...plan.meals.flatMap(meal => [
      meal.id,
      ...meal.options.flatMap(option => [option.id, ...option.items.map(item => item.id)]),
    ]),
  ];
}

/** Rascunho novo: da dieta do servidor ou vazio (sem dieta). */
export function createDietDraft(serverPlan: DietPlanResponse | null, options: CreateDietDraftOptions): DietDraftState {
  const plan = serverPlan ? draftPlanFromResponse(serverPlan) : emptyPlan(options.allDaysName, options.initialAuthor ?? null);
  return {
    plan,
    initial: plan,
    serverPlan,
    baseRevision: resolveDietBaseRevision(serverPlan?.revision ?? null, options.knownRevisionAfterDelete ?? null),
    usedIds: [...new Set(collectIds(plan))],
  };
}

/**
 * M1/M5 — Rebase: o servidor gravou `serverPlan` (a resposta do PUT, ou o
 * corpo de um PUT anterior que tinha chegado), mas o rascunho pode ter mudado
 * depois que aquele corpo saiu. Mantém o `plan` atual (nada do que a pessoa
 * fez some) e troca só o ponto de partida: `serverPlan`, `baseRevision` (a do
 * servidor) e `initial` (o conteúdo gravado — isDirty passa a mostrar só o que
 * mudou DEPOIS do corpo enviado). Os ids da resposta entram em `usedIds`.
 */
export function rebaseDietDraft(state: DietDraftState, serverPlan: DietPlanResponse): DietDraftState {
  const initial = draftPlanFromResponse(serverPlan);
  return {
    ...state,
    initial,
    serverPlan,
    baseRevision: serverPlan.revision,
    usedIds: [...new Set([...state.usedIds, ...collectIds(initial)])],
  };
}

// ─── Ids ──────────────────────────────────────────────────────────────────────

export type DietIdGenerator = () => string;

/** Id novo que o rascunho nunca usou (gera de novo se o gerador repetir). */
export function freshDietId(state: Pick<DietDraftState, 'usedIds'>, generate: DietIdGenerator = generateClientRequestId): string {
  const used = new Set(state.usedIds);
  let id = generate();
  while (used.has(id)) id = generate();
  return id;
}

// ─── Ações ────────────────────────────────────────────────────────────────────

export interface AddMealInput {
  name?: string;
  time?: string | null;
  mealSlot?: MealSlot | null;
  dayTypeIds?: string[];
}

export type DietMealPatch = Partial<Pick<DietDraftMeal, 'name' | 'time' | 'mealSlot' | 'dayTypeIds'>>;
export type DietDayTypePatch = Partial<Pick<DietDraftDayType, 'name' | 'weekdays' | 'declaredTargets'>>;
export type DietItemPatch =
  | Partial<Omit<DietDraftFoodItem, 'id' | 'kind'>>
  | Partial<Omit<DietDraftTotalItem, 'id' | 'kind'>>;

/** B5 — o que fazer com as refeições que só valiam no tipo de dia apagado. */
export type DietDayTypeRemoval = { kind: 'deleteMeals' } | { kind: 'moveTo'; dayTypeId: string };

export type DietDraftAction =
  | { type: 'addMeal'; mealId: string; optionId: string; input: AddMealInput }
  | { type: 'removeMeal'; mealId: string }
  | { type: 'updateMeal'; mealId: string; patch: DietMealPatch }
  | { type: 'addOption'; mealId: string; optionId: string }
  | { type: 'removeOption'; mealId: string; optionId: string }
  | { type: 'setReference'; mealId: string; optionId: string }
  | { type: 'setOptionMode'; mealId: string; optionId: string; mode: DietOptionMode }
  | { type: 'setOptionTotals'; mealId: string; optionId: string; totals: DietDraftTotals | null }
  | { type: 'addItem'; mealId: string; optionId: string; itemId: string; item: DietDraftItemInput }
  | { type: 'updateItem'; mealId: string; optionId: string; itemId: string; patch: DietItemPatch }
  | { type: 'removeItem'; mealId: string; optionId: string; itemId: string }
  | { type: 'setDeclaredTargets'; targets: DietDraftDeclaredTargets | null }
  | { type: 'addDayType'; dayTypeId: string; name: string; weekdays: number[] }
  | { type: 'updateDayType'; dayTypeId: string; patch: DietDayTypePatch }
  | { type: 'removeDayType'; dayTypeId: string; resolution: DietDayTypeRemoval }
  | { type: 'setAuthor'; author: DietAuthor };

function withPlan(state: DietDraftState, plan: DietDraftPlan, newIds: string[] = []): DietDraftState {
  return { ...state, plan, usedIds: newIds.length > 0 ? [...state.usedIds, ...newIds] : state.usedIds };
}

function isUsed(state: DietDraftState, ...ids: string[]): boolean {
  const used = new Set(state.usedIds);
  return ids.some(id => used.has(id));
}

function mapMeal(state: DietDraftState, mealId: string, update: (meal: DietDraftMeal) => DietDraftMeal | null): DietDraftState {
  let changed = false;
  const meals = state.plan.meals.flatMap(meal => {
    if (meal.id !== mealId) return [meal];
    const next = update(meal);
    if (next === meal) return [meal];
    changed = true;
    return next ? [next] : [];
  });
  return changed ? withPlan(state, { ...state.plan, meals }) : state;
}

function mapOption(
  state: DietDraftState,
  mealId: string,
  optionId: string,
  update: (option: DietDraftOption) => DietDraftOption,
): DietDraftState {
  return mapMeal(state, mealId, meal => {
    let changed = false;
    const options = meal.options.map(option => {
      if (option.id !== optionId) return option;
      const next = update(option);
      if (next !== option) changed = true;
      return next;
    });
    return changed ? { ...meal, options } : meal;
  });
}

/** Primeiro rótulo (a/b/c) que a refeição ainda não usa; null se todos usados. */
export function firstFreeOptionLabel(meal: Pick<DietDraftMeal, 'options'>): DietOptionLabel | null {
  const taken = new Set(meal.options.map(option => option.label));
  return DIET_OPTION_LABELS.find(label => !taken.has(label)) ?? null;
}

function newOption(id: string, label: DietOptionLabel): DietDraftOption {
  return { id, label, mode: 'foods', items: [], totals: null };
}

function applyItemPatch(item: DietDraftItem, patch: DietItemPatch): DietDraftItem {
  if (item.kind === 'food') {
    const next: DietDraftFoodItem = { ...item, ...(patch as Partial<Omit<DietDraftFoodItem, 'id' | 'kind'>>) };
    // 'serving' exige servingId; outra unidade não leva (o schema recusa).
    if (next.unit !== 'serving') delete next.servingId;
    return next;
  }
  return { ...item, ...(patch as Partial<Omit<DietDraftTotalItem, 'id' | 'kind'>>) };
}

export function dietDraftReducer(state: DietDraftState, action: DietDraftAction): DietDraftState {
  const { plan } = state;
  switch (action.type) {
    case 'addMeal': {
      if (plan.meals.length >= DIET_MEALS_MAX || isUsed(state, action.mealId, action.optionId)) return state;
      if (action.mealId === action.optionId) return state;
      const [firstLabel] = DIET_OPTION_LABELS;
      const meal: DietDraftMeal = {
        id: action.mealId,
        name: action.input.name ?? '',
        time: action.input.time ?? null,
        mealSlot: action.input.mealSlot ?? null,
        dayTypeIds: [...(action.input.dayTypeIds ?? [])],
        referenceOptionId: action.optionId,
        options: [newOption(action.optionId, firstLabel)],
      };
      return withPlan(state, { ...plan, meals: [...plan.meals, meal] }, [action.mealId, action.optionId]);
    }
    case 'removeMeal':
      return mapMeal(state, action.mealId, () => null);
    case 'updateMeal':
      return mapMeal(state, action.mealId, meal => ({
        ...meal,
        ...action.patch,
        ...(action.patch.dayTypeIds && { dayTypeIds: [...new Set(action.patch.dayTypeIds)] }),
      }));
    case 'addOption': {
      if (isUsed(state, action.optionId)) return state;
      const next = mapMeal(state, action.mealId, meal => {
        if (meal.options.length >= DIET_OPTIONS_PER_MEAL_MAX) return meal;
        const label = firstFreeOptionLabel(meal);
        if (!label) return meal;
        return { ...meal, options: [...meal.options, newOption(action.optionId, label)] };
      });
      return next === state ? state : { ...next, usedIds: [...next.usedIds, action.optionId] };
    }
    case 'removeOption':
      return mapMeal(state, action.mealId, meal => {
        // A refeição tem sempre pelo menos uma opção (o schema exige).
        if (meal.options.length <= 1 || !meal.options.some(option => option.id === action.optionId)) return meal;
        const options = meal.options.filter(option => option.id !== action.optionId);
        const referenceOptionId =
          meal.referenceOptionId === action.optionId ? options[0].id : meal.referenceOptionId;
        return { ...meal, options, referenceOptionId };
      });
    case 'setReference':
      return mapMeal(state, action.mealId, meal =>
        meal.referenceOptionId === action.optionId || !meal.options.some(option => option.id === action.optionId)
          ? meal
          : { ...meal, referenceOptionId: action.optionId },
      );
    case 'setOptionMode':
      return mapOption(state, action.mealId, action.optionId, option =>
        option.mode === action.mode ? option : { ...option, mode: action.mode },
      );
    case 'setOptionTotals':
      return mapOption(state, action.mealId, action.optionId, option => ({ ...option, totals: action.totals }));
    case 'addItem': {
      if (isUsed(state, action.itemId)) return state;
      const next = mapOption(state, action.mealId, action.optionId, option =>
        option.items.length >= DIET_ITEMS_PER_OPTION_MAX
          ? option
          : { ...option, items: [...option.items, { ...action.item, id: action.itemId }] },
      );
      return next === state ? state : { ...next, usedIds: [...next.usedIds, action.itemId] };
    }
    case 'updateItem':
      return mapOption(state, action.mealId, action.optionId, option => ({
        ...option,
        items: option.items.map(item => (item.id === action.itemId ? applyItemPatch(item, action.patch) : item)),
      }));
    case 'removeItem':
      return mapOption(state, action.mealId, action.optionId, option =>
        option.items.some(item => item.id === action.itemId)
          ? { ...option, items: option.items.filter(item => item.id !== action.itemId) }
          : option,
      );
    case 'setDeclaredTargets':
      return withPlan(state, { ...plan, declaredTargets: action.targets ? { ...action.targets } : null });
    case 'addDayType': {
      if (plan.dayTypes.length >= DIET_DAY_TYPES_MAX || isUsed(state, action.dayTypeId)) return state;
      const dayType: DietDraftDayType = {
        id: action.dayTypeId,
        name: action.name,
        weekdays: [...new Set(action.weekdays)],
        declaredTargets: null,
      };
      return withPlan(state, { ...plan, dayTypes: [...plan.dayTypes, dayType] }, [action.dayTypeId]);
    }
    case 'updateDayType': {
      const index = plan.dayTypes.findIndex(type => type.id === action.dayTypeId);
      if (index < 0) return state;
      const current = plan.dayTypes[index];
      const isDefault = current.id === DIET_DEFAULT_DAY_TYPE_ID;
      const next: DietDraftDayType = {
        ...current,
        ...action.patch,
        // all_days cobre os dias que os outros não listam: weekdays sempre [].
        weekdays: isDefault ? [] : [...new Set(action.patch.weekdays ?? current.weekdays)],
      };
      const dayTypes = plan.dayTypes.map((type, typeIndex) => (typeIndex === index ? next : type));
      return withPlan(state, { ...plan, dayTypes });
    }
    case 'removeDayType': {
      const { dayTypeId, resolution } = action;
      if (dayTypeId === DIET_DEFAULT_DAY_TYPE_ID || !plan.dayTypes.some(type => type.id === dayTypeId)) return state;
      if (
        resolution.kind === 'moveTo' &&
        (resolution.dayTypeId === dayTypeId || !plan.dayTypes.some(type => type.id === resolution.dayTypeId))
      ) {
        return state;
      }
      const meals = plan.meals.flatMap(meal => {
        if (!meal.dayTypeIds.includes(dayTypeId)) return [meal];
        const remaining = meal.dayTypeIds.filter(id => id !== dayTypeId);
        if (remaining.length > 0) return [{ ...meal, dayTypeIds: remaining }];
        // Só valia no tipo apagado (B5): sem isto, dayTypeIds [] = TODOS os dias.
        if (resolution.kind === 'deleteMeals') return [];
        return [{ ...meal, dayTypeIds: [resolution.dayTypeId] }];
      });
      return withPlan(state, { ...plan, dayTypes: plan.dayTypes.filter(type => type.id !== dayTypeId), meals });
    }
    case 'setAuthor':
      return plan.author === action.author ? state : withPlan(state, { ...plan, author: action.author });
    default:
      return state;
  }
}

// ─── Consultas ──────────────────────────────────────────────────────────────

/** B5 — refeições que SÓ valem no tipo de dia (perguntar antes de apagá-lo). */
export function mealsOnlyInDayType(plan: DietDraftPlan, dayTypeId: string): DietDraftMeal[] {
  return plan.meals.filter(meal => meal.dayTypeIds.length > 0 && meal.dayTypeIds.every(id => id === dayTypeId));
}

export function findDraftMeal(plan: DietDraftPlan, mealId: string): DietDraftMeal | undefined {
  return plan.meals.find(meal => meal.id === mealId);
}

/** Ids dos alimentos usados no rascunho (para carregar: totais híbridos e seletor de unidade; o rótulo da porção vem da resposta — T7). */
export function draftUserFoodIds(plan: DietDraftPlan): string[] {
  const ids = new Set<string>();
  for (const meal of plan.meals) {
    for (const option of meal.options) {
      for (const item of option.items) if (item.kind === 'food') ids.add(item.userFoodId);
    }
  }
  return [...ids];
}

// ─── Saída: corpo do PUT ─────────────────────────────────────────────────────

function hasAnyTotal(totals: DietDraftTotals | null): totals is DietDraftTotals {
  return totals !== null && [totals.calories, totals.protein, totals.carbs, totals.fat].some(value => value !== null);
}

/**
 * Totais digitados → totais do PUT. kcal vazio = calculado pelos macros
 * (caloriesFromMacros, 4/4/9 do shared, como no registro rápido); macro
 * vazio = 0. NaN (texto inválido) passa adiante: o schema acusa o campo.
 */
export function resolveDraftTotals(totals: DietDraftTotals): NutrientTotals {
  const protein = totals.protein ?? 0;
  const carbs = totals.carbs ?? 0;
  const fat = totals.fat ?? 0;
  return { calories: totals.calories ?? caloriesFromMacros(protein, carbs, fat), protein, carbs, fat };
}

function itemToInput(item: DietDraftItem): DietItemInput {
  if (item.kind === 'total') {
    return { id: item.id, kind: 'total', name: item.name, calories: item.calories, protein: item.protein, carbs: item.carbs, fat: item.fat };
  }
  return {
    id: item.id,
    kind: 'food',
    userFoodId: item.userFoodId,
    quantity: item.quantity,
    unit: item.unit,
    ...(item.servingId !== undefined && { servingId: item.servingId }),
  };
}

type DietOptionInput = NonNullable<PutDietPlanInput['meals']>[number]['options'][number];

function optionToInput(option: DietDraftOption): DietOptionInput {
  if (option.mode === 'foods' && option.items.length > 0) {
    return { id: option.id, label: option.label, items: option.items.map(itemToInput) };
  }
  if (option.mode === 'total' && hasAnyTotal(option.totals)) {
    return { id: option.id, label: option.label, totals: resolveDraftTotals(option.totals) };
  }
  // Opção vazia: nem items nem totals (items: [] o schema recusa — B6).
  return { id: option.id, label: option.label };
}

/** Conteúdo do rascunho no formato do PUT, SEM baseRevision. */
export function draftPlanToInput(plan: DietDraftPlan): PutDietPlanInput {
  const body = {
    // Sem autor (dieta nova): o campo fica ausente e o schema aponta 'author'.
    ...(plan.author !== null && { author: plan.author }),
    source: plan.source,
    ...(plan.declaredTargets !== null && { declaredTargets: { ...plan.declaredTargets } }),
    dayTypes: plan.dayTypes.map(type => ({
      id: type.id,
      name: type.name,
      weekdays: [...type.weekdays],
      ...(type.declaredTargets !== null && { declaredTargets: { ...type.declaredTargets } }),
    })),
    meals: plan.meals.map(meal => ({
      id: meal.id,
      name: meal.name,
      ...(meal.time !== null && { time: meal.time }),
      ...(meal.mealSlot !== null && { mealSlot: meal.mealSlot }),
      dayTypeIds: [...meal.dayTypeIds],
      referenceOptionId: meal.referenceOptionId,
      options: meal.options.map(optionToInput),
    })),
  };
  return body as PutDietPlanInput;
}

export interface DietPutOptions {
  /** D11 — a pessoa confirmou "Salvar a sua por cima?": PUT sem baseRevision. */
  overwrite?: boolean;
}

/** Corpo do PUT /diet-plan (a dieta INTEIRA — B4) com o baseRevision da D11. */
export function draftToPutInput(state: DietDraftState, options: DietPutOptions = {}): PutDietPlanInput {
  const body = draftPlanToInput(state.plan);
  return options.overwrite ? body : { ...body, baseRevision: state.baseRevision };
}

// ─── Comparação (isDirty, C1) ────────────────────────────────────────────────

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.keys(value as Record<string, unknown>)
        .sort()
        .filter(key => (value as Record<string, unknown>)[key] !== undefined)
        .map(key => [key, canonical((value as Record<string, unknown>)[key])]),
    );
  }
  return value;
}

/** O que o servidor guardaria: o corpo passado pelo schema (aparar texto, padrões), sem baseRevision. */
function normalizedContent(input: PutDietPlanInput): string {
  const content: Partial<PutDietPlanInput> = { ...input };
  delete content.baseRevision;
  const parsed = putDietPlanSchema.safeParse(content);
  return JSON.stringify(canonical(parsed.success ? parsed.data : content));
}

/**
 * C1 — Dois corpos de PUT têm o MESMO conteúdo (ignora baseRevision, ordem
 * de chaves e o que o schema normaliza)? Usado no 409 depois de uma falha de
 * rede: o PUT anterior pode ter chegado; se o servidor já tem exatamente o
 * rascunho, é sucesso (sem tela de conflito).
 */
export function sameDietPlanContent(a: PutDietPlanInput, b: PutDietPlanInput): boolean {
  return normalizedContent(a) === normalizedContent(b);
}

/** Há alteração em relação ao ponto de partida? */
export function isDietDraftDirty(state: DietDraftState): boolean {
  return JSON.stringify(canonical(state.plan)) !== JSON.stringify(canonical(state.initial));
}
