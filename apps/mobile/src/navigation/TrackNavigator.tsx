// apps/mobile/src/navigation/TrackNavigator.tsx
// Stack navigator da aba Diário (rota "Track"): Diário (Dia | Progresso |
// Listas), gerenciar stack e detalhe de uma lista. CP-N2.1: Histórico e
// Listas deixaram de ser rotas — são segmentos do Diário.
// CP-N3.2: as telas da dieta (Minha dieta, Meus alimentos, refeições salvas,
// FoodPicker) são rotas desta pilha, abertas pelo índice do segmento Listas.
// Por ficarem na pilha da aba, voltar delas mantém o segmento Listas
// (useLeaveAppTab só volta para Dia ao TROCAR de aba).

import { useCallback } from 'react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { useMutation, useQueryClient } from '@tanstack/react-query';

import { QUERY_KEYS } from '../config/cache.config';
import { updateStack, SupplementStackServiceError } from '../services/supplementStack.service';
import type { SupplementStackItem } from '../services/supplementStack.service';
import { DiaryScreen } from '../screens/DiaryScreen';
import { ManageStackScreen } from '../screens/ManageStackScreen';
import { ShoppingListDetailScreen } from '../screens/ShoppingListDetailScreen';
import type { NewSupplementFormData } from '../screens/ManageStackScreen';
import type { TrackStackParamList } from './types';
import { useAppTranslation } from '../hooks/useAppTranslation';
import { useSupplementStack } from '../hooks/useSupplementStack';
import { useToday } from '../hooks/useToday';
import { showToast } from '../utils/toast.utils';
import { DietDayTypesScreen } from '../features/diet/screens/DietDayTypesScreen';
import { DietDeviationScreen } from '../features/diet/screens/DietDeviationScreen';
import { DietMealEditorScreen } from '../features/diet/screens/DietMealEditorScreen';
import { DietMealPreviewScreen } from '../features/diet/screens/DietMealPreviewScreen';
import { isTutorialTourActive } from '../features/tutorial/tutorialRegistry';
import { DietPlanScreen } from '../features/diet/screens/DietPlanScreen';
import { DietTargetsScreen } from '../features/diet/screens/DietTargetsScreen';
import { clearTodayInviteDismissal } from '../features/diet/today/todayInvite';
import { useAuthStore } from '../store/auth.store';
import { FoodPickerScreen } from '../features/diet/screens/FoodPickerScreen';
import { SavedMealEditorScreen } from '../features/diet/screens/SavedMealEditorScreen';
import { SavedMealsScreen } from '../features/diet/screens/SavedMealsScreen';
import { UserFoodFormScreen } from '../features/diet/screens/UserFoodFormScreen';
import { UserFoodsScreen } from '../features/diet/screens/UserFoodsScreen';

const Stack = createNativeStackNavigator<TrackStackParamList>();

// Wrapper que conecta ManageStackScreen ao React Query.
// A lógica de persistência (PUT /supplement-stack) fica aqui, não dentro do
// componente de UI.
export function ManageStackRoute() {
  const { t } = useAppTranslation();
  const queryClient = useQueryClient();

  // CP-N2.3a: a mesma chave do Diário — ['supplementStack', hoje].
  const today = useToday();
  const { data: supplementStack } = useSupplementStack(today);

  const {
    mutate: mutateUpdateStack,
    isPending: isUpdatingStack,
    isError: isUpdateStackError,
  } = useMutation({
    mutationFn: (newStack: SupplementStackItem[]) => updateStack(newStack),
    onSuccess: () => {
      // Pela raiz: o stack de qualquer dia guardado.
      void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.supplementStack });
      // CP-N2.1: as doses previstas do dia (Diário) vêm do stack ativo.
      void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.nutritionDay });
    },
    onError: (error: unknown) => {
      const translationKey =
        error instanceof SupplementStackServiceError
          ? error.translationKey
          : 'errors.network_internal_server_error';
      showToast({ message: t(translationKey), tone: 'error' });
    },
  });

  const handleAdd = useCallback(
    (data: NewSupplementFormData) => {
      const current = supplementStack ?? [];
      const newItem: SupplementStackItem = {
        supplementId: '',
        name: data.name,
        dosage: data.dosage,
        dailyTargetCount: data.dailyTargetCount,
        timing: data.timing,
        isActive: true,
        order: current.length,
        checkedToday: false,
        checkedAt: null,
      };
      mutateUpdateStack([...current, newItem]);
    },
    [supplementStack, mutateUpdateStack],
  );

  const handleDelete = useCallback(
    (supplementId: string) => {
      const current = supplementStack ?? [];
      mutateUpdateStack(current.filter((item) => item.supplementId !== supplementId));
    },
    [supplementStack, mutateUpdateStack],
  );

  const handleToggleActive = useCallback(
    (supplementId: string, isActive: boolean) => {
      const current = supplementStack ?? [];
      mutateUpdateStack(
        current.map((item) =>
          item.supplementId === supplementId ? { ...item, isActive } : item,
        ),
      );
    },
    [supplementStack, mutateUpdateStack],
  );

  return (
    <ManageStackScreen
      supplements={supplementStack ?? []}
      onAdd={handleAdd}
      onDelete={handleDelete}
      onToggleActive={handleToggleActive}
      isSaving={isUpdatingStack}
      isSaveError={isUpdateStackError}
    />
  );
}

export function TrackNavigator() {
  return (
    <Stack.Navigator initialRouteName="TrackMain" screenOptions={{ headerShown: false }}>
      <Stack.Screen name="TrackMain" component={DiaryScreen} />
      <Stack.Screen name="ManageStack" component={ManageStackRoute} />
      <Stack.Screen name="ShoppingListDetail" component={ShoppingListDetailScreen} />
      {/* CP-N3.2 — Dieta. */}
      <Stack.Screen
        name="DietPlan"
        component={DietPlanScreen}
        // CP-N3.3 — abrir Minha dieta traz de volta o convite do card "Hoje" (M16).
        // CP-N3.5 — o tour passar por Minha dieta não conta (a pessoa não abriu).
        listeners={{
          focus: () => {
            if (!isTutorialTourActive()) clearTodayInviteDismissal(useAuthStore.getState().user?.id);
          },
        }}
      />
      <Stack.Screen name="DietMealEditor" component={DietMealEditorScreen} />
      <Stack.Screen name="DietTargets" component={DietTargetsScreen} />
      <Stack.Screen name="DietDayTypes" component={DietDayTypesScreen} />
      <Stack.Screen name="UserFoods" component={UserFoodsScreen} />
      <Stack.Screen name="UserFoodForm" component={UserFoodFormScreen} />
      <Stack.Screen name="SavedMeals" component={SavedMealsScreen} />
      <Stack.Screen name="SavedMealEditor" component={SavedMealEditorScreen} />
      <Stack.Screen name="FoodPicker" component={FoodPickerScreen} />
      <Stack.Screen name="DietDeviation" component={DietDeviationScreen} />
      {/* CP-N3.5 — prévia do editor de refeição (só o tutorial abre). */}
      <Stack.Screen name="DietMealPreview" component={DietMealPreviewScreen} options={{ gestureEnabled: false }} />
    </Stack.Navigator>
  );
}
