// CP-N2.2 — O botão central da barra: "+ Registrar".
//
// A rota Blend continua sendo uma tela das abas (todo caminho que navega para
// 'Blend' segue funcionando e a tela não desmonta com o timer rodando); só o
// BOTÃO dela mudou. Por isso ele não usa nada do que a barra manda sobre a
// aba: não navega, não é "selecionado" e se anuncia como botão, não como aba.
// Sem onLongPress de propósito: segurar e soltar é o mesmo que tocar.

import type { BottomTabBarButtonProps } from '@react-navigation/bottom-tabs';
import { Pressable } from 'react-native';

import { useRegister } from '../features/register/registerContext';
import { useAppTranslation } from '../hooks/useAppTranslation';

export function RegisterTabButton({ children, style }: Pick<BottomTabBarButtonProps, 'children' | 'style'>) {
  const { t } = useAppTranslation();
  const { pressRegister } = useRegister();

  return (
    <Pressable
      testID="tab-register"
      accessibilityRole="button"
      accessibilityLabel={t('register.button')}
      onPress={pressRegister}
      style={style}
    >
      {children}
    </Pressable>
  );
}
