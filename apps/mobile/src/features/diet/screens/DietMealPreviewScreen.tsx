// CP-N3.5 (Tarefa 3) — Prévia do editor de refeição, só para o tutorial.
//
// Por que uma tela própria (e não um parâmetro `preview` no editor): o
// editor de verdade escreve no rascunho global em vários pontos (criar
// refeição sem mealId, apagar refeição em branco ao desmontar, FoodPicker,
// restaurar alimento, cache de alimentos, paywall...). Um parâmetro exigiria
// desligar cada um, e esquecer um gravaria na dieta real. Esta tela NÃO
// importa o rascunho, o React Query nem a API: monta a refeição de exemplo em
// memória (preview/dietMealPreviewExample.ts) e reaproveita só os componentes
// de apresentação do editor (DietItemsEditor desligado, NutrientTotalsRow,
// ProLockBadge sem toque, os estilos do formulário). Por construção, não tem
// como salvar nada.
//
// Somente leitura: nenhum botão faz nada (o DietItemsEditor recebe
// `disabled`), a faixa "Exemplo" fica visível e, se o tour não estiver
// rodando, a tela se fecha sozinha (só o tour a abre e a tira no fim).
import { useEffect, useMemo } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { DIET_DEFAULT_DAY_TYPE_ID, DIET_ITEMS_PER_OPTION_MAX, borderRadius, fontSizes, fonts, fontWeights, sizes, spacing } from '@blendi/shared';

import { useAppTranslation } from '../../../hooks/useAppTranslation';
import { useColors } from '../../../hooks/useColors';
import { useIsPro } from '../../../hooks/useIsPro';
import type { TrackStackScreenProps } from '../../../navigation/types';
import { TutorialAnchor } from '../../tutorial/TutorialAnchor';
import { useTutorial } from '../../tutorial/tutorialContext';
import { useTutorialScrollRef } from '../../tutorial/useTutorialScrollRef';
import { DietItemsEditor } from '../components/DietItemsEditor';
import { AppIcon } from '../../../components/surface/icons';
import { DietScreenHeader } from '../components/DietScreenHeader';
import { NutrientTotalsRow } from '../components/NutrientTotalsRow';
import { ProLockBadge } from '../components/ProLockBadge';
import { useDietFormStyles } from '../components/useDietFormStyles';
import { useDietFormat } from '../hooks/useDietFormat';
import { isProLockedDayType, isProLockedOptionLabel } from '../model/dietPlanView';
import { buildDietMealPreviewExample } from '../preview/dietMealPreviewExample';

const noop = () => undefined;

