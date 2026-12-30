// CP-R3 — Marca "BLENDi" no topo do login e do cadastro (mesmo desenho de
// antes: Syne, caixa alta, espaçada), agora pelos tokens.
import { StyleSheet, Text } from 'react-native';
import { fontWeights, fonts, spacing, surface } from '@blendi/shared';

import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';

export function AuthWordmark() {
  const colors = useColors();
  const { t } = useAppTranslation();
  return (
    <Text
      accessibilityRole="header"
      style={[styles.wordmark, { color: colors.text.primary }]}
      maxFontSizeMultiplier={surface.type.maxFontScale}
    >
      {t('auth.brandWordmark')}
    </Text>
  );
}

const styles = StyleSheet.create({
  wordmark: {
    paddingTop: spacing.md,
    fontFamily: fonts.display,
    fontWeight: fontWeights.bold,
    fontSize: surface.type.wordmark,
    letterSpacing: surface.type.wordmarkLetterSpacing,
    textTransform: 'uppercase',
  },
});
