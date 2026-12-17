// apps/api/src/services/dietFoods.service.ts
// CP-N3.1 — Peças comuns de /user-foods, /saved-meals e /diet-plan: ler os
// alimentos de uma pessoa (SEMPRE com userId no filtro — alimento de outra
// pessoa nunca entra na conta), converter o item gravado para o formato das
// contas do shared (diet/dietMath.ts) e montar o erro de validação de um
// item que não dá conta. Nenhum log aqui: nome de alimento, marca, macro ou
// meta nunca vão para log nem PostHog.

import type { DietFoodWithLabel, DietItemLike, DietItemProblemCode, FoodUnit } from '@blendi/shared';
import mongoose, { type ClientSession } from 'mongoose';

import type { IDietItem } from '../models/dietItemSchema';
import { UserFoodModel, type IUserFood } from '../models/UserFood';
import { VALIDATION_ERROR_CODE, VALIDATION_ERROR_MESSAGE, type ApiError } from '../utils/error.utils';

export type StoredUserFood = IUserFood & { _id: mongoose.Types.ObjectId };

const OBJECT_ID_PATTERN = /^[a-f0-9]{24}$/i;
const DUPLICATE_KEY_ERROR = 11000;

/** Id de rota no formato do Mongo (24 hex). Outro formato → 400 antes de consultar. */
export function isObjectIdString(value: unknown): value is string {
  return typeof value === 'string' && OBJECT_ID_PATTERN.test(value);
}

export function isDuplicateKeyError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: unknown }).code === DUPLICATE_KEY_ERROR;
}

/** Erro de negócio da dieta: status + código 'domínio/erro' e, se houver, data/errors para a resposta. */
export interface DietApiError extends ApiError {
  statusCode: number;
  code: string;
  dietError: true;
  data?: unknown;
  errors?: FieldIssue[];
}

export function dietApiError(
  statusCode: number,
  code: string,
  message: string,
  extra: { data?: unknown; errors?: FieldIssue[] } = {}
): DietApiError {
  return Object.assign(new Error(message), { statusCode, code, dietError: true as const, ...extra });
}

export function isDietApiError(error: unknown): error is DietApiError {
  return error instanceof Error && (error as Partial<DietApiError>).dietError === true;
}

/** 400 validation/invalid-input com os campos (caminho + chave de i18n, nunca o valor). */
export function dietValidationError(errors: FieldIssue[]): DietApiError {
  return dietApiError(400, VALIDATION_ERROR_CODE, VALIDATION_ERROR_MESSAGE, { errors });
}

/** Ids (sem repetir) dos alimentos usados nos itens. */
export function collectUserFoodIds(items: ReadonlyArray<{ kind: string; userFoodId?: unknown }>): string[] {
  return [
    ...new Set(items.filter(item => item.kind === 'food' && item.userFoodId != null).map(item => String(item.userFoodId))),
  ];
}

/**
 * Alimentos da PESSOA por id (arquivados inclusive — decisão 4). Id de outra
 * pessoa ou inexistente simplesmente não volta (o item fica 'food_missing').
 */
export async function loadFoodLookup(
  userId: unknown,
  ids: readonly string[],
  session?: ClientSession
): Promise<Map<string, StoredUserFood>> {
  const valid = ids.filter(isObjectIdString);
  if (valid.length === 0) return new Map();
  const foods = await UserFoodModel.find({ _id: { $in: valid }, userId })
    .session(session ?? null)
    .lean<StoredUserFood[]>();
  return new Map(foods.map(food => [String(food._id), food]));
}

/** Alimento como as contas e a resposta do item esperam (null → ausente). */
export function toDietFood(food: StoredUserFood): DietFoodWithLabel {
  return {
    name: food.name,
    brand: food.brand ?? null,
    base: food.base,
    calories: food.calories,
    protein: food.protein,
    carbs: food.carbs,
    fat: food.fat,
    unitWeightGrams: food.unitWeightGrams ?? null,
    densityGPerMl: food.densityGPerMl ?? null,
    servings: (food.servings ?? []).map(serving => ({
      id: serving.id,
      grams: serving.grams ?? null,
      ml: serving.ml ?? null,
      // CP-N3.3 (Tarefa 0) — servingLabel na resposta do item.
      label: serving.label,
    })),
    archivedAt: food.archivedAt ?? null,
  };
}

export function toDietFoodLookup(foods: ReadonlyMap<string, StoredUserFood>): Map<string, DietFoodWithLabel> {
  return new Map([...foods].map(([id, food]) => [id, toDietFood(food)]));
}

/** Item gravado (Mongo) → item das contas do shared. */
export function toDietItemLike(item: IDietItem): DietItemLike {
  if (item.kind === 'total') {
    return {
      kind: 'total',
      id: item.id ?? null,
      name: item.name ?? '',
      calories: item.calories ?? 0,
      protein: item.protein ?? 0,
      carbs: item.carbs ?? 0,
      fat: item.fat ?? 0,
    };
  }
  return {
    kind: 'food',
    id: item.id ?? null,
    userFoodId: String(item.userFoodId),
    quantity: item.quantity ?? 0,
    unit: item.unit as FoodUnit,
    servingId: item.servingId ?? null,
  };
}

/** Item validado pelo shared → subdocumento (ObjectId do alimento; sem campo vazio). */
export function toStoredDietItem(
  item:
    | { kind: 'food'; id?: string; userFoodId: string; quantity: number; unit: FoodUnit; servingId?: string }
    | { kind: 'total'; id?: string; name: string; calories: number; protein: number; carbs: number; fat: number }
): IDietItem {
  if (item.kind === 'total') {
    return {
      kind: 'total',
      ...(item.id !== undefined && { id: item.id }),
      name: item.name,
      calories: item.calories,
      protein: item.protein,
      carbs: item.carbs,
      fat: item.fat,
    };
  }
  return {
    kind: 'food',
    ...(item.id !== undefined && { id: item.id }),
    userFoodId: new mongoose.Types.ObjectId(item.userFoodId),
    quantity: item.quantity,
    unit: item.unit,
    ...(item.servingId !== undefined && { servingId: item.servingId }),
  };
}

/**
 * Um campo do erro de validação: caminho + chave de i18n (nunca o valor).
 * CP-N3.3 (Tarefa 0) — item que não dá conta leva também o CÓDIGO do motivo
 * (DIET_ITEM_PROBLEM_CODES: needs_density, serving_not_found, food_missing…),
 * nunca dado do alimento (dietFieldIssueSchema do shared).
 */
export interface FieldIssue {
  field: string;
  message: string;
  reason?: DietItemProblemCode;
}

export const INVALID_OPTION_MESSAGE = 'errors.validation.invalid_option';

/**
 * CP-N3.3 — 400 de itens que não dão conta numa marcação, registro de alimento
 * ou de refeição salva: um campo por item (caminho de `fieldOf`) com o código
 * do motivo. Nunca o nome nem os valores do alimento.
 */
export function dietItemsValidationError(
  problems: ReadonlyArray<{ itemIndex: number; reason: DietItemProblemCode }>,
  fieldOf: (itemIndex: number, reason: DietItemProblemCode) => string
): DietApiError {
  return dietValidationError(
    problems.map(problem => ({
      field: fieldOf(problem.itemIndex, problem.reason),
      message: INVALID_OPTION_MESSAGE,
      reason: problem.reason,
    }))
  );
}
