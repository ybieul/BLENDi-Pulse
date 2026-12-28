// CP-N4.1 — As seções antigas do Histórico que ainda não ganharam o redesign
// (água, suplementos e a lista de blends: N4.2 a N4.4). O desenho é o de
// antes; mudou só de arquivo, com as medidas nos tokens.
import { useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  DEFAULT_DAILY_HYDRATION_TARGET_ML,
  borderRadius,
  fontSizes,
  fonts,
  fontWeights,
  sizes,
  spacing,
  textLines,
} from '@blendi/shared';

import { BlendLogItem } from '../../components/history/BlendLogItem';
import { HydrationBarChart } from '../../components/history/HydrationBarChart';
import { StatCard } from '../../components/history/StatCard';
import { SupplementHeatmap } from '../../components/history/SupplementHeatmap';
import { SkeletonLoader } from '../../components/ui';
import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';
import type { HistoryPeriod, useHistoryData } from '../../hooks/useHistoryData';
import { useUnits } from '../../hooks/useUnits';
import { ProgressError } from './ProgressStates';
import { toPercent } from './useProgressFormat';

type HistoryData = ReturnType<typeof useHistoryData>;

export interface LegacyHistorySectionsProps {
  period: HistoryPeriod;
  data: HistoryData;
  /** Até onde a tela já rolou (borda de baixo), em relação ao topo do conteúdo. */
  revealedY: number;
}

export function LegacyHistorySections({ period, data, revealedY }: LegacyHistorySectionsProps) {
  const [top, setTop] = useState(Number.POSITIVE_INFINITY);
  const [hydrationTop, setHydrationTop] = useState(Number.POSITIVE_INFINITY);
  return (
    <View style={styles.root} onLayout={event => setTop(event.nativeEvent.layout.y)}>
      <View onLayout={event => setHydrationTop(event.nativeEvent.layout.y)}>
        <HydrationHistory period={period} data={data} visible={revealedY > top + hydrationTop} />
      </View>
      <SupplementHistory period={period} data={data} />
      <BlendHistory data={data} />
    </View>
  );
}

function SectionTitle({ icon, title }: { icon: keyof typeof Ionicons.glyphMap; title: string }) {
  const colors = useColors();
  return (
    <View style={styles.header}>
      <Ionicons name={icon} size={sizes.iconMd} color={colors.brand.pulse} />
      <Text style={[styles.title, { color: colors.text.primary }]} accessibilityRole="header">
        {title}
      </Text>
    </View>
  );
}

function HydrationHistory({ period, data, visible }: { period: HistoryPeriod; data: HistoryData; visible: boolean }) {
  const { t } = useAppTranslation();
  const { displayVolume } = useUnits();
  const { hydrationSummaryData, isHydrationSummaryLoading, hydrationSummaryError, refetchHydrationSummary } = data;
  const target = hydrationSummaryData?.dailyHydrationTarget ?? DEFAULT_DAILY_HYDRATION_TARGET_ML;
  const breakdown = hydrationSummaryData?.dailyBreakdown ?? [];

  return (
    <View testID="legacy-hydration">
      <SectionTitle icon="water-outline" title={t('history.hydration')} />
      {hydrationSummaryError ? (
        <ProgressError message={t('history.loadError')} onRetry={() => void refetchHydrationSummary()} />
      ) : (
        <>
          <View style={styles.stats}>
            <StatCard
              value={displayVolume(hydrationSummaryData?.summary.totalMl ?? 0)}
              label={t('history.totalConsumed')}
              isLoading={isHydrationSummaryLoading}
            />
            <StatCard
              value={String(breakdown.filter(day => day.totalMl >= target).length)}
              label={t('history.daysGoalReached')}
              isLoading={isHydrationSummaryLoading}
            />
            <StatCard
              value={displayVolume(hydrationSummaryData?.summary.averageDailyMl ?? 0)}
              label={t('history.avgDaily')}
              isLoading={isHydrationSummaryLoading}
            />
          </View>
          <View style={styles.chart}>
            <HydrationBarChart
              data={breakdown}
              period={period}
              dailyTarget={target}
              animate={visible}
              isLoading={isHydrationSummaryLoading}
            />
          </View>
        </>
      )}
    </View>
  );
}

