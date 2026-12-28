// apps/api/src/services/dietPlan.service.ts
// CP-N3.1 — Dieta com versões (/diet-plan). Um documento por VERSÃO
// (models/DietPlan.ts). "Hoje" é o dia local da CONTA (todayLocalDateKey).
//
// ── PUT (salvar a dieta inteira) ─────────────────────────────────────────────
// • Antes de tudo: os itens com alimento são conferidos com os alimentos DA
//   PESSOA (filtro com userId; arquivado vale — decisão 4). Alimento de outra
//   pessoa/inexistente ou item que não dá conta → 400 com o caminho do item
//   (meals.<i>.options.<j>.items.<k>), nada gravado.
// • Numa transação (runInTransaction), a partir da ÚLTIMA versão (maior
//   número, qualquer status):
//   – baseRevision enviado e diferente da revision dela → 409
//     'dietPlan/revision-conflict' (edição concorrente entre aparelhos).
//     Sem nenhuma versão, a revision atual conta como 0.
//   – effectiveFrom = max(hoje, última.activeFrom). Se última.activeFrom =
//     effectiveFrom (salvou de novo no mesmo dia, ou o fuso "voltou no
//     tempo" e hoje ficou ANTES do início dela) → REGRAVA essa versão
//     (mesmo número), status 'active', sem activeTo (reativa se estava
//     'deactivated'). Nunca nasce versão com início anterior ao da última.
//   – Senão → cria a versão N+1 com activeFrom = hoje e fecha a anterior:
//     a ativa vira 'superseded' com activeTo = hoje; uma desativada cujo
//     activeTo passou de hoje (fuso que voltou) tem o activeTo trazido para
//     hoje — os intervalos nunca se sobrepõem nem se invertem.
//   – revision = revision da última + 1 (conta TODA gravação da conta,
//     inclusive a regravação do mesmo dia e a versão nova).
//   – format sempre DERIVADO (deriveDietFormat).
//   – E11000 (dois PUT ao mesmo tempo criando a mesma versão) → 409
//     'dietPlan/conflict' (nunca 500, nunca a chave na resposta).
// • diet_created { format, source }: só quando a conta NÃO tinha nenhuma
//   versão (primeira dieta). Recriar depois de um DELETE não dispara de novo
//   (é a versão N+1 do mesmo histórico). Enviado DEPOIS do commit.
//
// ── DELETE (ficar sem dieta) ─────────────────────────────────────────────────
// A ativa vira 'deactivated' com activeTo = max(hoje, activeFrom); o
// histórico fica. Se ela começou hoje, o dia de hoje também fica sem dieta
// (registrado para o N3.3). Roda numa transação, condicionado à revision
// lida (um PUT concorrente vira WriteConflict e o withTransaction repete, ou
// 409 'dietPlan/conflict' — nunca um 204 que não desativou nada), e SOMA 1 à
// revision: um aparelho com baseRevision antigo recebe 409 em vez de
// ressuscitar em silêncio a dieta que o outro apagou. O app, depois do
// próprio DELETE, manda o próximo PUT sem baseRevision (o GET dá 404 e não
// há revision a conhecer). Sem ativa → nada (204 idempotente).
//
// ── GET ──────────────────────────────────────────────────────────────────────
// Sem date: a ativa (404 'dietPlan/not-found' sem ela). Com date: a versão
// com activeFrom ≤ date < activeTo (ou sem activeTo), qualquer status; date
// além de hoje + FUTURE_DATE_SLACK_DAYS → 400 'dietPlan/date-out-of-window'.
// Totais com os alimentos ATUAIS (decisão 3), arquivados inclusive; nada é
// recusado na leitura: item sem conta volta com `unresolved`, fora da soma.
//
// Ids de refeição/opção/item: o app manda e mantém entre versões. O servidor
// não consegue impedir 100% que um id de refeição APAGADA seja reusado para
// outra refeição numa versão futura — o app (N3.2) nunca deve reaproveitar.
// Opção B/C e tipos de dia são guardados para TODOS os planos (decisão 2);
// o limite do grátis vale no uso (N3.3/N3.4).
// CP-N3.3 (Tarefa 0): item com porção traz servingLabel; 404 com
// data.revision quando a conta já teve dieta; 400 de item sem conta com o
// código do motivo (reason) por item. findDietPlanVersionFor é a regra
// ÚNICA da "versão do dia" (GET ?date=, GET /day e a marcação).
// Nenhum log; no PostHog só format/source. Nada de nome, macro ou meta.
//
// CP-N3.4 (D3) — metas declaradas PARCIAIS (só kcal obrigatória): gravadas
// como vieram (pickDeclared); toda conta e toda resposta usam as 4
// COMPLETADAS (completePartialTargets, com a proteína do perfil — a meta do
// BLENDi — como no modo manual) e `declaredTargetsDerived` diz quais foram
// derivadas. `dayTotals[].mealsComplete` (decisão 6) vai na resposta. A meta
// do dia (modo dieta) é gravada pelo controller (recordTargetChange), não aqui.

