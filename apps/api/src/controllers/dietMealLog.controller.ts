// apps/api/src/controllers/dietMealLog.controller.ts
// CP-N3.3 — Marcar refeição da dieta (POST /diet-plan/meals/:mealId/log) e
// o dia da dieta (GET /diet-plan/day). Regras em
// services/dietMealLog.service.ts. Depois de gravar (e também no 200 de
// reenvio/substituição), o ponto único de efeitos (onDayChanged: streak,
// XP, missões) em melhor esforço, como no POST /food-logs. Nenhum log: nome
// de refeição/alimento, valores e ids nunca vão para log; o evento
// meal_marked/meal_skipped sai do APP (T8).

import { dietDayQuerySchema, dietMealIdParamSchema, markDietMealSchema } from '@blendi/shared';
import type { NextFunction, Request, Response } from 'express';

import { onDayChangedSafely } from '../services/dayEffects.service';
import { getDietDay as getDietDayForUser, markDietMeal as markDietMealForUser } from '../services/dietMealLog.service';
import { handleDietError, sendZodValidationError } from '../utils/dietHttp.utils';
import { loadTargetUser } from './nutrition.controller';

/** POST /diet-plan/meals/:mealId/log — 201 primeira marcação do dia; 200 substituição ou reenvio. */
export async function markDietMeal(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const mealId = dietMealIdParamSchema.safeParse(req.params.mealId);
    if (!mealId.success) {
      sendZodValidationError(res, mealId.error);
      return;
    }
    const parsed = markDietMealSchema.safeParse(req.body);
    if (!parsed.success) {
      sendZodValidationError(res, parsed.error);
      return;
    }
    const user = await loadTargetUser(req, res);
    if (!user) return;

    const now = new Date();
    const result = await markDietMealForUser(user, mealId.data, parsed.data, now);
    await onDayChangedSafely({
      userId: user._id,
      timeZone: user.timezone,
      localDates: [result.localDate],
      now,
      eligibleLocalDate: result.eligibleLocalDate,
    });
    res.status(result.outcome === 'created' ? 201 : 200).json({
      success: true,
      data: { foodLog: result.foodLog, outcome: result.outcome, previous: result.previous },
    });
  } catch (err) {
    handleDietError(err, res, next);
  }
}

/** GET /diet-plan/day[?date=YYYY-MM-DD] — a dieta do dia (sem date = hoje no fuso da conta). */
export async function getDietDay(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const parsed = dietDayQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      sendZodValidationError(res, parsed.error);
      return;
    }
    const user = await loadTargetUser(req, res);
    if (!user) return;

    const day = await getDietDayForUser(user, parsed.data.date, new Date());
    res.status(200).json({ success: true, data: { day } });
  } catch (err) {
    handleDietError(err, res, next);
  }
}
