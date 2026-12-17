// apps/mobile/src/features/diet/api/savedMeals.service.ts
// CP-N3.2 — Refeições salvas (/saved-meals). Rotas do CP-N3.1:
//   POST   /saved-meals           cria (clientRequestId: reenvio → 200 com a já criada)
//   GET    /saved-meals           ?page=&limit= — `total` conta TODAS (não há arquivo)
//   GET    /saved-meals/:id
//   PATCH  /saved-meals/:id       items substitui a lista; mealSlot null apaga
//   DELETE /saved-meals/:id       apaga DE VERDADE (204). O "Desfazer" adia o DELETE.

import type {
  CreateSavedMealInput,
  SavedMealListResponse,
  SavedMealResponse,
  UpdateSavedMealInput,
} from '@blendi/shared';

import { api } from '../../../config/api';
import { toDietServiceError } from './dietServiceError';

interface ApiEnvelope<T> {
  success: true;
  data: T;
}

export interface SavedMealListParams {
  page?: number;
  limit?: number;
}

export interface CreateSavedMealResult {
  savedMeal: SavedMealResponse;
  /** false = reenvio com o mesmo clientRequestId (200): veio a JÁ gravada. */
  created: boolean;
}

export async function listSavedMeals(params: SavedMealListParams = {}): Promise<SavedMealListResponse> {
  try {
    const response = await api.get<ApiEnvelope<SavedMealListResponse>>('/saved-meals', { params });
    return response.data.data;
  } catch (error) {
    throw toDietServiceError(error);
  }
}

export async function getSavedMeal(id: string): Promise<SavedMealResponse> {
  try {
    const response = await api.get<ApiEnvelope<{ savedMeal: SavedMealResponse }>>(`/saved-meals/${encodeURIComponent(id)}`);
    return response.data.data.savedMeal;
  } catch (error) {
    throw toDietServiceError(error);
  }
}

export async function createSavedMeal(input: CreateSavedMealInput): Promise<CreateSavedMealResult> {
  try {
    const response = await api.post<ApiEnvelope<{ savedMeal: SavedMealResponse }>>('/saved-meals', input);
    return { savedMeal: response.data.data.savedMeal, created: response.status === 201 };
  } catch (error) {
    throw toDietServiceError(error);
  }
}

export async function updateSavedMeal(id: string, patch: UpdateSavedMealInput): Promise<SavedMealResponse> {
  try {
    const response = await api.patch<ApiEnvelope<{ savedMeal: SavedMealResponse }>>(
      `/saved-meals/${encodeURIComponent(id)}`,
      patch,
    );
    return response.data.data.savedMeal;
  } catch (error) {
    throw toDietServiceError(error);
  }
}

export async function deleteSavedMeal(id: string): Promise<void> {
  try {
    await api.delete(`/saved-meals/${encodeURIComponent(id)}`);
  } catch (error) {
    throw toDietServiceError(error);
  }
}
