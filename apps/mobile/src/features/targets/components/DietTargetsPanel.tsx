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
import { Ionicons } from '@expo/vector-icons';
import {
  DIET_TARGETS_BASIS,
  borderRadius,
  fontSizes,
  fonts,
  fontWeights,
  opacities,
  sizes,
  spacing,
  type DietTargetsBasis,
} from '@blendi/shared';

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
  const { t } = useAppTranslation();
  const { formatCount } = useFormatNumbers();

  const styles = StyleSheet.create({
    panel: { gap: spacing.md },
    card: {
      padding: spacing.lg,
      gap: spacing.md,
      borderRadius: borderRadius.lg,
      borderWidth: sizes.hairline,
      borderColor: colors.overlay.plum[10],
      backgroundColor: colors.overlay.plum[4],
    },
    title: { color: colors.text.primary, fontFamily: fonts.display, fontSize: fontSizes.lg, fontWeight: fontWeights.bold },
    note: { color: colors.text.secondary, fontFamily: fonts.body, fontSize: fontSizes.sm },
    option: {
      minHeight: sizes.touchTarget,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.lg,
      padding: spacing.lg,
      borderRadius: borderRadius.md,
      borderWidth: sizes.hairline,
      borderColor: colors.overlay.plum[12],
    },
    optionSelected: { borderColor: colors.brand.pulse, backgroundColor: colors.overlay.pulse[12] },
    disabled: { opacity: opacities.disabled },
    optionTexts: { flex: 1, gap: spacing.xs },
    optionTitle: { color: colors.text.primary, fontFamily: fonts.body, fontSize: fontSizes.md, fontWeight: fontWeights.bold },
    value: { color: colors.text.primary, fontFamily: fonts.mono, fontSize: fontSizes.md },
    row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    rowName: { flex: 1, color: colors.text.primary, fontFamily: fonts.body, fontSize: fontSizes.sm },
    rowValue: { color: colors.text.secondary, fontFamily: fonts.mono, fontSize: fontSizes.sm },
    button: {
      minHeight: sizes.control,
      paddingHorizontal: spacing.xl,
      borderRadius: borderRadius.full,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.brand.pulse,
    },
    buttonText: { color: colors.text.inverse, fontFamily: fonts.body, fontSize: fontSizes.md, fontWeight: fontWeights.bold },
    link: { minHeight: sizes.touchTarget, justifyContent: 'center' },
    linkText: { color: colors.brand.pulse, fontFamily: fonts.body, fontSize: fontSizes.md, fontWeight: fontWeights.bold },
  });

  if (!diet) {
    return (
      <View style={styles.card} testID="targets-diet-empty">
        <Text style={styles.note}>{t('targets.diet.noDiet')}</Text>
        <Pressable accessibilityRole="button" onPress={onOpenDiet} style={styles.button} testID="targets-diet-create">
          <Text style={styles.buttonText}>{t('targets.diet.createDiet')}</Text>
        </Pressable>
      </View>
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

  return (
    <View style={styles.panel} testID="targets-diet-panel">
      <View style={styles.card}>
        <WithInfo info={<InfoTopicButton name="targetsBasis" />}>
          <Text accessibilityRole="header" style={styles.title}>
            {t('targets.diet.basisTitle')}
          </Text>
        </WithInfo>
        <View accessibilityRole="radiogroup" style={styles.panel}>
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
                style={[styles.option, isSelected ? styles.optionSelected : null, disabled && !isSelected ? styles.disabled : null]}
                testID={`targets-diet-basis-${value}`}
              >
                <Ionicons
                  color={isSelected ? colors.brand.pulse : colors.text.tertiary}
                  name={isSelected ? 'radio-button-on' : 'radio-button-off'}
                  size={sizes.iconMd}
                />
                <View style={styles.optionTexts}>
                  <Text style={styles.optionTitle}>{title}</Text>
                  {value === 'calculated' ? <Text style={styles.note}>{t('targets.diet.calculatedHint')}</Text> : null}
                </View>
                <Text style={styles.value} testID={`targets-diet-basis-${value}-value`}>
                  {amount}
                </Text>
              </Pressable>
            );
          })}
        </View>
        {differenceText ? (
          <Text style={styles.note} testID="targets-diet-difference">
            {differenceText}
          </Text>
        ) : null}
      </View>

      {warnings.incomplete ? <TargetWarningBox message={t('targets.diet.incomplete')} testID="targets-diet-incomplete" /> : null}
      {warnings.aboveCap ? <TargetWarningBox message={t('targets.diet.aboveCap')} testID="targets-diet-above-cap" /> : null}

      {showRows ? (
        <View style={styles.card} testID="targets-diet-day-types">
          <Text accessibilityRole="header" style={styles.title}>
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
                <Text style={styles.rowName}>{row.name}</Text>
                <Text style={styles.rowValue}>{basis === 'declared' ? declared : calculated}</Text>
              </View>
            );
          })}
        </View>
      ) : null}

      {/* Grátis: cadeado nos tipos de dia (com ou sem tipos cadastrados). */}
      {!isPro ? (
        <View style={styles.row} testID="targets-diet-day-types-locked">
          <Text style={styles.rowName}>{t('targets.diet.lockedDayTypes')}</Text>
          <ProLockBadge iconOnly onPress={onLockedPress} testID="targets-diet-day-types-lock" />
        </View>
      ) : null}

      <Pressable accessibilityRole="link" onPress={onOpenDiet} style={styles.link} testID="targets-diet-open">
        <Text style={styles.linkText}>{t('targets.diet.openDiet')}</Text>
      </Pressable>
    </View>
  );
}