export function DietMealPreviewScreen({ navigation }: TrackStackScreenProps<'DietMealPreview'>) {
  const { t } = useAppTranslation();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const styles = useDietFormStyles();
  const isPro = useIsPro();
  const { formatMealTime, dayTypeLabel } = useDietFormat();
  const { isRunning } = useTutorial();
  const scrollRef = useTutorialScrollRef('DietMealPreview');

  const example = useMemo(() => buildDietMealPreviewExample(key => t(key)), [t]);
  const { meal, dayTypes, foods, optionTotals } = example;
  const option = meal.options.find(item => item.id === meal.referenceOptionId) ?? meal.options[0];

  // Só o tour abre esta tela; sem tour (fim, pular, conta trocada), ela sai.
  useEffect(() => {
    if (!isRunning && navigation.canGoBack()) navigation.goBack();
  }, [isRunning, navigation]);

  const localStyles = StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.background.primary },
    content: { paddingHorizontal: spacing.xl, paddingBottom: insets.bottom + spacing['5xl'], gap: spacing.xl },
    banner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      paddingHorizontal: spacing.xl,
      paddingVertical: spacing.lg,
      borderRadius: borderRadius.lg,
      borderWidth: sizes.hairline,
      borderColor: colors.surface.accentBg,
      backgroundColor: colors.surface.accentBg,
    },
    bannerTexts: { flex: 1, gap: spacing.xs },
    bannerTitle: { color: colors.surface.accentText, fontFamily: fonts.body, fontSize: fontSizes.sm, fontWeight: fontWeights.bold },
    bannerBody: { color: colors.text.secondary, fontFamily: fonts.body, fontSize: fontSizes.sm },
    tabs: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md, alignItems: 'center' },
    timeRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  });

  if (!option) return null;
  const referenceTotals = optionTotals.get(meal.referenceOptionId)?.totals ?? null;
  const optionSum = optionTotals.get(option.id)?.totals ?? null;

  return (
    <View style={localStyles.root} testID="diet-meal-preview-screen">
      <DietScreenHeader title={t('diet.preview.title')} onBack={() => navigation.goBack()} testID="diet-meal-preview-header" />
      <ScrollView ref={scrollRef} contentContainerStyle={localStyles.content}>
        {/* Faixa "Exemplo": sempre à vista. */}
        <TutorialAnchor id="dietPreview.banner">
          <View style={localStyles.banner} accessible accessibilityRole="summary" testID="diet-meal-preview-banner">
            <AppIcon name="readOnly" size={sizes.iconMd} color={colors.surface.accentText} />
            <View style={localStyles.bannerTexts}>
              <Text style={localStyles.bannerTitle}>{t('diet.preview.banner')}</Text>
              <Text style={localStyles.bannerBody}>{t('diet.preview.bannerBody')}</Text>
            </View>
          </View>
        </TutorialAnchor>

        {/* Nome e horário (texto, não campo). */}
        <TutorialAnchor id="dietPreview.nameTime">
          <View style={styles.section}>
            <Text style={styles.label}>{t('diet.mealEditor.nameLabel')}</Text>
            <View style={styles.input} accessible accessibilityLabel={t('diet.a11y.labelValue', { label: t('diet.mealEditor.nameLabel'), value: meal.name })}>
              <Text style={styles.buttonText}>{meal.name}</Text>
            </View>
            <Text style={styles.label}>{t('diet.mealEditor.timeLabel')}</Text>
            <View
              style={[styles.input, localStyles.timeRow]}
              accessible
              accessibilityLabel={t('diet.a11y.labelValue', { label: t('diet.mealEditor.timeLabel'), value: formatMealTime(meal.time) ?? '' })}
            >
              <AppIcon name="time" size={sizes.iconMd} color={colors.text.secondary} />
              <Text style={styles.buttonText}>{formatMealTime(meal.time)}</Text>
            </View>
          </View>
        </TutorialAnchor>

        {/* Tipos de dia (cadeado no grátis, como no editor). */}
        <TutorialAnchor id="dietPreview.dayTypes">
          <View style={styles.section}>
            <Text style={styles.label}>{t('diet.mealEditor.dayTypesLabel')}</Text>
            <View style={styles.chips}>
              {dayTypes.map(type => {
                const checked = type.id === DIET_DEFAULT_DAY_TYPE_ID ? meal.dayTypeIds.length === 0 : meal.dayTypeIds.includes(type.id);
                const locked = !isPro && isProLockedDayType(type.id);
                const label = type.id === DIET_DEFAULT_DAY_TYPE_ID ? t('diet.mealEditor.dayTypesAll') : dayTypeLabel(type);
                return (
                  <View
                    key={type.id}
                    testID={`diet-meal-preview-day-type-${type.id}`}
                    accessible
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked, disabled: true }}
                    accessibilityLabel={locked ? t('diet.a11y.withState', { label, state: t('diet.common.proFeature') }) : label}
                    style={[styles.chip, checked && styles.chipSelected]}
                  >
                    {locked ? (
                      <AppIcon name="lock" size={sizes.iconXs} color={checked ? colors.surface.pillOnText : colors.surface.accentText} />
                    ) : checked ? (
                      // CP-R2: o mesmo ✓ dos chips "Vale para" do Editor.
                      <AppIcon name="check" size={sizes.iconXs} color={colors.surface.pillOnText} />
                    ) : null}
                    <Text style={[styles.chipText, checked && styles.chipTextSelected]}>{label}</Text>
                  </View>
                );
              })}
            </View>
          </View>
        </TutorialAnchor>

        {/* Opções A/B/C com a estrela "usar na meta". */}
        <TutorialAnchor id="dietPreview.options">
          <View style={styles.section}>
            <Text style={styles.label}>{t('diet.mealEditor.optionsLabel')}</Text>
            <View style={localStyles.tabs} accessibilityRole="tablist">
              {meal.options.map(item => {
                const selected = item.id === option.id;
                const reference = item.id === meal.referenceOptionId;
                const locked = !isPro && isProLockedOptionLabel(item.label);
                return (
                  <View
                    key={item.id}
                    testID={`diet-meal-preview-tab-${item.label}`}
                    accessible
                    accessibilityRole="tab"
                    accessibilityState={{ selected, disabled: true }}
                    accessibilityLabel={[
                      t(`diet.options.${item.label}`),
                      ...(reference ? [t('diet.mealEditor.referenceA11y')] : []),
                      ...(locked ? [t('diet.common.proFeature')] : []),
                    ].join(t('diet.a11y.listSeparator'))}
                    style={[styles.chip, selected && styles.chipSelected]}
                  >
                    {reference ? (
                      <AppIcon name="star" size={sizes.iconXs} color={selected ? colors.surface.pillOnText : colors.surface.accentText} />
                    ) : null}
                    <Text style={[styles.chipText, selected && styles.chipTextSelected]}>{t(`diet.options.${item.label}`)}</Text>
                    {locked ? (
                      <AppIcon name="lock" size={sizes.iconXs} color={selected ? colors.surface.pillOnText : colors.surface.accentText} />
                    ) : null}
                  </View>
                );
              })}
            </View>
            <View style={[styles.chip, styles.chipSelected]} accessible accessibilityRole="checkbox" accessibilityState={{ checked: true, disabled: true }}>
              <AppIcon name="star" size={sizes.iconSm} color={colors.surface.pillOnText} />
              <Text style={[styles.chipText, styles.chipTextSelected]}>{t('diet.mealEditor.reference')}</Text>
            </View>
            <Text style={styles.note}>{t('diet.mealEditor.referenceHint')}</Text>
            {!isPro ? <ProLockBadge label={t('diet.common.proFeature')} testID="diet-meal-preview-option-lock" /> : null}
          </View>
        </TutorialAnchor>

        {/* Por totais × por alimentos e a lista de alimentos (editor desligado;
            as âncoras dietPreview.mode/foods ficam dentro dele). */}
        <View pointerEvents="none">
          <DietItemsEditor
            testID="diet-meal-preview-items"
            mode={option.mode}
            onModeChange={noop}
            items={option.items}
            foods={foods}
            onUpdateItem={noop}
            onRemoveItem={noop}
            onAddFood={noop}
            maxItems={DIET_ITEMS_PER_OPTION_MAX}
            totals={option.totals}
            onTotalsChange={noop}
            sumTotals={optionSum}
            accessoryId="diet-meal-preview"
            disabled
            previewAnchors
          />
        </View>

        {/* Total da refeição (opção com a estrela). */}
        <TutorialAnchor id="dietPreview.total">
          <View style={styles.card}>
            <Text style={styles.label}>{t('diet.mealEditor.mealTotal')}</Text>
            <NutrientTotalsRow totals={referenceTotals} label={t('diet.mealEditor.mealTotal')} testID="diet-meal-preview-total" />
          </View>
        </TutorialAnchor>
      </ScrollView>
    </View>
  );
}
