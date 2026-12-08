// apps/api/src/services/foodLog.service.ts
// CP-N1.1 — Registro manual (registro rápido) de refeições no FoodLog.
//
// • Totais SEMPRE do servidor: cada valor do item com roundNutrient e os
//   totais = soma dos itens (sumNutrients). O que o app mandar de totais,
//   source ou status é descartado pelo Zod.
// • Idempotência pelo clientRequestId (índice único userId+clientRequestId):
//   o reenvio devolve o registro já gravado, mesmo que a janela de datas já
//   tenha fechado (resposta perdida e reenvio depois da meia-noite).
// • Neste CP só source 'manual' é editável/apagável; sem XP, missões,
//   streak nem relatório (CP-N1.4).

import {
  hasMacroCalorieMismatch,
  isWithinBackdateWindow,
  roundNutrient,
  sumNutrients,
  type CreateFoodLogInput,
  type FoodLogItemInput,
  type FoodLogResponse,
  type LocalDate,
  type UpdateFoodLogInput,
} from '@blendi/shared';
import mongoose from 'mongoose';

import { FoodLogModel, type IFoodLog, type IFoodLogItem } from '../models/FoodLog';
import type { ApiError } from '../utils/error.utils';
import { todayLocalDateKey } from '../utils/timezone.utils';
import { ensureDailyTargetSafely, type TargetUser } from './dailyTarget.service';

export const FOOD_LOG_ERROR_CODES = {
  dateOutOfWindow: 'foodLog/date-out-of-window',
  notFound: 'foodLog/not-found',
  notEditable: 'foodLog/not-editable',
} as const;

const EDITABLE_SOURCES: ReadonlySet<IFoodLog['source']> = new Set(['manual']);
const DUPLICATE_KEY_ERROR = 11000;

function foodLogError(statusCode: number, code: string, message: string): ApiError {
  return Object.assign(new Error(message), { statusCode, code }) as ApiError;
}

const notFound = () => foodLogError(404, FOOD_LOG_ERROR_CODES.notFound, 'Food log not found.');
const notEditable = () =>
  foodLogError(409, FOOD_LOG_ERROR_CODES.notEditable, 'This food log cannot be changed here.');
const outOfWindow = () =>
  foodLogError(400, FOOD_LOG_ERROR_CODES.dateOutOfWindow, 'The date is outside the allowed logging window.');

function isDuplicateKeyError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: unknown }).code === DUPLICATE_KEY_ERROR;
}

/** Valida o fuso da conta com o erro da API (400) e confere a janela de datas. */
function assertWithinWindow(localDate: LocalDate, timezone: string, now: Date): void {
  todayLocalDateKey(timezone, now);
  if (!isWithinBackdateWindow(localDate, timezone, now)) throw outOfWindow();
}

/** Item como vai para o banco: valores nutricionais com 1 casa decimal. */
export function normalizeItem(item: FoodLogItemInput): Omit<IFoodLogItem, '_id'> {
  return {
    name: item.name,
    ...(item.quantity !== undefined && { quantity: roundNutrient(item.quantity) }),
    ...(item.unit !== undefined && { unit: item.unit }),
    ...(item.resolvedGrams !== undefined && { resolvedGrams: roundNutrient(item.resolvedGrams) }),
    ...(item.resolvedMl !== undefined && { resolvedMl: roundNutrient(item.resolvedMl) }),
    calories: roundNutrient(item.calories),
    protein: roundNutrient(item.protein),
    carbs: roundNutrient(item.carbs),
    fat: roundNutrient(item.fat),
    ...(item.userFoodId !== undefined && { userFoodId: new mongoose.Types.ObjectId(item.userFoodId) }),
    ...(item.dietMealId !== undefined && { dietMealId: item.dietMealId }),
    ...(item.dietOptionId !== undefined && { dietOptionId: item.dietOptionId }),
  };
}

/** Itens normalizados e os totais do servidor. */
export function buildItemsAndTotals(items: readonly FoodLogItemInput[]) {
  const normalized = items.map(normalizeItem);
  return { items: normalized, totals: sumNutrients(normalized) };
}

type StoredFoodLog = IFoodLog & { _id: mongoose.Types.ObjectId };

