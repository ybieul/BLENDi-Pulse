// apps/mobile/src/features/diet/api/userFoods.service.ts
// CP-N3.2 — Meus alimentos (/user-foods). Rotas do CP-N3.1:
//   POST   /user-foods            cria (clientRequestId: reenvio → 200 com o já criado)
//   GET    /user-foods            ?search=&page=&limit= — só ATIVOS; `total` = ativos
//   GET    /user-foods/:id        também o arquivado
//   PATCH  /user-foods/:id        base e origem não mudam (strict)
//   DELETE /user-foods/:id        ARQUIVA (204, idempotente). O "Desfazer" adia o
//                                 DELETE (dietUndo) — continua igual.
//   POST   /user-foods/:id/unarchive  CP-N3.3: desarquiva (200 com o alimento;
//                                 já ativo → 200). Grátis com a cota de ativos
//                                 cheia → 403 plan/pro-required { limit: 'user_foods' }.
// Erros viram DietServiceError (preserva data/errors).

import type {
  CreateUserFoodInput,
  UpdateUserFoodInput,
  UserFoodListResponse,
  UserFoodResponse,
} from '@blendi/shared';

import { api } from '../../../config/api';
import { toDietServiceError } from './dietServiceError';

interface ApiEnvelope<T> {
  success: true;
  data: T;
}

export interface UserFoodListParams {
  /** Termo como a pessoa digitou (a API normaliza); ausente = lista inteira. */
  search?: string;
  page?: number;
  limit?: number;
}

export interface CreateUserFoodResult {
  userFood: UserFoodResponse;
  /** false = reenvio com o mesmo clientRequestId (200): veio o JÁ gravado (risco E3). */
  created: boolean;
}

export async function listUserFoods(params: UserFoodListParams = {}): Promise<UserFoodListResponse> {
  try {
    const response = await api.get<ApiEnvelope<UserFoodListResponse>>('/user-foods', { params });
    return response.data.data;
  } catch (error) {
    throw toDietServiceError(error);
  }
}

export async function getUserFood(id: string): Promise<UserFoodResponse> {
  try {
    const response = await api.get<ApiEnvelope<{ userFood: UserFoodResponse }>>(`/user-foods/${encodeURIComponent(id)}`);
    return response.data.data.userFood;
  } catch (error) {
    throw toDietServiceError(error);
  }
}

export async function createUserFood(input: CreateUserFoodInput): Promise<CreateUserFoodResult> {
  try {
    const response = await api.post<ApiEnvelope<{ userFood: UserFoodResponse }>>('/user-foods', input);
    return { userFood: response.data.data.userFood, created: response.status === 201 };
  } catch (error) {
    throw toDietServiceError(error);
  }
}

export async function updateUserFood(id: string, patch: UpdateUserFoodInput): Promise<UserFoodResponse> {
  try {
    const response = await api.patch<ApiEnvelope<{ userFood: UserFoodResponse }>>(
      `/user-foods/${encodeURIComponent(id)}`,
      patch,
    );
    return response.data.data.userFood;
  } catch (error) {
    throw toDietServiceError(error);
  }
}

/** DELETE = arquivar (204). Idempotente. */
export async function archiveUserFood(id: string): Promise<void> {
  try {
    await api.delete(`/user-foods/${encodeURIComponent(id)}`);
  } catch (error) {
    throw toDietServiceError(error);
  }
}

/** POST /user-foods/:id/unarchive — volta para Meus alimentos (idempotente). */
export async function unarchiveUserFood(id: string): Promise<UserFoodResponse> {
  try {
    const response = await api.post<ApiEnvelope<{ userFood: UserFoodResponse }>>(
      `/user-foods/${encodeURIComponent(id)}/unarchive`,
    );
    return response.data.data.userFood;
  } catch (error) {
    throw toDietServiceError(error);
  }
}
