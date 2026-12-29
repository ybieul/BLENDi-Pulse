// apps/api/src/services/savedMeal.service.ts
// CP-N3.1 — Refeições salvas (/saved-meals). Regras:
//
// • Cota do grátis na CRIAÇÃO: FREE_SAVED_MEALS refeições → 403
//   'plan/pro-required' com data { limit: 'saved_meals', max }. Quem deixou
//   de ser Pro com mais continua listando, editando, apagando e usando.
// • Teto total (todos os planos): SAVED_MEALS_TOTAL_MAX → 409
//   'savedMeal/total-limit'. As duas contagens são "teto macio" (ver
//   userFood.service).
// • Itens com alimento: o alimento tem de ser DA PESSOA (filtro com userId;
//   arquivado vale — decisão 4). Alimento de outra pessoa, inexistente ou
//   item que não dá conta (precisa de densidade, passa do teto de um item do
//   FoodLog...) → 400 com o caminho do item.
// • Totais calculados pelo servidor na LEITURA (computeOptionTotals do
//   shared) com os alimentos atuais: editar um alimento vale daqui para
//   frente (decisão 3). Na leitura nada é recusado: item sem conta volta com
//   `unresolved` e fica fora da soma.
// • DELETE apaga de verdade.
// • CP-N3.3 (Tarefa 2): POST /saved-meals/:id/log registra a refeição
//   inteira como UM FoodLog (source 'saved_meal'), snapshot de todos os itens
//   × porção (buildDietMealLogSnapshot do shared). Refeição com um único item
//   "só total" leva o nome ATUAL da refeição (savedMealResponseToLogSource).
//   Item sem conta → 400 com reason. Cota do grátis não se aplica.
// Nenhum log: nome da refeição, dos itens e macros nunca vão para log nem PostHog.

import {
  DIET_LIST_FIRST_PAGE,
  buildDietMealLogSnapshot,
  savedMealResponseToLogSource,
  type LogSavedMealData,
  DIET_QUOTA_LIMIT_KEYS,
  FREE_SAVED_MEALS,
  SAVED_MEALS_TOTAL_MAX,
  SAVED_MEAL_ERROR_CODES,
  buildDietItemResponse,
  computeOptionTotals,
  evaluateDietItem,
  sumNutrients,
  type CreateSavedMealData,
  type DietFoodWithLabel,
  type SavedMealListQuery,
  type SavedMealListResponse,
  type SavedMealResponse,
  type UpdateSavedMealData,
} from '@blendi/shared';
import type mongoose from 'mongoose';

import type { IDietItem } from '../models/dietItemSchema';
import { SavedMealModel, type ISavedMeal } from '../models/SavedMeal';
import { PRO_REQUIRED_CODE } from '../utils/entitlement.utils';
import {
  INVALID_OPTION_MESSAGE,
  collectUserFoodIds,
  dietApiError,
  dietItemsValidationError,
  dietValidationError,
  isDuplicateKeyError,
  isObjectIdString,
  loadFoodLookup,
  toDietFoodLookup,
  toDietItemLike,
  toStoredDietItem,
} from './dietFoods.service';
import type { TargetUser } from './dailyTarget.service';
import { createIdempotentFoodLog, toStoredLogItem, type CreateFoodLogResult } from './foodLog.service';
import { loadIsPro } from './userFood.service';

// CP-N3.2 — SAVED_MEAL_ERROR_CODES e o valor de data.limit do 403 do grátis
// (DIET_QUOTA_LIMIT_KEYS.savedMeals = 'saved_meals') vêm do shared (mesmos valores).

type StoredSavedMeal = ISavedMeal & { _id: mongoose.Types.ObjectId };
type ValidatedItem = CreateSavedMealData['items'][number];

const invalidId = () => dietApiError(400, SAVED_MEAL_ERROR_CODES.invalidId, 'Invalid saved meal id.');
const notFound = () => dietApiError(404, SAVED_MEAL_ERROR_CODES.notFound, 'Saved meal not found.');

const iso = (value: Date | string) => new Date(value).toISOString();

