import { Router, type IRouter } from 'express';
import { createBlendLog, deleteBlendLog, getBlendHistory, getTodayLogs } from '../controllers/blendLog.controller';
import { authenticate } from '../middlewares/authenticate';

export const blendLogsRouter: IRouter = Router();

/**
 * POST /blend-logs  🔒 autenticado
 * Cria um novo blend log e atualiza métricas derivadas do usuário.
 * CP-N1.2: grava também o registro do diário (FoodLog) na mesma transação;
 * o mesmo clientRequestId de novo → 200 com o blend já gravado, sem repetir
 * blendCount, streak, XP nem missões.
 */
blendLogsRouter.post('/', authenticate, createBlendLog);

/**
 * GET /blend-logs/history  🔒 autenticado
 * Retorna o histórico paginado de blends em um período com agregados do intervalo.
 */
blendLogsRouter.get('/history', authenticate, getBlendHistory);

/**
 * GET /blend-logs/today  🔒 autenticado
 * Retorna os blends do dia atual no timezone do usuário com agregados de macros.
 */
blendLogsRouter.get('/today', authenticate, getTodayLogs);

/**
 * DELETE /blend-logs/:id  🔒 autenticado
 * CP-N1.2 — Apaga um blend do próprio usuário e o registro dele no diário (na
 * mesma transação). Não devolve XP nem blendCount; CP-N1.4a: o streak é
 * recalculado pelos dias que ainda têm registro (ponto único de efeitos).
 */
blendLogsRouter.delete('/:id', authenticate, deleteBlendLog);