import {
  DIET_PLAN_ERROR_CODES,
  FUTURE_DATE_SLACK_DAYS,
  addDays,
  buildDietItemResponse,
  completePartialTargets,
  computeDietPlanTotals,
  evaluateDietItem,
  resolveDayTypeWeekdays,
  type DietDeclaredTargetsDerived,
  type DietFoodWithLabel,
  type DietItemLike,
  type DietPlanResponse,
  type LocalDate,
  type NutrientTotals,
  type PutDietPlanData,
} from '@blendi/shared';
import type mongoose from 'mongoose';

import { DietPlanModel, type IDietDeclaredTargets, type IDietMeal, type IDietPlan } from '../models/DietPlan';
import { todayLocalDateKey } from '../utils/timezone.utils';
import { runInTransaction } from '../utils/transaction.utils';
import { captureServerEvent } from './analytics.service';
import {
  INVALID_OPTION_MESSAGE,
  collectUserFoodIds,
  dietApiError,
  dietValidationError,
  isDuplicateKeyError,
  loadFoodLookup,
  toDietFoodLookup,
  toDietItemLike,
  toStoredDietItem,
} from './dietFoods.service';

// CP-N3.2 — DIET_PLAN_ERROR_CODES vem do shared (mesmos valores).

export type StoredDietPlan = IDietPlan & { _id: mongoose.Types.ObjectId };

interface DietPlanUser {
  _id: unknown;
  timezone: string;
  /** CP-N3.4 — completa as metas declaradas parciais (ausente = 0). */
  dailyProteinTarget?: number | null;
}

/** CP-N3.4 — proteína que completa metas declaradas parciais (a meta do BLENDi). */
export function declaredFallbackProtein(user: Pick<DietPlanUser, 'dailyProteinTarget'>): number {
  return typeof user.dailyProteinTarget === 'number' && Number.isFinite(user.dailyProteinTarget) ? user.dailyProteinTarget : 0;
}

/**
 * CP-N3.3 (Tarefa 0) — 404 'dietPlan/not-found' com data { revision } quando a
 * conta JÁ teve dieta (a revision da última versão, qualquer status): o app
 * usa como baseRevision do próximo PUT (D11). Conta sem histórico: sem data.
 */
export async function dietPlanNotFound(userId: unknown) {
  const [last] = await DietPlanModel.find({ userId }).sort({ version: -1 }).limit(1).lean<StoredDietPlan[]>();
  return dietApiError(404, DIET_PLAN_ERROR_CODES.notFound, 'Diet plan not found.', {
    ...(last && { data: { revision: last.revision } }),
  });
}
const revisionConflict = () =>
  dietApiError(409, DIET_PLAN_ERROR_CODES.revisionConflict, 'The diet plan was changed on another device.');
const conflict = () => dietApiError(409, DIET_PLAN_ERROR_CODES.conflict, 'The diet plan was saved at the same time elsewhere.');

