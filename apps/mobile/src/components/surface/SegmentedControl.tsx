// CP-R1 — Controle segmentado ÚNICO do redesign (Dia | Progresso | Listas,
// Treino | Descanso, Por totais | Por alimentos…). Trilho translúcido com a
// opção escolhida numa pílula sólida. `renderSlot` deixa quem usa envolver um
// segmento (ex.: âncora do tutorial) sem o controle saber disso.
//
// CP-R2 — opcionais para o seletor do Pulse AI (Pulse AI | Pantry Scanner):
// • ícone (e ícone marcado) e selo à direita do rótulo, por opção;
// • size 'touch': o segmento tem 44 pt de altura mínima (o trilho cresce
//   junto) em vez de 36 pt + respiro;
// • labelTestIDs: o rótulo ganha `${testIDPrefix}-${value}-label`;
// • ownSlot: quem usa desenha o próprio slot (recebe o estilo dele), para a
//   âncora do tutorial SER o slot (sem invólucro com flex na coluna).
// Sem esses opcionais o desenho é o mesmo da rodada 1.
import { Fragment, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View, type ViewStyle } from 'react-native';
import { borderRadius, fontSizes, fontWeights, fonts, opacities, sizes, spacing, surface } from '@blendi/shared';

import { useColors } from '../../hooks/useColors';
import { AppIcon, type AppIconName } from './icons';

export interface SegmentOption<T extends string> {
  value: T;
  label: string;
  /** Rótulo falado (padrão: o label). */
  accessibilityLabel?: string;
  locked?: boolean;
  disabled?: boolean;
  /** CP-R2 — ícone antes do rótulo (e o do estado marcado, se diferente). */
  icon?: AppIconName;
  iconSelected?: AppIconName;
  /** CP-R2 — selo à direita (contador); escondido do leitor (vai no rótulo falado). */
  badge?: string;
  badgeTestID?: string;
}

export interface SegmentedControlProps<T extends string> {
  options: ReadonlyArray<SegmentOption<T>>;
  value: T;
  onChange: (value: T) => void;
  accessibilityLabel: string;
  /** 'tablist' troca o conteúdo da tela; 'radiogroup' escolhe um valor;
   *  'buttons' (CP-R2): cada segmento é um botão com selecionado, para as
   *  escolhas que já eram botões antes do redesign. */
  role?: 'tablist' | 'radiogroup' | 'buttons';
  /** Prefixo do testID de cada segmento: `${testIDPrefix}-${value}`. */
  testIDPrefix: string;
  renderSlot?: (value: T, segment: ReactNode, slotStyle: ViewStyle) => ReactNode;
  /** CP-R2 — com renderSlot, quem usa desenha o slot (com o slotStyle recebido). */
  ownSlot?: boolean;
  /** CP-R2 — 'touch' = segmento de 44 pt. */
  size?: 'md' | 'touch';
  /** CP-R2 — testID também no rótulo: `${testIDPrefix}-${value}-label`. */
  labelTestIDs?: boolean;
  /** CP-R3 — rótulo em até 2 linhas (ex.: "Imperial (lbs, ft, fl oz)"), sem cortar. */
  labelLines?: 1 | 2;
  testID?: string;
}

