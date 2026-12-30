// CP-N2.1 — Segmento "Dia" do Diário.
//
// Dados: GET /nutrition/day do dia navegado (['nutritionDay', localDate]) —
// resumo com a meta DO DIA, refeições, água (total, meta e registros) e
// suplementos. Hoje: o stack atual com o check de sempre. Dia passado:
// só leitura ("X de Y doses"). Água: o copo de sempre; num dia passado o
// registro vai com o localDate do dia navegado.
//
// Apagar: some na hora e abre "Desfazer" (features/diary/diaryUndo.ts).
// Editar: folha (DiaryEditSheet). Blends da fila offline aparecem com selo
// "Aguardando envio" (e apagam só da fila, sem servidor).
// CP-N3.3: a dieta do dia ("Planejado" + "Marcar", marcações com selos e a
// folha) vem de features/diet/marking/useDiaryDietPlan — fora dos anéis e do
// resumo (M14). `dateRequest`: dia pedido de fora ("Ver todas" do card "Hoje",
// dia tocado no Progresso).
// CP-N4.1: dia fora da janela de escrita abre só para consulta (o servidor
// recusaria a gravação); dia fora do plano (403) mostra o convite do Pro.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BACKDATE_MAX_DAYS,
  DAYS_PER_WEEK,
  QUICK_WATER_GLASS_ML,
  addDays,
  fonts,
  fontWeights,
  sizes,
  spacing,
  surface,
  type FoodLogResponse,
  type HydrationLogEntry,
  type LocalDate,
  type MealSlot,
} from '@blendi/shared';

import { CACHE_CONFIG, QUERY_KEYS } from '../../config/cache.config';
import {
  buildMealGroups,
  clampDiaryDate,
  copyableLogs,
  dayHasFood,
  isReadOnlyDate,
  oldestReadableDate,
  pendingWaterEntries,
  visibleTotals,
  visibleWaterEntries,
  visibleWaterTotal,
} from '../../features/diary/diaryDay.utils';
import { scheduleDiaryDeletion, useHiddenDiaryKeys } from '../../features/diary/diaryUndo';
import { getNormalizedSupplementProgress } from '../../features/diary/supplementProgress.utils';
import { withPendingSupplementChecks } from '../../features/diary/supplementQueue.utils';
import { usePendingLogs } from '../../features/diary/usePendingBlends';
import { useCopyLogs } from '../../features/copy/useCopyLogs';
import {
  dismissSameAsYesterday,
  isSameAsYesterdayDismissed,
  summarizeYesterday,
} from '../../features/copy/sameAsYesterday.utils';
import { useDiaryDietPlan } from '../../features/diet/marking/useDiaryDietPlan';
import { useRegister } from '../../features/register/registerContext';
import { TutorialAnchor } from '../../features/tutorial/TutorialAnchor';
import { useTutorialScrollRef } from '../../features/tutorial/useTutorialScrollRef';
import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';
import { useFormatNumbers } from '../../hooks/useFormatNumbers';
import { useIsPro } from '../../hooks/useIsPro';
import { useNutritionDay } from '../../hooks/useNutritionDay';
import { useUnits } from '../../hooks/useUnits';
import { HydrationServiceError, getHydrationHistory, type HydrationHistoryData } from '../../services/hydration.service';
import { useAuthStore } from '../../store/auth.store';
import { logWaterOrQueue, toggleSupplementOrQueue, type SubmitOutcome } from '../../utils/offlineSubmit.utils';
import { generateClientRequestId } from '../../utils/clientRequestId.utils';
import { isProRequiredError } from '../../utils/paywall.utils';
import { getPendingSupplementChecks, type PendingLogType } from '../../utils/pendingBlends.utils';
import { showToast } from '../../utils/toast.events';
import type { TranslationKey } from '../../locales/i18n';
import { PendingQueueNotice } from '../queue/PendingQueueNotice';
import { CopyDayPickerSheet } from './CopyDayPickerSheet';
import { SameAsYesterdayCard } from './SameAsYesterdayCard';
import {
  SupplementStackServiceError,
  type SupplementStackItem,
} from '../../services/supplementStack.service';
import { supplementStackKey, useSupplementStack } from '../../hooks/useSupplementStack';
import { invalidateAfterDiaryChange } from '../../utils/diaryInvalidation.utils';
import { createHydrationSubmissionIds } from '../../utils/hydrationSubmission.utils';
import { LockedOverlay } from '../dataviz';
import { RecipeCardSkeleton } from '../ui';
import { HydrationSection } from '../track/HydrationSection';
import { MyStackSection } from '../track/MyStackSection';
import { DiaryDateNavigator } from './DiaryDateNavigator';
import { DiaryEditSheet } from './DiaryEditSheet';
import { DiaryMealsSection } from './DiaryMealsSection';
import { DiarySummaryCard } from './DiarySummaryCard';
import { DiaryWaterEntries } from './DiaryWaterEntries';
import { AppIcon } from '../surface/icons';
import { SurfaceCard } from '../surface/SurfaceCard';

