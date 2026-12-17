// apps/mobile/src/features/diet/hooks/useDiscardChangesGuard.ts
// CP-N3.2 — Sair de um formulário da dieta (alimento, refeição salva) com
// alteração não salva → "Descartar alterações?" (beforeRemove, o mesmo padrão
// da Minha dieta e do ProfileNameScreen). Depois de salvar, a tela chama
// allowLeave() antes de navegar (o aviso não aparece).

import { useCallback, useEffect, useRef } from 'react';
import { Alert } from 'react-native';
import type { NavigationProp, ParamListBase } from '@react-navigation/native';

import { useAppTranslation } from '../../../hooks/useAppTranslation';

export function useDiscardChangesGuard(
  navigation: Pick<NavigationProp<ParamListBase>, 'addListener' | 'dispatch'>,
  isDirty: () => boolean,
): { allowLeave: () => void } {
  const { t } = useAppTranslation();
  const allowRef = useRef(false);
  const dirtyRef = useRef(isDirty);
  dirtyRef.current = isDirty;

  useEffect(
    () =>
      navigation.addListener('beforeRemove', event => {
        if (allowRef.current || !dirtyRef.current()) return;
        event.preventDefault();
        Alert.alert(t('diet.common.discardTitle'), t('diet.common.discardMessage'), [
          { text: t('diet.common.keepEditing'), style: 'cancel' },
          {
            text: t('diet.common.discardConfirm'),
            style: 'destructive',
            onPress: () => {
              allowRef.current = true;
              navigation.dispatch(event.data.action);
            },
          },
        ]);
      }),
    [navigation, t],
  );

  const allowLeave = useCallback(() => {
    allowRef.current = true;
  }, []);
  return { allowLeave };
}