/** Resposta com a conta feita (savedMealSchema do shared). */
function buildSavedMealResponse(meal: StoredSavedMeal, foods: ReadonlyMap<string, DietFoodWithLabel>): SavedMealResponse {
  const items = (meal.items ?? []).map(toDietItemLike);
  const result = computeOptionTotals({ items }, foods);
  return {
    id: String(meal._id),
    name: meal.name,
    mealSlot: meal.mealSlot ?? null,
    items: items.map((item, index) =>
      buildDietItemResponse(
        item,
        result.items[index] ?? evaluateDietItem(item, foods),
        item.kind === 'food' ? foods.get(String(item.userFoodId)) : undefined
      )
    ),
    totals: result.totals ?? sumNutrients([]),
    unresolvedCount: result.problems.length,
    hasArchivedFood: result.archivedFoodIds.length > 0,
    createdAt: iso(meal.createdAt),
    updatedAt: iso(meal.updatedAt),
  };
}

async function serializeMany(userId: unknown, meals: StoredSavedMeal[]): Promise<SavedMealResponse[]> {
  const ids = collectUserFoodIds(meals.flatMap(meal => meal.items ?? []));
  const foods = toDietFoodLookup(await loadFoodLookup(userId, ids));
  return meals.map(meal => buildSavedMealResponse(meal, foods));
}

/**
 * Itens recebidos → subdocumentos, recusando (400) item com alimento que não
 * é da pessoa ou que não dá conta. O caminho do erro é `items.<índice>`.
 */
async function prepareItems(userId: unknown, items: readonly ValidatedItem[]): Promise<IDietItem[]> {
  const stored = items.map(item => toStoredDietItem(item));
  const foods = toDietFoodLookup(await loadFoodLookup(userId, collectUserFoodIds(stored)));
  const result = computeOptionTotals({ items: stored.map(toDietItemLike) }, foods);
  if (result.problems.length > 0) {
    throw dietValidationError(
      result.problems.map(problem => ({
        field: `items.${problem.itemIndex}`,
        message: INVALID_OPTION_MESSAGE,
        reason: problem.unresolved,
      }))
    );
  }
  return stored;
}

export interface CreateSavedMealResult {
  created: boolean;
  savedMeal: SavedMealResponse;
}

async function findByClientRequestId(userId: unknown, clientRequestId: string): Promise<StoredSavedMeal | null> {
  return SavedMealModel.findOne({ userId, clientRequestId }).lean<StoredSavedMeal>();
}

/** POST /saved-meals: 201 criada; 200 no reenvio do mesmo clientRequestId (sem gastar cota). */
export async function createSavedMeal(userId: unknown, input: CreateSavedMealData): Promise<CreateSavedMealResult> {
  if (input.clientRequestId) {
    const existing = await findByClientRequestId(userId, input.clientRequestId);
    if (existing) return { created: false, savedMeal: (await serializeMany(userId, [existing]))[0] };
  }

  const count = await SavedMealModel.countDocuments({ userId });
  if (count >= FREE_SAVED_MEALS && !(await loadIsPro(userId))) {
    throw dietApiError(403, PRO_REQUIRED_CODE, 'Pulse Pro required.', {
      data: { limit: DIET_QUOTA_LIMIT_KEYS.savedMeals, max: FREE_SAVED_MEALS },
    });
  }
  if (count >= SAVED_MEALS_TOTAL_MAX) {
    throw dietApiError(409, SAVED_MEAL_ERROR_CODES.totalLimit, 'This account already has the maximum number of saved meals.', {
      data: { max: SAVED_MEALS_TOTAL_MAX },
    });
  }

  const items = await prepareItems(userId, input.items);
  let saved: StoredSavedMeal;
  try {
    const doc = await SavedMealModel.create({
      userId,
      name: input.name,
      ...(input.mealSlot !== undefined && { mealSlot: input.mealSlot }),
      items,
      ...(input.clientRequestId && { clientRequestId: input.clientRequestId }),
    });
    saved = doc.toObject() as StoredSavedMeal;
  } catch (error) {
    if (!isDuplicateKeyError(error)) throw error;
    const winner = input.clientRequestId ? await findByClientRequestId(userId, input.clientRequestId) : null;
    if (!winner) throw dietApiError(409, SAVED_MEAL_ERROR_CODES.conflict, 'Saved meal conflict.');
    return { created: false, savedMeal: (await serializeMany(userId, [winner]))[0] };
  }
  return { created: true, savedMeal: (await serializeMany(userId, [saved]))[0] };
}

