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

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import {
  QUICK_WATER_GLASS_ML,
  addDays,
  fontSizes,
  fonts,
  fontWeights,
  spacing,
  borderRadius,
  type FoodLogResponse,
  type HydrationLogEntry,
  type LocalDate,
  type NutritionDayResponse,
} from '@blendi/shared';

import { CACHE_CONFIG, QUERY_KEYS } from '../../config/cache.config';
import {
  buildMealGroups,
  clampDiaryDate,
  visibleTotals,
  visibleWaterEntries,
  visibleWaterTotal,
} from '../../features/diary/diaryDay.utils';
import { scheduleDiaryDeletion, useHiddenDiaryKeys } from '../../features/diary/diaryUndo';
import { getNormalizedSupplementProgress } from '../../features/diary/supplementProgress.utils';
import { usePendingBlends } from '../../features/diary/usePendingBlends';
import { TutorialAnchor } from '../../features/tutorial/TutorialAnchor';
import { useTutorialScrollRef } from '../../features/tutorial/useTutorialScrollRef';
import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';
import { useFormatNumbers } from '../../hooks/useFormatNumbers';
import { getHydrationHistory, logWater, type HydrationHistoryData } from '../../services/hydration.service';
import { getNutritionDay } from '../../services/nutrition.service';
import {
  checkSupplement,
  getStack,
  uncheckSupplement,
  type SupplementStackItem,
} from '../../services/supplementStack.service';
import { invalidateAfterDiaryChange } from '../../utils/diaryInvalidation.utils';
import { createHydrationSubmissionIds } from '../../utils/hydrationSubmission.utils';
import { RecipeCardSkeleton } from '../ui';
import { HydrationSection } from '../track/HydrationSection';
import { MyStackSection } from '../track/MyStackSection';
import { DiaryDateNavigator } from './DiaryDateNavigator';
import { DiaryEditSheet } from './DiaryEditSheet';
import { DiaryMealsSection } from './DiaryMealsSection';
import { DiarySummaryCard } from './DiarySummaryCard';
import { DiaryWaterEntries } from './DiaryWaterEntries';

export interface DiaryDayViewProps {
  today: LocalDate;
  onManageStack: () => void;
}

type NutritionDayKey = readonly [...typeof QUERY_KEYS.nutritionDay, LocalDate];
type HydrationWeekKey = readonly [...typeof QUERY_KEYS.hydrationHistory, LocalDate, '7days'];

