import { Router, type IRouter } from 'express';
import {
  createSavedMeal,
  deleteSavedMeal,
  getSavedMeal,
  listSavedMeals,
  updateSavedMeal,
} from '../controllers/savedMeal.controller';
import { authenticate } from '../middlewares/authenticate';

// CP-N3.1 — Refeições salvas (totais calculados pelo servidor).
export const savedMealsRouter: IRouter = Router();

/**
 * POST /saved-meals  🔒 autenticado
 * Grátis: até FREE_SAVED_MEALS (403 plan/pro-required). Mesmo
 * clientRequestId → 200 com a já criada.
 */
savedMealsRouter.post('/', authenticate, createSavedMeal);

/** GET /saved-meals?page=&limit=  🔒 autenticado */
savedMealsRouter.get('/', authenticate, listSavedMeals);

/** GET /saved-meals/:id  🔒 autenticado */
savedMealsRouter.get('/:id', authenticate, getSavedMeal);

/** PATCH /saved-meals/:id  🔒 autenticado — items substitui a lista. */
savedMealsRouter.patch('/:id', authenticate, updateSavedMeal);

/** DELETE /saved-meals/:id  🔒 autenticado — apaga de verdade (204). */
savedMealsRouter.delete('/:id', authenticate, deleteSavedMeal);
