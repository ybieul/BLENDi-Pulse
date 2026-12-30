// CP-R2 — Linha com check (lista do Pantry Scanner): quadradinho marcado
// (fundo claro com ✓) ou vazio (contorno), nome, etiqueta à direita
// ("Alergia", em vermelho), linha de detalhe embaixo (garrafa alcoólica) e um
// valor apagado à direita (quantidade estimada). Papel de checkbox com o
// estado anunciado. Recebe textos prontos.
// CP-R9 — também é a linha do item da lista de compras: `struck` risca e
// apaga o nome (comprado) e `action` põe um botão ao lado, fora da área do
// check (a lixeira), para o toque e o leitor de tela não se misturarem.
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { borderRadius, fontSizes, fontWeights, fonts, opacities, sizes, spacing, surface, textLines } from '@blendi/shared';

import { useColors } from '../../hooks/useColors';
import { AppIcon } from './icons';

export interface CheckRowProps {
  title: string;
  checked: boolean;
  onToggle: () => void;
  disabled?: boolean;
  divider?: boolean;
  /** Etiqueta vermelha à direita do nome ("Alergia"). */
  tag?: string;
  tagTestID?: string;
  /** Linha de aviso embaixo do nome (ex.: "Bebida alcoólica"). */
  detail?: string;
  /** Valor apagado à direita (ex.: "2 un."). */
  trailing?: string;
  /** Ao lado do nome (ex.: ponto de confiança média). */
  titleAccessory?: ReactNode;
  accessibilityLabel?: string;
  /** CP-R9 — nome riscado e apagado (item comprado). */
  struck?: boolean;
  /** CP-R9 — botão à direita, fora da área do check (ex.: IconButton de apagar). */
  action?: ReactNode;
  testID?: string;
}

export function CheckRow({
  title,
  checked,
  onToggle,
  disabled,
  divider,
  tag,
  tagTestID,
  detail,
  trailing,
  titleAccessory,
  accessibilityLabel,
  struck,
  action,
  testID,
}: CheckRowProps) {
  const colors = useColors();
  const palette = colors.surface;
  const row = (
    <Pressable
      testID={testID}
      accessibilityRole="checkbox"
      accessibilityLabel={accessibilityLabel ?? title}
      accessibilityState={{ checked, disabled }}
      disabled={disabled}
      onPress={onToggle}
      style={({ pressed }) => [
        styles.row,
        action ? styles.grow : divider && { borderTopWidth: sizes.hairline, borderTopColor: palette.divider },
        disabled && styles.disabled,
        pressed && !disabled && styles.pressed,
      ]}
    >
      <View
        style={[
          styles.box,
          checked ? { backgroundColor: palette.markedBg } : [styles.boxOff, { borderColor: palette.radioOff }],
        ]}
      >
        {checked ? <AppIcon name="check" size={sizes.iconXs} color={palette.markedText} /> : null}
      </View>
      <View style={styles.texts}>
        <View style={styles.titleRow}>
          <Text
            style={[styles.title, { color: struck ? palette.missionDoneText : colors.text.primary }, struck && styles.struck]}
            numberOfLines={textLines.double}
          >
            {title}
          </Text>
          {titleAccessory}
        </View>
        {detail ? (
          <Text style={[styles.detail, { color: palette.tones.amber.fg }]} numberOfLines={textLines.double}>
            {detail}
          </Text>
        ) : null}
      </View>
      {tag ? (
        <View style={[styles.tag, { backgroundColor: palette.tones.red.bg }]}>
          <Text testID={tagTestID} style={[styles.tagText, { color: palette.tones.red.fg }]} numberOfLines={textLines.single} maxFontSizeMultiplier={surface.type.maxFontScale}>
            {tag}
          </Text>
        </View>
      ) : null}
      {trailing ? (
        <Text style={[styles.trailing, { color: palette.textMuted }]} numberOfLines={textLines.single}>
          {trailing}
        </Text>
      ) : null}
    </Pressable>
  );
  if (!action) return row;
  return (
    <View style={[styles.withAction, divider && { borderTopWidth: sizes.hairline, borderTopColor: palette.divider }]}>
      {row}
      {action}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.lg,
    minHeight: surface.check.rowMinHeight,
    paddingVertical: spacing.md,
  },
  grow: { flex: 1, minWidth: 0 },
  withAction: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  struck: { textDecorationLine: 'line-through' },
  pressed: { opacity: opacities.pressed },
  disabled: { opacity: opacities.disabled },
  box: {
    width: surface.check.size,
    height: surface.check.size,
    borderRadius: surface.check.radius,
    alignItems: 'center',
    justifyContent: 'center',
  },
  boxOff: { borderWidth: surface.stroke.dashed },
  texts: { flex: 1, minWidth: 0, gap: spacing.xs },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  title: { flexShrink: 1, fontFamily: fonts.body, fontSize: surface.type.body, fontWeight: fontWeights.bold },
  detail: { fontFamily: fonts.body, fontSize: surface.type.caption, fontWeight: fontWeights.medium },
  tag: { paddingHorizontal: surface.pill.tagPaddingX, paddingVertical: spacing.sm, borderRadius: borderRadius.full },
  tagText: { fontFamily: fonts.body, fontSize: fontSizes.xs, fontWeight: fontWeights.bold },
  trailing: { flexShrink: 0, fontFamily: fonts.body, fontSize: surface.type.caption },
});
