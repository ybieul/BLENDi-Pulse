// apps/api/src/controllers/dietPlan.controller.ts
// CP-N3.1 — Dieta com versões: GET, PUT e DELETE /diet-plan. Regras no
// serviço (services/dietPlan.service.ts). O corpo do PUT tem limite próprio
// (DIET_PLAN_BODY_MAX_BYTES, middlewares/dietPlanBody.ts). Nenhum log: nome
// de refeição/alimento, macros e metas nunca vão para log; no PostHog só
// diet_created { format, source }.

import { dietPlanQuerySchema, putDietPlanSchema } from '@blendi/shared';
import type { NextFunction, Request, Response } from 'express';

import {
  deactivateDietPlan,
  getActiveDietPlan,
  getDietPlanForDate,
  putDietPlan as putDietPlanForUser,
} from '../services/dietPlan.service';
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

    const dietPlan = await putDietPlanForUser(user, parsed.data, new Date());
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

    await deactivateDietPlan(user, new Date());
    res.status(204).end();
  } catch (err) {
    handleDietError(err, res, next);
  }
}
