// apps/api/src/middlewares/requirePro.ts
// CP-N0.4 — Guarda das rotas só do Pro (contador de calorias em diante).
// Usar DEPOIS do authenticate. Lê o plano do banco a cada requisição (nada
// vindo do app decide) e responde 403 'plan/pro-required' para conta grátis.
//
// Não aplicado em nenhuma rota existente: as rotas de hoje com limite do
// plano grátis (Pulse AI, Pantry, listas) tratam o plano no próprio
// controller, com prévia/limite em vez de bloqueio.
//
// Uso: router.get('/history/full', authenticate, requirePro, handler)

import type { NextFunction, Request, Response } from 'express';

import { UserModel } from '../models/User';
import { ENTITLEMENT_PROJECTION, PRO_REQUIRED_CODE, getEntitlement } from '../utils/entitlement.utils';
import { sendErrorResponse } from '../utils/error.utils';

export async function requirePro(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const userId = req.user?.sub;
    if (!userId) {
      sendErrorResponse(res, { statusCode: 401, code: 'auth/unauthorized', message: 'Unauthorized.' });
      return;
    }

    const user = await UserModel.findById(userId).select(ENTITLEMENT_PROJECTION).lean().exec();
    if (!user) {
      sendErrorResponse(res, { statusCode: 404, code: 'resource/not-found', message: 'User not found.' });
      return;
    }

    if (!getEntitlement(user).isPro) {
      sendErrorResponse(res, { statusCode: 403, code: PRO_REQUIRED_CODE, message: 'Pulse Pro required.' });
      return;
    }

    next();
  } catch (error) {
    next(error);
  }
}
