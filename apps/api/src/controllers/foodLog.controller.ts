// apps/api/src/controllers/foodLog.controller.ts
// CP-N1.1 — Registro manual (registro rápido): POST, PATCH e DELETE
// /food-logs. Regras no serviço (services/foodLog.service.ts). CP-N1.4a:
// toda gravação nova, edição e exclusão chama o ponto único de efeitos
// (onDayChanged) em melhor esforço — a resposta não depende dele e o formato
// não mudou. CP-N1.4b: o ponto único também dá/tira o XP das metas do dia
// (as respostas daqui não levam XP); apagar um blend tira o XP dele. O
// relatório fica para o CP-N1.4c. Nenhum log com nome de item,
// quantidade ou valor nutricional: a linha da requisição (requestLogger) já
// leva rota, status e o código de erro.

import { createFoodLogSchema, isStreakEligible, updateFoodLogSchema } from '@blendi/shared';
import type { NextFunction, Request, Response } from 'express';
import type { ZodError } from 'zod';

import {
  createManualFoodLog,
  deleteFoodLog as deleteFoodLogById,
  updateManualFoodLog,
} from '../services/foodLog.service';
import { onDayChangedSafely } from '../services/dayEffects.service';
import { revokeBlendXPSafely } from '../services/dayGoals.service';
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

    const now = new Date();
    const result = await createManualFoodLog(user, parsed.data, now);
    // Reenvio (200) não recalcula nada.
    if (result.created) {
      const { localDate } = result.foodLog;
      await onDayChangedSafely({
        userId: user._id,
        timeZone: user.timezone,
        localDates: [localDate],
        now,
        // CP-N1.4b: só registro elegível dá XP/missão (mesma regra da gravação).
        eligibleLocalDate: isStreakEligible(localDate, user.timezone, now) ? localDate : null,
      });
    }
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

    const now = new Date();
    const { foodLog, previousLocalDate, streakEligible } = await updateManualFoodLog(user, routeId(req), parsed.data, now);
    // Dia antigo e dia novo (o mesmo, se a data não mudou).
    // CP-N1.4b: a edição só dá XP/missão se o registro conta (streakEligible)
    // E a edição é feita a tempo (hoje, ou ontem até as 12:00) — editar um
    // registro antigo não gera XP de um dia passado. O dia antigo só tira.
    const editEligible =
      streakEligible && isStreakEligible(foodLog.localDate, user.timezone, now);
    await onDayChangedSafely({
      userId: user._id,
      timeZone: user.timezone,
      localDates: [previousLocalDate, foodLog.localDate],
      now,
      eligibleLocalDate: editEligible ? foodLog.localDate : null,
    });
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

    const { localDate, blendLogId } = await deleteFoodLogById(user, routeId(req));
    // CP-N1.4b: registro de blend → o XP do blend sai (o FoodLog do blend tem
    // o mesmo dia do BlendLog; blend antigo não tem a chave e mantém o XP).
    if (blendLogId) await revokeBlendXPSafely(String(user._id), localDate, blendLogId);
    await onDayChangedSafely({ userId: user._id, timeZone: user.timezone, localDates: [localDate], now: new Date() });
    res.status(204).end();
  } catch (err) {
    next(err);
  }
}