const iso = (value: Date | string) => new Date(value).toISOString();
const pickTotals = (value: NutrientTotals | null | undefined): NutrientTotals | null =>
  value ? { calories: value.calories, protein: value.protein, carbs: value.carbs, fat: value.fat } : null;

/** CP-N3.4 — metas declaradas como vieram (só os campos informados; kcal sempre). */
function pickDeclared(value: { calories: number; protein?: number; carbs?: number; fat?: number }): IDietDeclaredTargets {
  return {
    calories: value.calories,
    ...(value.protein !== undefined && { protein: value.protein }),
    ...(value.carbs !== undefined && { carbs: value.carbs }),
    ...(value.fat !== undefined && { fat: value.fat }),
  };
}

/** CP-N3.4 — metas declaradas gravadas → as 4 completadas e o que foi derivado. */
export function completeDeclared(
  value: IDietDeclaredTargets | null | undefined,
  fallbackProtein: number
): { totals: NutrientTotals; derived: DietDeclaredTargetsDerived } | null {
  if (!value) return null;
  const completed = completePartialTargets(value, fallbackProtein);
  if (!completed) return null;
  return {
    totals: { calories: completed.calories, protein: completed.protein, carbs: completed.carbs, fat: completed.fat },
    derived: { protein: completed.derived.protein, carbs: completed.derived.carbs, fat: completed.derived.fat },
  };
}

/** Conteúdo gravado de uma versão (sem número, datas nem status). */
export type DietPlanContent = Pick<IDietPlan, 'author' | 'source' | 'format' | 'declaredTargets' | 'dayTypes' | 'meals'>;

function toStoredMeals(meals: PutDietPlanData['meals']): IDietMeal[] {
  return meals.map(meal => ({
    id: meal.id,
    name: meal.name,
    ...(meal.time !== undefined && { time: meal.time }),
    ...(meal.mealSlot !== undefined && { mealSlot: meal.mealSlot }),
    dayTypeIds: [...meal.dayTypeIds],
    referenceOptionId: meal.referenceOptionId,
    options: meal.options.map(option => ({
      id: option.id,
      label: option.label,
      ...(option.items !== undefined && { items: option.items.map(item => toStoredDietItem(item)) }),
      ...(option.totals !== undefined && { totals: pickTotals(option.totals) as NutrientTotals }),
    })),
  }));
}

/** Versão gravada → o formato das contas do shared (metas declaradas completadas, CP-N3.4). */
export function toPlanLike(plan: Pick<IDietPlan, 'declaredTargets' | 'dayTypes' | 'meals'>, fallbackProtein: number) {
  return {
    declaredTargets: completeDeclared(plan.declaredTargets, fallbackProtein)?.totals ?? null,
    dayTypes: (plan.dayTypes ?? []).map(type => ({
      id: type.id,
      weekdays: type.weekdays ?? [],
      declaredTargets: completeDeclared(type.declaredTargets, fallbackProtein)?.totals ?? null,
    })),
    meals: (plan.meals ?? []).map(meal => ({
      id: meal.id,
      dayTypeIds: meal.dayTypeIds ?? [],
      referenceOptionId: meal.referenceOptionId,
      options: (meal.options ?? []).map(option => ({
        id: option.id,
        items: (option.items ?? []).map(toDietItemLike),
        totals: option.totals ?? null,
      })),
    })),
  };
}

function planFoodIds(plan: Pick<IDietPlan, 'meals'>): string[] {
  return collectUserFoodIds((plan.meals ?? []).flatMap(meal => (meal.options ?? []).flatMap(option => option.items ?? [])));
}

async function loadPlanFoods(userId: unknown, plan: Pick<IDietPlan, 'meals'>): Promise<Map<string, DietFoodWithLabel>> {
  return toDietFoodLookup(await loadFoodLookup(userId, planFoodIds(plan)));
}