export function DiaryDayView({ today, onManageStack }: DiaryDayViewProps) {
  const colors = useColors();
  const { t } = useAppTranslation();
  const { formatCount } = useFormatNumbers();
  const queryClient = useQueryClient();
  const tutorialScrollRef = useTutorialScrollRef('TrackMain');
  const hidden = useHiddenDiaryKeys();
  const pendingBlends = usePendingBlends();

  // ── Dia navegado (segue o "hoje" na virada da meia-noite) ─────────────────
  const [date, setDate] = useState<LocalDate>(today);
  const previousToday = useRef(today);
  useEffect(() => {
    if (previousToday.current === today) return;
    const wasOnToday = date === previousToday.current;
    previousToday.current = today;
    setDate(current => (wasOnToday ? today : clampDiaryDate(current, today)));
  }, [date, today]);
  const isToday = date === today;

  const [editing, setEditing] = useState<FoodLogResponse | null>(null);

  // ── Queries ───────────────────────────────────────────────────────────────
  const dayQuery = useQuery<NutritionDayResponse, Error, NutritionDayResponse, NutritionDayKey>({
    queryKey: [...QUERY_KEYS.nutritionDay, date] as const,
    queryFn: () => getNutritionDay(date),
    staleTime: CACHE_CONFIG.NUTRITION_DAY_TTL,
    retry: 1,
  });

  const stackQuery = useQuery<SupplementStackItem[], Error, SupplementStackItem[], typeof QUERY_KEYS.supplementStack>({
    queryKey: QUERY_KEYS.supplementStack,
    queryFn: getStack,
    staleTime: CACHE_CONFIG.SUPPLEMENT_STACK_TTL,
    retry: 1,
    enabled: isToday,
  });

  const weekFrom = addDays(today, -6);
  const weekQuery = useQuery<HydrationHistoryData, Error, HydrationHistoryData, HydrationWeekKey>({
    queryKey: [...QUERY_KEYS.hydrationHistory, today, '7days'] as const,
    queryFn: () => getHydrationHistory(weekFrom, today, 1, 7),
    staleTime: CACHE_CONFIG.HYDRATION_TODAY_TTL,
    retry: 1,
  });

  const day = dayQuery.data;

  // ── Água ─────────────────────────────────────────────────────────────────
  const { mutate: mutateLogWater, isPending: isLogWaterPending } = useMutation({
    // A resposta traz o total de HOJE: o dia navegado é invalidado e relido.
    mutationFn: (localDate: LocalDate) =>
      logWater(QUICK_WATER_GLASS_ML, createHydrationSubmissionIds(new Date(), localDate)),
    onSuccess: (_data, localDate) => {
      void invalidateAfterDiaryChange(queryClient, [localDate], 'water');
    },
  });

  // ── Suplementos de hoje (otimista, como antes no Track) ──────────────────
  interface ProgressVars {
    supplementId: string;
    direction: 'increment' | 'decrement';
    consumedTodayCount: number;
    dailyTargetCount: number;
  }
  const { mutate: mutateProgress, isPending: isSupplementPending } = useMutation<
    void,
    Error,
    ProgressVars,
    { snapshot: SupplementStackItem[] | undefined }
  >({
    mutationFn: async ({ supplementId, direction }) => {
      if (direction === 'decrement') await uncheckSupplement(supplementId);
      else await checkSupplement(supplementId);
    },
    onMutate: async ({ supplementId, direction, consumedTodayCount, dailyTargetCount }) => {
      await queryClient.cancelQueries({ queryKey: QUERY_KEYS.supplementStack });
      const snapshot = queryClient.getQueryData<SupplementStackItem[]>(QUERY_KEYS.supplementStack);
      const next =
        direction === 'increment' ? Math.min(consumedTodayCount + 1, dailyTargetCount) : Math.max(consumedTodayCount - 1, 0);
      queryClient.setQueryData<SupplementStackItem[]>(QUERY_KEYS.supplementStack, prev =>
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
    onError: (_error, _vars, context) => {
      if (context?.snapshot !== undefined) queryClient.setQueryData(QUERY_KEYS.supplementStack, context.snapshot);
    },
    onSettled: () => {
      void invalidateAfterDiaryChange(queryClient, [today], 'supplement');
    },
  });

  const handleIncrement = useCallback(
    (supplement: SupplementStackItem) => {
      const { dailyTargetCount, consumedTodayCount } = getNormalizedSupplementProgress(supplement);
      if (consumedTodayCount >= dailyTargetCount) return;
      mutateProgress({ supplementId: supplement.supplementId, direction: 'increment', consumedTodayCount, dailyTargetCount });
    },
    [mutateProgress],
  );
  const handleDecrement = useCallback(
    (supplement: SupplementStackItem) => {
      const { dailyTargetCount, consumedTodayCount } = getNormalizedSupplementProgress(supplement);
      if (consumedTodayCount <= 0) return;
      mutateProgress({ supplementId: supplement.supplementId, direction: 'decrement', consumedTodayCount, dailyTargetCount });
    },
    [mutateProgress],
  );

  // ── Apagar / editar ───────────────────────────────────────────────────────
  const handleDeleteFood = useCallback(
    (log: FoodLogResponse) => {
      setEditing(null);
      scheduleDiaryDeletion({ kind: 'food', id: log.id, localDate: log.localDate });
    },
    [],
  );
  const handleDeletePending = useCallback(
    (clientRequestId: string) => scheduleDiaryDeletion({ kind: 'queue', clientRequestId, localDate: date }),
    [date],
  );
  const handleDeleteWater = useCallback(
    (entry: HydrationLogEntry) => scheduleDiaryDeletion({ kind: 'water', id: entry.id, localDate: date }),
    [date],
  );

  // ── Derivados ─────────────────────────────────────────────────────────────
  const groups = useMemo(
    () => (day ? buildMealGroups(day.logs, pendingBlends, date, hidden) : []),
    [date, day, hidden, pendingBlends],
  );
  const totals = useMemo(() => (day ? visibleTotals(day, hidden) : null), [day, hidden]);
  const waterEntries = useMemo(
    () => (day?.hydration.entries ? visibleWaterEntries(day.hydration.entries, date, hidden) : null),
    [date, day, hidden],
  );
  const waterTotal = day ? visibleWaterTotal(day, hidden) : 0;
  const activeStack = (stackQuery.data ?? []).filter(item => item.isActive);

  const isRefreshing = dayQuery.isRefetching || stackQuery.isRefetching || weekQuery.isRefetching;
  const handleRefresh = useCallback(() => {
    void dayQuery.refetch();
    if (isToday) void stackQuery.refetch();
    void weekQuery.refetch();
  }, [dayQuery, isToday, stackQuery, weekQuery]);

  const styles = StyleSheet.create({
    content: { paddingHorizontal: spacing.xl, paddingBottom: spacing['4xl'], gap: spacing['2xl'] },
    sectionTitle: { color: colors.text.primary, fontFamily: fonts.display, fontSize: fontSizes.lg, fontWeight: fontWeights.bold },
    stateBox: { alignItems: 'center', gap: spacing.lg, paddingVertical: spacing['4xl'] },
    stateText: { color: colors.text.secondary, fontFamily: fonts.body, fontSize: fontSizes.md, textAlign: 'center' },
    retry: {
      paddingHorizontal: spacing['2xl'],
      paddingVertical: spacing.md,
      borderRadius: borderRadius.full,
      borderWidth: 1,
      borderColor: colors.overlay.plum[15],
    },
    retryText: { color: colors.text.primary, fontFamily: fonts.body, fontSize: fontSizes.md, fontWeight: fontWeights.medium },
    pastCard: {
      padding: spacing.xl,
      borderRadius: borderRadius.lg,
      backgroundColor: colors.overlay.plum[6],
      gap: spacing.sm,
    },
    pastValue: { color: colors.text.primary, fontFamily: fonts.mono, fontSize: fontSizes.lg },
    pastHint: { color: colors.text.secondary, fontFamily: fonts.body, fontSize: fontSizes.sm },
    manageLink: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, alignSelf: 'flex-start', paddingVertical: spacing.sm },
    manageText: { color: colors.brand.pulse, fontFamily: fonts.body, fontSize: fontSizes.sm, fontWeight: fontWeights.medium },
  });

  const renderBody = () => {
    if (!day) {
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
        <DiarySummaryCard totals={totals ?? day.totals} targets={day.targets} />

        <DiaryMealsSection
          groups={groups}
          onEdit={setEditing}
          onDeleteFood={handleDeleteFood}
          onDeletePending={handleDeletePending}
        />

        <TutorialAnchor id="track.hydration">
          <View style={{ gap: spacing.lg }}>
            <HydrationSection
              todayTotal={waterTotal}
              dailyTarget={day.hydration.targetMl}
              onLogWater={() => mutateLogWater(date)}
              history7Days={weekQuery.data?.dailyBreakdown ?? []}
              dataUpdatedAt={dayQuery.dataUpdatedAt}
              isLogWaterPending={isLogWaterPending}
            />
            {waterEntries ? <DiaryWaterEntries entries={waterEntries} onDelete={handleDeleteWater} /> : null}
          </View>
        </TutorialAnchor>

        <TutorialAnchor id="track.stack">
          {isToday ? (
            <MyStackSection
              supplements={activeStack}
              onIncrement={handleIncrement}
              onDecrement={handleDecrement}
              onManage={onManageStack}
              isCheckPending={isSupplementPending}
            />
          ) : (
            <View style={styles.pastCard} testID="diary-past-supplements">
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
              <Pressable accessibilityRole="button" onPress={onManageStack} style={styles.manageLink}>
                <Ionicons name="settings-outline" size={14} color={colors.brand.pulse} />
                <Text style={styles.manageText}>{t('diary.supplements.manage')}</Text>
              </Pressable>
            </View>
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
        <DiaryDateNavigator date={date} today={today} onChange={next => setDate(clampDiaryDate(next, today))} />
        {renderBody()}
      </ScrollView>

      <DiaryEditSheet log={editing} today={today} onClose={() => setEditing(null)} onDelete={handleDeleteFood} />
    </>
  );
}
