import { Router, type IRouter } from 'express';
import { getNutritionDay, getNutritionHistory, getNutritionTargets } from '../controllers/nutrition.controller';
import { authenticate } from '../middlewares/authenticate';

// CP-N1.1 — leitura do contador de calorias. Ninguém consome antes do marco M1.
export const nutritionRouter: IRouter = Router();

/**
 * GET /nutrition/day?date=YYYY-MM-DD  🔒 autenticado
 * Registros, totais, meta, quanto falta e "meta de calorias batida" do dia
 * (padrão: hoje no fuso da conta).
 * CP-N4.1 — grátis: dia fora do histórico do plano → 403 'plan/pro-required'.
 */
nutritionRouter.get('/day', authenticate, getNutritionDay);

/**
 * GET /nutrition/history?from=YYYY-MM-DD&to=YYYY-MM-DD  🔒 autenticado
 * Um item por dia do intervalo (até 400 dias) e o resumo do período.
 * CP-N4.1 — cada dia com `completenessLevel`; o resumo com `mealRhythm`;
 * grátis: só os últimos FREE_HISTORY_DAYS dias, com `lockedBefore`.
 */
nutritionRouter.get('/history', authenticate, getNutritionHistory);

/**
 * GET /nutrition/targets?date=YYYY-MM-DD  🔒 autenticado
 * A meta que valeu no dia (padrão: hoje).
 */
nutritionRouter.get('/targets', authenticate, getNutritionTargets);