/** GET /saved-meals — mais recentes primeiro (createdAt, _id), paginado. */
export async function listSavedMeals(userId: unknown, query: SavedMealListQuery): Promise<SavedMealListResponse> {
  const { page, limit } = query;
  const [total, meals] = await Promise.all([
    SavedMealModel.countDocuments({ userId }),
    SavedMealModel.find({ userId })
      .sort({ createdAt: -1, _id: -1 })
      .skip((page - DIET_LIST_FIRST_PAGE) * limit)
      .limit(limit)
      .lean<StoredSavedMeal[]>(),
  ]);
  return {
    savedMeals: await serializeMany(userId, meals),
    page,
    limit,
    total,
    totalPages: Math.ceil(total / limit),
  };
}

async function findOwn(userId: unknown, id: string): Promise<StoredSavedMeal> {
  if (!isObjectIdString(id)) throw invalidId();
  const meal = await SavedMealModel.findOne({ _id: id, userId }).lean<StoredSavedMeal>();
  if (!meal) throw notFound();
  return meal;
}

export async function getSavedMeal(userId: unknown, id: string): Promise<SavedMealResponse> {
  return (await serializeMany(userId, [await findOwn(userId, id)]))[0];
}

/** PATCH /saved-meals/:id — items substitui a lista; mealSlot null apaga. Sem cota. */
export async function updateSavedMeal(userId: unknown, id: string, input: UpdateSavedMealData): Promise<SavedMealResponse> {
  const current = await findOwn(userId, id);
  const set: Record<string, unknown> = {};
  const unset: Record<string, 1> = {};
  if (input.name !== undefined) set.name = input.name;
  if (input.mealSlot === null) unset.mealSlot = 1;
  else if (input.mealSlot !== undefined) set.mealSlot = input.mealSlot;
  if (input.items !== undefined) set.items = await prepareItems(userId, input.items);

  const update: Record<string, unknown> = {};
  if (Object.keys(set).length > 0) update.$set = set;
  if (Object.keys(unset).length > 0) update.$unset = unset;
  const updated = await SavedMealModel.findOneAndUpdate({ _id: current._id, userId }, update, {
    new: true,
    runValidators: true,
  }).lean<StoredSavedMeal>();
  if (!updated) throw notFound();
  return (await serializeMany(userId, [updated]))[0];
}

/** DELETE /saved-meals/:id — apaga de verdade. De outra pessoa ou inexistente → 404. */
export async function deleteSavedMeal(userId: unknown, id: string): Promise<void> {
  const current = await findOwn(userId, id);
  const result = await SavedMealModel.deleteOne({ _id: current._id, userId });
  if (result.deletedCount === 0) throw notFound();
}

/** CP-N3.3 — POST /saved-meals/:id/log: 201 registrado; 200 no reenvio do mesmo clientRequestId. */
export async function logSavedMeal(
  user: TargetUser,
  id: string,
  input: LogSavedMealData,
  now: Date
): Promise<CreateFoodLogResult> {
  if (!isObjectIdString(id)) throw invalidId();
  return createIdempotentFoodLog(
    user,
    {
      localDate: input.localDate,
      mealSlot: input.mealSlot,
      source: 'saved_meal',
      clientRequestId: input.clientRequestId,
      ...(input.loggedAt !== undefined && { loggedAt: input.loggedAt }),
      build: async () => {
        const [meal] = await serializeMany(user._id, [await findOwn(user._id, id)]);
        const snapshot = buildDietMealLogSnapshot({
          mealName: meal.name,
          source: savedMealResponseToLogSource(meal),
          ...(input.portionFraction !== undefined && { fraction: input.portionFraction }),
        });
        if (!snapshot.ok) {
          throw dietItemsValidationError(snapshot.error === 'unresolved' ? snapshot.problems : [], index => `items.${index}`);
        }
        return { items: snapshot.items.map(toStoredLogItem), totals: snapshot.totals };
      },
    },
    now
  );
}
