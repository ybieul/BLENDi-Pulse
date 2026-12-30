// CP-R1 — Linha de lista do redesign: ícone (ou coluna de horário), rótulo,
// detalhe, valor à direita e seta opcional. Com `divider`, desenha a linha
// fina em cima (primeiro item da lista sem ela).
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { fontSizes, fontWeights, fonts, layoutFractions, opacities, sizes, spacing, surface, textLines } from '@blendi/shared';

import { useColors } from '../../hooks/useColors';
import { AppIcon } from './icons';

export interface ListRowProps {
  title: string;
  detail?: string;
  /** À esquerda: ícone, quadrado ou o horário (use ListRowTime). */
  leading?: ReactNode;
  /** À direita: texto (kcal) ou um elemento (botão, estado). */
  trailing?: ReactNode;
  /** CP-R2 — valor atual à direita, apagado (linha de ajuste do Perfil: "Automático"). */
  value?: string;
  chevron?: boolean;
  divider?: boolean;
  /** Título riscado e apagado (missão feita). */
  done?: boolean;
  /** CP-R2 — linha de ajuste do Perfil (56 pt). */
  tall?: boolean;
  onPress?: () => void;
  onLongPress?: () => void;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  testID?: string;
  /** CP-R9 — testID do texto de detalhe (testes que leem o status). */
  detailTestID?: string;
}

export function ListRow({
  title,
  detail,
  leading,
  trailing,
  value,
  chevron,
  divider,
  done,
  tall,
  onPress,
  onLongPress,
  accessibilityLabel,
  accessibilityHint,
  testID,
  detailTestID,
}: ListRowProps) {
  const colors = useColors();
  const palette = colors.surface;
  const body = (
    <>
      {leading}
      <View style={styles.texts}>
        <Text
          style={[
            styles.title,
            { color: done ? palette.missionDoneText : colors.text.primary },
            done && styles.done,
          ]}
          numberOfLines={textLines.double}
        >
          {title}
        </Text>
        {detail ? (
          <Text testID={detailTestID} style={[styles.detail, { color: colors.text.secondary }]} numberOfLines={textLines.double}>
            {detail}
          </Text>
        ) : null}
      </View>
      {value ? (
        <Text style={[styles.settingValue, { color: colors.text.secondary }]} numberOfLines={1}>
          {value}
        </Text>
      ) : null}
      {typeof trailing === 'string' ? (
        <Text style={[styles.value, { color: colors.text.primary }]} numberOfLines={1}>
          {trailing}
        </Text>
      ) : (
        trailing
      )}
      {chevron ? <AppIcon name="forward" size={sizes.iconMd} color={colors.text.secondary} /> : null}
    </>
  );
  const rowStyle = [styles.row, tall && styles.tall, divider && { borderTopWidth: sizes.hairline, borderTopColor: palette.divider }];
  if (!onPress && !onLongPress) {
    return (
      <View testID={testID} style={rowStyle} accessible={Boolean(accessibilityLabel)} accessibilityLabel={accessibilityLabel}>
        {body}
      </View>
    );
  }
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      onPress={onPress}
      onLongPress={onLongPress}
      style={({ pressed }) => [...rowStyle, pressed && styles.pressed]}
    >
      {body}
    </Pressable>
  );
}

/** Coluna de horário (DM Mono) à esquerda da linha. */
export function ListRowTime({ value, wide }: { value: string; wide?: boolean }) {
  const colors = useColors();
  return (
    <Text
      style={[styles.time, { width: wide ? surface.list.dietTimeColumn : surface.list.timeColumn, color: colors.text.secondary }]}
      numberOfLines={1}
      maxFontSizeMultiplier={surface.type.maxFontScale}
    >
      {value}
    </Text>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.lg,
    minHeight: sizes.touchTarget,
    paddingVertical: surface.list.rowPaddingY,
  },
  tall: { minHeight: surface.setting.minHeight },
  pressed: { opacity: opacities.pressed },
  texts: { flex: 1, minWidth: 0, gap: spacing.xs },
  title: { fontFamily: fonts.body, fontSize: fontSizes.md, fontWeight: fontWeights.bold },
  done: { textDecorationLine: 'line-through' },
  detail: { fontFamily: fonts.body, fontSize: surface.type.caption, lineHeight: surface.type.captionLineHeight },
  value: { fontFamily: fonts.body, fontSize: fontSizes.sm, fontWeight: fontWeights.bold },
  settingValue: { flexShrink: 1, maxWidth: layoutFractions.halfColumn, fontFamily: fonts.body, fontSize: fontSizes.sm, textAlign: 'right' },
  time: { fontFamily: fonts.mono, fontSize: fontSizes.sm, fontWeight: fontWeights.medium },
});