/** Resposta com a conta feita (dietPlanSchema do shared). */
export function buildDietPlanResponse(
  plan: StoredDietPlan,
  foods: ReadonlyMap<string, DietFoodWithLabel>,
  fallbackProtein: number
): DietPlanResponse {
  const like = toPlanLike(plan, fallbackProtein);
  const planDeclared = completeDeclared(plan.declaredTargets, fallbackProtein);
  const totals = computeDietPlanTotals(like, foods);
  const effective = resolveDayTypeWeekdays(like.dayTypes);
  const foodOf = (item: DietItemLike) => (item.kind === 'food' ? foods.get(String(item.userFoodId)) : undefined);

  return {
    id: String(plan._id),
    version: plan.version,
    revision: plan.revision,
    activeFrom: plan.activeFrom as LocalDate,
    activeTo: (plan.activeTo ?? null) as LocalDate | null,
    status: plan.status,
    author: plan.author,
    source: plan.source,
    format: plan.format,
    declaredTargets: planDeclared?.totals ?? null,
    declaredTargetsDerived: planDeclared?.derived ?? null,
    dayTypes: (plan.dayTypes ?? []).map(type => {
      const declared = completeDeclared(type.declaredTargets, fallbackProtein);
      return {
        id: type.id,
        name: type.name,
        weekdays: [...(type.weekdays ?? [])],
        effectiveWeekdays: effective[type.id] ?? [],
        declaredTargets: declared?.totals ?? null,
        declaredTargetsDerived: declared?.derived ?? null,
      };
    }),
    meals: (plan.meals ?? []).map((meal, mealIndex) => {
      const mealTotals = totals.meals[mealIndex];
      return {
        id: meal.id,
        name: meal.name,
        time: meal.time ?? null,
        mealSlot: meal.mealSlot ?? null,
        dayTypeIds: [...(meal.dayTypeIds ?? [])],
        referenceOptionId: meal.referenceOptionId,
        options: (meal.options ?? []).map((option, optionIndex) => {
          const optionTotals = mealTotals?.options[optionIndex];
          const items = like.meals[mealIndex]?.options[optionIndex]?.items ?? [];
          return {
            id: option.id,
            label: option.label,
            items:
              items.length > 0
                ? items.map((item, itemIndex) =>
                    buildDietItemResponse(item, optionTotals?.items[itemIndex] ?? evaluateDietItem(item, foods), foodOf(item))
                  )
                : null,
            declaredTotals: pickTotals(option.totals),
            totals: optionTotals?.totals ?? null,
            totalsSource: optionTotals?.source ?? 'empty',
          };
        }),
        totals: mealTotals?.totals ?? null,
      };
    }),
    dayTotals: totals.dayTypes.map(day => ({
      dayTypeId: day.dayTypeId,
      mealIds: day.mealIds,
      mealsTotals: day.mealsTotals,
      mealsComplete: day.mealsComplete,
      declaredTargets: day.declaredTargets,
      totals: day.totals,
      source: day.source,
    })),
    unresolvedItems: totals.problems.map(problem => ({
      mealId: problem.mealId,
      optionId: problem.optionId,
      itemIndex: problem.itemIndex,
      itemId: problem.itemId,
      userFoodId: problem.userFoodId,
      unresolved: problem.unresolved,
    })),
    hasArchivedFood: totals.archivedFoodIds.length > 0,
    createdAt: iso(plan.createdAt),
    updatedAt: iso(plan.updatedAt),
  };
}

/** GET /diet-plan — a versão ativa. */
export async function getActiveDietPlan(user: DietPlanUser): Promise<DietPlanResponse> {
  const plan = await DietPlanModel.findOne({ userId: user._id, status: 'active' }).lean<StoredDietPlan>();
  if (!plan) throw await dietPlanNotFound(user._id);
  return buildDietPlanResponse(plan, await loadPlanFoods(user._id, plan), declaredFallbackProtein(user));
}

/**
 * CP-N3.3 — A versão que vale em `date` (activeFrom ≤ date < activeTo, ou sem
 * activeTo), qualquer status; null se nenhuma. Os intervalos não se
 * sobrepõem: a candidata é a última que começou até a data.
 */
