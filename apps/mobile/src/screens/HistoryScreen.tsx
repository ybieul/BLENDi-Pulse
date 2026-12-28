// CP-N4.1 — Progresso (segmento do Diário): resumo do período, calorias por
// dia, macros, constância de 13 semanas e ritmo das refeições. CP-N4.2: e
// Minha dieta, Água e Suplementos, todos do MESMO pedido do período
// (/nutrition/history). As seções antigas (água, suplementos e a lista de
// blends, com useHistoryData) saíram.
//
// • Período e Constância são pedidos separados: trocar o período não recarrega
//   as 13 semanas.
// • Grátis: 3 meses não é nem pedido (desenho de exemplo com o convite); a
//   Constância vem cortada pelo servidor (`lockedBefore`). Se o app acha que é
//   Pro e o servidor corta, vale o servidor.
// • Sem rota própria: cabeçalho e segmentos são do DiaryScreen.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type LayoutChangeEvent,
} from 'react-native';
import {
  FREE_HISTORY_DAYS,
  PROGRESS_DEFAULT_PERIOD,
  PROGRESS_PERIODS,
  dataviz,
  fontSizes,
  fonts,
  sizes,
  spacing,
  timeWheel,
  type LocalDate,
  type ProgressPeriod,
} from '@blendi/shared';

import { PeriodPills, ScreenGlow } from '../components/dataviz';
import { constancyCalendar } from '../features/progress/progressModel';
import {
  CaloriesSection,
  ConstancySection,
  LockedPeriodSections,
  MacrosSection,
  RhythmSection,
  SummarySection,
} from '../features/progress/ProgressSections';
import { DietSection, LockedHabitSections, SupplementsSection, WaterSection } from '../features/progress/HabitSections';
import { ConstancySkeleton, PeriodSkeleton, ProgressEmpty, ProgressError, SavedNotice } from '../features/progress/ProgressStates';
import { useProgressFormat } from '../features/progress/useProgressFormat';
import { useProgressHistory } from '../features/progress/useProgressHistory';
import { useRegister } from '../features/register/registerContext';
import { useAppTranslation } from '../hooks/useAppTranslation';
import { useColors } from '../hooks/useColors';
import { useIsPro } from '../hooks/useIsPro';
import { useToday } from '../hooks/useToday';
import { trackEvent } from '../services/analytics.service';

const SCREEN_PADDING = spacing.xl;
/** Tudo entre a borda da tela e o desenho dentro do card. */
const CHART_INSET = 2 * (SCREEN_PADDING + dataviz.card.padding + sizes.hairline);

export interface HistoryScreenProps {
  header?: ReactNode;
  /** Abre o Diário nesse dia. */
  onOpenDay: (date: LocalDate) => void;
  /** Paywall com a origem do histórico bloqueado. */
  onUnlockHistory: () => void;
  /** CP-N4.2 — convites: Minha dieta e Gerenciar stack. */
  onOpenDiet: () => void;
  onManageStack: () => void;
}

