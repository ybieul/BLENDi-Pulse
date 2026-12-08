import { Router, type IRouter } from 'express';
import { createFoodLog, deleteFoodLog, updateFoodLog } from '../controllers/foodLog.controller';
import { authenticate } from '../middlewares/authenticate';

// CP-N1.1 — registro manual (registro rápido). Sem XP, missões nem streak (CP-N1.4).
export const foodLogsRouter: IRouter = Router();

/**
 * POST /food-logs  🔒 autenticado
 * Grava um registro manual. Mesmo clientRequestId → 200 com o já gravado.
 */
foodLogsRouter.post('/', authenticate, createFoodLog);

/**
 * PATCH /food-logs/:id  🔒 autenticado
 * Edita data, refeição ou itens de um registro manual do próprio usuário.
 */
foodLogsRouter.patch('/:id', authenticate, updateFoodLog);

/**
 * DELETE /food-logs/:id  🔒 autenticado
 * Apaga um registro manual do próprio usuário.
 */
foodLogsRouter.delete('/:id', authenticate, deleteFoodLog);
