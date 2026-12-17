// apps/api/src/services/userFood.service.ts
// CP-N3.1 — Meus alimentos (/user-foods). Regras:
//
// • Cota do grátis na CRIAÇÃO: conta só os ATIVOS (archivedAt null); com
//   FREE_USER_FOODS ativos, o grátis recebe 403 'plan/pro-required' com
//   data { limit: 'user_foods', max }. Quem deixou de ser Pro com mais de
//   FREE_USER_FOODS continua listando, editando, arquivando e usando todos:
//   só criar bloqueia (decisão 2).
// • Teto total (todos os planos, CONTANDO arquivados): USER_FOODS_TOTAL_MAX →
//   409 'userFood/total-limit'. Segura crescimento sem fim.
// • As duas contagens são "teto macio" (como DAILY_FOOD_LOG_MAX em
//   foodLog.service): dois POST ao mesmo tempo no limite podem passar os
//   dois (a contagem não trava a coleção). Serve para segurar volume.
// • clientRequestId (opcional): reenvio → 200 com o mesmo alimento, sem
//   gastar cota (conferido ANTES do plano: assinatura vencida não vira 403
//   para um alimento já criado).
// • DELETE arquiva (decisão 4): some da lista e da busca; a dieta e as
//   refeições salvas que usam o alimento continuam valendo com ele.
// • PATCH vale daqui para frente (decisão 3); a coerência (porção que não dá
//   conta, soma dos macros acima da massa) é conferida no alimento JÁ
//   mesclado (userFoodConsistencyIssues do shared).
// • CP-N3.3: desarquivar (unarchiveUserFood) respeita a cota de ativos do
//   grátis e é idempotente.
// Nenhum log: nome, marca e macros nunca vão para log nem PostHog.

import {
  DIET_LIST_FIRST_PAGE,
  DIET_QUOTA_LIMIT_KEYS,
  FREE_USER_FOODS,
  USER_FOOD_ERROR_CODES,
  USER_FOODS_TOTAL_MAX,
  normalizeFoodName,
  userFoodConsistencyIssues,
  type CreateUserFoodData,
  type UpdateUserFoodData,
  type UserFoodListQuery,
  type UserFoodListResponse,
  type UserFoodResponse,
} from '@blendi/shared';

import { UserModel } from '../models/User';
import { UserFoodModel, type IUserFood } from '../models/UserFood';
import { ENTITLEMENT_PROJECTION, PRO_REQUIRED_CODE, getEntitlement } from '../utils/entitlement.utils';
import {
  dietApiError,
  dietValidationError,
  isDuplicateKeyError,
  isObjectIdString,
  type StoredUserFood,
} from './dietFoods.service';

// CP-N3.2 — USER_FOOD_ERROR_CODES e o valor de data.limit do 403 do grátis
// (DIET_QUOTA_LIMIT_KEYS.userFoods = 'user_foods') vêm do shared (mesmos
// valores de antes): o app compara com as mesmas constantes.

const invalidId = () => dietApiError(400, USER_FOOD_ERROR_CODES.invalidId, 'Invalid user food id.');
const notFound = () => dietApiError(404, USER_FOOD_ERROR_CODES.notFound, 'User food not found.');

/** Plano da conta pela fonte única (getEntitlement). */
export async function loadIsPro(userId: unknown): Promise<boolean> {
  const plan = await UserModel.findById(userId).select(ENTITLEMENT_PROJECTION).lean().exec();
  return getEntitlement(plan).isPro;
}

const iso = (value: Date | string) => new Date(value).toISOString();

/** Formato de resposta (userFoodSchema do shared). */
export function serializeUserFood(food: StoredUserFood): UserFoodResponse {
  return {
    id: String(food._id),
    name: food.name,
    brand: food.brand ?? null,
    base: food.base,
    calories: food.calories,
    protein: food.protein,
    carbs: food.carbs,
    fat: food.fat,
    unitWeightGrams: food.unitWeightGrams ?? null,
    densityGPerMl: food.densityGPerMl ?? null,
    servings: (food.servings ?? []).map(serving => ({
      id: serving.id,
      label: serving.label,
      grams: serving.grams ?? null,
      ml: serving.ml ?? null,
    })),
    state: food.state ?? null,
    origin: food.origin,
    aiSuggested: food.aiSuggested === true,
    archivedAt: food.archivedAt ? iso(food.archivedAt) : null,
    createdAt: iso(food.createdAt),
    updatedAt: iso(food.updatedAt),
  };
}

/** Porções sem campo vazio (grams OU ml). */
function storedServings(servings: CreateUserFoodData['servings']): IUserFood['servings'] {
  return servings.map(serving => ({
    id: serving.id,
    label: serving.label,
    ...(serving.grams !== undefined && { grams: serving.grams }),
    ...(serving.ml !== undefined && { ml: serving.ml }),
  }));
}

export interface CreateUserFoodResult {
  created: boolean;
  userFood: UserFoodResponse;
}

async function findByClientRequestId(userId: unknown, clientRequestId: string): Promise<StoredUserFood | null> {
  return UserFoodModel.findOne({ userId, clientRequestId }).lean<StoredUserFood>();
}

