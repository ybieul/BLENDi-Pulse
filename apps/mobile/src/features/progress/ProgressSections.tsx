// CP-N4.1 — As seções do Progresso. Cada uma recebe o dado pronto e desenha
// com o kit (components/dataviz e components/charts).
import { memo, useMemo, useState, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import {
  COMPLETENESS_LEVELS,
  CONSTANCY_WEEKS,
  DAYS_PER_WEEK,
  MEAL_RHYTHM_AXIS_HOURS,
  MEAL_RHYTHM_MIN_SAMPLE,
  PROGRESS_AXIS_DATES,
  addDays,
  dataviz,
  fontSizes,
  fonts,
  fontWeights,
  lineHeights,
  spacing,
  type DietAdherenceSummaryResponse,
  type LocalDate,
  type MealRhythm,
  type NutritionHistoryDay,
} from '@blendi/shared';

import { ChartTouchLayer } from '../../components/charts/ChartTouchLayer';
import { columnAt, columnLayout, spreadIndexes } from '../../components/charts/chartGeometry';
import { DailyBarsWithBand } from '../../components/charts/DailyBarsWithBand';
import { DayStrips } from '../../components/charts/DayStrips';
import { DotCalendar, dotCalendarMetrics, dotCellAt } from '../../components/charts/DotCalendar';
import { RadialHeatmap } from '../../components/charts/RadialHeatmap';
import { ChartLegend, ChartTooltip, HeroCard, LockedOverlay, SectionCard, StatRow, StatTile } from '../../components/dataviz';
import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';
import { useResolvedTheme } from '../../hooks/useResolvedTheme';
import { exampleBars, exampleDots, exampleRhythm, exampleSteps } from './progressExample';
import { ProgressInfoButton } from './progressInfo';
import {
  PROGRESS_MACROS,
  calorieBars,
  constancyDate,
  dietTileOf,
  lastLoggedIndex,
  macroProgress,
  monthStarts,
  summarizeProgress,
  type ConstancyCalendar,
} from './progressModel';
import type { ProgressFormat } from './useProgressFormat';

const { bars, dots, legend, type } = dataviz;

interface SectionProps {
  /** Largura útil dentro do card. */
  width: number;
  format: ProgressFormat;
}

interface OpenDayProps {
  onOpenDay: (date: LocalDate) => void;
}

// ─── Resumo ──────────────────────────────────────────────────────────────────

export const SummarySection = memo(function SummarySection({
  days,
  today,
  format,
  dietAdherence,
}: {
  days: readonly NutritionHistoryDay[];
  today: LocalDate;
  format: ProgressFormat;
  /** CP-N4.2 — aderência do período (o 3º número). */
  dietAdherence?: DietAdherenceSummaryResponse;
}) {
  const colors = useColors();
  const { t } = useAppTranslation();
  const summary = useMemo(() => summarizeProgress(days, today), [days, today]);
  const dietTile = dietTileOf(dietAdherence, summary.hasDiet);
  const statusColor = {
    inBand: colors.dataviz.textInBand,
    above: colors.dataviz.textAbove,
    below: colors.text.secondary,
  }[summary.status ?? 'below'];

  return (
    <HeroCard
      testID="progress-summary"
      overline={t('progress.summary.title')}
      info={<ProgressInfoButton name="progressSummary" />}
      value={summary.averageCalories === null ? t('progress.summary.noValue') : format.count(summary.averageCalories)}
      unit={t('progress.summary.unit')}
      caption={
        summary.averageTarget !== null && summary.targetRatio !== null ? (
          <Text style={[styles.caption, { color: colors.text.secondary }]} testID="progress-summary-target">
            {t('progress.summary.target', { target: format.count(summary.averageTarget) })}
            {t('progress.summary.separator')}
            <Text style={[styles.captionStrong, { color: statusColor }]}>
              {t('progress.summary.ratio', { ratio: format.percent(summary.targetRatio) })}
            </Text>
          </Text>
        ) : summary.onlyToday ? (
          <Text style={[styles.caption, { color: colors.text.secondary }]} testID="progress-summary-only-today">
            {t('progress.summary.onlyToday')}
          </Text>
        ) : null
      }
    >
      <StatRow>
        <StatTile
          testID="progress-tile-logged"
          value={t('progress.summary.loggedValue', { logged: summary.loggedDays, total: summary.totalDays })}
          label={t('progress.summary.logged')}
          accessibilityLabel={t('progress.summary.loggedA11y', { logged: summary.loggedDays, total: summary.totalDays })}
        />
        <StatTile
          testID="progress-tile-goals"
          value={format.count(summary.goalHitDays)}
          label={t('progress.summary.goalHit', { count: summary.goalHitDays })}
        />
        {dietTile.kind === 'followed' ? (
          // CP-N4.2: % das refeições planejadas que foram seguidas (comi + em parte).
          <StatTile
            testID="progress-tile-diet"
            value={t('progress.diet.percent', { value: format.percent(dietTile.ratio) })}
            label={t('progress.summary.dietFollowed')}
            accessibilityLabel={t('progress.summary.dietFollowedValueA11y', { percent: format.percent(dietTile.ratio) })}
          />
        ) : dietTile.kind === 'pending' ? (
          // API anterior ao CP-N4.2: ainda sem o número.
          <StatTile
            testID="progress-tile-diet"
            value={t('progress.summary.noValue')}
            label={t('progress.summary.dietFollowed')}
            accessibilityLabel={t('progress.summary.dietFollowedA11y')}
          />
        ) : (
          <StatTile
            testID="progress-tile-complete"
            value={format.count(summary.completeDays)}
            label={t('progress.summary.completeDays', { count: summary.completeDays })}
          />
        )}
      </StatRow>
    </HeroCard>
  );
});

// ─── Calorias por dia ────────────────────────────────────────────────────────

export const CaloriesSection = memo(function CaloriesSection({ days, width, format, onOpenDay }: SectionProps & OpenDayProps & { days: readonly NutritionHistoryDay[] }) {
  const colors = useColors();
  const palette = colors.dataviz;
  const { t } = useAppTranslation();
  const [picked, setPicked] = useState<LocalDate | null>(null);
  const data = useMemo(() => calorieBars(days), [days]);
  const layout = columnLayout(days.length, width, bars);
  // Trocar de período não carrega a escolha de um dia que não está mais aqui.
  const pickedIndex = picked === null ? -1 : days.findIndex(day => day.localDate === picked);
  const selectedIndex = pickedIndex >= 0 ? pickedIndex : lastLoggedIndex(days);
  const selected = selectedIndex === null ? undefined : days[selectedIndex];

  const describe = (index: number) => {
    const day = days[index];
    const bar = data[index];
    if (!day || !bar) return '';
    const label = format.date.weekdayDayMonth(day.localDate);
    if (bar.value === null) return t('progress.calories.dayEmptyA11y', { day: label });
    const value = format.count(bar.value);
    if (bar.status === null) return t('progress.calories.dayNoTargetA11y', { day: label, value });
    return t('progress.calories.dayA11y', {
      day: label,
      value,
      target: format.count(day.targets.calories),
      status: t(`progress.calories.status.${bar.status}`),
    });
  };
  const tooltip = (day: NutritionHistoryDay) => {
    const label = format.date.weekdayDay(day.localDate);
    if (day.logCount === 0) return t('progress.calories.tooltipEmpty', { day: label });
    const value = format.count(day.totals.calories);
    return day.targets.calories > 0
      ? t('progress.calories.tooltip', { day: label, value, target: format.count(day.targets.calories) })
      : t('progress.calories.tooltipNoTarget', { day: label, value });
  };

  return (
    <SectionCard
      testID="progress-calories"
      title={t('progress.calories.title')}
      subtitle={t('progress.calories.subtitle')}
      info={<ProgressInfoButton name="progressCalories" />}
    >
      {selected && selectedIndex !== null ? (
        <ChartTooltip
          testID="progress-calories-tooltip"
          title={tooltip(selected)}
          hint={t('progress.calories.open')}
          onPress={() => onOpenDay(selected.localDate)}
          anchorX={layout.center(selectedIndex)}
          chartWidth={width}
        />
      ) : null}
      <View>
        <DailyBarsWithBand days={data} width={width} selectedIndex={selectedIndex} />
        <ChartTouchLayer
          testID="progress-calories-touch"
          count={days.length}
          selectedIndex={selectedIndex}
          indexAt={x => columnAt(x, days.length, width)}
          onSelect={index => setPicked(days[index]?.localDate ?? null)}
          onActivate={index => {
            const day = days[index];
            if (day) onOpenDay(day.localDate);
          }}
          accessibilityLabel={t('progress.calories.a11y')}
          accessibilityHint={t('progress.calories.a11yHint')}
          describe={describe}
        />
      </View>
      <View style={styles.axis} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {spreadIndexes(days.length, PROGRESS_AXIS_DATES).map(index => {
          const day = days[index];
          return day ? (
            <Text key={day.localDate} maxFontSizeMultiplier={1} style={[styles.axisLabel, { color: colors.text.secondary }]}>
              {format.date.dayMonth(day.localDate)}
            </Text>
          ) : null;
        })}
      </View>
      <ChartLegend
        items={[
          { key: 'inBand', label: t('progress.calories.status.inBand'), color: palette.inBand },
          { key: 'above', label: t('progress.calories.status.above'), color: palette.above },
          { key: 'below', label: t('progress.calories.status.below'), color: palette.below },
          { key: 'empty', label: t('progress.calories.status.empty'), color: palette.emptyStroke, shape: 'dashed' },
        ]}
      />
    </SectionCard>
  );
});

// ─── Macros ──────────────────────────────────────────────────────────────────

export const MacrosSection = memo(function MacrosSection({ days, width, format }: SectionProps & { days: readonly NutritionHistoryDay[] }) {
  const colors = useColors();
  const theme = useResolvedTheme();
  const { t } = useAppTranslation();
  const macros = useMemo(() => macroProgress(days), [days]);

  return (
    <SectionCard
      testID="progress-macros"
      title={t('progress.macros.title')}
      subtitle={t(`progress.macros.subtitle.${theme}`)}
      info={<ProgressInfoButton name="progressMacros" />}
    >
      {macros.map(({ macro, average, averageTarget, ratio, steps }) => {
        const name = t(`common.macros.${macro}`);
        const known = ratio !== null && average !== null && averageTarget !== null;
        const values = known
          ? { ratio: format.percent(ratio), average: format.count(average), target: format.count(averageTarget) }
          : null;
        return (
          <View
            key={macro}
            testID={`progress-macro-${macro}`}
            style={styles.macro}
            accessible
            accessibilityLabel={values ? t('progress.macros.a11y', { macro: name, ...values }) : `${name}. ${t('progress.macros.noData')}`}
          >
            <View style={styles.macroHeader}>
              <Text style={[styles.macroName, { color: colors.text.primary }]}>{name}</Text>
              <Text style={[styles.macroRatio, { color: colors.dataviz[macro] }]} maxFontSizeMultiplier={type.maxFontScale}>
                {values ? t('progress.macros.ratio', { ratio: values.ratio }) : t('progress.summary.noValue')}
              </Text>
            </View>
            <DayStrips steps={steps} width={width} />
            <Text style={[styles.detail, { color: colors.text.secondary }]}>
              {values ? t('progress.macros.detail', values) : t('progress.macros.noData')}
            </Text>
          </View>
        );
      })}
    </SectionCard>
  );
});

// ─── Constância ──────────────────────────────────────────────────────────────

/** Segunda a domingo de uma semana qualquer, para escrever os dias. */
function weekOf(monday: LocalDate): LocalDate[] {
  return Array.from({ length: DAYS_PER_WEEK }, (_, index) => addDays(monday, index));
}

export const ConstancySection = memo(function ConstancySection({
  calendar,
  width,
  format,
  onOpenDay,
  onUnlock,
  lockedHint,
}: SectionProps & OpenDayProps & { calendar: ConstancyCalendar; onUnlock: () => void; lockedHint: string }) {
  const colors = useColors();
  const palette = colors.dataviz;
  const theme = useResolvedTheme();
  const { t } = useAppTranslation();
  const [selected, setSelected] = useState<{ week: number; weekday: number } | null>(null);
  const { cells, lockedWeeks } = calendar;
  const { cell, gridHeight } = dotCalendarMetrics(width, cells.length);
  const example = useMemo(() => exampleDots(lockedWeeks), [lockedWeeks]);

  // Os dias tocáveis, em ordem: o leitor de tela anda por eles.
  const open = useMemo(
    () =>
      cells.flatMap((week, column) =>
        week.flatMap((value, weekday) => (typeof value === 'number' ? [{ week: column, weekday, level: value }] : [])),
      ),
    [cells],
  );
  const indexOf = (point: { week: number; weekday: number } | null) =>
    point ? open.findIndex(item => item.week === point.week && item.weekday === point.weekday) : -1;
  const selectedIndex = indexOf(selected);
  const text = (index: number, key: 'tooltip' | 'dayA11y') => {
    const item = open[index];
    if (!item) return '';
    return t(`progress.constancy.${key}`, {
      day: format.date.weekdayDayMonth(constancyDate(calendar, item.week, item.weekday)),
      level: t(`progress.constancy.levels.${item.level}`),
    });
  };
  const openIndex = (index: number) => {
    const item = open[index];
    if (item) onOpenDay(constancyDate(calendar, item.week, item.weekday));
  };

  return (
    <SectionCard
      testID="progress-constancy"
      title={t('progress.constancy.title')}
      subtitle={t(`progress.constancy.subtitle.${theme}`, { weeks: CONSTANCY_WEEKS })}
      info={<ProgressInfoButton name="progressConstancy" />}
    >
      <View>
        <DotCalendar
          cells={cells}
          width={width}
          weekdayLabels={weekOf(calendar.from).map(format.date.weekdayInitial)}
          monthLabels={monthStarts(calendar).map(({ week, date }) => ({ week, label: format.date.month(date) }))}
          selected={selectedIndex >= 0 ? selected : null}
        />
        <ChartTouchLayer
          testID="progress-constancy-touch"
          count={open.length}
          selectedIndex={selectedIndex >= 0 ? selectedIndex : null}
          indexAt={(x, y) => {
            const index = indexOf(dotCellAt(x, y, cell, cells.length));
            return index >= 0 ? index : null;
          }}
          onSelect={index => setSelected(open[index] ?? null)}
          onMiss={(x, y) => {
            const point = dotCellAt(x, y, cell, cells.length);
            if (point && cells[point.week]?.[point.weekday] === 'locked') onUnlock();
          }}
          onActivate={openIndex}
          accessibilityLabel={t('progress.constancy.a11y')}
          accessibilityHint={t('progress.calories.a11yHint')}
          describe={index => text(index, 'dayA11y')}
        />
        {lockedWeeks > 0 ? (
          <LockedOverlay
            testID="progress-constancy-locked"
            label={t('progress.locked.cta')}
            accessibilityHint={lockedHint}
            onPress={onUnlock}
            style={[styles.lockedWeeks, { width: cell * lockedWeeks, height: gridHeight }]}
          >
            <View style={styles.exampleShift}>
              <DotCalendar cells={example} width={dots.weekdayColumn + cell * lockedWeeks} weekdayLabels={[]} monthLabels={[]} />
            </View>
          </LockedOverlay>
        ) : null}
      </View>
      {selectedIndex >= 0 && selected ? (
        <ChartTooltip
          testID="progress-constancy-tooltip"
          title={text(selectedIndex, 'tooltip')}
          hint={t('progress.calories.open')}
          onPress={() => openIndex(selectedIndex)}
          anchorX={dots.weekdayColumn + cell * selected.week + cell / 2}
          chartWidth={width}
        />
      ) : null}
      <ChartLegend
        items={COMPLETENESS_LEVELS.map(level => ({
          key: String(level),
          size: legend.sizes[level],
          color: level === 0 ? palette.emptyStroke : palette.sequential[dots.steps[level]],
          shape: level === 0 ? ('ring' as const) : ('filled' as const),
          label: level === 0 || level === COMPLETENESS_LEVELS.length - 1 ? t(`progress.constancy.levels.${level}`) : undefined,
        }))}
      />
    </SectionCard>
  );
});

// ─── Ritmo das refeições ─────────────────────────────────────────────────────

function useHourLabels(format: ProgressFormat) {
  return useMemo(() => MEAL_RHYTHM_AXIS_HOURS.map(hour => ({ hour, label: format.date.hour(hour) })), [format]);
}

export const RhythmSection = memo(function RhythmSection({ rhythm, width, format }: SectionProps & { rhythm: MealRhythm }) {
  const colors = useColors();
  const { t } = useAppTranslation();
  const hourLabels = useHourLabels(format);
  const { peakHour } = rhythm;
  const time = (minutes: number | null) => (minutes === null ? t('progress.rhythm.noValue') : format.date.timeOfDay(minutes));

  return (
    <RhythmCard>
      {rhythm.sampleSize < MEAL_RHYTHM_MIN_SAMPLE || peakHour === null ? (
        <Text style={[styles.detail, { color: colors.text.secondary }]} testID="progress-rhythm-empty">
          {t('progress.rhythm.empty', { count: MEAL_RHYTHM_MIN_SAMPLE })}
        </Text>
      ) : (
        <>
          <RadialHeatmap
            cells={rhythm.cells}
            width={width}
            hourLabels={hourLabels}
            accessibilityLabel={t('progress.rhythm.a11y', { peak: format.date.hour(peakHour), sample: format.count(rhythm.sampleSize) })}
          >
            <Text style={[styles.peakHour, { color: colors.text.primary }]} maxFontSizeMultiplier={1} numberOfLines={1} adjustsFontSizeToFit>
              {format.date.hour(peakHour)}
            </Text>
            <Text style={[styles.peakLabel, { color: colors.text.secondary }]} maxFontSizeMultiplier={1}>
              {t('progress.rhythm.peak')}
            </Text>
          </RadialHeatmap>
          <StatRow>
            <StatTile value={time(rhythm.firstMealAvgMinutes)} label={t('progress.rhythm.firstMeal')} testID="progress-rhythm-first" />
            <StatTile value={time(rhythm.lastMealAvgMinutes)} label={t('progress.rhythm.lastMeal')} testID="progress-rhythm-last" />
          </StatRow>
        </>
      )}
    </RhythmCard>
  );
});

function RhythmCard({ children }: { children: ReactNode }) {
  const { t } = useAppTranslation();
  return (
    <SectionCard
      testID="progress-rhythm"
      title={t('progress.rhythm.title')}
      subtitle={t('progress.rhythm.subtitle')}
      info={<ProgressInfoButton name="progressRhythm" />}
    >
      {children}
    </SectionCard>
  );
}

// ─── Período bloqueado (grátis) ──────────────────────────────────────────────

/** O período do Pro no plano grátis: as mesmas seções, com desenho de exemplo. */
export const LockedPeriodSections = memo(function LockedPeriodSections({
  period,
  width,
  format,
  onUnlock,
  lockedHint,
}: SectionProps & { period: number; onUnlock: () => void; lockedHint: string }) {
  const { t } = useAppTranslation();
  const theme = useResolvedTheme();
  const hourLabels = useHourLabels(format);
  const example = useMemo(
    () => ({
      bars: exampleBars(period),
      strips: PROGRESS_MACROS.map((macro, index) => ({ macro, steps: exampleSteps(period, index) })),
      rhythm: exampleRhythm(),
    }),
    [period],
  );
  const overlay = (name: string, children: ReactNode) => (
    <LockedOverlay testID={`progress-locked-${name}`} label={t('progress.locked.cta')} accessibilityHint={lockedHint} onPress={onUnlock}>
      {children}
    </LockedOverlay>
  );
  return (
    <>
      <SectionCard title={t('progress.calories.title')} info={<ProgressInfoButton name="progressCalories" />}>
        {overlay('calories', <DailyBarsWithBand days={example.bars} width={width} animate={false} />)}
      </SectionCard>
      <SectionCard
        title={t('progress.macros.title')}
        subtitle={t(`progress.macros.subtitle.${theme}`)}
        info={<ProgressInfoButton name="progressMacros" />}
      >
        {overlay(
          'macros',
          <View style={styles.exampleStrips}>
            {example.strips.map(({ macro, steps }) => (
              <DayStrips key={macro} steps={steps} width={width} />
            ))}
          </View>,
        )}
      </SectionCard>
      <RhythmCard>{overlay('rhythm', <RadialHeatmap cells={example.rhythm} width={width} hourLabels={hourLabels} />)}</RhythmCard>
    </>
  );
});

const styles = StyleSheet.create({
  caption: { fontFamily: fonts.body, fontSize: fontSizes.sm, lineHeight: fontSizes.sm * lineHeights.normal },
  captionStrong: { fontFamily: fonts.body, fontWeight: fontWeights.bold },
  axis: { flexDirection: 'row', justifyContent: 'space-between' },
  axisLabel: { fontFamily: fonts.body, fontSize: type.axisSize },
  macro: { gap: spacing.sm },
  macroHeader: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: spacing.md },
  macroName: { flexShrink: 1, fontFamily: fonts.body, fontSize: fontSizes.md, fontWeight: fontWeights.medium },
  macroRatio: {
    fontFamily: fonts.display,
    fontSize: type.macroSize,
    lineHeight: type.macroLineHeight,
    fontWeight: fontWeights.bold,
    letterSpacing: type.macroLetterSpacing,
  },
  detail: { fontFamily: fonts.body, fontSize: fontSizes.sm, lineHeight: fontSizes.sm * lineHeights.normal },
  lockedWeeks: { position: 'absolute', top: 0, left: dots.weekdayColumn },
  exampleShift: { marginLeft: -dots.weekdayColumn },
  exampleStrips: { gap: spacing.lg },
  peakHour: { fontFamily: fonts.display, fontSize: type.statSize, lineHeight: type.statLineHeight, fontWeight: fontWeights.extrabold },
  peakLabel: { fontFamily: fonts.body, fontSize: type.axisSize, textAlign: 'center' },
});
