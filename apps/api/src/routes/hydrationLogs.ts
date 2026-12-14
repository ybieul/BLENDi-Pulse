import { Router, type IRouter } from 'express';
import { authenticate } from '../middlewares/authenticate';
import { deleteWater, getHydrationHistory, getTodayHydration, logWater } from '../controllers/hydration.controller';

export const hydrationLogsRouter: IRouter = Router();

/**
 * POST /hydration-logs  🔒 autenticado
 * Registra um consumo de água e devolve o total do dia atual.
 */
hydrationLogsRouter.post('/', authenticate, logWater);

/**
 * GET /hydration-logs/history  🔒 autenticado
 * Retorna o histórico paginado de hidratação em um período com agregados diários.
 */
hydrationLogsRouter.get('/history', authenticate, getHydrationHistory);

/**
 * GET /hydration-logs/today  🔒 autenticado
 * Retorna o total de água do dia atual no timezone do usuário e sua meta diária.
 */
hydrationLogsRouter.get('/today', authenticate, getTodayHydration);

/**
 * DELETE /hydration-logs/:id  🔒 autenticado
 * CP-N2.1 — Apaga um registro de água do próprio usuário (204). Outro
 * usuário, inexistente ou id inválido → 404 'hydrationLog/not-found'.
 */
hydrationLogsRouter.delete('/:id', authenticate, deleteWater);