/** POST /user-foods: 201 criado; 200 no reenvio do mesmo clientRequestId. */
export async function createUserFood(userId: unknown, input: CreateUserFoodData): Promise<CreateUserFoodResult> {
  if (input.clientRequestId) {
    const existing = await findByClientRequestId(userId, input.clientRequestId);
    if (existing) return { created: false, userFood: serializeUserFood(existing) };
  }

  if (!(await loadIsPro(userId))) {
    const active = await UserFoodModel.countDocuments({ userId, archivedAt: null });
    if (active >= FREE_USER_FOODS) {
      throw dietApiError(403, PRO_REQUIRED_CODE, 'Pulse Pro required.', {
        data: { limit: DIET_QUOTA_LIMIT_KEYS.userFoods, max: FREE_USER_FOODS },
      });
    }
  }
  const total = await UserFoodModel.countDocuments({ userId });
  if (total >= USER_FOODS_TOTAL_MAX) {
    throw dietApiError(409, USER_FOOD_ERROR_CODES.totalLimit, 'This account already has the maximum number of foods.', {
      data: { max: USER_FOODS_TOTAL_MAX },
    });
  }

  try {
    const doc = await UserFoodModel.create({
      userId,
      name: input.name,
      ...(input.brand != null && { brand: input.brand }),
      base: input.base,
      calories: input.calories,
      protein: input.protein,
      carbs: input.carbs,
      fat: input.fat,
      ...(input.unitWeightGrams != null && { unitWeightGrams: input.unitWeightGrams }),
      ...(input.densityGPerMl != null && { densityGPerMl: input.densityGPerMl }),
      servings: storedServings(input.servings),
      ...(input.state != null && { state: input.state }),
      origin: input.origin,
      aiSuggested: false,
      normalizedName: normalizeFoodName(input.name),
      archivedAt: null,
      ...(input.clientRequestId && { clientRequestId: input.clientRequestId }),
    });
    return { created: true, userFood: serializeUserFood(doc.toObject() as StoredUserFood) };
  } catch (error) {
    // Dois envios iguais ao mesmo tempo: o outro gravou primeiro.
    if (!isDuplicateKeyError(error)) throw error;
    const winner = input.clientRequestId ? await findByClientRequestId(userId, input.clientRequestId) : null;
    // E11000 nunca escapa (a mensagem dele traz o valor da chave).
    if (!winner) throw dietApiError(409, USER_FOOD_ERROR_CODES.conflict, 'User food conflict.');
    return { created: false, userFood: serializeUserFood(winner) };
  }
}

/** Escapa metacaractere de regex (o termo já vem normalizado; defesa em profundidade). */
function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const LIST_SORT = { normalizedName: 1, _id: 1 } as const;

/**
 * GET /user-foods — só ativos. Com ?search=: primeiro os que COMEÇAM com o
 * termo, depois os que o CONTÊM no meio (cada grupo por nome normalizado e
 * _id, ordem estável); a paginação corre sobre os dois grupos em sequência.
 */
export async function listUserFoods(userId: unknown, query: UserFoodListQuery): Promise<UserFoodListResponse> {
  const { page, limit, search } = query;
  const skip = (page - DIET_LIST_FIRST_PAGE) * limit;
  const active = { userId, archivedAt: null };

  const groups: Array<Record<string, unknown>> = [];
  if (search) {
    const term = escapeRegex(search);
    groups.push({ ...active, normalizedName: { $regex: new RegExp(`^${term}`) } });
    groups.push({ ...active, normalizedName: { $regex: new RegExp(`.${term}`), $not: new RegExp(`^${term}`) } });
  } else {
    groups.push(active);
  }

  const counts = await Promise.all(groups.map(filter => UserFoodModel.countDocuments(filter)));
  const total = counts.reduce((sum, count) => sum + count, 0);

  const foods: StoredUserFood[] = [];
  let groupStart = 0;
  for (const [index, filter] of groups.entries()) {
    const count = counts[index] ?? 0;
    const remaining = limit - foods.length;
    const groupSkip = Math.max(0, skip - groupStart);
    groupStart += count;
    if (remaining <= 0 || groupSkip >= count) continue;
    const batch = await UserFoodModel.find(filter).sort(LIST_SORT).skip(groupSkip).limit(remaining).lean<StoredUserFood[]>();
    foods.push(...batch);
  }

  return {
    userFoods: foods.map(serializeUserFood),
    page,
    limit,
    total,
    totalPages: Math.ceil(total / limit),
  };
}

/** Alimento da pessoa (arquivado inclusive). Id mal formado → 400; de outra pessoa ou inexistente → 404. */
async function findOwn(userId: unknown, id: string): Promise<StoredUserFood> {
  if (!isObjectIdString(id)) throw invalidId();
  const food = await UserFoodModel.findOne({ _id: id, userId }).lean<StoredUserFood>();
  if (!food) throw notFound();
  return food;
}

