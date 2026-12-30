// apps/mobile/src/components/ui/AppleSignInButton.tsx
// Botão "Continuar com a Apple" — o componente OFICIAL do
// expo-apple-authentication (AppleAuthenticationButton). As regras da App
// Store pedem o botão do sistema; um botão desenhado à mão é motivo de
// rejeição. Este componente só:
//   ✅ verifica a disponibilidade (AppleAuthentication.isAvailableAsync());
//   ✅ ignora toques e esmaece enquanto isLoading=true;
//   ✅ repassa o onPress.
//
// CP-R3 (decisão 2) — Human Interface Guidelines, "Sign in with Apple":
// • estilo pelo tema (token appleButtonStyle): WHITE no escuro ("Use this
//   style on dark backgrounds") e BLACK no claro ("Use this style on white or
//   light-color backgrounds"). Antes era WHITE também no tema claro;
// • título do sistema CONTINUE ("Continue with Apple", traduzido pelo iOS);
// • cantos em cápsula (permitido: "you can change the corner radius to
//   produce ... a capsule-shape button") e a mesma altura do botão do Google
//   ("no smaller than other sign-in buttons"); 52 pt ≥ o mínimo de 30 pt.
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import * as AppleAuthentication from 'expo-apple-authentication';
import { opacities, surface } from '@blendi/shared';

import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';

const CAPSULE_RADIUS = surface.socialButton.height / 2;

export interface AppleSignInButtonProps {
  /** Disparado quando o usuário toca no botão (ignorado se isLoading=true). */
  onPress: () => void;
  /** Quando true, ignora toques e esmaece o botão. */
  isLoading: boolean;
}

export function AppleSignInButton({ onPress, isLoading }: AppleSignInButtonProps) {
  const { t } = useAppTranslation();
  const { appleButtonStyle } = useColors().surface;
  const [isAvailable, setIsAvailable] = useState(false);

  useEffect(() => {
    void AppleAuthentication.isAvailableAsync()
      .then(setIsAvailable)
      .catch(() => setIsAvailable(false));
  }, []);

  if (!isAvailable) {
    return null;
  }

  const handlePress = () => {
    if (isLoading) return;
    onPress();
  };

  return (
    <View style={[styles.wrapper, isLoading && styles.disabled]}>
      <AppleAuthentication.AppleAuthenticationButton
        buttonType={AppleAuthentication.AppleAuthenticationButtonType.CONTINUE}
        buttonStyle={
          appleButtonStyle === 'white'
            ? AppleAuthentication.AppleAuthenticationButtonStyle.WHITE
            : AppleAuthentication.AppleAuthenticationButtonStyle.BLACK
        }
        cornerRadius={CAPSULE_RADIUS}
        style={styles.button}
        onPress={handlePress}
        accessibilityLabel={t('auth.apple_sign_in')}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: { width: '100%' },
  disabled: { opacity: opacities.disabled },
  button: { width: '100%', height: surface.socialButton.height },
});
