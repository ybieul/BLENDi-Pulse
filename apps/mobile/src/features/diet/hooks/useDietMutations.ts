// apps/mobile/src/features/diet/hooks/useDietMutations.ts
// CP-N3.2 — Gravações de Meus alimentos, refeições salvas e da dieta (exceto
// o PUT, que é o useSaveDietPlan). Todas atualizam o cache (dietInvalidation.ts).
// O 403 de cota (plan/pro-required) chega como DietServiceError com `quota`:
// a tela chama useDietPaywall().handleProRequiredError(error) e MANTÉM o
// formulário (E2). Precisa de internet: a tela confere antes (useRequireOnline).
//
// Arquivar alimento / apagar refeição salva COM "Desfazer": use
// scheduleDietDeletion (dietUndo.ts) — ele adia o DELETE. Os hooks
// useArchiveUserFood/useDeleteSavedMeal abaixo apagam NA HORA (sem desfazer).

import { useMutation, useQueryClient } from '@tanstack/react-query';
import type {
  CreateSavedMealInput,
  CreateUserFoodInput,
  DietPlanResponse,
  UpdateSavedMealInput,
  UpdateUserFoodInput,
} from '@blendi/shared';

import { useAuthStore } from '../../../store/auth.store';
import { deleteDietPlan } from '../api/dietPlan.service';
import { toDietServiceError, type DietServiceError } from '../api/dietServiceError';
import {
  createSavedMeal,
  deleteSavedMeal,
  updateSavedMeal,
  type CreateSavedMealResult,
} from '../api/savedMeals.service';
import {
  archiveUserFood,
  createUserFood,
  unarchiveUserFood,
  updateUserFood,
  type CreateUserFoodResult,
} from '../api/userFoods.service';
import { rememberDeletedDietRevision } from '../model/dietRevision';
import {
  afterSavedMealChanged,
  afterUserFoodChanged,
  afterUserFoodCreated,
  applyDeletedDietPlan,
} from './dietInvalidation';
import { dietQueryKeys } from './dietQueryKeys';

// ─── Meus alimentos ───────────────────────────────────────────────────────────

/** POST /user-foods (mande o clientRequestId de useStableClientRequestId). */
export function useCreateUserFood() {
  const queryClient = useQueryClient();
  return useMutation<CreateUserFoodResult, DietServiceError, CreateUserFoodInput>({
    mutationFn: input => createUserFood(input),
    onSuccess: result => afterUserFoodCreated(queryClient, result.userFood),
  });
}

/** PATCH /user-foods/:id (corpo de buildUserFoodPatch: só o que mudou). */
export function useUpdateUserFood() {
  const queryClient = useQueryClient();
  return useMutation<
    Awaited<ReturnType<typeof updateUserFood>>,
    DietServiceError,
    { id: string; patch: UpdateUserFoodInput }
  >({
    mutationFn: ({ id, patch }) => updateUserFood(id, patch),
    onSuccess: food => afterUserFoodChanged(queryClient, food.id, food),
  });
}

/** DELETE /user-foods/:id — arquiva NA HORA (sem Desfazer). */
export function useArchiveUserFood() {
  const queryClient = useQueryClient();
  return useMutation<void, DietServiceError, string>({
    mutationFn: id => archiveUserFood(id),
    onSuccess: (_result, id) => afterUserFoodChanged(queryClient, id),
  });
}

/**
 * CP-N3.3 — POST /user-foods/:id/unarchive ("Restaurar"). O alimento volta
 * ativo: atualiza o cache por id (o aviso "arquivado" some), as listas/
 * contagem, a dieta e as refeições salvas que o usam (afterUserFoodChanged).
 * 403 com data.limit → a tela chama handleProRequiredError (quota_exhausted).
 */
export function useUnarchiveUserFood() {
  const queryClient = useQueryClient();
  return useMutation<Awaited<ReturnType<typeof unarchiveUserFood>>, DietServiceError, string>({
    mutationFn: id => unarchiveUserFood(id),
    onSuccess: food => afterUserFoodChanged(queryClient, food.id, food),
  });
}

// ─── Refeições salvas ─────────────────────────────────────────────────────────

export function useCreateSavedMeal() {
  const queryClient = useQueryClient();
  return useMutation<CreateSavedMealResult, DietServiceError, CreateSavedMealInput>({
    mutationFn: input => createSavedMeal(input),
    onSuccess: result => afterSavedMealChanged(queryClient, result.savedMeal.id, result.savedMeal),
  });
}

export function useUpdateSavedMeal() {
  const queryClient = useQueryClient();
  return useMutation<
    Awaited<ReturnType<typeof updateSavedMeal>>,
    DietServiceError,
    { id: string; patch: UpdateSavedMealInput }
  >({
    mutationFn: ({ id, patch }) => updateSavedMeal(id, patch),
    onSuccess: meal => afterSavedMealChanged(queryClient, meal.id, meal),
  });
}

/** DELETE /saved-meals/:id — apaga NA HORA (sem Desfazer). */
export function useDeleteSavedMeal() {
  const queryClient = useQueryClient();
  return useMutation<void, DietServiceError, string>({
    mutationFn: id => deleteSavedMeal(id),
    onSuccess: (_result, id) => afterSavedMealChanged(queryClient, id),
  });
}

// ─── Dieta ────────────────────────────────────────────────────────────────────

/**
 * DELETE /diet-plan ("Desativar dieta"). D11: depois do 204, guarda
 * knownRevision = R+1 (R = revision da dieta que estava no cache) para o
 * próximo PUT (gravado por conta — M2); a ativa vira null. Sem resposta
 * (timeout/rede), também guarda: o DELETE pode ter chegado, e o R+1 só é
 * usado quando o servidor não tem dieta (se não chegou, a dieta continua lá e
 * o PUT usa a revision dela).
 */
export function useDeleteDietPlan() {
  const queryClient = useQueryClient();
  const userId = useAuthStore(state => state.user?.id ?? null);
  return useMutation<void, DietServiceError, void>({
    mutationFn: async () => {
      const current = queryClient.getQueryData<DietPlanResponse | null>(dietQueryKeys.dietPlanActive);
      try {
        await deleteDietPlan();
      } catch (error) {
        if (current && toDietServiceError(error).noResponse) rememberDeletedDietRevision(userId, current.revision);
        throw error;
      }
      if (current) rememberDeletedDietRevision(userId, current.revision);
    },
    onSuccess: () => applyDeletedDietPlan(queryClient),
  });
}
