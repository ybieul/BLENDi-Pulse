// apps/mobile/src/navigation/TrackNavigator.tsx
// Stack navigator da aba Diário (rota "Track"): Diário (Dia | Progresso |
// Listas), gerenciar stack e detalhe de uma lista. CP-N2.1: Histórico e
// Listas deixaram de ser rotas — são segmentos do Diário.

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
      showToast(t(translationKey));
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
    </Stack.Navigator>
  );
}
