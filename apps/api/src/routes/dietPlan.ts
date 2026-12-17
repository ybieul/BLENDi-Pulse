import { Router, type IRouter } from 'express';
import { deleteDietPlan, getDietPlan, putDietPlan } from '../controllers/dietPlan.controller';
import { getDietDay, markDietMeal } from '../controllers/dietMealLog.controller';
import { authenticate } from '../middlewares/authenticate';

// CP-N3.1 — Dieta com versões (uma ativa por vez; a versão nova vale a partir de hoje).
export const dietPlanRouter: IRouter = Router();

/** GET /diet-plan[?date=YYYY-MM-DD]  🔒 autenticado — 404 sem dieta naquele dia. */
dietPlanRouter.get('/', authenticate, getDietPlan);

/**
 * PUT /diet-plan  🔒 autenticado
 * A dieta inteira. Mesmo dia → regrava a versão de hoje; outro dia → versão
 * N+1. baseRevision divergente → 409. Corpo até DIET_PLAN_BODY_MAX_BYTES.
 */
dietPlanRouter.put('/', authenticate, putDietPlan);

/** DELETE /diet-plan  🔒 autenticado — fica sem dieta; histórico guardado (204). */
dietPlanRouter.delete('/', authenticate, deleteDietPlan);

/**
 * GET /diet-plan/day[?date=YYYY-MM-DD]  🔒 autenticado — CP-N3.3
 * A dieta do dia (versão do dia, tipo de dia, refeições por horário, opção do
 * toque, cadeados e a marcação de cada refeição). 404 sem dieta no dia.
 */
dietPlanRouter.get('/day', authenticate, getDietDay);

/**
 * POST /diet-plan/meals/:mealId/log  🔒 autenticado — CP-N3.3
 * Marca a refeição no dia (comi / pulei / comi diferente). Uma marcação por
 * refeição por dia: marcar de novo substitui (200). Grátis só a opção de
 * menor rótulo (403 plan/pro-required { feature: 'diet_option' }).
 */
dietPlanRouter.post('/meals/:mealId/log', authenticate, markDietMeal);
