import { Router, type IRouter } from 'express';
import { deleteDietPlan, getDietPlan, putDietPlan } from '../controllers/dietPlan.controller';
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
