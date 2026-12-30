// apps/mobile/src/features/diet/screens/DietPlanScreen.tsx
// CP-N3.2 (Tarefa 2) — Minha dieta. Dona do rascunho (useDietDraftSession):
// abre quando a dieta do cache chega (também offline, pelo cache persistido)
// e descarta ao sair.
//   • Sem dieta: "Cadastre sua dieta" com dois caminhos — "Só metas diárias"
//     (DietTargets, formato 1) e "Montar refeições" (cria a 1ª refeição e abre
//     o editor). Autor obrigatório no primeiro salvamento (DIET_AUTHORS).
//   • Com dieta: cabeçalho (autor, "desde dd/mm", chips de tipo de dia — os
//     outros com cadeado no grátis → paywall pro_feature), total do dia do
//     tipo selecionado + metas com a diferença em % (sem meta, nada), lista de
//     refeições por horário (total da opção de referência, selos A/B/C — B/C
//     com cadeado no grátis, só informativo: decisão 1), aviso de alimento
//     arquivado, "+ Adicionar refeição" até DIET_MEALS_MAX.
//   • Salvar fixo quando há alteração; trata TODOS os resultados do
//     useSaveDietPlan (saved, conflict, conflictWithoutServerPlan — D11,
//     offline — o rascunho fica, validationError — aponta a refeição/campo,
//     error). Menu ⋯: Metas, Tipos de dia, Desativar dieta (DELETE).
//   • Sair com alteração → "Descartar alterações?" (beforeRemove).
// B4: nada aqui filtra B/C nem tipos de dia do rascunho — o cadeado é só toque.
// Nenhum nome/valor da dieta vai para log ou analytics.
// CP-R1 — redesign (mockup Minha dieta): título grande com "Listas" no voltar,
// total do dia × metas no card de destaque (barras de P/C/G quando há meta),
// refeições em cards com a coluna do horário e os selos A★/B, "+ Adicionar
// refeição" tracejado e Salvar com o botão principal do kit. Mesmos dados,
// ações, testIDs e âncoras.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WithInfo } from '../../../components/ui/InfoButton';
import { InfoTopicButton } from '../../../components/ui/infoTopics';
import {
  DIET_AUTHORS,
  DIET_DEFAULT_DAY_TYPE_ID,
  DIET_MEALS_MAX,
  fonts,
  fontWeights,
  sizes,
  spacing,
  surface,
  textLines,
  type DietAuthor,
  type DietMealTotals,
  type DietPlanResponse,
  type NutrientTotals,
} from '@blendi/shared';

import { useAuthStore } from '../../../store/auth.store';
import { useAppTranslation } from '../../../hooks/useAppTranslation';
import { useColors } from '../../../hooks/useColors';
import { useFormatNumbers } from '../../../hooks/useFormatNumbers';
import { useIsPro } from '../../../hooks/useIsPro';
import type { TranslationKey } from '../../../locales/i18n';
import type { TrackStackScreenProps } from '../../../navigation/types';
import { showToast } from '../../../utils/toast.events';
import { toDietServiceError } from '../api/dietServiceError';
import { DietScreenHeader } from '../components/DietScreenHeader';
import { DietSheet, useRunAfterSheetClose } from '../components/DietSheet';
import { NutrientTotalsRow } from '../components/NutrientTotalsRow';
import { ProLockBadge } from '../components/ProLockBadge';
import { useDietFormStyles } from '../components/useDietFormStyles';
import { useDietDraftLiveTotals } from '../hooks/useDietDraftLiveTotals';
import { useDietDraftSession } from '../hooks/useDietDraftSession';
import { DIET_MACRO_DECIMALS, useDietFormat } from '../hooks/useDietFormat';
import { useDeleteDietPlan } from '../hooks/useDietMutations';
import { useDietPaywall } from '../hooks/useDietPaywall';
import { useIsOnline, useRequireOnline } from '../hooks/useRequireOnline';
import { useSaveDietPlan, type SaveDietPlanOptions } from '../hooks/useSaveDietPlan';
import { isDietDraftDirty, type DietDraftMeal } from '../model/dietDraft';
import { useDietDraftStore, useIsDietDraftDirty } from '../model/dietDraftStore';
import { validateDietDraft, type DietDraftIssue, type DietDraftValidation } from '../model/dietDraftValidation';
import {
  NUTRIENT_KEYS,
  isEmptyDraftPlan,
  isProLockedDayType,
  isProLockedOptionLabel,
  mealsForDayType,
  targetDifferences,
  targetsForDayType,
  type TargetDifferences,
} from '../model/dietPlanView';
import { translateValidationMessage } from '../model/validationMessages';
import { TutorialAnchor } from '../../tutorial/TutorialAnchor';
import { DashedButton, PrimaryButton } from '../../../components/surface/Buttons';
import { AppIcon } from '../../../components/surface/icons';
import { IconSquare } from '../../../components/surface/IconSquare';
import { ListRowTime } from '../../../components/surface/ListRow';
import { OptionTag } from '../../../components/surface/Pills';
import { ProgressBar } from '../../../components/surface/Progress';
import { Overline, SurfaceHero } from '../../../components/surface/SurfaceHero';
import { SurfaceCard } from '../../../components/surface/SurfaceCard';
import { useTutorialScrollRef } from '../../tutorial/useTutorialScrollRef';