export async function findDietPlanVersionFor(userId: unknown, date: LocalDate): Promise<StoredDietPlan | null> {
  const [candidate] = await DietPlanModel.find({ userId, activeFrom: { $lte: date } })
    .sort({ activeFrom: -1 })
    .limit(1)
    .lean<StoredDietPlan[]>();
  if (!candidate || (candidate.activeTo && candidate.activeTo <= date)) return null;
  return candidate;
}

/** 400 'dietPlan/date-out-of-window' para data além de hoje + FUTURE_DATE_SLACK_DAYS. */
export function assertDietDateNotTooFar(date: LocalDate, timezone: string, now: Date): void {
  const today = todayLocalDateKey(timezone, now);
  if (date > addDays(today, FUTURE_DATE_SLACK_DAYS)) {
    throw dietApiError(400, DIET_PLAN_ERROR_CODES.dateOutOfWindow, 'The date is too far in the future.');
  }
}

/** CP-N3.3 — Alimentos (da pessoa, arquivados inclusive) usados por uma versão. */
export async function loadDietPlanFoods(userId: unknown, plan: Pick<IDietPlan, 'meals'>) {
  return loadPlanFoods(userId, plan);
}

/** GET /diet-plan?date= — a versão que valia naquele dia. */
export async function getDietPlanForDate(user: DietPlanUser, date: LocalDate, now: Date): Promise<DietPlanResponse> {
  assertDietDateNotTooFar(date, user.timezone, now);
  const candidate = await findDietPlanVersionFor(user._id, date);
  if (!candidate) throw await dietPlanNotFound(user._id);
  return buildDietPlanResponse(candidate, await loadPlanFoods(user._id, candidate), declaredFallbackProtein(user));
}

/** 400 com o caminho de cada item que não dá conta (alimento alheio, sem densidade...). */
function assertPlanItemsResolve(input: PutDietPlanData, foods: ReadonlyMap<string, DietFoodWithLabel>, meals: IDietMeal[]): void {
  // Só os itens importam aqui (as metas declaradas não entram nos problemas).
  const dayTypes = input.dayTypes.map(type => ({ id: type.id, name: type.name, weekdays: [...type.weekdays] }));
  const totals = computeDietPlanTotals(toPlanLike({ meals, dayTypes, declaredTargets: undefined }, 0), foods);
  if (totals.problems.length === 0) return;
  throw dietValidationError(
    totals.problems.map(problem => {
      const mealIndex = input.meals.findIndex(meal => meal.id === problem.mealId);
      const optionIndex = input.meals[mealIndex]?.options.findIndex(option => option.id === problem.optionId) ?? -1;
      return {
        field: `meals.${mealIndex}.options.${optionIndex}.items.${problem.itemIndex}`,
        message: INVALID_OPTION_MESSAGE,
        reason: problem.unresolved,
      };
    })
  );
}

interface PutResult {
  plan: StoredDietPlan;
  firstVersion: boolean;
}

/** PUT /diet-plan — grava a dieta inteira como a versão de hoje (regras no cabeçalho). */
/**
 * CP-N4.0 — O conteúdo de uma versão a partir do corpo do PUT, sem banco:
 * valida os itens contra os alimentos (400 como no PUT) e calcula o formato.
 * O putDietPlan e a conferência prévia do seed de demonstração usam.
 */
export function buildDietPlanContent(
  user: Pick<DietPlanUser, 'dailyProteinTarget'>,
  input: PutDietPlanData,
  foods: ReadonlyMap<string, DietFoodWithLabel>
): DietPlanContent {
  const meals = toStoredMeals(input.meals);
  assertPlanItemsResolve(input, foods, meals);
  const fallbackProtein = declaredFallbackProtein(user);
  const declaredTargets = input.declaredTargets !== undefined ? pickDeclared(input.declaredTargets) : undefined;
  const dayTypes = input.dayTypes.map(type => ({
    id: type.id,
    name: type.name,
    weekdays: [...type.weekdays],
    ...(type.declaredTargets !== undefined && { declaredTargets: pickDeclared(type.declaredTargets) }),
  }));
  return {
    author: input.author,
    source: input.source,
    format: computeDietPlanTotals(toPlanLike({ meals, dayTypes, declaredTargets }, fallbackProtein), foods)
      .format,
    ...(declaredTargets !== undefined && { declaredTargets }),
    dayTypes,
    meals,
  };
}

