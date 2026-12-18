// apps/api/src/controllers/targets.controller.ts
// CP-N3.4 — GET/PUT /users/me/targets, POST /users/me/targets/notice/ack e
// POST /users/me/consents/health-data. Regras em services/targets.service.ts;
// aqui só a entrada (schemas do shared) e as respostas. Nenhum log: metas,
// corpo e consentimento nunca vão para log (a linha da requisição do
// requestLogger já leva rota, status e código de erro).

import { ackTargetNoticeSchema, healthDataConsentInputSchema, putTargetsSchema } from '@blendi/shared';
import type { NextFunction, Request, Response } from 'express';
import mongoose from 'mongoose';

import {
  ackTargetNotice as ackTargetNoticeForUser,
  getTargetsState,
  putTargets as putTargetsForUser,
  recordHealthDataConsent,
} from '../services/targets.service';
import { handleDietError, sendZodValidationError } from '../utils/dietHttp.utils';
import { sendErrorResponse } from '../utils/error.utils';

function authenticatedUserId(req: Request, res: Response): string | null {
  const userId = req.user?.sub;
  if (!userId || !mongoose.isValidObjectId(userId)) {
    sendErrorResponse(res, { statusCode: 401, code: 'auth/unauthorized', message: 'Unauthorized.' });
    return null;
  }
  return userId;
}

/** GET /users/me/targets — modo, metas de hoje, prévias de cada modo e o aviso único. */
export async function getTargets(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const userId = authenticatedUserId(req, res);
    if (!userId) return;
    res.status(200).json({ success: true, data: { targets: await getTargetsState(userId, new Date()) } });
  } catch (err) {
    handleDietError(err, res, next);
  }
}

/** PUT /users/me/targets — troca modo/base/metas manuais (vale a partir de hoje). */
export async function putTargets(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const parsed = putTargetsSchema.safeParse(req.body);
    if (!parsed.success) {
      sendZodValidationError(res, parsed.error);
      return;
    }
    const userId = authenticatedUserId(req, res);
    if (!userId) return;
    res.status(200).json({ success: true, data: { targets: await putTargetsForUser(userId, parsed.data, new Date()) } });
  } catch (err) {
    handleDietError(err, res, next);
  }
}

/** POST /users/me/targets/notice/ack — 204 (idempotente). */
export async function ackTargetNotice(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const parsed = ackTargetNoticeSchema.safeParse(req.body);
    if (!parsed.success) {
      sendZodValidationError(res, parsed.error);
      return;
    }
    const userId = authenticatedUserId(req, res);
    if (!userId) return;
    await ackTargetNoticeForUser(userId, parsed.data.code);
    res.status(204).end();
  } catch (err) {
    handleDietError(err, res, next);
  }
}

/** POST /users/me/consents/health-data — grava a resposta; a recusa limpa corpo e metas. */
export async function postHealthDataConsent(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const parsed = healthDataConsentInputSchema.safeParse(req.body);
    if (!parsed.success) {
      sendZodValidationError(res, parsed.error);
      return;
    }
    const userId = authenticatedUserId(req, res);
    if (!userId) return;
    res.status(200).json({ success: true, data: await recordHealthDataConsent(userId, parsed.data, new Date()) });
  } catch (err) {
    handleDietError(err, res, next);
  }
}