/** Altura mínima do trilho no tamanho 'touch' (segmento de 44 pt + o respiro). */
export const SEGMENTED_TOUCH_TRACK_MIN_HEIGHT = sizes.touchTarget + 2 * surface.segmented.padding;

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  accessibilityLabel,
  role = 'tablist',
  testIDPrefix,
  renderSlot,
  ownSlot,
  size = 'md',
  labelTestIDs,
  labelLines = 1,
  testID,
}: SegmentedControlProps<T>) {
  const colors = useColors();
  const palette = colors.surface;
  const itemRole = role === 'tablist' ? 'tab' : role === 'radiogroup' ? 'radio' : 'button';
  const touch = size === 'touch';
  return (
    <View
      testID={testID}
      style={[styles.track, touch && styles.trackTouch, { backgroundColor: palette.segmentTrack }]}
      accessibilityRole={role === 'buttons' ? undefined : role}
      accessibilityLabel={accessibilityLabel}
    >
      {options.map(option => {
        const selected = option.value === value;
        const color = selected ? palette.pillOnText : colors.text.secondary;
        const icon = selected ? (option.iconSelected ?? option.icon) : option.icon;
        const segment = (
          <Pressable
            testID={`${testIDPrefix}-${option.value}`}
            accessibilityRole={itemRole}
            accessibilityLabel={option.accessibilityLabel ?? option.label}
            accessibilityState={{ selected, checked: role === 'radiogroup' ? selected : undefined, disabled: option.disabled }}
            disabled={option.disabled}
            hitSlop={touch ? undefined : HIT_SLOP}
            onPress={() => onChange(option.value)}
            style={[
              styles.item,
              touch && styles.itemTouch,
              selected && { backgroundColor: palette.pillOn },
              // CP-R3 — opção travada (ex.: objetivo de peso com Weight Loss) esmaece.
              option.disabled && !selected && { opacity: opacities.disabled },
            ]}
          >
            {option.locked ? <AppIcon name="lock" size={sizes.iconXs} color={color} /> : null}
            {icon ? <AppIcon name={icon} size={sizes.iconSm} color={color} /> : null}
            <Text
              testID={labelTestIDs ? `${testIDPrefix}-${option.value}-label` : undefined}
              style={[styles.label, selected && styles.labelSelected, labelLines > 1 && styles.labelCentered, { color }]}
              numberOfLines={labelLines}
              maxFontSizeMultiplier={surface.type.maxFontScale}
            >
              {option.label}
            </Text>
            {option.badge !== undefined ? (
              <View
                testID={option.badgeTestID}
                style={[styles.badge, { backgroundColor: palette.primary.colors[palette.primary.colors.length - 1] }]}
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
              >
                <Text style={[styles.badgeText, { color: palette.primaryText }]} maxFontSizeMultiplier={surface.type.maxFontScale}>
                  {option.badge}
                </Text>
              </View>
            ) : null}
          </Pressable>
        );
        if (renderSlot && ownSlot) {
          return <Fragment key={option.value}>{renderSlot(option.value, segment, styles.slot)}</Fragment>;
        }
        return (
          <View key={option.value} style={styles.slot}>
            {renderSlot ? renderSlot(option.value, segment, styles.slot) : segment}
          </View>
        );
      })}
    </View>
  );
}

// Segmento de 36 pt + o respiro do trilho em cima e embaixo = 44 pt de toque.
const HIT_SLOP = { top: surface.segmented.padding, bottom: surface.segmented.padding };

const styles = StyleSheet.create({
  track: {
    flexDirection: 'row',
    gap: spacing.sm,
    padding: surface.segmented.padding,
    borderRadius: surface.segmented.radius,
  },
  trackTouch: { alignItems: 'stretch', minHeight: SEGMENTED_TOUCH_TRACK_MIN_HEIGHT },
  slot: { flex: 1, minWidth: 0 },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    minHeight: surface.segmented.itemHeight,
    paddingHorizontal: spacing.md,
    borderRadius: surface.segmented.itemRadius,
  },
  // Sem flex: a altura do segmento entra na linha (regressão do CP-D2a).
  itemTouch: { flexGrow: 1, minHeight: sizes.touchTarget },
  label: { flexShrink: 1, fontFamily: fonts.body, fontSize: surface.type.body, fontWeight: fontWeights.medium },
  labelSelected: { fontFamily: fonts.body, fontWeight: fontWeights.bold },
  labelCentered: { textAlign: 'center' },
  badge: {
    flexShrink: 0,
    minWidth: surface.pill.tagHeight,
    minHeight: surface.pill.tagHeight,
    paddingHorizontal: spacing.sm,
    borderRadius: borderRadius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { fontFamily: fonts.body, fontSize: fontSizes.xs, fontWeight: fontWeights.bold },
});
