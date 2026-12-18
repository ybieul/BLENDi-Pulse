// apps/api/src/controllers/dietPlan.controller.ts
// CP-N3.1 — Dieta com versões: GET, PUT e DELETE /diet-plan. Regras no
// serviço (services/dietPlan.service.ts). O corpo do PUT tem limite próprio
// (DIET_PLAN_BODY_MAX_BYTES, middlewares/dietPlanBody.ts). Nenhum log: nome
// de refeição/alimento, macros e metas nunca vão para log; no PostHog só
// diet_created { format, source }.
//
// CP-N3.4 (D7, A4, decisão 5) — com o modo de meta 'diet': âncora do passado
// ANTES (A3), meta de hoje/futuros refeita DEPOIS (recordTargetChange) e
// metas do dia reconferidas (onTodayChangedSafely). DELETE no modo dieta:
// volta ao modo app com o aviso único 'dietDeactivatedFallback' (o DELETE
// continua 204). Ver services/targets.service.ts.

import { dietPlanQuerySchema, putDietPlanSchema } from '@blendi/shared';
import type { NextFunction, Request, Response } from 'express';

import {
  deactivateDietPlan,
  getActiveDietPlan,
  getDietPlanForDate,
  putDietPlan as putDietPlanForUser,
} from '../services/dietPlan.service';
import { afterDietTargetChange, beforeDietTargetChange } from '../services/targets.service';
import { handleDietError, sendZodValidationError } from '../utils/dietHttp.utils';
import { loadTargetUser } from './nutrition.controller';

/** GET /diet-plan[?date=YYYY-MM-DD] — a ativa, ou a que valia na data. */
export async function getDietPlan(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const parsed = dietPlanQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      sendZodValidationError(res, parsed.error);
      return;
    }
    const user = await loadTargetUser(req, res);
    if (!user) return;

    const dietPlan = parsed.data.date
      ? await getDietPlanForDate(user, parsed.data.date, new Date())
      : await getActiveDietPlan(user);
    res.status(200).json({ success: true, data: { dietPlan } });
  } catch (err) {
    handleDietError(err, res, next);
  }
}

/** PUT /diet-plan — a dieta inteira; vale a partir de hoje (decisão 1). */
export async function putDietPlan(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const parsed = putDietPlanSchema.safeParse(req.body);
    if (!parsed.success) {
      sendZodValidationError(res, parsed.error);
      return;
    }
    const user = await loadTargetUser(req, res);
    if (!user) return;

    const now = new Date();
    await beforeDietTargetChange(user, now);
    const dietPlan = await putDietPlanForUser(user, parsed.data, now);
    await afterDietTargetChange(user, now);
    res.status(200).json({ success: true, data: { dietPlan } });
  } catch (err) {
    handleDietError(err, res, next);
  }
}

/** DELETE /diet-plan — fica sem dieta (204, idempotente). */
export async function deleteDietPlan(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = await loadTargetUser(req, res);
    if (!user) return;

    const now = new Date();
    await beforeDietTargetChange(user, now);
    await deactivateDietPlan(user, now);
    await afterDietTargetChange(user, now, { deactivated: true });
    res.status(204).end();
  } catch (err) {
    handleDietError(err, res, next);
  }
}
