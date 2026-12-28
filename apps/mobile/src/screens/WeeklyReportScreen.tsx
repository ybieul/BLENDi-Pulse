// CP-N4.4 — Relatório semanal no redesign aprovado: capa, nutrição por dia,
// mapa da dieta, melhor dia, água, suplementos, streak e XP, e compartilhar.
// O grátis vê a capa e a nutrição por dia; o resto aparece bloqueado sobre um
// desenho de EXEMPLO (o servidor nem manda esse dado). Compartilhar é do Pro.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type LayoutChangeEvent,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import {
  DAYS_PER_WEEK,
  PERCENT_SCALE,
  addDays,
  dataviz,
  fontSizes,
  fonts,
  fontWeights,
  opacities,
  sizes,
  spacing,
  type LocalDate,
} from '@blendi/shared';

import { ScreenGlow, SectionCard } from '../components/dataviz';
import { SkeletonLoader } from '../components/ui/SkeletonLoader';
import { WeeklyShareCard, type WeeklyShareCardHandle, type WeeklyShareCardProps } from '../components/shareCards/WeeklyShareCard';
import { ProgressError, SavedNotice } from '../features/progress/ProgressStates';
import { useProgressFormat, type ProgressFormat } from '../features/progress/useProgressFormat';
import { useWeeklyReport } from '../features/weeklyReport/useWeeklyReport';
import {
  BestDaySection,
  CoverSection,
  DietMapSection,
  GamificationSection,
  NutritionSection,
  ShareSection,
  SupplementsSection,
  WaterSection,
} from '../features/weeklyReport/WeeklyReportSections';
import {
  coverOf,
  isEmptyWeek,
  lockedSectionsOf,
  reportWeekStart,
  supplementRingsOf,
  swipeDirection,
  waterOf,
  weekDates,
} from '../features/weeklyReport/weeklyReportModel';
import { useAppTranslation } from '../hooks/useAppTranslation';
import { useColors } from '../hooks/useColors';
import { useIsPro } from '../hooks/useIsPro';
import { useToday } from '../hooks/useToday';
import type { RootStackParamList } from '../navigation/types';
import { trackEvent } from '../services/analytics.service';
import { useAuthStore } from '../store/auth.store';
import { openPaywall } from '../utils/paywall.utils';
import { generateAndShare } from '../utils/shareCard.utils';

type WeeklyReportScreenProps = NativeStackScreenProps<RootStackParamList, 'WeeklyReport'>;
type PendingShare = Omit<WeeklyShareCardProps, 'user'>;

const SCREEN_PADDING = spacing.xl;
/** Tudo entre a borda da tela e o desenho dentro do card. */
const CHART_INSET = 2 * (SCREEN_PADDING + dataviz.card.padding + sizes.hairline);
const { report: measures } = dataviz;

/** "15 – 21 de dezembro" / "December 15 – 21" (ou com os dois meses). */
export function weekPeriodLabel(weekStart: LocalDate, format: ProgressFormat, t: ReturnType<typeof useAppTranslation>['t']): string {
  const weekEnd = addDays(weekStart, DAYS_PER_WEEK - 1);
  const values = {
    fromDay: format.date.dayOfMonth(weekStart),
    toDay: format.date.dayOfMonth(weekEnd),
    fromMonth: format.date.monthLong(weekStart),
    toMonth: format.date.monthLong(weekEnd),
  };
  return values.fromMonth === values.toMonth
    ? t('weeklyReport.period.sameMonth', values)
    : t('weeklyReport.period.otherMonth', values);
}

