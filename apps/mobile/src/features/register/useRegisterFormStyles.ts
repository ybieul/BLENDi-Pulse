// CP-N2.2 — Estilos dos formulários da folha (registro rápido e água).
import { StyleSheet } from 'react-native';
import { borderRadius, fontSizes, fonts, fontWeights, spacing } from '@blendi/shared';

import { useColors } from '../../hooks/useColors';

export function useRegisterFormStyles() {
  const colors = useColors();
  return StyleSheet.create({
    form: { gap: spacing.xl },
    label: { color: colors.text.secondary, fontFamily: fonts.body, fontSize: fontSizes.sm, marginBottom: spacing.sm },
    input: {
      minHeight: 44,
      paddingHorizontal: spacing.lg,
      borderRadius: borderRadius.md,
      borderWidth: 1,
      borderColor: colors.overlay.plum[12],
      color: colors.text.primary,
      fontFamily: fonts.body,
      fontSize: fontSizes.md,
    },
    inputError: { borderColor: colors.feedback.error },
    error: { color: colors.feedback.error, fontFamily: fonts.body, fontSize: fontSizes.sm },
    fieldError: { color: colors.feedback.error, fontFamily: fonts.body, fontSize: fontSizes.xs, marginTop: spacing.sm },
    warning: { color: colors.feedback.warning, fontFamily: fonts.body, fontSize: fontSizes.sm },
    note: { color: colors.text.secondary, fontFamily: fonts.body, fontSize: fontSizes.sm },
    numbers: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.lg },
    numberField: { flexBasis: '45%', flexGrow: 1 },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
    chip: {
      minHeight: 44,
      paddingHorizontal: spacing.lg,
      justifyContent: 'center',
      borderRadius: borderRadius.full,
      borderWidth: 1,
      borderColor: colors.overlay.plum[12],
    },
    chipSelected: { backgroundColor: colors.brand.pulse, borderColor: colors.brand.pulse },
    chipText: { color: colors.text.secondary, fontFamily: fonts.body, fontSize: fontSizes.sm },
    chipTextSelected: { color: colors.text.inverse, fontWeight: fontWeights.bold },
    button: {
      minHeight: 48,
      borderRadius: borderRadius.full,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1,
      borderColor: colors.overlay.plum[12],
    },
    primary: { backgroundColor: colors.brand.pulse, borderColor: colors.brand.pulse },
    disabled: { opacity: 0.45 },
    buttonText: {
      color: colors.text.primary,
      fontFamily: fonts.body,
      fontSize: fontSizes.md,
      fontWeight: fontWeights.medium,
    },
    primaryText: { color: colors.text.inverse },
  });
}