const NUTRIENT_LABEL_KEYS = {
  calories: 'common.macros.calories',
  protein: 'common.macros.protein',
  carbs: 'common.macros.carbs',
  fat: 'common.macros.fat',
} as const satisfies Record<(typeof NUTRIENT_KEYS)[number], TranslationKey>;

export function DietPlanScreen({ navigation }: TrackStackScreenProps<'DietPlan'>) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { t } = useAppTranslation();
  // CP-N3.5 — o tutorial rola até as âncoras desta tela.
  const tutorialScrollRef = useTutorialScrollRef('DietPlan');
  const styles = useDietFormStyles();
  const { formatDecimal } = useFormatNumbers();
  const { formatActiveFrom, dayTypeLabel } = useDietFormat();
  const isPro = useIsPro();
  const isOnline = useIsOnline();
  const requireOnline = useRequireOnline();
  const { openProFeaturePaywall, handleProRequiredError } = useDietPaywall();

  // Dona do rascunho: abre a sessão quando a dieta do cache chega e descarta ao sair.
  const { query, draft, serverPlan } = useDietDraftSession();
  const isDirty = useIsDietDraftDirty();
  // CP-N3.4 — metas declaradas parciais: proteína ausente = a do perfil (como a API).
  const fallbackProtein = useAuthStore(state => state.user?.dailyProteinTarget ?? 0);
  const { foods, totals } = useDietDraftLiveTotals(draft, fallbackProtein);
  const { save, isSaving, loadServerVersion } = useSaveDietPlan({
    loadedFoods: foods.lookup,
    loadingFoodIds: foods.loadingIds,
  });
  const deleteMutation = useDeleteDietPlan();

  const [selectedDayTypeId, setSelectedDayTypeId] = useState<string>(DIET_DEFAULT_DAY_TYPE_ID);
  const [menuVisible, setMenuVisible] = useState(false);
  // M3: o que o menu abre (Alert, navegação, paywall) só depois que ele fechou.
  const menuAfterClose = useRunAfterSheetClose();
  const closeMenuThen = useCallback(
    (action: () => void) => {
      setMenuVisible(false);
      menuAfterClose.run(action);
    },
    [menuAfterClose],
  );
  // Validação mostrada depois de um salvar recusado: a do servidor (400) vale
  // até o rascunho mudar; depois, a local ao vivo (some quando tudo se resolve).
  const [attempted, setAttempted] = useState(false);
  const [serverValidation, setServerValidation] = useState<{ plan: unknown; validation: DietDraftValidation } | null>(null);

  const plan = draft?.plan ?? null;
  const dayTypeExists = plan?.dayTypes.some(type => type.id === selectedDayTypeId) ?? false;
  const dayTypeId = dayTypeExists ? selectedDayTypeId : DIET_DEFAULT_DAY_TYPE_ID;

  const validation = useMemo<DietDraftValidation | null>(() => {
    if (!draft || !totals || !attempted) return null;
    if (serverValidation && serverValidation.plan === draft.plan) return serverValidation.validation;
    return validateDietDraft(draft, totals);
  }, [attempted, draft, serverValidation, totals]);
  const visibleIssues = validation && !validation.ok ? validation.issues : [];

  // ── Sair com alteração não salva ──────────────────────────────────────────
  const allowLeaveRef = useRef(false);
  useEffect(
    () =>
      navigation.addListener('beforeRemove', event => {
        const current = useDietDraftStore.getState().draft;
        if (allowLeaveRef.current || !current || !isDietDraftDirty(current)) return;
        event.preventDefault();
        Alert.alert(t('diet.common.discardTitle'), t('diet.common.discardMessage'), [
          { text: t('diet.common.keepEditing'), style: 'cancel' },
          {
            text: t('diet.common.discardConfirm'),
            style: 'destructive',
            onPress: () => {
              allowLeaveRef.current = true;
              navigation.dispatch(event.data.action);
            },
          },
        ]);
      }),
    [navigation, t],
  );

  // ── Salvar ────────────────────────────────────────────────────────────────
  const confirmLoadServerVersion = useCallback(
    (fresh: DietPlanResponse) => {
      Alert.alert(t('diet.plan.conflictConfirmTitle'), t('diet.plan.conflictConfirmMessage'), [
        { text: t('common.actions.cancel'), style: 'cancel' },
        {
          text: t('diet.plan.conflictConfirm'),
          style: 'destructive',
          onPress: () => {
            loadServerVersion(fresh);
            setAttempted(false);
            setServerValidation(null);
          },
        },
      ]);
    },
    [loadServerVersion, t],
  );

  const runSave = useCallback(
    async (options: SaveDietPlanOptions = {}): Promise<void> => {
      const outcome = await save(options);
      switch (outcome.status) {
        case 'saved':
          setAttempted(false);
          setServerValidation(null);
          showToast(t('diet.plan.saved'));
          return;
        case 'conflict':
          Alert.alert(t('diet.plan.conflictTitle'), t('diet.plan.conflictMessage'), [
            { text: t('diet.plan.conflictKeep'), style: 'cancel' },
            { text: t('diet.plan.conflictLoad'), onPress: () => confirmLoadServerVersion(outcome.serverPlan) },
          ]);
          return;
        case 'conflictWithoutServerPlan':
          // D11: o GET seguinte ao 409 deu 404 — perguntar e, confirmando, PUT sem baseRevision.
          Alert.alert(t('diet.plan.overwriteTitle'), t('diet.plan.overwriteMessage'), [
            { text: t('common.actions.cancel'), style: 'cancel' },
            { text: t('diet.plan.overwriteConfirm'), onPress: () => void runSave({ overwrite: true }) },
          ]);
          return;
        case 'busy':
          // B1: toque duplo — o primeiro salvar segue; nada a mostrar.
          return;
        case 'offline':
          // O rascunho continua aqui (só some ao sair da Minha dieta).
          showToast({ message: t('diet.common.needsInternet'), forceCustom: true });
          return;
        case 'timedOut':
          // B5: há rede, mas não deu para confirmar (pode ter salvado — C1/M5 no próximo).
          showToast({ message: t('diet.common.saveUnconfirmed'), forceCustom: true });
          return;
        case 'validationError': {
          const current = useDietDraftStore.getState().draft;
          setAttempted(true);
          setServerValidation(current ? { plan: current.plan, validation: outcome.validation } : null);
          return;
        }
        case 'error':
          if (handleProRequiredError(outcome.error)) return;
          showToast({ message: t(outcome.error.translationKey), tone: 'error' });
          return;
      }
    },
    [confirmLoadServerVersion, handleProRequiredError, save, t],
  );

  const handleSave = useCallback(() => {
    const current = useDietDraftStore.getState().draft;
    if (!current || isSaving) return;
    if (current.plan.author === null) {
      // Autor obrigatório no primeiro salvamento.
      Alert.alert(t('diet.plan.authorPromptTitle'), t('diet.plan.authorPromptMessage'), [
        ...DIET_AUTHORS.map(author => ({
          text: t(`diet.authors.${author}`),
          onPress: () => {
            useDietDraftStore.getState().dispatch({ type: 'setAuthor', author });
            void runSave();
          },
        })),
        { text: t('common.actions.cancel'), style: 'cancel' as const },
      ]);
      return;
    }
    void runSave();
  }, [isSaving, runSave, t]);

  // ── Ações ─────────────────────────────────────────────────────────────────
  const openMeal = useCallback(
    (mealId: string, showErrors = false) => navigation.navigate('DietMealEditor', { mealId, ...(showErrors && { showErrors }) }),
    [navigation],
  );

  const addMealAndOpen = useCallback(() => {
    const dayTypeIds = dayTypeId === DIET_DEFAULT_DAY_TYPE_ID ? [] : [dayTypeId];
    const mealId = useDietDraftStore.getState().addMeal({ dayTypeIds });
    if (mealId) openMeal(mealId);
  }, [dayTypeId, openMeal]);

  const selectDayType = useCallback(
    (id: string) => {
      if (!isPro && isProLockedDayType(id)) {
        openProFeaturePaywall();
        return;
      }
      setSelectedDayTypeId(id);
    },
    [isPro, openProFeaturePaywall],
  );

  const openDayTypes = useCallback(() => {
    closeMenuThen(() => {
      if (!isPro) {
        openProFeaturePaywall();
        return;
      }
      navigation.navigate('DietDayTypes');
    });
  }, [closeMenuThen, isPro, navigation, openProFeaturePaywall]);

  const openTargets = useCallback(() => {
    closeMenuThen(() => navigation.navigate('DietTargets'));
  }, [closeMenuThen, navigation]);

  const confirmDeactivate = useCallback(() => {
    closeMenuThen(() => Alert.alert(t('diet.plan.deactivateTitle'), t('diet.plan.deactivateMessage'), [
      { text: t('common.actions.cancel'), style: 'cancel' },
      {
        text: t('diet.plan.deactivateConfirm'),
        style: 'destructive',
        onPress: () => {
          if (!requireOnline()) return;
          deleteMutation.mutate(undefined, {
            onSuccess: () => {
              // D11: o useDeleteDietPlan guardou R+1; o rascunho recomeça vazio com ele.
              loadServerVersion(null);
              setAttempted(false);
              setServerValidation(null);
              showToast(t('diet.plan.deactivated'));
            },
            onError: error => {
              const serviceError = toDietServiceError(error);
              if (serviceError.isNetwork) showToast({ message: t('diet.common.needsInternet'), forceCustom: true });
              else if (serviceError.timedOut) showToast({ message: t('diet.common.saveUnconfirmed'), forceCustom: true });
              else showToast({ message: t(serviceError.translationKey), tone: 'error' });
            },
          });
        },
      },
    ]));
  }, [closeMenuThen, deleteMutation, loadServerVersion, requireOnline, t]);

  const reviewIssue = useCallback(
    (issue: DietDraftIssue) => {
      if (issue.mealId !== undefined) openMeal(issue.mealId, true);
      else if (issue.dayTypeId !== undefined) navigation.navigate('DietDayTypes');
      else if (issue.field?.startsWith('declaredTargets')) navigation.navigate('DietTargets');
      else if (issue.field === 'author') handleSave();
    },
    [handleSave, navigation, openMeal],
  );

  const palette = colors.surface;
  const localStyles = StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.background.primary },
    content: { paddingHorizontal: surface.screen.paddingX, paddingBottom: spacing['5xl'], gap: surface.card.gap },
    footer: {
      paddingHorizontal: surface.screen.paddingX,
      paddingTop: surface.bottomBar.paddingTop,
      paddingBottom: insets.bottom + spacing.xl,
      borderTopWidth: sizes.hairline,
      borderTopColor: palette.divider,
      backgroundColor: colors.background.primary,
    },
    emptyBox: { alignItems: 'center', gap: spacing.lg, paddingVertical: spacing['3xl'] },
    emptyTitle: {
      color: colors.text.primary,
      fontFamily: fonts.display,
      fontSize: surface.type.sheetTitle,
      lineHeight: surface.type.sheetTitleLineHeight,
      fontWeight: fontWeights.extrabold,
      textAlign: 'center',
    },
    emptySubtitle: { color: palette.textMuted, fontFamily: fonts.body, fontSize: surface.type.body, textAlign: 'center' },
    fullWidth: { alignSelf: 'stretch' },
    menuItem: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: sizes.control },
    heroLabel: { color: palette.heroTextSecondary, fontFamily: fonts.body, fontSize: surface.type.caption, fontWeight: fontWeights.bold },
    heroBars: { flexDirection: 'row', gap: spacing.lg },
    heroBar: { flex: 1 },
    sectionRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: spacing.md },
    sectionCount: { color: palette.textMuted, fontFamily: fonts.body, fontSize: surface.type.body },
  });

  // ── Estados de carga ──────────────────────────────────────────────────────
  const header = (
    <DietScreenHeader
      title={t('diet.screens.dietPlan')}
      backLabel={t('diary.segments.lists')}
      onBack={() => navigation.goBack()}
      testID="diet-plan-header"
      right={
        draft ? (
          <Pressable
            testID="diet-plan-menu"
            accessibilityRole="button"
            accessibilityLabel={t('diet.plan.menuA11y')}
            onPress={() => setMenuVisible(true)}
            style={styles.iconButton}
          >
            <AppIcon name="more" size={sizes.iconLg} color={colors.text.primary} />
          </Pressable>
        ) : null
      }
    />
  );

  if (!draft || !plan || !totals) {
    const failed = query.isError && query.data === undefined;
    const offlineNoCache = !isOnline && query.data === undefined;
    return (
      <View style={localStyles.root} testID="diet-plan-screen">
        {header}
        <View style={localStyles.content}>
          {failed || offlineNoCache ? (
            <View style={styles.section}>
              <Text style={styles.error} testID="diet-plan-load-error">
                {t(offlineNoCache ? 'diet.plan.offlineNoCache' : 'diet.plan.loadError')}
              </Text>
              <Pressable
                testID="diet-plan-retry"
                accessibilityRole="button"
                onPress={() => void query.refetch()}
                style={styles.button}
              >
                <Text style={styles.buttonText}>{t('common.actions.retry')}</Text>
              </Pressable>
            </View>
          ) : (
            <Text style={styles.note} testID="diet-plan-loading">
              {t('diet.common.loading')}
            </Text>
          )}
        </View>
      </View>
    );
  }

  const showEmptyState = serverPlan === null && isEmptyDraftPlan(plan);
  const dayMeals = mealsForDayType(plan, dayTypeId);
  const dayTotals = totals.totals.dayTypes.find(day => day.dayTypeId === dayTypeId) ?? null;
  const mealsTotals = dayTotals?.mealsTotals ?? null;
  // CP-N3.4 — metas declaradas COMPLETADAS (P/C/G ausentes derivados com a
  // proteína do perfil, como a API): saem dos totais ao vivo do tipo de dia.
  const declaredTargets = targetsForDayType(plan, dayTypeId) ? (dayTotals?.declaredTargets ?? null) : null;
  const differences = targetDifferences(mealsTotals, declaredTargets);
  const atMealLimit = plan.meals.length >= DIET_MEALS_MAX;
  const issueMealIds = new Set(visibleIssues.map(issue => issue.mealId).filter((id): id is string => id !== undefined));
  const firstIssue = visibleIssues[0];
  const translateIssue = (message: string) =>
    translateValidationMessage(message, t, value => formatDecimal(value, DIET_MACRO_DECIMALS));

  const menu = (
    <DietSheet
      visible={menuVisible}
      onClose={() => setMenuVisible(false)}
      onDismiss={menuAfterClose.onDismiss}
      title={t('diet.plan.menuTitle')}
      testID="diet-plan-menu-sheet"
    >
      <View style={styles.section}>
        <Pressable testID="diet-plan-menu-targets" accessibilityRole="button" onPress={openTargets} style={localStyles.menuItem}>
          <AppIcon name="targets" size={sizes.iconMd} color={colors.text.primary} />
          <Text style={styles.buttonText}>{t('diet.plan.menuTargets')}</Text>
        </Pressable>
        <Pressable
          testID="diet-plan-menu-day-types"
          accessibilityRole="button"
          accessibilityHint={isPro ? undefined : t('diet.common.proFeatureHint')}
          onPress={openDayTypes}
          style={localStyles.menuItem}
        >
          <AppIcon name="dayTypes" size={sizes.iconMd} color={colors.text.primary} />
          <Text style={[styles.buttonText, styles.grow]}>{t('diet.plan.menuDayTypes')}</Text>
          {isPro ? null : <ProLockBadge testID="diet-plan-menu-day-types-lock" />}
        </Pressable>
        {serverPlan ? (
          <Pressable
            testID="diet-plan-menu-deactivate"
            accessibilityRole="button"
            onPress={confirmDeactivate}
            style={localStyles.menuItem}
          >
            <AppIcon name="trash" size={sizes.iconMd} color={colors.feedback.error} />
            <Text style={[styles.buttonText, styles.error]}>{t('diet.plan.menuDeactivate')}</Text>
          </Pressable>
        ) : null}
      </View>
    </DietSheet>
  );

  if (showEmptyState) {
    return (
      <View style={localStyles.root} testID="diet-plan-screen">
        {header}
        <ScrollView ref={tutorialScrollRef} contentContainerStyle={localStyles.content}>
          {/* CP-N3.5 — âncora do tutorial (sem dieta): os dois formatos. */}
          <TutorialAnchor id="diet.planEmpty">
          <View style={localStyles.emptyBox} testID="diet-plan-empty">
            <IconSquare icon="dietMeal" tone="plum" size="hero" />
            <WithInfo info={<InfoTopicButton name="dietFormats" />}>
              <Text style={localStyles.emptyTitle} accessibilityRole="header">
                {t('diet.plan.emptyTitle')}
              </Text>
            </WithInfo>
            <Text style={localStyles.emptySubtitle}>{t('diet.plan.emptySubtitle')}</Text>
          </View>
          <Pressable
            testID="diet-plan-empty-targets"
            accessibilityRole="button"
            accessibilityHint={t('diet.plan.onlyTargetsHint')}
            onPress={() => navigation.navigate('DietTargets')}
            style={styles.card}
          >
            <Text style={styles.sectionTitle}>{t('diet.plan.onlyTargets')}</Text>
            <Text style={styles.note}>{t('diet.plan.onlyTargetsHint')}</Text>
          </Pressable>
          <Pressable
            testID="diet-plan-empty-meals"
            accessibilityRole="button"
            accessibilityHint={t('diet.plan.buildMealsHint')}
            onPress={addMealAndOpen}
            style={styles.card}
          >
            <Text style={styles.sectionTitle}>{t('diet.plan.buildMeals')}</Text>
            <Text style={styles.note}>{t('diet.plan.buildMealsHint')}</Text>
          </Pressable>
          </TutorialAnchor>
        </ScrollView>
        {menu}
      </View>
    );
  }

  return (
    <View style={localStyles.root} testID="diet-plan-screen">
      {header}
      <ScrollView ref={tutorialScrollRef} contentContainerStyle={localStyles.content} keyboardShouldPersistTaps="handled">
        {/* Cabeçalho: autor, desde quando vale, tipos de dia. CP-N3.5: âncora do tutorial. */}
        <TutorialAnchor id="diet.planOverview">
        <View style={styles.section}>
          <Text style={styles.label}>{t('diet.plan.authorLabel')}</Text>
          <View style={styles.chips} accessibilityRole="radiogroup">
            {DIET_AUTHORS.map(author => (
              <AuthorChip key={author} author={author} selected={plan.author === author} />
            ))}
          </View>
          {serverPlan ? (
            <Text style={styles.note} testID="diet-plan-since">
              {t('diet.plan.since', { date: formatActiveFrom(serverPlan.activeFrom) })}
            </Text>
          ) : null}
          <WithInfo info={<InfoTopicButton name="dayTypes" />}>
          <View style={styles.chips} accessibilityRole="tablist" testID="diet-plan-day-types">
            {plan.dayTypes.map(type => {
              const selected = type.id === dayTypeId;
              const locked = !isPro && isProLockedDayType(type.id);
              return (
                <Pressable
                  key={type.id}
                  testID={`diet-plan-day-type-${type.id}`}
                  accessibilityRole="tab"
                  accessibilityState={{ selected }}
                  accessibilityLabel={
                    locked ? t('diet.a11y.withState', { label: dayTypeLabel(type), state: t('diet.common.proFeature') }) : dayTypeLabel(type)
                  }
                  accessibilityHint={locked ? t('diet.common.proFeatureHint') : undefined}
                  onPress={() => selectDayType(type.id)}
                  style={[styles.chip, selected && styles.chipSelected]}
                >
                  {locked ? (
                    <AppIcon name="lock" size={sizes.iconXs} color={selected ? palette.pillOnText : palette.accentText} />
                  ) : null}
                  <Text style={[styles.chipText, selected && styles.chipTextSelected]}>{dayTypeLabel(type)}</Text>
                </Pressable>
              );
            })}
          </View>
          </WithInfo>
        </View>
        </TutorialAnchor>

        {/* Total do dia do tipo selecionado e metas declaradas ao lado. */}
        <TutorialAnchor id="diet.planTotals">
        <SurfaceHero size="md" testID="diet-plan-day-totals">
          <WithInfo info={<InfoTopicButton name="declaredTargets" color={palette.heroText} />}>
            <Overline>{t('diet.plan.dayTotalTitle')}</Overline>
          </WithInfo>
          <NutrientTotalsRow
            totals={mealsTotals}
            variant="emphasis"
            tone="hero"
            label={t('diet.plan.dayTotalTitle')}
            testID="diet-plan-day-total"
          />
          {declaredTargets ? (
            <View style={styles.section}>
              <Text style={localStyles.heroLabel}>{t('diet.plan.targetsTitle')}</Text>
              <NutrientTotalsRow
                totals={declaredTargets}
                variant="compact"
                tone="hero"
                label={t('diet.plan.targetsTitle')}
                testID="diet-plan-targets"
              />
              {mealsTotals ? (
                <View style={localStyles.heroBars} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                  {HERO_MACROS.map(({ key, color }) => (
                    <View key={key} style={localStyles.heroBar}>
                      <ProgressBar
                        fraction={declaredTargets[key] > 0 ? mealsTotals[key] / declaredTargets[key] : 0}
                        color={palette[color]}
                        track={palette.heroTrack}
                        height={surface.bar.macroSm}
                      />
                    </View>
                  ))}
                </View>
              ) : null}
              {differences ? <TargetDifferenceRow differences={differences} tone="hero" /> : null}
            </View>
          ) : null}
        </SurfaceHero>
        </TutorialAnchor>

        {/* Problemas do último salvar: aponta a refeição/campo. */}
        {firstIssue ? (
          <View style={styles.card} testID="diet-plan-validation" accessibilityLiveRegion="polite">
            <Text style={styles.error}>{t('diet.plan.validationTitle')}</Text>
            <Text style={styles.error} testID="diet-plan-validation-message">
              {translateIssue(firstIssue.message)}
            </Text>
            {firstIssue.mealId !== undefined ||
            firstIssue.dayTypeId !== undefined ||
            firstIssue.field?.startsWith('declaredTargets') ||
            firstIssue.field === 'author' ? (
              <Pressable
                testID="diet-plan-validation-review"
                accessibilityRole="button"
                onPress={() => reviewIssue(firstIssue)}
                style={styles.button}
              >
                <Text style={styles.linkText}>{t('diet.plan.review')}</Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}

        {/* Refeições do tipo de dia, por horário. */}
        <View style={styles.section}>
          <View style={localStyles.sectionRow}>
            <Text style={styles.sectionTitle} accessibilityRole="header">
              {t('diet.plan.mealsTitle')}
            </Text>
          </View>
          {dayMeals.length === 0 ? (
            <Text style={styles.note} testID="diet-plan-no-meals">
              {t('diet.plan.noMealsForDayType')}
            </Text>
          ) : (
            dayMeals.map(meal => (
              <MealCard
                key={meal.id}
                meal={meal}
                mealTotals={totals.mealTotals.get(meal.id) ?? null}
                isPro={isPro}
                needsReview={issueMealIds.has(meal.id)}
                onPress={() => openMeal(meal.id, issueMealIds.has(meal.id))}
              />
            ))
          )}
          {atMealLimit ? (
            <Text style={styles.note} testID="diet-plan-meals-limit">
              {t('diet.plan.mealsLimit', { max: DIET_MEALS_MAX })}
            </Text>
          ) : (
            <DashedButton testID="diet-plan-add-meal" label={t('diet.plan.addMeal')} onPress={addMealAndOpen} size="lg" />
          )}
        </View>
      </ScrollView>

      {isDirty ? (
        <View style={localStyles.footer}>
          <PrimaryButton
            testID="diet-plan-save"
            label={t(isSaving ? 'diet.plan.saving' : 'diet.plan.save')}
            disabled={isSaving}
            loading={isSaving}
            onPress={handleSave}
          />
        </View>
      ) : null}
      {menu}
    </View>
  );
}

// ─── Partes ───────────────────────────────────────────────────────────────────

function AuthorChip({ author, selected }: { author: DietAuthor; selected: boolean }) {
  const { t } = useAppTranslation();
  const styles = useDietFormStyles();
  return (
    <Pressable
      testID={`diet-plan-author-${author}`}
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      onPress={() => useDietDraftStore.getState().dispatch({ type: 'setAuthor', author })}
      style={[styles.chip, selected && styles.chipSelected]}
    >
      <Text style={[styles.chipText, selected && styles.chipTextSelected]}>{t(`diet.authors.${author}`)}</Text>
    </Pressable>
  );
}

function TargetDifferenceRow({ differences, tone = 'default' }: { differences: TargetDifferences; tone?: 'default' | 'hero' }) {
  const { t } = useAppTranslation();
  const styles = useDietFormStyles();
  const palette = useColors().surface;
  const noteStyle = tone === 'hero' ? [styles.note, { color: palette.heroTextSecondary }] : styles.note;
  const { formatCount } = useFormatNumbers();
  return (
    <View style={styles.chips} testID="diet-plan-target-diff">
      {NUTRIENT_KEYS.map(key => {
        const diff = differences[key];
        if (diff === null) return null;
        const rounded = Math.round(diff);
        const value = formatCount(Math.abs(rounded));
        const nutrient = t(NUTRIENT_LABEL_KEYS[key]);
        const text =
          rounded > 0
            ? t('diet.plan.diffAbove', { value })
            : rounded < 0
              ? t('diet.plan.diffBelow', { value })
              : t('diet.plan.diffEven');
        const a11y =
          rounded > 0
            ? t('diet.plan.diffAboveA11y', { nutrient, value })
            : rounded < 0
              ? t('diet.plan.diffBelowA11y', { nutrient, value })
              : t('diet.plan.diffEvenA11y', { nutrient });
        return (
          <View key={key} accessible accessibilityLabel={a11y} testID={`diet-plan-target-diff-${key}`}>
            <Text style={noteStyle}>{t('diet.plan.diffLine', { nutrient, diff: text })}</Text>
          </View>
        );
      })}
    </View>
  );
}

function MealCard({
  meal,
  mealTotals,
  isPro,
  needsReview,
  onPress,
}: {
  meal: DietDraftMeal;
  mealTotals: DietMealTotals | null;
  isPro: boolean;
  needsReview: boolean;
  onPress: () => void;
}) {
  const colors = useColors();
  const { t } = useAppTranslation();
  const styles = useDietFormStyles();
  const { formatMealTime, listText, sentencesText, totalsA11y } = useDietFormat();
  const name = meal.name.trim().length > 0 ? meal.name : t('diet.plan.mealNoName');
  const time = formatMealTime(meal.time) ?? t('diet.plan.mealNoTime');
  const reference: NutrientTotals | null = mealTotals?.totals ?? null;
  const archived = (mealTotals?.archivedFoodIds.length ?? 0) > 0;

  const optionTexts = meal.options.map(option => {
    const parts = [t(`diet.options.${option.label}`)];
    if (option.id === meal.referenceOptionId) parts.push(t('diet.plan.referenceShort'));
    if (!isPro && isProLockedOptionLabel(option.label)) {
      parts.push(t('diet.common.markOptionPro', { label: t(`diet.optionLetters.${option.label}`) }));
    }
    return listText(parts);
  });
  const totalsText = reference ? totalsA11y(reference) : t('diet.totals.empty');
  const a11yLabel = sentencesText([t('diet.plan.mealA11y', { name, time }), totalsText, ...optionTexts]);

  const localStyles = StyleSheet.create({
    row: { flexDirection: 'row', gap: spacing.lg },
    body: { flex: 1, minWidth: 0, gap: spacing.sm },
    name: { color: colors.text.primary, fontFamily: fonts.body, fontSize: surface.type.body, fontWeight: fontWeights.bold },
    badge: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  });

  return (
    <Pressable
      testID={`diet-plan-meal-${meal.id}`}
      accessibilityRole="button"
      accessibilityLabel={a11yLabel}
      accessibilityHint={t('diet.plan.mealHint')}
      onPress={onPress}
    >
      <SurfaceCard size="sm" style={localStyles.row}>
      <ListRowTime value={time} wide />
      <View style={localStyles.body}>
        <Text style={localStyles.name} numberOfLines={textLines.double}>
          {name}
        </Text>
      <NutrientTotalsRow totals={reference} variant="compact" testID={`diet-plan-meal-${meal.id}-total`} />
      <View style={styles.chips}>
        {meal.options.map(option => {
          const isReference = option.id === meal.referenceOptionId;
          const locked = !isPro && isProLockedOptionLabel(option.label);
          return (
            <View key={option.id} style={localStyles.badge} testID={`diet-plan-meal-${meal.id}-option-${option.label}`}>
              <OptionTag label={t(`diet.optionLetters.${option.label}`)} main={isReference} />
              {locked ? (
                <ProLockBadge
                  iconOnly
                  label={t('diet.common.markOptionPro', { label: t(`diet.optionLetters.${option.label}`) })}
                  testID={`diet-plan-meal-${meal.id}-option-${option.label}-lock`}
                />
              ) : null}
            </View>
          );
        })}
      </View>
      {archived ? (
        <Text style={styles.warning} testID={`diet-plan-meal-${meal.id}-archived`}>
          {t('diet.common.archivedFood')}
        </Text>
      ) : null}
      {needsReview ? (
        <Text style={styles.error} testID={`diet-plan-meal-${meal.id}-review`}>
          {t('diet.plan.mealNeedsReview')}
        </Text>
      ) : null}
      </View>
      </SurfaceCard>
    </Pressable>
  );
}

/** Barras do card de destaque: consumo planejado × meta declarada. */
const HERO_MACROS = [
  { key: 'protein', color: 'heroProtein' },
  { key: 'carbs', color: 'heroCarbs' },
  { key: 'fat', color: 'heroFat' },
] as const;