export function WeeklyReportScreen({ navigation }: WeeklyReportScreenProps) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { t } = useAppTranslation();
  const format = useProgressFormat();
  const isPro = useIsPro();
  const today = useToday();
  const authUser = useAuthStore(state => state.user);
  const window = useWindowDimensions();
  const [measuredWidth, setMeasuredWidth] = useState<number | null>(null);
  const width = Math.max(0, (measuredWidth ?? window.width) - CHART_INSET);
  const state = useWeeklyReport(isPro);
  const { report, older, newer, goTo } = state;

  // ── Eventos (só o plano e a direção: nenhuma data, meta ou valor) ────────
  useEffect(() => {
    trackEvent('weekly_report_opened', { tier: isPro ? 'pro' : 'free' });
    // Uma vez por abertura da tela.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const changeWeek = useCallback(
    (direction: 'older' | 'newer') => {
      const target = direction === 'older' ? older : newer;
      if (target === null) return;
      goTo(target);
      trackEvent('weekly_report_week_changed', { direction });
    },
    [goTo, newer, older],
  );
  const unlock = useCallback(() => openPaywall(navigation, 'pro_feature'), [navigation]);
  const openDay = useCallback(
    (date: LocalDate) =>
      navigation.navigate('AppFlow', { screen: 'Track', params: { screen: 'TrackMain', params: { segment: 'day', date } } }),
    [navigation],
  );

  // ── Deslizar para trocar de semana (o rolar vertical continua livre) ─────
  const changeRef = useRef(changeWeek);
  changeRef.current = changeWeek;
  const swipe = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, gesture) =>
          Math.abs(gesture.dx) > measures.swipe.distance / 2 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * measures.swipe.dominance,
        onPanResponderRelease: (_, gesture) => {
          const direction = swipeDirection(gesture.dx, gesture.dy, measures.swipe);
          if (direction) changeRef.current(direction);
        },
      }),
    [],
  );

  // ── Compartilhar (Pro): o card fora da tela é desenhado e capturado ──────
  const [pendingShare, setPendingShare] = useState<PendingShare | null>(null);
  const shareCardRef = useRef<WeeklyShareCardHandle | null>(null);
  const handleShare = useCallback(() => {
    if (!isPro) {
      unlock();
      return;
    }
    if (!report || pendingShare) return;
    setPendingShare({
      weekStart: report.weekStartDate,
      weekEnd: report.weekEndDate,
      totalBlends: report.data.nutrition.blendCount,
      averageDailyProtein: report.data.nutrition.avgProteinPerDay,
      currentStreak: report.data.gamification.currentStreak,
      streakDate: report.weekStartDate,
      supplementAdherenceRate: report.data.supplements.adherenceRate * PERCENT_SCALE,
    });
  }, [isPro, pendingShare, report, unlock]);
  useEffect(() => {
    if (!pendingShare) return undefined;
    const timeout = setTimeout(() => {
      void generateAndShare(shareCardRef).finally(() => setPendingShare(null));
    }, measures.shareDelayMs);
    return () => clearTimeout(timeout);
  }, [pendingShare]);

  const weekStart = report ? reportWeekStart(report) : null;
  const period = weekStart ? weekPeriodLabel(weekStart, format, t) : '';
  const handleLayout = useCallback((event: LayoutChangeEvent) => setMeasuredWidth(event.nativeEvent.layout.width), []);

  const renderBody = () => {
    if (state.isLoading) {
      return (
        <View style={styles.stack} testID="weekly-loading" accessible accessibilityLabel={t('common.states.loading')}>
          <SkeletonLoader variant="card" style={styles.skeletonHero} />
          <SkeletonLoader variant="card" style={styles.skeleton} />
          <SkeletonLoader variant="card" style={styles.skeleton} />
        </View>
      );
    }
    if (state.isEmpty || state.isMissing) {
      return (
        <SectionCard testID="weekly-empty" title={t('weeklyReport.empty.title')}>
          <Text style={[styles.message, { color: colors.text.secondary }]}>
            {state.isMissing ? t('weeklyReport.missing') : t('weeklyReport.empty.message')}
          </Text>
        </SectionCard>
      );
    }
    if (state.isError || !report || !weekStart) {
      return <ProgressError testID="weekly-error" message={t('weeklyReport.loadError')} onRetry={state.retry} />;
    }
    return <ReportBody report={report} weekStart={weekStart} today={today} width={width} format={format} isPro={isPro} onUnlock={unlock} onOpenDay={openDay} onShare={handleShare} sharing={pendingShare !== null} />;
  };

  return (
    <View style={[styles.root, { backgroundColor: colors.background.primary, paddingTop: insets.top }]} onLayout={handleLayout}>
      <ScreenGlow />
      <View style={styles.header}>
        <Pressable
          testID="weekly-back"
          accessibilityRole="button"
          accessibilityLabel={t('common.actions.back')}
          onPress={navigation.goBack}
          hitSlop={spacing.sm}
          style={styles.iconButton}
        >
          <Ionicons name="chevron-back" size={sizes.iconMd} color={colors.text.primary} />
        </Pressable>
        <Text style={[styles.title, { color: colors.text.primary }]} accessibilityRole="header" numberOfLines={1}>
          {t('weeklyReport.title')}
        </Text>
        <Pressable
          testID="weekly-header-share"
          accessibilityRole="button"
          accessibilityLabel={isPro ? t('weeklyReport.shareWeek') : t('weeklyReport.shareLockedA11y')}
          disabled={!report}
          onPress={handleShare}
          hitSlop={spacing.sm}
          style={[styles.iconButton, !report && styles.disabled]}
        >
          <Ionicons name={isPro ? 'share-outline' : 'lock-closed-outline'} size={sizes.iconMd} color={colors.text.primary} />
        </Pressable>
      </View>
      {state.week !== null ? (
        <View style={styles.weekRow}>
          <WeekArrow testID="weekly-older" icon="chevron-back" label={t('weeklyReport.previousWeek')} enabled={older !== null} onPress={() => changeWeek('older')} />
          <Text
            testID="weekly-period"
            style={[styles.period, { color: colors.text.primary }]}
            accessibilityLabel={period ? t('weeklyReport.periodA11y', { period }) : undefined}
          >
            {period}
          </Text>
          <WeekArrow testID="weekly-newer" icon="chevron-forward" label={t('weeklyReport.nextWeek')} enabled={newer !== null} onPress={() => changeWeek('newer')} />
        </View>
      ) : null}
      <ScrollView
        testID="weekly-scroll"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + spacing['3xl'] }]}
        {...swipe.panHandlers}
      >
        {state.isSaved ? <SavedNotice text={t('weeklyReport.saved')} /> : null}
        {renderBody()}
      </ScrollView>

      {pendingShare ? (
        <WeeklyShareCard
          ref={shareCardRef}
          {...pendingShare}
          user={{
            userId: authUser?.id,
            name: authUser?.name ?? '',
            hasProfilePhoto: authUser?.hasProfilePhoto ?? false,
            profilePhotoUpdatedAt: authUser?.profilePhotoUpdatedAt ?? null,
          }}
        />
      ) : null}
    </View>
  );
}

