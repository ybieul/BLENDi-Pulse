// apps/api/src/controllers/foodLog.controller.ts
// CP-N1.1 — Registro manual (registro rápido): POST, PATCH e DELETE
// /food-logs. Regras no serviço (services/foodLog.service.ts). Sem XP,
// missões, streak nem relatório (CP-N1.4). Nenhum log com nome de item,
// quantidade ou valor nutricional: a linha da requisição (requestLogger) já
// leva rota, status e o código de erro.

import { createFoodLogSchema, updateFoodLogSchema } from '@blendi/shared';
import type { NextFunction, Request, Response } from 'express';
import type { ZodError } from 'zod';

import {
  createManualFoodLog,
  deleteFoodLog as deleteFoodLogById,
  updateManualFoodLog,
} from '../services/foodLog.service';
import { sendErrorResponse, VALIDATION_ERROR_CODE, VALIDATION_ERROR_MESSAGE } from '../utils/error.utils';
import { loadTargetUser } from './nutrition.controller';

function sendValidationError(res: Response, err: ZodError): void {
  sendErrorResponse(res, {
    statusCode: 400,
    code: VALIDATION_ERROR_CODE,
    message: VALIDATION_ERROR_MESSAGE,
    // Só o caminho e a chave de i18n: nunca o valor enviado.
    errors: err.issues.map(issue => ({ field: issue.path.join('.') || 'root', message: issue.message })),
  });
}

function routeId(req: Request): string {
  const id = req.params.id;
  return typeof id === 'string' ? id : '';
}

/** POST /food-logs — 201 gravado; 200 com o registro existente no reenvio do mesmo clientRequestId. */
export async function createFoodLog(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const parsed = createFoodLogSchema.safeParse(req.body);
    if (!parsed.success) {
      sendValidationError(res, parsed.error);
      return;
    }

    const user = await loadTargetUser(req, res);
    if (!user) return;

    const result = await createManualFoodLog(user, parsed.data, new Date());
    res.status(result.created ? 201 : 200).json({ success: true, data: { foodLog: result.foodLog } });
  } catch (err) {
    next(err);
  }
}

/** PATCH /food-logs/:id */
export async function updateFoodLog(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const parsed = updateFoodLogSchema.safeParse(req.body);
    if (!parsed.success) {
      sendValidationError(res, parsed.error);
      return;
    }

    const user = await loadTargetUser(req, res);
    if (!user) return;

    const foodLog = await updateManualFoodLog(user, routeId(req), parsed.data, new Date());
    res.status(200).json({ success: true, data: { foodLog } });
  } catch (err) {
    next(err);
  }
}

/** DELETE /food-logs/:id — 204 sem corpo. Manual ou blend (CP-N1.2); outras origens 409. */
export async function deleteFoodLog(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = await loadTargetUser(req, res);
    if (!user) return;

    await deleteFoodLogById(user, routeId(req));
    res.status(204).end();
  } catch (err) {
    next(err);
  }
}
