// CP-R1 — Cartão de opção com rádio (modos de Minhas metas; nas próximas
// rodadas, o onboarding). Marcado: borda rosa e degradê translúcido.
// CP-R3 — com `icon` (onboarding): quadrado de ícone à esquerda e o rádio à
// direita, como no mockup; `badge` mostra um selo ao lado do título (potência
// do BLENDi). Sem esses opcionais o desenho é o mesmo do R1. Com
// mark="check" (restrições alimentares) a marca é a caixinha do CheckRow.
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { fontSizes, fontWeights, fonts, lineHeights, opacities, sizes, spacing, surface, type SurfaceToneKey } from '@blendi/shared';

import { useColors } from '../../hooks/useColors';
import { IconSquare } from './IconSquare';
import { AppIcon, type AppIconName } from './icons';
import { Tag } from './Pills';

const GRADIENT_START = { x: 0, y: 0 };
const GRADIENT_END = { x: 1, y: 1 };

export interface OptionCardProps {
  title: string;
  description?: string;
  selected: boolean;
  onPress: () => void;
  disabled?: boolean;
  /** Abaixo da descrição (selo, aviso). */
  children?: ReactNode;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  /** Padrão 'radio'. 'button' (com selecionado) para listas que já eram botões. */
  role?: 'radio' | 'button';
  /** CP-R3 — desenho da marca: 'radio' (padrão) ou 'check' (caixinha com ✓,
   *  para múltipla escolha). Não muda o papel lido pelo leitor de tela. */
  mark?: 'radio' | 'check';
  /** CP-R3 — quadrado de ícone à esquerda (o rádio passa para a direita). */
  icon?: AppIconName;
  iconTone?: SurfaceToneKey;
  /** CP-R3 — selo ao lado do título (fica no rótulo falado). */
  badge?: string;
  testID?: string;
}

export function OptionCard({
  title,
  description,
  selected,
  onPress,
  disabled,
  children,
  accessibilityLabel,
  accessibilityHint,
  role = 'radio',
  mark: markKind = 'radio',
  icon,
  iconTone,
  badge,
  testID,
}: OptionCardProps) {
  const colors = useColors();
  const palette = colors.surface;
  const markedSquare = { bg: palette.primary.colors[palette.primary.colors.length - 1] ?? palette.optionOnBorder, fg: palette.primaryText };
  const texts = (
    <View style={styles.texts}>
      <View style={styles.titleRow}>
        <Text style={[styles.title, { color: colors.text.primary }]}>{title}</Text>
        {badge ? <Tag tone={selected ? 'accent' : 'neutral'}>{badge}</Tag> : null}
      </View>
      {description ? (
        <Text style={[styles.description, { color: selected ? colors.text.secondary : palette.textMuted }]}>{description}</Text>
      ) : null}
      {children}
    </View>
  );
  const mark = markKind === 'check' ? <CheckBox checked={selected} /> : <Radio selected={selected} />;
  const content = icon ? (
    <>
      <IconSquare icon={icon} tone={iconTone} colors={selected ? markedSquare : undefined} size="xl" />
      {texts}
      {mark}
    </>
  ) : (
    <>
      {mark}
      {texts}
    </>
  );
  const spoken = [title, badge, description].filter(Boolean).join('. ');
  return (
    <Pressable
      testID={testID}
      accessibilityRole={role}
      accessibilityLabel={accessibilityLabel ?? spoken}
      accessibilityHint={accessibilityHint}
      accessibilityState={role === 'radio' ? { checked: selected, selected, disabled } : { selected, disabled }}
      disabled={disabled}
      onPress={onPress}
      // Travada (sem internet, carregando): só as outras esmaecem; a marcada
      // continua nítida para a pessoa ver o que está valendo.
      style={({ pressed }) => [
        disabled && !selected && { opacity: opacities.disabled },
        pressed && !disabled && { opacity: opacities.pressed },
      ]}
    >
      {selected ? (
        <LinearGradient
          colors={palette.optionOn.colors}
          start={GRADIENT_START}
          end={GRADIENT_END}
          style={[styles.card, icon && styles.cardCentered, styles.cardSelected, { borderColor: palette.optionOnBorder }]}
        >
          {content}
        </LinearGradient>
      ) : (
        <View style={[styles.card, icon && styles.cardCentered, { borderColor: palette.optionOffBorder }]}>{content}</View>
      )}
    </Pressable>
  );
}

export function Radio({ selected }: { selected: boolean }) {
  const palette = useColors().surface;
  return (
    <View style={[styles.radio, { borderColor: selected ? palette.optionOnBorder : palette.radioOff }]}>
      {selected ? <View style={[styles.dot, { backgroundColor: palette.optionOnBorder }]} /> : null}
    </View>
  );
}

/** Caixinha da múltipla escolha (mesmo desenho do CheckRow). */
export function CheckBox({ checked }: { checked: boolean }) {
  const palette = useColors().surface;
  return (
    <View style={[styles.box, checked ? { backgroundColor: palette.markedBg } : [styles.boxOff, { borderColor: palette.radioOff }]]}>
      {checked ? <AppIcon name="check" size={sizes.iconXs} color={palette.markedText} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    width: surface.check.size,
    height: surface.check.size,
    borderRadius: surface.check.radius,
    alignItems: 'center',
    justifyContent: 'center',
  },
  boxOff: { borderWidth: surface.stroke.dashed },
  card: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: surface.option.gap,
    padding: surface.option.padding,
    borderRadius: surface.option.radius,
    borderWidth: sizes.hairline,
  },
  cardSelected: { borderWidth: surface.stroke.selected },
  cardCentered: { alignItems: 'center' },
  texts: { flex: 1, gap: spacing.xs },
  titleRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.md },
  title: { fontFamily: fonts.body, fontSize: fontSizes.md, fontWeight: fontWeights.bold },
  description: { fontFamily: fonts.body, fontSize: fontSizes.sm, lineHeight: fontSizes.sm * lineHeights.snug },
  radio: {
    width: surface.radio.size,
    height: surface.radio.size,
    borderRadius: surface.radio.size / 2,
    borderWidth: surface.stroke.radio,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: spacing.xs,
  },
  dot: { width: surface.radio.dot, height: surface.radio.dot, borderRadius: surface.radio.dot / 2 },
});
