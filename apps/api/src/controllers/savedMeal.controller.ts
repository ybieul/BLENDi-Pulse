// apps/api/src/controllers/savedMeal.controller.ts
// CP-N3.1 — Refeições salvas: POST, GET (lista e uma), PATCH e DELETE
// /saved-meals. Regras no serviço (services/savedMeal.service.ts). Nenhum
// log: nome da refeição, itens e macros nunca vão para log nem PostHog.

import { createSavedMealSchema, logSavedMealSchema, savedMealListQuerySchema, updateSavedMealSchema } from '@blendi/shared';
import type { NextFunction, Request, Response } from 'express';

import {
  createSavedMeal as createSavedMealForUser,
  deleteSavedMeal as deleteSavedMealById,
  getSavedMeal as getSavedMealById,
  listSavedMeals as listSavedMealsForUser,
  logSavedMeal as logSavedMealForUser,
  updateSavedMeal as updateSavedMealById,
} from '../services/savedMeal.service';
import { onDayChangedSafely } from '../services/dayEffects.service';
import { handleDietError, routeId, sendZodValidationError } from '../utils/dietHttp.utils';
import { loadTargetUser } from './nutrition.controller';

/** POST /saved-meals — 201 criada; 200 no reenvio do mesmo clientRequestId. */
export async function createSavedMeal(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const parsed = createSavedMealSchema.safeParse(req.body);
    if (!parsed.success) {
      sendZodValidationError(res, parsed.error);
      return;
    }
    const user = await loadTargetUser(req, res);
    if (!user) return;

    const result = await createSavedMealForUser(user._id, parsed.data);
    res.status(result.created ? 201 : 200).json({ success: true, data: { savedMeal: result.savedMeal } });
  } catch (err) {
    handleDietError(err, res, next);
  }
}

/** GET /saved-meals?page=&limit= */
export async function listSavedMeals(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const parsed = savedMealListQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      sendZodValidationError(res, parsed.error);
      return;
    }
    const user = await loadTargetUser(req, res);
    if (!user) return;

    res.status(200).json({ success: true, data: await listSavedMealsForUser(user._id, parsed.data) });
  } catch (err) {
    handleDietError(err, res, next);
  }
}

/** GET /saved-meals/:id */
export async function getSavedMeal(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = await loadTargetUser(req, res);
    if (!user) return;

    res.status(200).json({ success: true, data: { savedMeal: await getSavedMealById(user._id, routeId(req)) } });
  } catch (err) {
    handleDietError(err, res, next);
  }
}

/** PATCH /saved-meals/:id */
export async function updateSavedMeal(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const parsed = updateSavedMealSchema.safeParse(req.body);
    if (!parsed.success) {
      sendZodValidationError(res, parsed.error);
      return;
    }
    const user = await loadTargetUser(req, res);
    if (!user) return;

    const savedMeal = await updateSavedMealById(user._id, routeId(req), parsed.data);
    res.status(200).json({ success: true, data: { savedMeal } });
  } catch (err) {
    handleDietError(err, res, next);
  }
}

/** DELETE /saved-meals/:id — apaga de verdade (204). */
export async function deleteSavedMeal(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = await loadTargetUser(req, res);
    if (!user) return;

    await deleteSavedMealById(user._id, routeId(req));
    res.status(204).end();
  } catch (err) {
    handleDietError(err, res, next);
  }
}

/**
 * CP-N3.3 — POST /saved-meals/:id/log — registra a refeição salva (201; 200 no
 * reenvio). Como o POST /food-logs: o ponto único de efeitos roda também no
 * reenvio, com a elegibilidade gravada.
 */
export async function logSavedMeal(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const parsed = logSavedMealSchema.safeParse(req.body);
    if (!parsed.success) {
      sendZodValidationError(res, parsed.error);
      return;
    }
    const user = await loadTargetUser(req, res);
    if (!user) return;

    const now = new Date();
    const result = await logSavedMealForUser(user, routeId(req), parsed.data, now);
    const { localDate } = result.foodLog;
    await onDayChangedSafely({
      userId: user._id,
      timeZone: user.timezone,
      localDates: [localDate],
      now,
      eligibleLocalDate: result.streakEligible ? localDate : null,
    });
    res.status(result.created ? 201 : 200).json({ success: true, data: { foodLog: result.foodLog } });
  } catch (err) {
    handleDietError(err, res, next);
  }
}
