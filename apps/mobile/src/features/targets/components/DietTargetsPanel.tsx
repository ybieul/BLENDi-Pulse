// apps/mobile/src/features/targets/components/DietTargetsPanel.tsx
// CP-N3.4 — Modo "Seguir a minha dieta" na tela Metas:
//   • sem dieta → atalho para Minha dieta;
//   • com dieta → "Totais da nutricionista" (ou "que você declarou") ×
//     "Soma calculada", os dois valores de hoje e a diferença em %; a pessoa
//     escolhe qual vale (base). Avisos de dieta incompleta (decisão 6) e de
//     teto (decisão 7) para a base escolhida;
//   • Pro com tipos de dia → uma linha por tipo; grátis → só a de hoje e o
//     cadeado nos tipos (paywall 'pro_feature', pelo mecanismo da dieta).

import { Pressable, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import {
  DIET_TARGETS_BASIS,
  fontSizes,
  fonts,
  fontWeights,
  lineHeights,
  opacities,
  sizes,
  spacing,
  surface,
  type DietTargetsBasis,
} from '@blendi/shared';

import { PrimaryButton, Radio, SurfaceCard } from '../../../components/surface';
import { WithInfo } from '../../../components/ui/InfoButton';
import { InfoTopicButton } from '../../../components/ui/infoTopics';
import { useAppTranslation } from '../../../hooks/useAppTranslation';
import { useColors } from '../../../hooks/useColors';
import { useFormatNumbers } from '../../../hooks/useFormatNumbers';
import { ProLockBadge } from '../../diet/components/ProLockBadge';
import {
  dietBasisWarnings,
  dietPreviewFor,
  todayDietDayType,
  visibleDietDayTypes,
  type DietPreviews,
} from '../model/targetsView';
import { TargetWarningBox } from './TargetWarningBox';

const GRADIENT_START = { x: 0, y: 0 };
const GRADIENT_END = { x: 1, y: 1 };

export interface DietTargetsPanelProps {
  diet: DietPreviews | null;
  basis: DietTargetsBasis;
  isPro: boolean;
  disabled: boolean;
  onSelectBasis: (basis: DietTargetsBasis) => void;
  onOpenDiet: () => void;
  onLockedPress: () => void;
}

export function DietTargetsPanel({ diet, basis, isPro, disabled, onSelectBasis, onOpenDiet, onLockedPress }: DietTargetsPanelProps) {
  const colors = useColors();
  const palette = colors.surface;
  const { t } = useAppTranslation();
  const { formatCount } = useFormatNumbers();

  const text = {
    title: { color: colors.text.primary },
    note: { color: palette.textMuted },
    noteOnSelected: { color: colors.text.secondary },
    value: { color: colors.text.primary },
    rowName: { color: colors.text.primary },
    rowValue: { color: colors.text.secondary },
    link: { color: palette.accentText },
  };

  if (!diet) {
    return (
      <SurfaceCard style={styles.card} testID="targets-diet-empty">
        <Text style={[styles.note, text.note]}>{t('targets.diet.noDiet')}</Text>
        <PrimaryButton label={t('targets.diet.createDiet')} onPress={onOpenDiet} testID="targets-diet-create" />
      </SurfaceCard>
    );
  }

  const kcalText = (value: number | null | undefined) =>
    typeof value === 'number' ? t('targets.diet.kcalValue', { value: formatCount(value) }) : t('targets.diet.noValue');
  const basisTitle = (value: DietTargetsBasis) =>
    value === 'declared'
      ? t(diet.author === 'nutritionist' ? 'targets.diet.declaredNutritionist' : 'targets.diet.declaredSelf')
      : t('targets.diet.calculated');

  const today = todayDietDayType(diet);
  const difference = today?.differencePercent ?? null;
  const differenceText =
    difference === null
      ? null
      : difference > 0
        ? t('targets.diet.differenceAbove', { value: formatCount(difference) })
        : difference < 0
          ? t('targets.diet.differenceBelow', { value: formatCount(Math.abs(difference)) })
          : t('targets.diet.differenceEven');
  const warnings = dietBasisWarnings(diet, basis);
  const rows = visibleDietDayTypes(diet, isPro);
  const showRows = isPro && diet.dayTypes.length > 1;

  // Base da meta (mockup): rádio, nome, número e a dica, lado a lado.
  const renderOptionContent = (value: DietTargetsBasis, title: string, amount: string, isSelected: boolean) => (
    <>
      <Radio selected={isSelected} />
      <Text style={[styles.optionTitle, text.title]}>{title}</Text>
      <Text
        maxFontSizeMultiplier={surface.type.maxFontScale}
        style={[styles.value, text.value]}
        testID={`targets-diet-basis-${value}-value`}
      >
        {amount}
      </Text>
      {/* Marcado: dica em text.secondary (textMuted não passa 4,5:1 sobre o degradê no claro). */}
      {value === 'calculated' ? (
        <Text style={[styles.note, isSelected ? text.noteOnSelected : text.note]}>{t('targets.diet.calculatedHint')}</Text>
      ) : null}
    </>
  );

  return (
    <View style={styles.panel} testID="targets-diet-panel">
      <SurfaceCard style={styles.card}>
        <WithInfo info={<InfoTopicButton name="targetsBasis" />}>
          <Text accessibilityRole="header" style={[styles.title, text.title]}>
            {t('targets.diet.basisTitle')}
          </Text>
        </WithInfo>
        <View accessibilityRole="radiogroup" style={styles.options}>
          {DIET_TARGETS_BASIS.map(value => {
            const preview = dietPreviewFor(diet, value);
            const isSelected = value === basis;
            const title = basisTitle(value);
            const amount = kcalText(preview?.targets.calories);
            return (
              <Pressable
                key={value}
                accessibilityRole="radio"
                accessibilityLabel={`${title}, ${amount}`}
                accessibilityState={{ checked: isSelected, disabled }}
                disabled={disabled}
                onPress={() => onSelectBasis(value)}
                style={[styles.optionShell, disabled && !isSelected ? styles.disabled : null]}
                testID={`targets-diet-basis-${value}`}
              >
                {isSelected ? (
                  <LinearGradient
                    colors={palette.optionOn.colors}
                    end={GRADIENT_END}
                    start={GRADIENT_START}
                    style={[styles.option, styles.optionSelected, { borderColor: palette.optionOnBorder }]}
                  >
                    {renderOptionContent(value, title, amount, true)}
                  </LinearGradient>
                ) : (
                  <View style={[styles.option, { borderColor: palette.optionOffBorder }]}>
                    {renderOptionContent(value, title, amount, false)}
                  </View>
                )}
              </Pressable>
            );
          })}
        </View>
        {differenceText ? (
          <Text style={[styles.note, text.note]} testID="targets-diet-difference">
            {differenceText}
          </Text>
        ) : null}
      </SurfaceCard>

      {warnings.incomplete ? <TargetWarningBox message={t('targets.diet.incomplete')} testID="targets-diet-incomplete" /> : null}
      {warnings.aboveCap ? <TargetWarningBox message={t('targets.diet.aboveCap')} testID="targets-diet-above-cap" /> : null}

      {showRows ? (
        <SurfaceCard style={styles.card} testID="targets-diet-day-types">
          <Text accessibilityRole="header" style={[styles.title, text.title]}>
            {t('targets.diet.dayTypesTitle')}
          </Text>
          {rows.map(row => {
            const declared = kcalText(row.declared?.calories);
            const calculated = kcalText(row.calculated?.calories);
            return (
              <View
                key={row.dayTypeId}
                accessible
                accessibilityLabel={t('targets.diet.dayTypeRowA11y', { name: row.name, declared, calculated })}
                style={styles.row}
                testID={`targets-diet-day-type-${row.dayTypeId}`}
              >
                <Text style={[styles.rowName, text.rowName]}>{row.name}</Text>
                <Text style={[styles.rowValue, text.rowValue]}>{basis === 'declared' ? declared : calculated}</Text>
              </View>
            );
          })}
        </SurfaceCard>
      ) : null}

      {/* Grátis: cadeado nos tipos de dia (com ou sem tipos cadastrados). */}
      {!isPro ? (
        <View style={styles.row} testID="targets-diet-day-types-locked">
          <Text style={[styles.rowName, text.rowName]}>{t('targets.diet.lockedDayTypes')}</Text>
          <ProLockBadge iconOnly onPress={onLockedPress} testID="targets-diet-day-types-lock" />
        </View>
      ) : null}

      <Pressable accessibilityRole="link" onPress={onOpenDiet} style={styles.link} testID="targets-diet-open">
        <Text style={[styles.linkText, text.link]}>{t('targets.diet.openDiet')}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { gap: spacing.md },
  card: { gap: spacing.md },
  title: { fontFamily: fonts.display, fontSize: fontSizes.lg, fontWeight: fontWeights.bold },
  note: { fontFamily: fonts.body, fontSize: fontSizes.sm, lineHeight: fontSizes.sm * lineHeights.snug },
  options: { flexDirection: 'row', gap: spacing.md },
  optionShell: { flex: 1 },
  option: {
    flex: 1,
    minHeight: sizes.touchTarget,
    gap: spacing.sm,
    padding: surface.option.padding,
    borderRadius: surface.option.radius,
    borderWidth: sizes.hairline,
  },
  optionSelected: { borderWidth: surface.stroke.selected },
  disabled: { opacity: opacities.disabled },
  optionTitle: { fontFamily: fonts.body, fontSize: fontSizes.sm, fontWeight: fontWeights.bold },
  value: { fontFamily: fonts.mono, fontSize: fontSizes.lg, fontWeight: fontWeights.medium },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  rowName: { flex: 1, fontFamily: fonts.body, fontSize: fontSizes.sm },
  rowValue: { fontFamily: fonts.mono, fontSize: fontSizes.sm },
  link: { minHeight: sizes.touchTarget, justifyContent: 'center' },
  linkText: { fontFamily: fonts.body, fontSize: fontSizes.md, fontWeight: fontWeights.bold },
});
