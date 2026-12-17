// apps/mobile/src/features/diet/components/useDietFormStyles.ts
// CP-N3.2 — Estilos dos formulários e listas da dieta (claro/escuro pelo
// useColors). Mesmo visual de features/register/useRegisterFormStyles.ts, mas
// SÓ com tokens do tema (sizes/spacing/fontSizes/borderRadius/opacities): os
// arquivos de features/diet/ passam pelo teste-guarda de número solto.

import { StyleSheet } from 'react-native';
import { borderRadius, fontSizes, fonts, fontWeights, layoutFractions, opacities, sizes, spacing } from '@blendi/shared';

import { useColors } from '../../../hooks/useColors';

export function useDietFormStyles() {
  const colors = useColors();
  return StyleSheet.create({
    form: { gap: spacing.xl },
    section: { gap: spacing.md },
    sectionTitle: {
      color: colors.text.primary,
      fontFamily: fonts.display,
      fontSize: fontSizes.lg,
      fontWeight: fontWeights.bold,
    },
    label: { color: colors.text.secondary, fontFamily: fonts.body, fontSize: fontSizes.sm, marginBottom: spacing.sm },
    input: {
      minHeight: sizes.touchTarget,
      paddingHorizontal: spacing.lg,
      borderRadius: borderRadius.md,
      borderWidth: sizes.hairline,
      borderColor: colors.overlay.plum[12],
      color: colors.text.primary,
      fontFamily: fonts.body,
      fontSize: fontSizes.md,
    },
    inputError: { borderColor: colors.feedback.error },
    fieldError: { color: colors.feedback.error, fontFamily: fonts.body, fontSize: fontSizes.xs, marginTop: spacing.sm },
    error: { color: colors.feedback.error, fontFamily: fonts.body, fontSize: fontSizes.sm },
    warning: { color: colors.feedback.warning, fontFamily: fonts.body, fontSize: fontSizes.sm },
    note: { color: colors.text.secondary, fontFamily: fonts.body, fontSize: fontSizes.sm },
    numbers: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.lg },
    numberField: { flexBasis: layoutFractions.halfColumn, flexGrow: 1 },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
    chip: {
      minHeight: sizes.touchTarget,
      paddingHorizontal: spacing.lg,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      justifyContent: 'center',
      borderRadius: borderRadius.full,
      borderWidth: sizes.hairline,
      borderColor: colors.overlay.plum[12],
    },
    chipSelected: { backgroundColor: colors.brand.pulse, borderColor: colors.brand.pulse },
    chipText: { color: colors.text.secondary, fontFamily: fonts.body, fontSize: fontSizes.sm },
    chipTextSelected: { color: colors.text.inverse, fontWeight: fontWeights.bold },
    card: {
      padding: spacing.xl,
      gap: spacing.md,
      borderRadius: borderRadius.lg,
      borderWidth: sizes.hairline,
      borderColor: colors.overlay.plum[10],
      backgroundColor: colors.overlay.plum[7],
    },
    button: {
      minHeight: sizes.control,
      paddingHorizontal: spacing.xl,
      borderRadius: borderRadius.full,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: sizes.hairline,
      borderColor: colors.overlay.plum[12],
    },
    primary: { backgroundColor: colors.brand.pulse, borderColor: colors.brand.pulse },
    disabled: { opacity: opacities.disabled },
    buttonText: {
      color: colors.text.primary,
      fontFamily: fonts.body,
      fontSize: fontSizes.md,
      fontWeight: fontWeights.medium,
    },
    primaryText: { color: colors.text.inverse },
    linkText: { color: colors.brand.pulse, fontFamily: fonts.body, fontSize: fontSizes.md, fontWeight: fontWeights.bold },
    rowHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    grow: { flex: 1 },
    iconButton: {
      minWidth: sizes.touchTarget,
      minHeight: sizes.touchTarget,
      alignItems: 'center',
      justifyContent: 'center',
    },
  });
}
