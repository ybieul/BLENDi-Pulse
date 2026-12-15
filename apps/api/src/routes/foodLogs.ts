import { Router, type IRouter } from 'express';
import { copyFoodLogs, createFoodLog, deleteFoodLog, updateFoodLog } from '../controllers/foodLog.controller';
import { authenticate } from '../middlewares/authenticate';

// CP-N1.1 — registro manual (registro rápido). CP-N1.4a: criar, editar e apagar
// passam pelo ponto único de efeitos (streak); XP e missões no CP-N1.4b.
export const foodLogsRouter: IRouter = Router();

/**
 * POST /food-logs  🔒 autenticado
 * Grava um registro manual. Mesmo clientRequestId → 200 com o já gravado.
 */
foodLogsRouter.post('/', authenticate, createFoodLog);

/**
 * POST /food-logs/copy  🔒 autenticado · só Pro (403 plan/pro-required)
 * CP-N2.3 — Copia registros (dia inteiro, uma refeição ou logIds) de
 * fromDate para toDate, tudo ou nada. Mesmo clientRequestId → 200 com as
 * cópias já gravadas. Antes do '/:id' (não colide: este é POST).
 */
foodLogsRouter.post('/copy', authenticate, copyFoodLogs);

/**
 * PATCH /food-logs/:id  🔒 autenticado
 * Edita data, refeição ou itens de um registro manual do próprio usuário.
 * CP-N2.1: registro de blend aceita SÓ refeição e porção (portionFraction);
 * os macros saem do BlendLog × fração. Qualquer outro campo → 409.
 */
foodLogsRouter.patch('/:id', authenticate, updateFoodLog);

/**
 * DELETE /food-logs/:id  🔒 autenticado
 * Apaga um registro manual ou de blend do próprio usuário (CP-N1.2: o de
 * blend leva junto o BlendLog, na mesma transação).
 */
foodLogsRouter.delete('/:id', authenticate, deleteFoodLog);
