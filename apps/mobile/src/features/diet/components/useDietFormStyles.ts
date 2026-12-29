// apps/mobile/src/features/diet/components/useDietFormStyles.ts
// CP-N3.2 — Estilos dos formulários e listas da dieta (claro/escuro pelo
// useColors). Mesmo visual de features/register/useRegisterFormStyles.ts, mas
// SÓ com tokens do tema (sizes/spacing/fontSizes/borderRadius/opacities): os
// arquivos de features/diet/ passam pelo teste-guarda de número solto.
// CP-R1 — redesign: campo, pílula, card, botões e textos do kit (tokens
// surface), com os MESMOS nomes de estilo: as telas da dieta (e as vizinhas)
// mudam só por aqui, sem mexer em campos nem validação. Resolve a pendência
// de fonte do R0 (peso sem família no chip escolhido).

import { StyleSheet } from 'react-native';
import { fonts, fontWeights, layoutFractions, opacities, sizes, spacing, surface } from '@blendi/shared';

import { useColors } from '../../../hooks/useColors';

export function useDietFormStyles() {
  const colors = useColors();
  const palette = colors.surface;
  const primaryColor = palette.primary.colors[palette.primary.colors.length - 1];
  return StyleSheet.create({
    form: { gap: spacing.xl },
    section: { gap: spacing.md },
    sectionTitle: {
      color: colors.text.primary,
      fontFamily: fonts.display,
      fontSize: surface.type.sectionTitle,
      lineHeight: surface.type.sectionTitleLineHeight,
      fontWeight: fontWeights.bold,
    },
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
    fieldError: { color: colors.feedback.error, fontFamily: fonts.body, fontSize: surface.type.caption, marginTop: spacing.sm },
    error: { color: colors.feedback.error, fontFamily: fonts.body, fontSize: surface.type.body },
    warning: { color: palette.tones.amber.fg, fontFamily: fonts.body, fontSize: surface.type.body },
    note: { color: palette.textMuted, fontFamily: fonts.body, fontSize: surface.type.body },
    numbers: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.lg },
    numberField: { flexBasis: layoutFractions.halfColumn, flexGrow: 1 },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
    chip: {
      minHeight: sizes.touchTarget,
      paddingHorizontal: surface.pill.paddingX,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      justifyContent: 'center',
      borderRadius: sizes.touchTarget / 2,
      borderWidth: sizes.hairline,
      borderColor: palette.pillOffBorder,
    },
    chipSelected: { backgroundColor: palette.pillOn, borderColor: palette.pillOn },
    chipText: { color: colors.text.secondary, fontFamily: fonts.body, fontSize: surface.type.body, fontWeight: fontWeights.medium },
    chipTextSelected: { color: palette.pillOnText, fontFamily: fonts.body, fontWeight: fontWeights.bold },
    card: {
      padding: surface.card.paddingSm,
      gap: spacing.md,
      borderRadius: surface.card.radiusSm,
      borderWidth: sizes.hairline,
      borderColor: colors.dataviz.cardBorder,
      backgroundColor: colors.dataviz.card,
    },
    button: {
      minHeight: surface.button.secondaryHeight,
      paddingHorizontal: spacing.xl,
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
      backgroundColor: primaryColor,
      borderColor: primaryColor,
    },
    disabled: { opacity: opacities.disabled },
    buttonText: {
      color: colors.text.primary,
      fontFamily: fonts.body,
      fontSize: surface.type.body,
      fontWeight: fontWeights.bold,
    },
    primaryText: { color: palette.primaryText },
    linkText: { color: palette.accentText, fontFamily: fonts.body, fontSize: surface.type.body, fontWeight: fontWeights.bold },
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