export interface DiaryDayViewProps {
  today: LocalDate;
  onManageStack: () => void;
  /** CP-N2.3 — paywall do recurso Pro (cadeado de copiar). */
  onOpenPaywall?: () => void;
  /** CP-N4.1 — paywall do histórico (dia fora do plano). */
  onUnlockHistory?: () => void;
  /** CP-N3.3 — abre o Dia nesta data (uma vez por pedido). */
  dateRequest?: { date: LocalDate } | null;
}

const noop = () => undefined;

type HydrationWeekKey = readonly [...typeof QUERY_KEYS.hydrationHistory, LocalDate, '7days'];

export function DiaryDayView({ today, onManageStack, onOpenPaywall = noop, onUnlockHistory = noop, dateRequest = null }: DiaryDayViewProps) {
  const colors = useColors();
  const { t } = useAppTranslation();
  const { formatCount } = useFormatNumbers();
  const { displayVolume } = useUnits();
  const queryClient = useQueryClient();
  const { openQuickLog } = useRegister();
  const tutorialScrollRef = useTutorialScrollRef('TrackMain');
  const hidden = useHiddenDiaryKeys();
  const pendingLogs = usePendingLogs();
  const userId = useAuthStore(state => state.user?.id ?? null);
  const { copy, isCopying, isPro } = useCopyLogs(onOpenPaywall, 'diary');

  // ── Dia navegado (segue o "hoje" na virada da meia-noite) ─────────────────
  const planIsPro = useIsPro();
  const oldest = oldestReadableDate(today, planIsPro);
  // Já nasce no dia pedido: abrir hoje antes buscaria um dia que ninguém vê.
  const [date, setDate] = useState<LocalDate>(() => (dateRequest ? clampDiaryDate(dateRequest.date, today, oldest) : today));
  const previousToday = useRef(today);
  useEffect(() => {
    if (previousToday.current === today) return;
    const wasOnToday = date === previousToday.current;
    previousToday.current = today;
    setDate(current => (wasOnToday ? today : clampDiaryDate(current, today, oldest)));
  }, [date, oldest, today]);
  const isToday = date === today;
  const readOnly = isReadOnlyDate(date, today);
  useEffect(() => {
    if (dateRequest) setDate(clampDiaryDate(dateRequest.date, today, oldest));
    // Só um pedido novo muda o dia (não a virada do "hoje").
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dateRequest]);
  const dietPlan = useDiaryDietPlan(date, today, { readOnly });

  const [editing, setEditing] = useState<FoodLogResponse | null>(null);

  // ── Queries ───────────────────────────────────────────────────────────────
  const dayQuery = useNutritionDay(date);

  // CP-N2.3a: o stack (com o check) é do dia — ['supplementStack', hoje].
  const stackQuery = useSupplementStack(today, { enabled: isToday, retry: 1 });

  const weekFrom = addDays(today, 1 - DAYS_PER_WEEK);
  const weekQuery = useQuery<HydrationHistoryData, Error, HydrationHistoryData, HydrationWeekKey>({
    queryKey: [...QUERY_KEYS.hydrationHistory, today, '7days'] as const,
    queryFn: () => getHydrationHistory(weekFrom, today, 1, DAYS_PER_WEEK),
    staleTime: CACHE_CONFIG.HYDRATION_HISTORY_TTL,
    retry: 1,
    // Só o card de água editável usa a semana.
    enabled: !readOnly,
  });

  const day = dayQuery.data;

  // ── CP-N2.3 — "Igual a ontem?" ───────────────────────────────────────────
  const yesterday = addDays(today, -1);
  const [dismissedFor, setDismissedFor] = useState<LocalDate | null>(() =>
    isSameAsYesterdayDismissed(userId, today) ? today : null,
  );
  const todayIsEmpty = isToday && !!day && !dayHasFood(day.logs, pendingLogs, today);
  const wantsYesterday = todayIsEmpty && dismissedFor !== today && !isSameAsYesterdayDismissed(userId, today);
  // Só busca ontem quando o card pode aparecer (hoje vazio e não dispensado).
  const yesterdayQuery = useNutritionDay(yesterday, { enabled: wantsYesterday });
  const yesterdaySummary = wantsYesterday ? summarizeYesterday(yesterdayQuery.data?.logs) : null;

  // ── Água ─────────────────────────────────────────────────────────────────
  const { mutate: mutateLogWater, isPending: isLogWaterPending } = useMutation({
    // A resposta traz o total de HOJE: o dia navegado é invalidado e relido.
    // CP-N2.3: sem internet (ou servidor fora) o copo vai para a fila, no
    // dia navegado (inclusive dia passado).
    mutationFn: (localDate: LocalDate) =>
      logWaterOrQueue(QUICK_WATER_GLASS_ML, createHydrationSubmissionIds(new Date(), localDate)),
    onSuccess: (outcome, localDate) => {
      if (outcome.status === 'queued') {
        showToast({ message: t('register.queued'), forceCustom: true });
        return;
      }
      void invalidateAfterDiaryChange(queryClient, [localDate], 'water');
    },
    onError: error => {
      const key = error instanceof HydrationServiceError ? error.translationKey : 'errors.network.server';
      showToast({ message: t(key as TranslationKey), forceCustom: true, tone: 'error' });
    },
  });

  // ── Suplementos de hoje (otimista, como antes no Track) ──────────────────
  // CP-N4.2: sem internet o toque vai para a fila (toggleSupplementOrQueue) em
  // vez de só avisar. A lista do servidor volta ao que era e o toque que
  // espera aparece por cima (withPendingSupplementChecks), com a nuvem.
  interface ProgressVars {
    /** CP-N2.3a — o dia do check, fixado no toque (a virada no meio não troca a chave). */
    localDate: LocalDate;
    supplementId: string;
    direction: 'increment' | 'decrement';
    consumedTodayCount: number;
    dailyTargetCount: number;
  }
  const { mutate: mutateProgress, isPending: isSupplementPending } = useMutation<
    SubmitOutcome<void>,
    Error,
    ProgressVars,
    { snapshot: SupplementStackItem[] | undefined }
  >({
    mutationFn: ({ localDate, supplementId, direction }) =>
      toggleSupplementOrQueue(supplementId, {
        action: direction === 'decrement' ? 'uncheck' : 'check',
        localDate,
        clientRequestId: generateClientRequestId(),
      }),
    onMutate: async ({ localDate, supplementId, direction, consumedTodayCount, dailyTargetCount }) => {
      const key = supplementStackKey(localDate);
      await queryClient.cancelQueries({ queryKey: key });
      const snapshot = queryClient.getQueryData<SupplementStackItem[]>(key);
      // Sem a resposta do dia no cache (só a lista provisória da virada), não
      // inventa uma lista: o check vai ao servidor e a releitura mostra.
      if (snapshot === undefined) return { snapshot };
      const next =
        direction === 'increment' ? Math.min(consumedTodayCount + 1, dailyTargetCount) : Math.max(consumedTodayCount - 1, 0);
      queryClient.setQueryData<SupplementStackItem[]>(key, prev =>
        prev?.map(item =>
          item.supplementId === supplementId
            ? {
                ...item,
                consumedTodayCount: next,
                checkedToday: next >= dailyTargetCount,
                checkedAt: next === 0 ? null : item.checkedAt ?? new Date().toISOString(),
              }
            : item,
        ) ?? [],
      );
      return { snapshot };
    },
    onSuccess: (outcome, { localDate }, context) => {
      // Na fila: a lista volta a ser a do servidor; o toque aparece por cima.
      if (outcome.status === 'queued' && context?.snapshot !== undefined) {
        queryClient.setQueryData(supplementStackKey(localDate), context.snapshot);
      }
    },
    onError: (error, { localDate }, context) => {
      if (context?.snapshot !== undefined) queryClient.setQueryData(supplementStackKey(localDate), context.snapshot);
      // CP-N2.3a: antes o check voltava atrás em silêncio.
      const key: TranslationKey = error instanceof SupplementStackServiceError ? error.translationKey : 'errors.network.server';
      showToast({ message: t(key), forceCustom: true, tone: 'error' });
    },
    onSettled: (outcome, _error, { localDate }) => {
      // Na fila, a releitura sai quando o envio chegar (reconnectSync).
      if (outcome?.status === 'queued') return;
      void invalidateAfterDiaryChange(queryClient, [localDate], 'supplement');
    },
  });

  const handleIncrement = useCallback(
    (supplement: SupplementStackItem) => {
      const { dailyTargetCount, consumedTodayCount } = getNormalizedSupplementProgress(supplement);
      if (consumedTodayCount >= dailyTargetCount) return;
      mutateProgress({ localDate: today, supplementId: supplement.supplementId, direction: 'increment', consumedTodayCount, dailyTargetCount });
    },
    [mutateProgress, today],
  );
  const handleDecrement = useCallback(
    (supplement: SupplementStackItem) => {
      const { dailyTargetCount, consumedTodayCount } = getNormalizedSupplementProgress(supplement);
      if (consumedTodayCount <= 0) return;
      mutateProgress({ localDate: today, supplementId: supplement.supplementId, direction: 'decrement', consumedTodayCount, dailyTargetCount });
    },
    [mutateProgress, today],
  );

  // ── Apagar / editar ───────────────────────────────────────────────────────
  const handleDeleteFood = useCallback(
    (log: FoodLogResponse) => {
      setEditing(null);
      scheduleDiaryDeletion({ kind: 'food', id: log.id, localDate: log.localDate });
    },
    [],
  );
  const { unmarkPending } = dietPlan;
  const handleDeletePending = useCallback(
    (clientRequestId: string, logType: PendingLogType) => {
      // CP-N3.3 (revisão): marcação da dieta da fila = DESMARCAR a refeição no
      // dia (fila e servidor). Só tirar o pendente faria a marcação antiga do
      // servidor reaparecer, e apagar pelo id não acha a do servidor (ela
      // guarda o id da 1ª marcação).
      if (logType === 'diet_meal') {
        unmarkPending(clientRequestId);
        return;
      }
      scheduleDiaryDeletion({ kind: 'queue', clientRequestId, localDate: date, logType });
    },
    [date, unmarkPending],
  );
  const handleDeletePendingWater = useCallback(
    (clientRequestId: string) => handleDeletePending(clientRequestId, 'hydration'),
    [handleDeletePending],
  );
  // CP-N2.3 (decisão 1): item da fila não se edita.
  const handleEditPending = useCallback(() => {
    showToast({ message: t('diary.entry.pendingEditBlocked'), forceCustom: true });
  }, [t]);

  // ── CP-N2.3 — copiar ──────────────────────────────────────────────────────
  const [picker, setPicker] = useState<{ mealSlot?: MealSlot } | null>(null);
  const handleMealOptions = useCallback(
    (mealSlot: MealSlot) => {
      if (!isPro) {
        void copy({ fromDate: date, toDate: today, mealSlot });
        return;
      }
      const buttons = [
        ...(isToday ? [] : [{ text: t('copy.toToday'), onPress: () => void copy({ fromDate: date, toDate: today, mealSlot }) }]),
        { text: t('copy.toOtherDay'), onPress: () => setPicker({ mealSlot }) },
        { text: t('copy.cancel'), style: 'cancel' as const },
      ];
      Alert.alert(t(`diary.meals.${mealSlot}`), undefined, buttons);
    },
    [copy, date, isPro, isToday, t, today],
  );
  const handleCopyDay = useCallback(() => {
    if (!isPro) {
      void copy({ fromDate: date, toDate: today });
      return;
    }
    setPicker({});
  }, [copy, date, isPro, today]);
  const handlePick = useCallback(
    (toDate: LocalDate) => {
      const mealSlot = picker?.mealSlot;
      setPicker(null);
      void copy({ fromDate: date, toDate, ...(mealSlot ? { mealSlot } : {}) });
    },
    [copy, date, picker],
  );
  const handleCopyYesterday = useCallback(() => {
    void copy({ fromDate: yesterday, toDate: today });
  }, [copy, today, yesterday]);
  const handleDismissYesterday = useCallback(() => {
    dismissSameAsYesterday(userId, today);
    setDismissedFor(today);
  }, [today, userId]);
  const handleDeleteWater = useCallback(
    (entry: HydrationLogEntry) => scheduleDiaryDeletion({ kind: 'water', id: entry.id, localDate: date }),
    [date],
  );

  // ── Derivados ─────────────────────────────────────────────────────────────
  const groups = useMemo(
    () => (day ? buildMealGroups(day.logs, pendingLogs, date, hidden) : []),
    [date, day, hidden, pendingLogs],
  );
  const pendingWater = useMemo(
    () => pendingWaterEntries(pendingLogs, day?.hydration.entries, date, hidden),
    [date, day, hidden, pendingLogs],
  );
  const canCopyDay = !readOnly && !!day && copyableLogs(day.logs).length > 0;
  const totals = useMemo(() => (day ? visibleTotals(day, hidden) : null), [day, hidden]);
  const waterEntries = useMemo(
    () => (day?.hydration.entries ? visibleWaterEntries(day.hydration.entries, date, hidden) : null),
    [date, day, hidden],
  );
  const waterTotal = day ? visibleWaterTotal(day, hidden) : 0;
  const pendingSupplementChecks = useMemo(() => getPendingSupplementChecks(pendingLogs, today), [pendingLogs, today]);
  const activeStack = useMemo(
    () => withPendingSupplementChecks((stackQuery.data ?? []).filter(item => item.isActive), pendingSupplementChecks),
    [pendingSupplementChecks, stackQuery.data],
  );

  const isRefreshing = dayQuery.isRefetching || stackQuery.isRefetching || weekQuery.isRefetching;
  const handleRefresh = useCallback(() => {
    void dayQuery.refetch();
    if (isToday) void stackQuery.refetch();
    if (!readOnly) void weekQuery.refetch();
  }, [dayQuery, isToday, readOnly, stackQuery, weekQuery]);

  // CP-R1 — redesign (mockup Diário): respiros, cards e textos pelo kit.
  const palette = colors.surface;
  const styles = StyleSheet.create({
    content: {
      paddingHorizontal: surface.screen.paddingX,
      paddingBottom: surface.screen.bottomGap,
      gap: surface.card.gap,
    },
    sectionTitle: {
      color: colors.text.primary,
      fontFamily: fonts.display,
      fontSize: surface.type.sectionTitle,
      lineHeight: surface.type.sectionTitleLineHeight,
      fontWeight: fontWeights.bold,
    },
    stateBox: { alignItems: 'center', gap: spacing.lg, paddingVertical: spacing['4xl'] },
    stateText: { color: palette.textMuted, fontFamily: fonts.body, fontSize: surface.type.body, textAlign: 'center' },
    retry: {
      minHeight: sizes.touchTarget,
      justifyContent: 'center',
      paddingHorizontal: spacing['2xl'],
      borderRadius: surface.button.secondaryRadius,
      borderWidth: sizes.hairline,
      borderColor: palette.fieldBorder,
    },
    retryText: { color: colors.text.primary, fontFamily: fonts.body, fontSize: surface.type.body, fontWeight: fontWeights.bold },
    pastValue: { color: colors.text.primary, fontFamily: fonts.body, fontSize: surface.type.stat, fontWeight: fontWeights.bold },
    pastHint: { color: palette.textMuted, fontFamily: fonts.body, fontSize: surface.type.body },
    manageLink: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      alignSelf: 'flex-start',
      minHeight: sizes.touchTarget,
    },
    manageText: { color: palette.accentText, fontFamily: fonts.body, fontSize: surface.type.body, fontWeight: fontWeights.bold },
    dayMenu: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.sm,
      minHeight: surface.button.dashedHeight,
      paddingHorizontal: spacing.lg,
      borderRadius: surface.button.dashedRadius,
      borderWidth: surface.stroke.dashed,
      borderStyle: 'dashed',
      borderColor: palette.dashed,
    },
    readOnly: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.lg,
      padding: surface.inner.padding,
      borderRadius: surface.inner.radius,
      backgroundColor: palette.inner,
      borderWidth: sizes.hairline,
      borderColor: palette.divider,
    },
    readOnlyTexts: { flex: 1, gap: spacing.xs },
    readOnlyTitle: { color: colors.text.primary, fontFamily: fonts.body, fontSize: surface.type.body, fontWeight: fontWeights.bold },
    dayMenuText: { color: colors.text.primary, fontFamily: fonts.body, fontSize: surface.type.body, fontWeight: fontWeights.bold },
  });

  const renderBody = () => {
    if (!day) {
      if (dayQuery.isError && isProRequiredError(dayQuery.error)) {
        return (
          <View style={styles.stateBox} testID="diary-day-locked">
            <LockedOverlay label={t('progress.locked.cta')} onPress={onUnlockHistory}>
              <RecipeCardSkeleton />
            </LockedOverlay>
            <Text style={styles.stateText}>{t('diary.locked.message')}</Text>
          </View>
        );
      }
      if (dayQuery.isError) {
        return (
          <View style={styles.stateBox} testID="diary-day-error">
            <Text style={styles.stateText}>{t('diary.loadError')}</Text>
            <Pressable accessibilityRole="button" onPress={() => void dayQuery.refetch()} style={styles.retry}>
              <Text style={styles.retryText}>{t('common.actions.retry')}</Text>
            </Pressable>
          </View>
        );
      }
      return (
        <View testID="diary-day-loading" accessibilityLabel={t('common.states.loading')}>
          <RecipeCardSkeleton />
        </View>
      );
    }

    return (
      <>
        {readOnly ? (
          <View style={styles.readOnly} testID="diary-read-only" accessible>
            <AppIcon name="readOnly" size={sizes.iconMd} color={palette.textMuted} />
            <View style={styles.readOnlyTexts}>
              <Text style={styles.readOnlyTitle}>{t('diary.readOnly.title')}</Text>
              <Text style={styles.pastHint}>{t('diary.readOnly.message', { days: BACKDATE_MAX_DAYS })}</Text>
            </View>
          </View>
        ) : null}
        {yesterdaySummary ? (
          <SameAsYesterdayCard
            summary={yesterdaySummary}
            isPro={isPro}
            isCopying={isCopying}
            onCopy={handleCopyYesterday}
            onDismiss={handleDismissYesterday}
          />
        ) : null}

        <DiarySummaryCard totals={totals ?? day.totals} targets={day.targets} />

        {canCopyDay ? (
          <Pressable
            testID="diary-copy-day"
            accessibilityRole="button"
            accessibilityLabel={[t('copy.dayTo'), isPro ? null : t('copy.proLocked')].filter(Boolean).join('. ')}
            onPress={handleCopyDay}
            style={styles.dayMenu}
          >
            <AppIcon name={isPro ? 'copy' : 'lock'} size={sizes.iconSm} color={colors.text.primary} />
            <Text style={styles.dayMenuText}>{t('copy.dayTo')}</Text>
          </Pressable>
        ) : null}

        <DiaryMealsSection
          groups={groups}
          readOnly={readOnly}
          onAdd={mealSlot => openQuickLog({ mealSlot, localDate: date })}
          onEdit={setEditing}
          onDeleteFood={handleDeleteFood}
          onDeletePending={handleDeletePending}
          onEditPending={handleEditPending}
          onMealOptions={handleMealOptions}
          isPro={isPro}
          renderPlanned={dietPlan.renderPlanned}
          dietRow={dietPlan.dietRow}
        />

        <TutorialAnchor id="track.hydration">
          <View>
            {readOnly ? (
              <SurfaceCard testID="diary-past-water">
                <Text style={styles.sectionTitle} accessibilityRole="header">
                  {t('track.hydration')}
                </Text>
                <Text style={styles.pastValue}>
                  {day.hydration.targetMl > 0
                    ? t('diary.water.pastTotal', {
                        total: displayVolume(waterTotal),
                        target: displayVolume(day.hydration.targetMl),
                      })
                    : t('diary.water.pastTotalNoTarget', { total: displayVolume(waterTotal) })}
                </Text>
                {waterEntries ? (
                  <DiaryWaterEntries entries={waterEntries} pending={pendingWater} onDeletePending={handleDeletePendingWater} />
                ) : null}
              </SurfaceCard>
            ) : (
              <HydrationSection
                todayTotal={waterTotal}
                dailyTarget={day.hydration.targetMl}
                onLogWater={() => mutateLogWater(date)}
                history7Days={weekQuery.data?.dailyBreakdown ?? []}
                dataUpdatedAt={dayQuery.dataUpdatedAt}
                isLogWaterPending={isLogWaterPending}
              >
                {waterEntries ? (
                  <DiaryWaterEntries
                    entries={waterEntries}
                    onDelete={handleDeleteWater}
                    pending={pendingWater}
                    onDeletePending={handleDeletePendingWater}
                  />
                ) : null}
              </HydrationSection>
            )}
          </View>
        </TutorialAnchor>

        <TutorialAnchor id="track.stack">
          {isToday ? (
            <MyStackSection
              supplements={activeStack}
              onIncrement={handleIncrement}
              onDecrement={handleDecrement}
              onManage={onManageStack}
              // CP-N2.3a: lista provisória da virada (sem a resposta do dia) não marca.
              isCheckPending={isSupplementPending || stackQuery.isPlaceholderData}
            />
          ) : (
            <SurfaceCard testID="diary-past-supplements">
              <Text style={styles.sectionTitle} accessibilityRole="header">
                {t('diary.supplements.title')}
              </Text>
              <Text style={styles.pastValue}>
                {t('diary.supplements.pastSummary', {
                  taken: formatCount(day.supplements.taken),
                  planned: formatCount(day.supplements.planned),
                })}
              </Text>
              <Text style={styles.pastHint}>{t('diary.supplements.pastHint')}</Text>
              {readOnly ? null : (
                <Pressable accessibilityRole="button" onPress={onManageStack} style={styles.manageLink}>
                  <AppIcon name="settings" size={sizes.iconXs} color={palette.accentText} />
                  <Text style={styles.manageText}>{t('diary.supplements.manage')}</Text>
                </Pressable>
              )}
            </SurfaceCard>
          )}
        </TutorialAnchor>
      </>
    );
  };

  return (
    <>
      <ScrollView
        ref={tutorialScrollRef}
        testID="diary-day-scroll"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl refreshing={isRefreshing} onRefresh={handleRefresh} tintColor={colors.brand.pulse} />
        }
      >
        <DiaryDateNavigator
          date={date}
          today={today}
          oldest={oldest}
          onChange={next => setDate(clampDiaryDate(next, today, oldest))}
        />
        <PendingQueueNotice testID="diary-queue-notice" />
        {renderBody()}
      </ScrollView>

      {dietPlan.sheet}
      <DiaryEditSheet log={editing} today={today} onClose={() => setEditing(null)} onDelete={handleDeleteFood} />
      <CopyDayPickerSheet
        visible={picker !== null}
        today={today}
        fromDate={date}
        onPick={handlePick}
        onClose={() => setPicker(null)}
      />
    </>
  );
}