function SupplementHistory({ period, data }: { period: HistoryPeriod; data: HistoryData }) {
  const { t } = useAppTranslation();
  const { supplementSummaryData, isSupplementSummaryLoading, supplementSummaryError, refetchSupplementSummary } = data;

  const { heatmap, perfectDays, mostTaken } = useMemo(() => {
    const history = supplementSummaryData?.history ?? [];
    const counts = new Map<string, number>();
    for (const day of history) for (const item of day.checkedSupplements) counts.set(item.name, (counts.get(item.name) ?? 0) + 1);
    const [best] = [...counts].sort((a, b) => b[1] - a[1]);
    return {
      heatmap: history.map(day => ({
        date: day.date,
        adherenceRate: day.adherenceRate,
        checkedSupplements: day.checkedSupplements.map(item => item.name),
        missedSupplements: day.missedSupplements.map(item => item.name),
      })),
      perfectDays: history.filter(day => day.adherenceRate >= 1).length,
      mostTaken: best?.[0] ?? '-',
    };
  }, [supplementSummaryData]);

  return (
    <View testID="legacy-supplements">
      <SectionTitle icon="checkmark-circle-outline" title={t('history.supplements')} />
      {supplementSummaryError ? (
        <ProgressError message={t('history.loadError')} onRetry={() => void refetchSupplementSummary()} />
      ) : (
        <>
          <View style={styles.stats}>
            <StatCard
              value={t('progress.macros.ratio', { ratio: toPercent(supplementSummaryData?.summary.averageAdherence ?? 0) })}
              label={t('history.avgAdherence')}
              isLoading={isSupplementSummaryLoading}
            />
            <StatCard value={String(perfectDays)} label={t('history.perfectDays')} isLoading={isSupplementSummaryLoading} />
            <StatCard value={mostTaken} label={t('history.topSupplement')} isLoading={isSupplementSummaryLoading} />
          </View>
          <View style={styles.chart}>
            <SupplementHeatmap data={heatmap} period={period} />
          </View>
        </>
      )}
    </View>
  );
}

function BlendHistory({ data }: { data: HistoryData }) {
  const colors = useColors();
  const { t } = useAppTranslation();
  const {
    blendInfiniteData,
    isBlendInfiniteLoading,
    blendInfiniteError,
    refetchBlendInfinite,
    fetchNextBlendPage,
    hasNextBlendPage,
    isFetchingNextBlendPage,
  } = data;
  const logs = useMemo(() => blendInfiniteData?.pages.flatMap(page => page.logs) ?? [], [blendInfiniteData]);

  const renderBody = () => {
    if (isBlendInfiniteLoading) return <SkeletonLoader variant="card" />;
    if (logs.length === 0 && blendInfiniteError) {
      return <ProgressError message={t('history.loadError')} onRetry={() => void refetchBlendInfinite()} />;
    }
    if (logs.length === 0) {
      return (
        <View style={[styles.empty, { borderColor: colors.overlay.plum[8], backgroundColor: colors.overlay.plum[4] }]} testID="legacy-blends-empty">
          <Ionicons name="flask-outline" size={sizes.iconLg} color={colors.brand.pulse} />
          <Text style={[styles.emptyTitle, { color: colors.text.primary }]}>{t('track.history.empty_title')}</Text>
          <Text style={[styles.muted, { color: colors.text.secondary }]}>{t('track.history.empty_message')}</Text>
        </View>
      );
    }
    return (
      <View style={styles.list}>
        {logs.map(item => (
          <BlendLogItem key={item.id} item={item} />
        ))}
        {hasNextBlendPage ? (
          <Pressable accessibilityRole="button" onPress={() => void fetchNextBlendPage()} style={[styles.more, { borderColor: colors.overlay.plum[12], backgroundColor: colors.overlay.plum[5] }]}>
            {isFetchingNextBlendPage ? (
              <ActivityIndicator size="small" color={colors.text.primary} />
            ) : (
              <Text style={[styles.moreText, { color: colors.text.primary }]} numberOfLines={textLines.single}>
                {t('history.loadMore')}
              </Text>
            )}
          </Pressable>
        ) : (
          <Text style={[styles.muted, { color: colors.text.secondary }]}>{t('history.allLoaded')}</Text>
        )}
      </View>
    );
  };

  return (
    <View testID="legacy-blends">
      <SectionTitle icon="flash-outline" title={t('history.allBlends')} />
      {renderBody()}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: spacing['4xl'], marginTop: spacing.xl },
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginBottom: spacing.lg },
  title: { fontFamily: fonts.display, fontWeight: fontWeights.bold, fontSize: fontSizes.lg },
  stats: { flexDirection: 'row', gap: spacing.md, marginBottom: spacing.lg },
  chart: { overflow: 'hidden' },
  empty: {
    gap: spacing.md,
    alignItems: 'center',
    paddingVertical: spacing['2xl'],
    paddingHorizontal: spacing.xl,
    borderRadius: borderRadius.md,
    borderWidth: sizes.hairline,
  },
  emptyTitle: { fontFamily: fonts.body, fontWeight: fontWeights.bold, fontSize: fontSizes.md },
  muted: { fontFamily: fonts.body, fontSize: fontSizes.sm, textAlign: 'center' },
  list: { gap: spacing.md },
  more: {
    minHeight: sizes.touchTarget,
    borderRadius: borderRadius.md,
    borderWidth: sizes.hairline,
    alignItems: 'center',
    justifyContent: 'center',
  },
  moreText: { fontFamily: fonts.body, fontWeight: fontWeights.medium, fontSize: fontSizes.md },
});