/** GET /user-foods/:id — também o arquivado (a dieta mostra o alimento dela). */
export async function getUserFood(userId: unknown, id: string): Promise<UserFoodResponse> {
  return serializeUserFood(await findOwn(userId, id));
}

const NULLABLE_FIELDS = ['brand', 'state', 'unitWeightGrams', 'densityGPerMl'] as const;

/**
 * PATCH /user-foods/:id — parcial; null apaga brand/state/peso/densidade;
 * servings substitui a lista. base e origin não mudam (schema strict).
 * Sem cota: quem passou do limite do grátis continua editando.
 */
export async function updateUserFood(userId: unknown, id: string, input: UpdateUserFoodData): Promise<UserFoodResponse> {
  const current = await findOwn(userId, id);

  const set: Record<string, unknown> = {};
  const unset: Record<string, 1> = {};
  if (input.name !== undefined) {
    set.name = input.name;
    set.normalizedName = normalizeFoodName(input.name);
  }
  for (const key of ['calories', 'protein', 'carbs', 'fat'] as const) {
    if (input[key] !== undefined) set[key] = input[key];
  }
  for (const key of NULLABLE_FIELDS) {
    const value = input[key];
    if (value === null) unset[key] = 1;
    else if (value !== undefined) set[key] = value;
  }
  if (input.servings !== undefined) set.servings = storedServings(input.servings);

  // Coerência do alimento INTEIRO, já com a mudança (o schema só vê a mudança).
  const merged = {
    base: current.base,
    calories: (set.calories as number | undefined) ?? current.calories,
    protein: (set.protein as number | undefined) ?? current.protein,
    carbs: (set.carbs as number | undefined) ?? current.carbs,
    fat: (set.fat as number | undefined) ?? current.fat,
    unitWeightGrams: unset.unitWeightGrams ? null : ((set.unitWeightGrams as number | undefined) ?? current.unitWeightGrams ?? null),
    densityGPerMl: unset.densityGPerMl ? null : ((set.densityGPerMl as number | undefined) ?? current.densityGPerMl ?? null),
    servings: (set.servings as IUserFood['servings'] | undefined) ?? current.servings ?? [],
  };
  const issues = userFoodConsistencyIssues(merged);
  if (issues.length > 0) {
    throw dietValidationError(issues.map(issue => ({ field: issue.path.join('.') || 'root', message: issue.message })));
  }

  const update: Record<string, unknown> = {};
  if (Object.keys(set).length > 0) update.$set = set;
  if (Object.keys(unset).length > 0) update.$unset = unset;
  const updated = await UserFoodModel.findOneAndUpdate({ _id: current._id, userId }, update, {
    new: true,
    runValidators: true,
  }).lean<StoredUserFood>();
  // Apagado entre a leitura e a escrita (exclusão de conta).
  if (!updated) throw notFound();
  return serializeUserFood(updated);
}

/** DELETE /user-foods/:id — arquiva (idempotente: já arquivado também é 204). */
export async function archiveUserFood(userId: unknown, id: string, now: Date): Promise<void> {
  const current = await findOwn(userId, id);
  if (current.archivedAt) return;
  await UserFoodModel.updateOne({ _id: current._id, userId, archivedAt: null }, { $set: { archivedAt: now } });
}

/**
 * CP-N3.3 (Tarefa 0) — POST /user-foods/:id/unarchive: volta o alimento para
 * as listas. Só o dono (alheio/inexistente → 404). Já ativo → 200 sem mudar
 * nada (idempotente). Grátis com FREE_USER_FOODS ativos → 403 com a mesma
 * cota da criação ({ limit: 'user_foods', max }): desarquivar não pode virar
 * um jeito de passar da cota. O teto total não muda (já conta os arquivados).
 */
export async function unarchiveUserFood(userId: unknown, id: string): Promise<UserFoodResponse> {
  const current = await findOwn(userId, id);
  if (!current.archivedAt) return serializeUserFood(current);

  if (!(await loadIsPro(userId))) {
    const active = await UserFoodModel.countDocuments({ userId, archivedAt: null });
    if (active >= FREE_USER_FOODS) {
      throw dietApiError(403, PRO_REQUIRED_CODE, 'Pulse Pro required.', {
        data: { limit: DIET_QUOTA_LIMIT_KEYS.userFoods, max: FREE_USER_FOODS },
      });
    }
  }
  const updated = await UserFoodModel.findOneAndUpdate(
    { _id: current._id, userId },
    { $set: { archivedAt: null } },
    { new: true, runValidators: true }
  ).lean<StoredUserFood>();
  if (!updated) throw notFound();
  return serializeUserFood(updated);
}

/**
 * CP-N3.3 (Tarefa 2) — Alimento da pessoa para REGISTRAR (arquivado
 * inclusive: arquivar só tira das listas, o alimento continua sendo dela e
 * vale na dieta; registrar um que ficou numa refeição antiga não pode
 * falhar). Alheio ou inexistente → 404 'userFood/not-found'.
 */
export async function findOwnUserFoodForLog(userId: unknown, id: string): Promise<StoredUserFood> {
  return findOwn(userId, id);
}
