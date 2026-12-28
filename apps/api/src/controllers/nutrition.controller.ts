// apps/api/src/controllers/nutrition.controller.ts
// CP-N1.1 — GET /nutrition/day, /history e /targets. Regras no serviço
// (services/nutrition.service.ts); aqui só a entrada e os erros.
//
// Datas: 'YYYY-MM-DD' de um dia que existe (localDateSchema). Ausente em
// /day e /targets = hoje no fuso da conta. Erros: 400 'nutrition/invalid-date'
// (data mal formada) e 'nutrition/invalid-range' (from > to ou mais de
// LOCAL_DATE_RANGE_MAX_DAYS dias). Nenhum log com valor nutricional.
//
// CP-N4.1 — limite do grátis: /history corta (getPlanHistory, `lockedBefore`);
// /day de um dia fora do limite responde 403 'plan/pro-required' (não há o que
// cortar num dia só). /targets não tem limite: não leva registro nenhum.

import {
  LOCAL_DATE_RANGE_MAX_DAYS,
  canReadDay,
  diffDays,
  localDateSchema,
  type LocalDate,
} from '@blendi/shared';
import type { NextFunction, Request, Response } from 'express';
import mongoose from 'mongoose';

import { UserModel } from '../models/User';
import { TARGET_USER_FIELDS, type TargetUser } from '../services/dailyTarget.service';
import { getDay, getPlanHistory, getTargets } from '../services/nutrition.service';
import { PRO_REQUIRED_CODE, getEntitlement } from '../utils/entitlement.utils';
import { sendErrorResponse } from '../utils/error.utils';
import { todayLocalDateKey } from '../utils/timezone.utils';

export const NUTRITION_ERROR_CODES = {
  invalidDate: 'nutrition/invalid-date',
  invalidRange: 'nutrition/invalid-range',
} as const;

type DateParam = { ok: true; value: LocalDate | undefined } | { ok: false };

/** Query de data: ausente → undefined; repetida, vazia ou mal formada → inválida. */
function readDateParam(raw: unknown): DateParam {
  if (raw === undefined) return { ok: true, value: undefined };
  const parsed = localDateSchema.safeParse(raw);
  return parsed.success ? { ok: true, value: parsed.data } : { ok: false };
}

function sendInvalidDate(res: Response): void {
  sendErrorResponse(res, {
    statusCode: 400,
    code: NUTRITION_ERROR_CODES.invalidDate,
    message: 'Invalid date. Use YYYY-MM-DD.',
  });
}

function sendInvalidRange(res: Response): void {
  sendErrorResponse(res, {
    statusCode: 400,
    code: NUTRITION_ERROR_CODES.invalidRange,
    message: `Invalid range. "from" must not be after "to" and the range must not exceed ${LOCAL_DATE_RANGE_MAX_DAYS} days.`,
  });
}

/**
 * Usuário autenticado com os campos da meta. Responde 401/404 e devolve null
 * quando não dá para seguir.
 */
export async function loadTargetUser(req: Request, res: Response): Promise<TargetUser | null> {
  const userId = req.user?.sub;
  if (!userId || !mongoose.isValidObjectId(userId)) {
    sendErrorResponse(res, { statusCode: 401, code: 'auth/unauthorized', message: 'Unauthorized.' });
    return null;
  }

  const user = await UserModel.findById(userId).select(TARGET_USER_FIELDS).lean<TargetUser>();
  if (!user) {
    sendErrorResponse(res, { statusCode: 404, code: 'resource/not-found', message: 'User not found.' });
    return null;
  }
  return user;
}

async function handleSingleDay(
  req: Request,
  res: Response,
  next: NextFunction,
  read: (user: TargetUser, localDate: LocalDate) => Promise<unknown>,
  { planLimited }: { planLimited: boolean }
): Promise<void> {
  try {
    const date = readDateParam(req.query.date);
    if (!date.ok) {
      sendInvalidDate(res);
      return;
    }

    const user = await loadTargetUser(req, res);
    if (!user) return;

    const today = todayLocalDateKey(user.timezone, new Date());
    const localDate = date.value ?? today;
    if (planLimited && !canReadDay(localDate, today, getEntitlement(user).isPro)) {
      sendErrorResponse(res, {
        statusCode: 403,
        code: PRO_REQUIRED_CODE,
        message: 'This day is older than the free plan history.',
      });
      return;
    }
    res.status(200).json({ success: true, data: await read(user, localDate) });
  } catch (err) {
    next(err);
  }
}

/** GET /nutrition/day?date=YYYY-MM-DD */
export function getNutritionDay(req: Request, res: Response, next: NextFunction): Promise<void> {
  return handleSingleDay(req, res, next, getDay, { planLimited: true });
}

/** GET /nutrition/targets?date=YYYY-MM-DD */
export function getNutritionTargets(req: Request, res: Response, next: NextFunction): Promise<void> {
  return handleSingleDay(req, res, next, getTargets, { planLimited: false });
}

/** GET /nutrition/history?from=YYYY-MM-DD&to=YYYY-MM-DD (os dois obrigatórios). */
export async function getNutritionHistory(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const from = readDateParam(req.query.from);
    const to = readDateParam(req.query.to);
    if (!from.ok || !to.ok || from.value === undefined || to.value === undefined) {
      sendInvalidDate(res);
      return;
    }

    const span = diffDays(from.value, to.value);
    if (span < 0 || span + 1 > LOCAL_DATE_RANGE_MAX_DAYS) {
      sendInvalidRange(res);
      return;
    }

    const user = await loadTargetUser(req, res);
    if (!user) return;

    res.status(200).json({ success: true, data: await getPlanHistory(user, from.value, to.value, new Date()) });
  } catch (err) {
    next(err);
  }
}
