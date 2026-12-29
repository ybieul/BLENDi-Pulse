// CP-R1 (ajuste 2) — Quadro de meta (Minhas metas, "Metas de hoje"): rótulo,
// número grande em DM Mono na cor da série e a unidade.
//   • GoalTile      — só leitura (modos "Seguir minha dieta" e "Manual");
//   • GoalTileInput — o MESMO quadro com o número editável (modo "O BLENDi
//     calcula"). Repassa todas as props do TextInput (ref, teclado, foco,
//     rótulo falado, acessório do teclado...): quem usa decide o comportamento.
//     Tocar em qualquer lugar do quadro foca o campo (alvo de toque inteiro).
// Não busca dados nem traduz: rótulo, unidade e erro chegam prontos.
import { forwardRef, useCallback, useRef, useState, type ForwardedRef } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';
import { fonts, fontSizes, fontWeights, opacities, sizes, spacing, surface } from '@blendi/shared';

import { useColors } from '../../hooks/useColors';

export interface GoalTileProps {
  label: string;
  value: string;
  unit: string;
  /** Cor do número (série do macro; calorias = texto principal). */
  color: string;
  accessibilityLabel?: string;
  testID?: string;
}

export function GoalTile({ label, value, unit, color, accessibilityLabel, testID }: GoalTileProps) {
  const colors = useColors();
  const palette = colors.surface;
  return (
    <View
      accessible
      accessibilityLabel={accessibilityLabel ?? `${label} ${value} ${unit}`}
      style={[styles.tile, { backgroundColor: palette.inner, borderColor: palette.inner }]}
      testID={testID}
    >
      <Text style={[styles.label, { color: palette.textMuted }]} numberOfLines={1} maxFontSizeMultiplier={surface.type.maxFontScale}>
        {label}
      </Text>
      <View style={styles.valueRow}>
        <Text style={[styles.value, { color }]} numberOfLines={1} maxFontSizeMultiplier={surface.type.maxFontScale}>
          {value}
        </Text>
        <Text style={[styles.unit, { color: palette.textMuted }]} maxFontSizeMultiplier={surface.type.maxFontScale}>
          {unit}
        </Text>
      </View>
    </View>
  );
}

export interface GoalTileInputProps extends TextInputProps {
  label: string;
  unit: string;
  color: string;
  /** Mensagem embaixo do quadro (borda na cor de erro). */
  error?: string;
}

function assignRef<T>(ref: ForwardedRef<T>, value: T | null) {
  if (typeof ref === 'function') ref(value);
  else if (ref) ref.current = value;
}

export const GoalTileInput = forwardRef<TextInput, GoalTileInputProps>(function GoalTileInput(
  { label, unit, color, error, editable = true, onFocus, onBlur, maxFontSizeMultiplier = surface.type.fieldMaxFontScale, style, ...inputProps },
  ref
) {
  const colors = useColors();
  const palette = colors.surface;
  const inner = useRef<TextInput | null>(null);
  const [focused, setFocused] = useState(false);
  const setRefs = useCallback(
    (node: TextInput | null) => {
      inner.current = node;
      assignRef(ref, node);
    },
    [ref]
  );
  const borderColor = error ? colors.feedback.error : focused ? palette.optionOnBorder : palette.inner;

  return (
    <View style={styles.wrapper}>
      <Pressable
        accessible={false}
        disabled={!editable}
        onPress={() => inner.current?.focus()}
        style={[styles.tile, styles.inputTile, { backgroundColor: palette.inner, borderColor }, !editable && styles.readOnly]}
      >
        <Text
          importantForAccessibility="no"
          accessibilityElementsHidden
          style={[styles.label, { color: palette.textMuted }]}
          numberOfLines={1}
          maxFontSizeMultiplier={maxFontSizeMultiplier}
        >
          {label}
        </Text>
        <View style={styles.valueRow}>
          <TextInput
            ref={setRefs}
            {...inputProps}
            editable={editable}
            maxFontSizeMultiplier={maxFontSizeMultiplier}
            selectionColor={palette.optionOnBorder}
            onFocus={event => {
              setFocused(true);
              onFocus?.(event);
            }}
            onBlur={event => {
              setFocused(false);
              onBlur?.(event);
            }}
            style={[styles.value, styles.input, { color }, style]}
          />
          <Text
            importantForAccessibility="no"
            accessibilityElementsHidden
            style={[styles.unit, { color: palette.textMuted }]}
            maxFontSizeMultiplier={maxFontSizeMultiplier}
          >
            {unit}
          </Text>
        </View>
      </Pressable>
      {error ? (
        <Text style={[styles.error, { color: colors.feedback.error }]} maxFontSizeMultiplier={maxFontSizeMultiplier}>
          {error}
        </Text>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  wrapper: { gap: spacing.sm },
  tile: {
    gap: spacing.xs,
    padding: surface.inner.padding,
    borderRadius: surface.inner.radiusSm,
    borderWidth: surface.stroke.selected,
  },
  inputTile: { minHeight: sizes.touchTarget },
  readOnly: { opacity: opacities.disabled },
  label: { fontFamily: fonts.body, fontSize: surface.type.caption, lineHeight: surface.type.captionLineHeight },
  valueRow: { flexDirection: 'row', alignItems: 'baseline', gap: spacing.xs },
  value: {
    flexShrink: 1,
    minWidth: 0,
    fontFamily: fonts.mono,
    fontSize: surface.type.stat,
    lineHeight: surface.type.statLineHeight,
    fontWeight: fontWeights.medium,
  },
  input: { flexGrow: 1, padding: 0, margin: 0 },
  unit: { fontFamily: fonts.body, fontSize: surface.type.caption },
  error: { fontFamily: fonts.body, fontSize: fontSizes.sm },
});