export function HistoryScreen({ header, onOpenDay, onUnlockHistory, onOpenDiet, onManageStack }: HistoryScreenProps) {
  const colors = useColors();
  const { t } = useAppTranslation();
  const format = useProgressFormat();
  const { pressRegister } = useRegister();
  const today = useToday();
  const isPro = useIsPro();
  const window = useWindowDimensions();
  const [measuredWidth, setMeasuredWidth] = useState<number | null>(null);
  const [period, setPeriod] = useState<ProgressPeriod>(PROGRESS_DEFAULT_PERIOD);
  const width = Math.max(0, (measuredWidth ?? window.width) - CHART_INSET);

  const beyondPlan = !isPro && period > FREE_HISTORY_DAYS;
  const progress = useProgressHistory(period, { today, isPro, enabled: !beyondPlan });
  const constancy = useProgressHistory('constancy', { today, isPro });

  const periodLocked = beyondPlan || progress.history?.lockedBefore !== undefined;
  const calendar = useMemo(
    () => (constancy.history ? constancyCalendar(constancy.history, constancy.span) : null),
    [constancy.history, constancy.span],
  );
  const days = progress.history?.days ?? [];
  const hasFood = (progress.history?.summary.loggedDays ?? 0) > 0;
  const rhythm = progress.history?.summary.mealRhythm;
  const periodSummary = progress.history?.summary;
  const savedOn = progress.savedOn ?? constancy.savedOn;
  const lockedHint = t('progress.locked.hint', { days: FREE_HISTORY_DAYS });

  // ── Eventos (sem data, meta nem valor) ────────────────────────────────────
  useEffect(() => {
    trackEvent('progress_viewed');
  }, []);
  const showsLock = periodLocked || (calendar?.lockedWeeks ?? 0) > 0;
  const lockReported = useRef(false);
  useEffect(() => {
    if (!showsLock || lockReported.current) return;
    lockReported.current = true;
    trackEvent('history_locked_viewed');
  }, [showsLock]);
  const handlePeriod = useCallback((next: ProgressPeriod) => {
    setPeriod(next);
    trackEvent('progress_period_changed', { period: `${next}` });
  }, []);

  const { refetch: refetchProgress } = progress;
  const { refetch: refetchConstancy } = constancy;
  const [isRefreshing, setIsRefreshing] = useState(false);
  const anyFetching = progress.isFetching || constancy.isFetching;
  useEffect(() => {
    if (!anyFetching) setIsRefreshing(false);
  }, [anyFetching]);
  const handleRefresh = useCallback(() => {
    setIsRefreshing(true);
    if (!beyondPlan) refetchProgress();
    refetchConstancy();
  }, [beyondPlan, refetchConstancy, refetchProgress]);
  const handleLayout = useCallback((event: LayoutChangeEvent) => setMeasuredWidth(event.nativeEvent.layout.width), []);

  const options = PROGRESS_PERIODS.map(value => ({
    value,
    label:
      value > PROGRESS_DEFAULT_PERIOD
        ? t('progress.months', { count: value / PROGRESS_DEFAULT_PERIOD })
        : t('progress.days', { count: value }),
    locked: !isPro && value > FREE_HISTORY_DAYS,
  }));
  const range = { from: format.date.dayMonth(progress.span.from), to: format.date.dayMonth(progress.span.to) };

  const renderPeriod = () => {
    if (periodLocked) {
      return (
        <LockedPeriodSections period={period} width={width} format={format} onUnlock={onUnlockHistory} lockedHint={lockedHint} />
      );
    }
    if (progress.isLoading) return <PeriodSkeleton />;
    if (!progress.history) {
      return <ProgressError testID="progress-error" message={t('progress.loadError')} onRetry={refetchProgress} />;
    }
    if (!hasFood) return <ProgressEmpty onRegister={pressRegister} />;
    return (
      <>
        <SummarySection days={days} today={today} format={format} dietAdherence={periodSummary?.dietAdherence} />
        <CaloriesSection days={days} width={width} format={format} onOpenDay={onOpenDay} />
        <MacrosSection days={days} width={width} format={format} />
      </>
    );
  };
  // CP-N4.2 — Minha dieta, Água e Suplementos: do mesmo pedido do período
  // (aparecem mesmo sem comida no período: água e suplemento contam sozinhos).
  const renderHabits = () => {
    if (periodLocked) return <LockedHabitSections period={period} width={width} onUnlock={onUnlockHistory} lockedHint={lockedHint} />;
    if (!progress.history) return null;
    return (
      <>
        <DietSection
          adherence={periodSummary?.dietAdherence}
          blendShare={periodSummary?.blendCaloriesShare}
          width={width}
          format={format}
          onOpenDiet={onOpenDiet}
        />
        <WaterSection days={days} today={today} width={width} format={format} onOpenDay={onOpenDay} />
        <SupplementsSection
          supplements={periodSummary?.supplements}
          span={progress.span}
          width={width}
          format={format}
          onManageStack={onManageStack}
        />
      </>
    );
  };
  const renderConstancy = () => {
    if (calendar) {
      return (
        <ConstancySection
          calendar={calendar}
          width={width}
          format={format}
          onOpenDay={onOpenDay}
          onUnlock={onUnlockHistory}
          lockedHint={lockedHint}
        />
      );
    }
    if (constancy.isLoading) return <ConstancySkeleton />;
    // Com o período também em erro, um aviso só na tela.
    return progress.isError ? null : <ProgressError message={t('progress.loadError')} onRetry={refetchConstancy} />;
  };

  return (
    <View style={[styles.root, { backgroundColor: colors.background.primary }]} onLayout={handleLayout}>
      <ScreenGlow />
      <ScrollView
        testID="progress-scroll"
        scrollEventThrottle={timeWheel.scrollThrottleMs}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={handleRefresh} tintColor={colors.brand.pulse} />}
        contentContainerStyle={styles.content}
      >
        {header}
        <PeriodPills
          testID="progress-period"
          options={options}
          value={period}
          onChange={handlePeriod}
          accessibilityLabel={t('progress.periodLabel')}
          lockedLabel={t('progress.lockedOption')}
        />
        <Text
          testID="progress-range"
          style={[styles.range, { color: colors.text.secondary }]}
          accessibilityLabel={t('progress.rangeA11y', range)}
        >
          {t('progress.range', range)}
        </Text>
        {savedOn ? <SavedNotice text={t('progress.savedOn', { date: format.date.dayMonth(savedOn) })} /> : null}

        {renderPeriod()}
        {renderConstancy()}
        {!periodLocked && hasFood && rhythm ? <RhythmSection rhythm={rhythm} width={width} format={format} /> : null}
        {renderHabits()}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { paddingHorizontal: SCREEN_PADDING, paddingBottom: spacing['4xl'], gap: dataviz.card.gap },
  range: { fontFamily: fonts.body, fontSize: fontSizes.sm, textAlign: 'center' },
});
