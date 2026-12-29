// CP-N2.2 — Estilos dos formulários da folha (registro rápido e água).
// CP-R1 — redesign: campo, pílula e botões do kit (tokens surface). Mesmos
// nomes de estilo: os formulários não mudam campos nem validação. Resolve a
// pendência de fonte do R0 (peso sem família no chip escolhido).
import { StyleSheet } from 'react-native';
import { fonts, fontWeights, opacities, sizes, spacing, surface } from '@blendi/shared';

import { useColors } from '../../hooks/useColors';

export function useRegisterFormStyles() {
  const colors = useColors();
  const palette = colors.surface;
  return StyleSheet.create({
    form: { gap: spacing.xl },
    label: {
      color: palette.textMuted,
      fontFamily: fonts.body,
      fontSize: surface.type.caption,
      fontWeight: fontWeights.bold,
      marginBottom: spacing.sm,
    },
    input: {
      minHeight: surface.field.height,
      paddingHorizontal: surface.field.paddingX,
      borderRadius: surface.field.radius,
      borderWidth: sizes.hairline,
      borderColor: palette.fieldBorder,
      backgroundColor: palette.field,
      color: colors.text.primary,
      fontFamily: fonts.body,
      fontSize: surface.type.body,
    },
    inputError: { borderColor: colors.feedback.error },
    error: { color: colors.feedback.error, fontFamily: fonts.body, fontSize: surface.type.body },
    fieldError: { color: colors.feedback.error, fontFamily: fonts.body, fontSize: surface.type.caption, marginTop: spacing.sm },
    warning: { color: palette.tones.amber.fg, fontFamily: fonts.body, fontSize: surface.type.body },
    note: { color: palette.textMuted, fontFamily: fonts.body, fontSize: surface.type.body },
    numbers: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.lg },
    numberField: { flexBasis: '45%', flexGrow: 1 },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
    chip: {
      minHeight: sizes.touchTarget,
      paddingHorizontal: surface.pill.paddingX,
      justifyContent: 'center',
      borderRadius: surface.pill.height / 2,
      borderWidth: sizes.hairline,
      borderColor: palette.pillOffBorder,
    },
    chipSelected: { backgroundColor: palette.pillOn, borderColor: palette.pillOn },
    chipText: { color: colors.text.secondary, fontFamily: fonts.body, fontSize: surface.type.body, fontWeight: fontWeights.medium },
    chipTextSelected: { color: palette.pillOnText, fontFamily: fonts.body, fontWeight: fontWeights.bold },
    button: {
      minHeight: surface.button.secondaryHeight,
      borderRadius: surface.button.secondaryRadius,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: sizes.hairline,
      borderColor: palette.fieldBorder,
      backgroundColor: palette.field,
    },
    primary: {
      minHeight: surface.button.height,
      borderRadius: surface.button.radius,
      backgroundColor: palette.primary.colors[palette.primary.colors.length - 1],
      borderColor: palette.primary.colors[palette.primary.colors.length - 1],
    },
    disabled: { opacity: opacities.disabled },
    buttonText: {
      color: colors.text.primary,
      fontFamily: fonts.body,
      fontSize: surface.type.body,
      fontWeight: fontWeights.bold,
    },
    primaryText: { color: palette.primaryText },
  });
}
