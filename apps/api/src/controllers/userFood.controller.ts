// apps/api/src/controllers/userFood.controller.ts
// CP-N3.1 — Meus alimentos: POST, GET (lista e um), PATCH e DELETE
// /user-foods. Regras no serviço (services/userFood.service.ts); aqui só a
// entrada (schemas do shared) e as respostas. Nenhum log: nome, marca e
// macros nunca vão para log nem PostHog (a linha da requisição do
// requestLogger já leva rota, status e código de erro).

import { createUserFoodSchema, updateUserFoodSchema, userFoodListQuerySchema } from '@blendi/shared';
import type { NextFunction, Request, Response } from 'express';

import {
  archiveUserFood,
  createUserFood as createUserFoodForUser,
  getUserFood as getUserFoodById,
  listUserFoods as listUserFoodsForUser,
  unarchiveUserFood as unarchiveUserFoodById,
  updateUserFood as updateUserFoodById,
} from '../services/userFood.service';
import { afterDietTargetChange, beforeDietTargetChange } from '../services/targets.service';
import { handleDietError, routeId, sendZodValidationError } from '../utils/dietHttp.utils';
import { loadTargetUser } from './nutrition.controller';

/** POST /user-foods — 201 criado; 200 no reenvio do mesmo clientRequestId. */
export async function createUserFood(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const parsed = createUserFoodSchema.safeParse(req.body);
    if (!parsed.success) {
      sendZodValidationError(res, parsed.error);
      return;
    }
    const user = await loadTargetUser(req, res);
    if (!user) return;

    const result = await createUserFoodForUser(user._id, parsed.data);
    res.status(result.created ? 201 : 200).json({ success: true, data: { userFood: result.userFood } });
  } catch (err) {
    handleDietError(err, res, next);
  }
}

/** GET /user-foods?search=&page=&limit= — só ativos. */
export async function listUserFoods(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const parsed = userFoodListQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      sendZodValidationError(res, parsed.error);
      return;
    }
    const user = await loadTargetUser(req, res);
    if (!user) return;

    res.status(200).json({ success: true, data: await listUserFoodsForUser(user._id, parsed.data) });
  } catch (err) {
    handleDietError(err, res, next);
  }
}

/** GET /user-foods/:id — também o arquivado. */
export async function getUserFood(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = await loadTargetUser(req, res);
    if (!user) return;

    res.status(200).json({ success: true, data: { userFood: await getUserFoodById(user._id, routeId(req)) } });
  } catch (err) {
    handleDietError(err, res, next);
  }
}

/** PATCH /user-foods/:id — parcial; vale daqui para frente (decisão 3). */
export async function updateUserFood(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const parsed = updateUserFoodSchema.safeParse(req.body);
    if (!parsed.success) {
      sendZodValidationError(res, parsed.error);
      return;
    }
    const user = await loadTargetUser(req, res);
    if (!user) return;

    // CP-N3.4 (A4) — no modo dieta, a soma calculada usa os macros do
    // alimento: âncora antes, meta de hoje refeita depois (targets.service).
    const now = new Date();
    await beforeDietTargetChange(user, now);
    const userFood = await updateUserFoodById(user._id, routeId(req), parsed.data);
    await afterDietTargetChange(user, now);
    res.status(200).json({ success: true, data: { userFood } });
  } catch (err) {
    handleDietError(err, res, next);
  }
}

/** DELETE /user-foods/:id — arquiva (204, idempotente). */
export async function deleteUserFood(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = await loadTargetUser(req, res);
    if (!user) return;

    await archiveUserFood(user._id, routeId(req), new Date());
    res.status(204).end();
  } catch (err) {
    handleDietError(err, res, next);
  }
}

/** CP-N3.3 — POST /user-foods/:id/unarchive — volta para as listas (200, idempotente). */
export async function unarchiveUserFood(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = await loadTargetUser(req, res);
    if (!user) return;

    const userFood = await unarchiveUserFoodById(user._id, routeId(req));
    res.status(200).json({ success: true, data: { userFood } });
  } catch (err) {
    handleDietError(err, res, next);
  }
}
