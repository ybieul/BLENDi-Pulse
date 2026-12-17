import { Router, type IRouter } from 'express';
import {
  createUserFood,
  deleteUserFood,
  getUserFood,
  listUserFoods,
  unarchiveUserFood,
  updateUserFood,
} from '../controllers/userFood.controller';
import { authenticate } from '../middlewares/authenticate';

// CP-N3.1 — Meus alimentos (macros informados uma vez, por 100 g/100 ml/unidade).
export const userFoodsRouter: IRouter = Router();

/**
 * POST /user-foods  🔒 autenticado
 * Cria um alimento. Grátis: até FREE_USER_FOODS ativos (403 plan/pro-required).
 * Mesmo clientRequestId → 200 com o já criado.
 */
userFoodsRouter.post('/', authenticate, createUserFood);

/** GET /user-foods?search=&page=&limit=  🔒 autenticado — só ativos. */
userFoodsRouter.get('/', authenticate, listUserFoods);

/** GET /user-foods/:id  🔒 autenticado — também o arquivado. */
userFoodsRouter.get('/:id', authenticate, getUserFood);

/** PATCH /user-foods/:id  🔒 autenticado — base e origem não mudam. */
userFoodsRouter.patch('/:id', authenticate, updateUserFood);

/** DELETE /user-foods/:id  🔒 autenticado — arquiva (204, idempotente). */
userFoodsRouter.delete('/:id', authenticate, deleteUserFood);

/**
 * POST /user-foods/:id/unarchive  🔒 autenticado — CP-N3.3
 * Desarquiva (200 com o alimento; já ativo → 200 igual). Grátis com a cota de
 * ativos cheia → 403 plan/pro-required { limit: 'user_foods', max }.
 */
userFoodsRouter.post('/:id/unarchive', authenticate, unarchiveUserFood);
