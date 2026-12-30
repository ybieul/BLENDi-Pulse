// apps/mobile/src/components/ui/GoogleSignInButton.tsx
// Botão "Continuar com o Google" — só apresentação; a lógica do login fica no
// hook useGoogleAuth.
//
// CP-R3 (decisão 2) — segue o Sign in with Google branding
// (developers.google.com/identity/branding-guidelines):
// • o "G" é o logo OFICIAL colorido, desenhado aqui em SVG com os caminhos do
//   asset do Google, sem mudar cor nem proporção ("Don't use monochrome
//   versions of the Google 'G'"). Antes era o 'google' do AntDesign numa cor só;
// • tema light (#FFFFFF, borda #747775, texto #1F1F1F) no tema claro e dark
//   (#131314, borda #8E918F, texto #E3E3E3) no escuro — tokens googleButton;
// • formato pílula, respiro do iOS (16 / 12 / 16) e a mesma altura do botão
//   da Apple ("at least as prominently as other third party sign-in options");
// • texto "Continuar com o Google" / "Continue with Google" (permitido e
//   traduzível). A fonte pedida é a Google Sans Medium, que o app não embute:
//   fica DM Sans Medium (divergência anotada no relatório do CP-R3).
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { borderRadius, fontSizes, fontWeights, fonts, opacities, sizes, surface } from '@blendi/shared';

import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';

/** Caixa e caminhos do "G" oficial (asset do Google, 48 × 48). */
const G_VIEWBOX = '0 0 48 48';
const G_PATHS = {
  red: 'M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z',
  blue: 'M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z',
  yellow: 'M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z',
  green: 'M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z',
} as const;

export interface GoogleSignInButtonProps {
  /** Disparado quando o usuário toca no botão (ignorado se isLoading=true). */
  onPress: () => void;
  /** Quando true, exibe um indicador de carregamento e desabilita o botão. */
  isLoading: boolean;
}

export function GoogleSignInButton({ onPress, isLoading }: GoogleSignInButtonProps) {
  const { t } = useAppTranslation();
  const palette = useColors().surface;
  const button = palette.googleButton;
  const logo = palette.googleLogo;
  const label = t('auth.google_sign_in');

  return (
    <Pressable
      testID="google-sign-in-button"
      onPress={onPress}
      disabled={isLoading}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ busy: isLoading, disabled: isLoading }}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: button.bg, borderColor: button.border },
        pressed && !isLoading && { opacity: opacities.pressed },
      ]}
    >
      {isLoading ? (
        <ActivityIndicator color={button.text} />
      ) : (
        <View style={styles.content}>
          <Svg width={surface.socialButton.logo} height={surface.socialButton.logo} viewBox={G_VIEWBOX}>
            <Path fill={logo.red} d={G_PATHS.red} />
            <Path fill={logo.blue} d={G_PATHS.blue} />
            <Path fill={logo.yellow} d={G_PATHS.yellow} />
            <Path fill={logo.green} d={G_PATHS.green} />
          </Svg>
          <Text style={[styles.label, { color: button.text }]} numberOfLines={1} maxFontSizeMultiplier={surface.type.maxFontScale}>
            {label}
          </Text>
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    width: '100%',
    minHeight: surface.socialButton.height,
    paddingHorizontal: surface.socialButton.paddingX,
    borderRadius: borderRadius.full,
    borderWidth: sizes.hairline,
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: { flexDirection: 'row', alignItems: 'center', gap: surface.socialButton.logoGap },
  label: { flexShrink: 1, fontFamily: fonts.body, fontSize: fontSizes.md, fontWeight: fontWeights.medium },
});
