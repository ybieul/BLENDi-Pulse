// apps/api/src/utils/dietHttp.utils.ts
// CP-N3.1 — Respostas de erro comuns de /user-foods, /saved-meals e
// /diet-plan. Erro de validação leva só o caminho e a chave de i18n (nunca o
// valor enviado); erro de negócio da dieta (dietApiError) sai com o código e,
// quando houver, `data` (ex.: limite do grátis) e `errors` (item que não dá
// conta). O resto segue para o errorHandler.

import type { NextFunction, Request, Response } from 'express';
import type { ZodError } from 'zod';

import { isDietApiError } from '../services/dietFoods.service';
import { sendErrorResponse, VALIDATION_ERROR_CODE, VALIDATION_ERROR_MESSAGE } from './error.utils';

export function sendZodValidationError(res: Response, err: ZodError): void {
  sendErrorResponse(res, {
    statusCode: 400,
    code: VALIDATION_ERROR_CODE,
    message: VALIDATION_ERROR_MESSAGE,
    errors: err.issues.map(issue => ({ field: issue.path.join('.') || 'root', message: issue.message })),
  });
}

/** Erro de negócio da dieta → resposta; outro erro → errorHandler. */
export function handleDietError(err: unknown, res: Response, next: NextFunction): void {
  if (isDietApiError(err)) {
    sendErrorResponse(res, {
      statusCode: err.statusCode,
      code: err.code,
      message: err.message,
      ...(err.errors !== undefined && { errors: err.errors }),
      ...(err.data !== undefined && { data: err.data }),
    });
    return;
  }
  next(err);
}

export function routeId(req: Request): string {
  const id = req.params.id;
  return typeof id === 'string' ? id : '';
}