/** Formato de resposta (foodLogSchema do shared). */
export function serializeFoodLog(log: StoredFoodLog): FoodLogResponse {
  return {
    id: String(log._id),
    localDate: log.localDate as LocalDate,
    mealSlot: log.mealSlot,
    source: log.source,
    status: log.status,
    items: log.items.map(item => ({
      id: String(item._id),
      name: item.name,
      ...(item.quantity != null && { quantity: item.quantity }),
      ...(item.unit != null && { unit: item.unit }),
      ...(item.resolvedGrams != null && { resolvedGrams: item.resolvedGrams }),
      ...(item.resolvedMl != null && { resolvedMl: item.resolvedMl }),
      calories: item.calories,
      protein: item.protein,
      carbs: item.carbs,
      fat: item.fat,
      ...(item.userFoodId != null && { userFoodId: String(item.userFoodId) }),
      ...(item.dietMealId != null && { dietMealId: item.dietMealId }),
      ...(item.dietOptionId != null && { dietOptionId: item.dietOptionId }),
    })),
    totals: {
      calories: log.totals.calories,
      protein: log.totals.protein,
      carbs: log.totals.carbs,
      fat: log.totals.fat,
    },
    clientRequestId: log.clientRequestId,
    blendLogId: log.blendLogId ? String(log.blendLogId) : null,
    macroMismatch: log.items.some(item => hasMacroCalorieMismatch(item)),
    createdAt: new Date(log.createdAt).toISOString(),
    updatedAt: new Date(log.updatedAt).toISOString(),
  };
}

function isObjectId(value: string): boolean {
  return /^[a-f0-9]{24}$/i.test(value);
}

export interface CreateFoodLogResult {
  created: boolean;
  foodLog: FoodLogResponse;
}

/** POST /food-logs: 201 quando grava, 200 com o registro existente no reenvio. */
export async function createManualFoodLog(
  user: TargetUser,
  input: CreateFoodLogInput,
  now: Date
): Promise<CreateFoodLogResult> {
  const userId = user._id;
  const findExisting = () =>
    FoodLogModel.findOne({ userId, clientRequestId: input.clientRequestId }).lean<StoredFoodLog>();

  // Reenvio ANTES da janela: a resposta do primeiro POST pode ter se perdido
  // e o reenvio chegar depois da meia-noite, com o dia já fora da janela.
  const existing = await findExisting();
  if (existing) return { created: false, foodLog: serializeFoodLog(existing) };

  assertWithinWindow(input.localDate, user.timezone, now);

  const { items, totals } = buildItemsAndTotals(input.items);
  let created: StoredFoodLog;
  try {
    const doc = await FoodLogModel.create({
      userId,
      localDate: input.localDate,
      mealSlot: input.mealSlot,
      source: 'manual',
      status: 'eaten',
      items,
      totals,
      clientRequestId: input.clientRequestId,
    });
    created = doc.toObject() as StoredFoodLog;
  } catch (error) {
    // Dois envios iguais ao mesmo tempo: o outro gravou primeiro.
    if (!isDuplicateKeyError(error)) throw error;
    const winner = await findExisting();
    if (!winner) throw error;
    return { created: false, foodLog: serializeFoodLog(winner) };
  }

  await ensureDailyTargetSafely(user, input.localDate, now);
  return { created: true, foodLog: serializeFoodLog(created) };
}

async function findOwnEditable(user: TargetUser, id: string): Promise<StoredFoodLog> {
  if (!isObjectId(id)) throw notFound();
  const log = await FoodLogModel.findOne({ _id: id, userId: user._id }).lean<StoredFoodLog>();
  if (!log) throw notFound();
  if (!EDITABLE_SOURCES.has(log.source)) throw notEditable();
  return log;
}

/** PATCH /food-logs/:id (só do próprio usuário e só 'manual'). items substitui a lista. */
export async function updateManualFoodLog(
  user: TargetUser,
  id: string,
  input: UpdateFoodLogInput,
  now: Date
): Promise<FoodLogResponse> {
  const current = await findOwnEditable(user, id);

  const set: Partial<IFoodLog> = {};
  if (input.localDate !== undefined && input.localDate !== current.localDate) {
    assertWithinWindow(input.localDate, user.timezone, now);
    set.localDate = input.localDate;
  }
  if (input.mealSlot !== undefined) set.mealSlot = input.mealSlot;
  if (input.items !== undefined) {
    const { items, totals } = buildItemsAndTotals(input.items);
    set.items = items as IFoodLogItem[];
    set.totals = totals;
  }

  const updated = await FoodLogModel.findOneAndUpdate(
    { _id: current._id, userId: user._id, source: { $in: [...EDITABLE_SOURCES] } },
    { $set: set },
    { new: true, runValidators: true }
  ).lean<StoredFoodLog>();
  // Apagado (ou trocado de origem) entre a leitura e a escrita.
  if (!updated) throw notFound();

  await ensureDailyTargetSafely(user, updated.localDate as LocalDate, now);
  return serializeFoodLog(updated);
}

/** DELETE /food-logs/:id (só do próprio usuário e só 'manual'): apaga de verdade. */
export async function deleteManualFoodLog(user: TargetUser, id: string): Promise<void> {
  const current = await findOwnEditable(user, id);
  const result = await FoodLogModel.deleteOne({
    _id: current._id,
    userId: user._id,
    source: { $in: [...EDITABLE_SOURCES] },
  });
  if (result.deletedCount === 0) throw notFound();
}