function WeekArrow({
  icon,
  label,
  enabled,
  onPress,
  testID,
}: {
  icon: 'chevron-back' | 'chevron-forward';
  label: string;
  enabled: boolean;
  onPress: () => void;
  testID: string;
}) {
  const colors = useColors();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !enabled }}
      disabled={!enabled}
      onPress={onPress}
      style={({ pressed }) => [styles.iconButton, !enabled && styles.disabled, pressed && styles.pressed]}
    >
      <Ionicons name={icon} size={sizes.iconMd} color={colors.text.primary} />
    </Pressable>
  );
}

function ReportBody({
  report,
  weekStart,
  today,
  width,
  format,
  isPro,
  onUnlock,
  onOpenDay,
  onShare,
  sharing,
}: {
  report: NonNullable<ReturnType<typeof useWeeklyReport>['report']>;
  weekStart: LocalDate;
  today: LocalDate;
  width: number;
  format: ProgressFormat;
  isPro: boolean;
  onUnlock: () => void;
  onOpenDay: (date: LocalDate) => void;
  onShare: () => void;
  sharing: boolean;
}) {
  const colors = useColors();
  const { t } = useAppTranslation();
  const locked = useMemo(() => lockedSectionsOf(report, isPro), [isPro, report]);
  const cover = useMemo(() => coverOf(report), [report]);
  const dates = useMemo(() => weekDates(weekStart), [weekStart]);
  const water = useMemo(() => waterOf(report), [report]);
  const rings = useMemo(() => supplementRingsOf(report), [report]);
  const best = report.data.bestDayByGoals ?? null;
  const highlight = useMemo(() => new Set<string>([today, ...(best ? [best.localDate] : [])]), [best, today]);
  const days = report.data.days;
  const lockProps = (section: Parameters<typeof locked.has>[0]) => ({ locked: locked.has(section), onUnlock });

  if (isEmptyWeek(report)) {
    return (
      <View style={styles.stack}>
        <CoverSection cover={cover} format={format} />
        <SectionCard testID="weekly-empty-week" title={t('weeklyReport.emptyWeek.title')}>
          <Text style={[styles.message, { color: colors.text.secondary }]}>{t('weeklyReport.emptyWeek.message')}</Text>
        </SectionCard>
      </View>
    );
  }
  return (
    <View style={styles.stack}>
      <CoverSection cover={cover} format={format} />
      {days ? <NutritionSection days={days} width={width} format={format} highlight={highlight} onOpenDay={onOpenDay} /> : null}
      {locked.has('dietMap') || report.data.dietMap ? (
        <DietMapSection map={report.data.dietMap} dates={dates} width={width} format={format} {...lockProps('dietMap')} />
      ) : null}
      <BestDaySection best={best} exampleDate={dates[Math.floor(DAYS_PER_WEEK / 2)] ?? weekStart} format={format} {...lockProps('bestDay')} />
      <WaterSection water={water} width={width} format={format} {...lockProps('water')} />
      <SupplementsSection rings={rings} width={width} format={format} {...lockProps('supplements')} />
      <GamificationSection gamification={report.data.gamification} format={format} {...lockProps('gamification')} />
      <ShareSection isPro={isPro} busy={sharing} onShare={onShare} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: SCREEN_PADDING, paddingVertical: spacing.md },
  iconButton: { width: sizes.touchTarget, height: sizes.touchTarget, alignItems: 'center', justifyContent: 'center' },
  title: { flex: 1, fontFamily: fonts.display, fontSize: fontSizes.lg, fontWeight: fontWeights.bold },
  weekRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: SCREEN_PADDING },
  period: { flex: 1, textAlign: 'center', fontFamily: fonts.body, fontSize: fontSizes.md, fontWeight: fontWeights.bold },
  content: { paddingHorizontal: SCREEN_PADDING, gap: spacing.xl },
  stack: { gap: spacing.xl },
  skeletonHero: { height: dataviz.report.stacked.height * 2, borderRadius: dataviz.card.radius },
  skeleton: { height: dataviz.report.stacked.height, borderRadius: dataviz.card.radius },
  message: { fontFamily: fonts.body, fontSize: fontSizes.sm },
  disabled: { opacity: opacities.disabled },
  pressed: { opacity: opacities.pressed },
});