/** CP-N4.0 — os ids de Meus alimentos que o corpo do PUT usa. */
export function dietPlanInputFoodIds(input: PutDietPlanData): string[] {
  return planFoodIds({ meals: toStoredMeals(input.meals) });
}

export async function putDietPlan(user: DietPlanUser, input: PutDietPlanData, now: Date): Promise<DietPlanResponse> {
  const userId = user._id;
  const foods = toDietFoodLookup(await loadFoodLookup(userId, dietPlanInputFoodIds(input)));
  const content = buildDietPlanContent(user, input, foods);

  const today = todayLocalDateKey(user.timezone, now);
  const fallbackProtein = declaredFallbackProtein(user);

  let result: PutResult;
  try {
    result = await runInTransaction(async session => {
      const last = await DietPlanModel.findOne({ userId }).sort({ version: -1 }).session(session).lean<StoredDietPlan>();
      const currentRevision = last?.revision ?? 0;
      if (input.baseRevision !== undefined && input.baseRevision !== currentRevision) throw revisionConflict();

      if (last && last.activeFrom >= today) {
        // Mesmo dia (ou fuso que voltou): regrava a última e a deixa ativa.
        const updated = await DietPlanModel.updateOne(
          { _id: last._id, userId, revision: last.revision },
          {
            $set: { ...content, status: 'active', revision: currentRevision + 1 },
            $unset: { activeTo: 1, ...(content.declaredTargets === undefined && { declaredTargets: 1 }) },
          },
          { session, runValidators: true }
        );
        if (updated.matchedCount === 0) throw conflict();
        const plan = await DietPlanModel.findOne({ _id: last._id, userId }).session(session).lean<StoredDietPlan>();
        if (!plan) throw conflict();
        return { plan, firstVersion: false };
      }

      if (last?.status === 'active') {
        await DietPlanModel.updateOne(
          { _id: last._id, userId, status: 'active' },
          { $set: { status: 'superseded', activeTo: today } },
          { session }
        );
      } else if (last?.activeTo && last.activeTo > today) {
        await DietPlanModel.updateOne({ _id: last._id, userId }, { $set: { activeTo: today } }, { session });
      }
      const [created] = await DietPlanModel.create(
        [
          {
            userId,
            version: (last?.version ?? 0) + 1,
            revision: currentRevision + 1,
            activeFrom: today,
            status: 'active',
            ...content,
          },
        ],
        { session }
      );
      if (!created) throw conflict();
      return { plan: created.toObject() as StoredDietPlan, firstVersion: !last };
    });
  } catch (error) {
    if (isDuplicateKeyError(error)) throw conflict();
    throw error;
  }

  if (result.firstVersion) {
    captureServerEvent(String(userId), 'diet_created', { format: content.format, source: content.source });
  }
  return buildDietPlanResponse(result.plan, foods, fallbackProtein);
}

/** DELETE /diet-plan — fica sem dieta; histórico preservado. Sem ativa: nada. */
export async function deactivateDietPlan(user: DietPlanUser, now: Date): Promise<void> {
  const today = todayLocalDateKey(user.timezone, now);
  await runInTransaction(async session => {
    const active = await DietPlanModel.findOne({ userId: user._id, status: 'active' })
      .session(session)
      .lean<StoredDietPlan>();
    if (!active) return;
    const activeTo = active.activeFrom > today ? active.activeFrom : today;
    const updated = await DietPlanModel.updateOne(
      { _id: active._id, userId: user._id, status: 'active', revision: active.revision },
      { $set: { status: 'deactivated', activeTo, revision: active.revision + 1 } },
      { session }
    );
    if (updated.matchedCount === 0) throw conflict();
  });
}
