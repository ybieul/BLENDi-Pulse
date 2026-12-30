// CP-N4.4 — As seções do relatório semanal no redesign. Cada uma recebe o
// dado pronto (weeklyReportModel) e desenha com o kit. No grátis, as seções
// fora do resumo mostram um desenho de EXEMPLO sob o bloqueio: o servidor nem
// manda o dado delas.
import { memo, useMemo, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import {
  DAYS_PER_WEEK,
  dataviz,
  fontSizes,
  fonts,
  fontWeights,
  formatWeeklyHeadline,
  lineHeights,
  opacities,
  sizes,
  spacing,
  WEEKLY_REPORT_EXAMPLE,
  type LocalDate,
  type WeeklyReportBestDayResponse,
  type WeeklyReportDayResponse,
  type WeeklyReportDietMapResponse,
  type DietMapCellStatus,
} from '@blendi/shared';
import { AppIcon } from '../../components/surface/icons';

import { ChartTouchLayer } from '../../components/charts/ChartTouchLayer';
import { columnAt, columnLayout } from '../../components/charts/chartGeometry';
import { DietMapGrid, DietMapLegend, dietMapMetrics, nearestPartial, type DietMapGridRow } from '../../components/charts/DietMapGrid';
import { ProgressRing } from '../../components/charts/ProgressRing';
import { SegmentedRing } from '../../components/charts/SegmentedRing';
import { STACKED_MACROS, StackedMacroBars } from '../../components/charts/StackedMacroBars';
import { WaterDrops } from '../../components/charts/WaterDrops';
import { ChartLegend, ChartTooltip, LockedOverlay, SectionCard } from '../../components/dataviz';
import { RadialGlow } from '../../components/dataviz/RadialGlow';
import { WithInfo } from '../../components/ui/InfoButton';
import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';
import type { TranslationKey } from '../../locales/i18n';
import type { ProgressFormat } from '../progress/useProgressFormat';
import { EXAMPLE_GAMIFICATION, exampleDietMap, exampleSupplements, exampleWaterRatios } from './weeklyReportExample';
import { WeeklyReportInfoButton } from './weeklyReportInfo';
import {
  bestDayItems,
  lastLoggedIndex,
  stackedDaysOf,
  type BestDayItem,
  type CoverDelta,
  type CoverModel,
  type SupplementRing,
  type WaterModel,
} from './weeklyReportModel';

const { card, type, legend } = dataviz;
const { report } = dataviz;
const GRADIENT_START = { x: 0, y: 0 };
const GRADIENT_END = { x: 1, y: 1 };
/** Nomes genéricos do desenho de exemplo (nunca os da pessoa). */
const EXAMPLE_MEALS = [
  'weeklyReport.example.meal1',
  'weeklyReport.example.meal2',
  'weeklyReport.example.meal3',
  'weeklyReport.example.meal4',
] as const satisfies readonly TranslationKey[];
const EXAMPLE_SUPPLEMENTS = [
  'weeklyReport.example.supplement1',
  'weeklyReport.example.supplement2',
  'weeklyReport.example.supplement3',
] as const satisfies readonly TranslationKey[];

interface LockProps {
  /** Seção bloqueada (grátis): mostra o exemplo sob o convite. */
  locked: boolean;
  onUnlock: () => void;
}

function Locked({ children, onUnlock, testID }: { children: ReactNode; onUnlock: () => void; testID: string }) {
  const { t } = useAppTranslation();
  return (
    <LockedOverlay testID={testID} label={t('weeklyReport.locked')} accessibilityHint={t('weeklyReport.lockedHint')} onPress={onUnlock}>
      {children}
    </LockedOverlay>
  );
}

// ─── a) Capa ─────────────────────────────────────────────────────────────────

export const CoverSection = memo(function CoverSection({ cover, format }: { cover: CoverModel; format: ProgressFormat }) {
  const colors = useColors();
  const palette = colors.dataviz;
  const { t, locale } = useAppTranslation();
  const total = cover.segments?.length ?? DAYS_PER_WEEK;
  const headline =
    (cover.headline && formatWeeklyHeadline(cover.headline.key, cover.headline.params, locale, format.count)) ??
    t('weeklyReport.cover.legacyHeadline');
  const noValue = t('weeklyReport.cover.noValue');
  const tiles: CoverTile[] = [
    {
      key: 'kcal',
      value: cover.avgCalories === null ? noValue : format.count(cover.avgCalories),
      label: t('weeklyReport.cover.kcal'),
      spokenLabel: t('weeklyReport.cover.kcalA11y'),
      spokenValue: cover.avgCalories === null ? null : t('weeklyReport.cover.kcalValueA11y', { value: format.count(cover.avgCalories) }),
      delta: cover.deltas.calories,
    },
    cover.diet?.kind === 'followed'
      ? {
          key: 'diet',
          value: t('weeklyReport.cover.percent', { value: format.count(cover.diet.percent) }),
          label: t('weeklyReport.cover.diet'),
          spokenLabel: t('weeklyReport.cover.dietA11y'),
          spokenValue: t('weeklyReport.cover.percent', { value: format.count(cover.diet.percent) }),
          delta: cover.deltas.diet,
        }
      : {
          key: 'complete',
          value: cover.diet ? format.count(cover.diet.days) : noValue,
          label: t('weeklyReport.cover.complete', { count: cover.diet?.days ?? 0 }),
          spokenLabel: t('weeklyReport.cover.complete', { count: cover.diet?.days ?? 0 }),
          spokenValue: cover.diet ? format.count(cover.diet.days) : null,
        },
    {
      key: 'protein',
      value: cover.avgProtein === null ? noValue : t('weeklyReport.cover.grams', { value: format.count(cover.avgProtein) }),
      label: t('weeklyReport.cover.protein'),
      spokenLabel: t('weeklyReport.cover.proteinA11y'),
      spokenValue: cover.avgProtein === null ? null : t('weeklyReport.cover.gramsA11y', { value: format.count(cover.avgProtein) }),
      delta: cover.deltas.protein,
    },
    {
      key: 'xp',
      value: format.count(cover.xpEarned),
      label: t('weeklyReport.cover.xp'),
      spokenLabel: t('weeklyReport.cover.xpA11y'),
      spokenValue: format.count(cover.xpEarned),
      delta: cover.deltas.xp,
    },
  ];
  const deltaText = (delta: CoverDelta, spoken: boolean) => {
    if (delta.direction === 'equal') return t(spoken ? 'weeklyReport.cover.delta.equalA11y' : 'weeklyReport.cover.delta.equal');
    const amount = format.count(delta.magnitude);
    const value =
      delta.unit === 'points'
        ? t(spoken ? 'weeklyReport.cover.delta.pointsA11y' : 'weeklyReport.cover.delta.points', { value: amount })
        : t('weeklyReport.cover.percent', { value: amount });
    const key = delta.direction === 'up' ? 'up' : 'down';
    return t(spoken ? `weeklyReport.cover.delta.${key}A11y` : `weeklyReport.cover.delta.${key}`, { value });
  };
  const spokenTile = (tile: CoverTile) =>
    [
      `${tile.spokenLabel}: ${tile.spokenValue ?? t('weeklyReport.cover.noValueA11y')}`,
      ...(tile.delta ? [deltaText(tile.delta, true)] : []),
    ].join(', ');
  const textColor = { color: palette.reportHeroText };
  const secondary = { color: palette.reportHeroTextSecondary };

  return (
    <LinearGradient
      testID="weekly-cover"
      colors={palette.reportHeroGradient}
      start={GRADIENT_START}
      end={GRADIENT_END}
      style={[styles.hero, { borderColor: palette.heroBorder }]}
    >
      <RadialGlow glow={palette.reportHeroGlow} originX={report.glowOriginX} originY={report.glowOriginY} radius={report.glowRadius} />
      <WithInfo info={<WeeklyReportInfoButton name="weeklyCover" color={palette.reportHeroText} />}>
        <Text style={[styles.overline, secondary]} accessibilityRole="header">
          {t('weeklyReport.cover.overline')}
        </Text>
      </WithInfo>
      <View style={styles.heroRow}>
        <Text testID="weekly-headline" style={[styles.headline, textColor]} numberOfLines={report.headlineLines} maxFontSizeMultiplier={type.maxFontScale}>
          {headline}
        </Text>
        {cover.segments ? (
          <SegmentedRing
            testID="weekly-ring"
            segments={cover.segments}
            accessibilityLabel={t('weeklyReport.cover.ringA11y', { logged: cover.loggedDays, total })}
          >
            <Text style={[styles.ringValue, textColor]} maxFontSizeMultiplier={type.maxFontScale}>
              {t('weeklyReport.cover.ring', { logged: cover.loggedDays, total })}
            </Text>
            <Text style={[styles.ringCaption, secondary]} maxFontSizeMultiplier={type.maxFontScale}>
              {t('weeklyReport.cover.ringCaption')}
            </Text>
          </SegmentedRing>
        ) : null}
      </View>
      {cover.segments ? null : (
        <Text testID="weekly-logged" style={[styles.caption, secondary]}>
          {t('weeklyReport.cover.ringA11y', { logged: cover.loggedDays, total })}
        </Text>
      )}
      {[tiles.slice(0, 2), tiles.slice(2)].map((pair, rowIndex) => (
      <View key={rowIndex} style={styles.grid}>
        {pair.map(tile => (
          <View
            key={tile.key}
            testID={`weekly-tile-${tile.key}`}
            accessible
            accessibilityLabel={spokenTile(tile)}
            style={[styles.heroTile, { backgroundColor: palette.reportHeroTile, borderColor: palette.reportHeroTileBorder }]}
          >
            <Text style={[styles.tileValue, textColor]} numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={type.maxFontScale}>
              {tile.value}
            </Text>
            <Text style={[styles.tileLabel, secondary]} maxFontSizeMultiplier={type.maxFontScale}>
              {tile.label}
            </Text>
            {tile.delta ? (
              <CoverDeltaLine
                testID={`weekly-delta-${tile.key}`}
                delta={tile.delta}
                text={deltaText(tile.delta, false)}
                markColor={tile.delta.success ? palette.reportDeltaUpMark : palette.reportDeltaNeutral}
                textColor={tile.delta.success ? palette.reportDeltaUpText : palette.reportDeltaNeutral}
              />
            ) : null}
          </View>
        ))}
      </View>
      ))}
    </LinearGradient>
  );
});

interface CoverTile {
  key: string;
  value: string;
  label: string;
  /** Leitor de tela: "Proteína por dia: 132 gramas, subiu 8% em relação à semana passada". */
  spokenLabel: string;
  spokenValue: string | null;
  /** CP-N4.5 — comparação com a semana anterior (ausente = sem comparação). */
  delta?: CoverDelta;
}

/**
 * CP-N4.5 — "▲ 8% vs semana passada" sob o número. A seta (o primeiro sinal
 * do texto) leva a cor da marca; o resto, a cor do texto (decisão 1: subida
 * boa no verde, o resto neutro — nunca vermelho). O leitor de tela lê o bloco
 * inteiro, então a linha não é lida sozinha.
 */
function CoverDeltaLine({
  testID,
  delta,
  text,
  markColor,
  textColor,
}: {
  testID: string;
  delta: CoverDelta;
  text: string;
  markColor: string;
  textColor: string;
}) {
  const [mark, ...rest] = Array.from(text);
  return (
    <Text
      testID={testID}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.tileDelta, { color: textColor }]}
      numberOfLines={report.deltaLines}
      maxFontSizeMultiplier={type.maxFontScale}
    >
      <Text testID={`${testID}-${delta.direction}`} style={{ color: markColor }}>
        {mark}
      </Text>
      {rest.join('')}
    </Text>
  );
}

// ─── b) Nutrição por dia ─────────────────────────────────────────────────────

export const NutritionSection = memo(function NutritionSection({
  days,
  width,
  format,
  highlight,
  onOpenDay,
}: {
  days: readonly WeeklyReportDayResponse[];
  width: number;
  format: ProgressFormat;
  /** Dias com a letra em negrito (hoje e o melhor dia). */
  highlight: ReadonlySet<string>;
  onOpenDay: (date: LocalDate) => void;
}) {
  const colors = useColors();
  const palette = colors.dataviz;
  const { t } = useAppTranslation();
  const [picked, setPicked] = useState<number | null>(null);
  const data = useMemo(() => stackedDaysOf(days), [days]);
  const layout = columnLayout(days.length, width, report.stacked);
  const selectedIndex = picked ?? lastLoggedIndex(days);
  const selected = selectedIndex === null ? undefined : days[selectedIndex];
  const open = (index: number) => {
    const day = days[index];
    if (day) onOpenDay(day.localDate as LocalDate);
  };

  const describe = (index: number) => {
    const day = days[index];
    if (!day) return '';
    const label = format.date.weekdayDayMonth(day.localDate as LocalDate);
    if (!day.logged) return t('weeklyReport.nutrition.dayEmptyA11y', { day: label });
    const values = {
      day: label,
      value: format.count(day.calories),
      protein: format.count(day.protein),
      carbs: format.count(day.carbs),
      fat: format.count(day.fat),
    };
    const text =
      day.targets.calories > 0
        ? t('weeklyReport.nutrition.dayA11y', { ...values, target: format.count(day.targets.calories) })
        : t('weeklyReport.nutrition.dayNoTargetA11y', values);
    const noMacros = data[index]?.kcal?.noMacros ?? 0;
    return noMacros >= 1 ? `${text}. ${t('weeklyReport.nutrition.noMacrosA11y', { value: format.count(noMacros) })}` : text;
  };
  const tooltip = (day: WeeklyReportDayResponse) => {
    const label = format.date.weekdayDay(day.localDate as LocalDate);
    if (!day.logged) return t('weeklyReport.nutrition.tooltipEmpty', { day: label });
    const value = format.count(day.calories);
    return day.targets.calories > 0
      ? t('weeklyReport.nutrition.tooltip', { day: label, value, target: format.count(day.targets.calories) })
      : t('weeklyReport.nutrition.tooltipNoTarget', { day: label, value });
  };

  return (
    <SectionCard
      testID="weekly-nutrition"
      title={t('weeklyReport.nutrition.title')}
      subtitle={t('weeklyReport.nutrition.subtitle')}
      info={<WeeklyReportInfoButton name="weeklyNutrition" />}
    >
      {selected && selectedIndex !== null ? (
        <ChartTooltip
          testID="weekly-nutrition-tooltip"
          title={tooltip(selected)}
          hint={t('weeklyReport.nutrition.open')}
          onPress={() => open(selectedIndex)}
          anchorX={layout.center(selectedIndex)}
          chartWidth={width}
        />
      ) : null}
      <View>
        <StackedMacroBars days={data} width={width} selectedIndex={selectedIndex} />
        <ChartTouchLayer
          testID="weekly-nutrition-touch"
          count={days.length}
          selectedIndex={selectedIndex}
          indexAt={x => columnAt(x, days.length, width)}
          onSelect={setPicked}
          onActivate={open}
          accessibilityLabel={t('weeklyReport.nutrition.a11y')}
          accessibilityHint={t('weeklyReport.nutrition.a11yHint')}
          describe={describe}
        />
      </View>
      <WeekdayRow dates={days.map(day => day.localDate as LocalDate)} width={width} format={format} highlight={highlight} />
      <ChartLegend
        items={[
          ...STACKED_MACROS.map(macro => ({ key: macro, label: t(`common.macros.${macro}`), color: palette[macro] })),
          { key: 'noMacros', label: t('weeklyReport.nutrition.legendNoMacros'), color: palette.noMacros },
          { key: 'goal', label: t('weeklyReport.nutrition.legendGoal'), color: palette.goalTick, shape: 'ring' as const },
          { key: 'empty', label: t('weeklyReport.nutrition.legendEmpty'), color: palette.emptyStroke, shape: 'dashed' as const },
        ]}
      />
    </SectionCard>
  );
});

/** Letras dos dias sob as colunas (hoje e o melhor dia em negrito). */
function WeekdayRow({
  dates,
  width,
  format,
  highlight,
}: {
  dates: readonly LocalDate[];
  width: number;
  format: ProgressFormat;
  highlight: ReadonlySet<string>;
}) {
  const colors = useColors();
  const slot = dates.length > 0 ? width / dates.length : 0;
  return (
    <View style={styles.weekdays} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {dates.map(date => {
        const strong = highlight.has(date);
        return (
          <Text
            key={date}
            testID={strong ? `weekday-strong-${date}` : undefined}
            maxFontSizeMultiplier={type.maxFontScale}
            style={[
              styles.weekday,
              { width: slot, color: strong ? colors.text.primary : colors.text.secondary },
              strong && styles.weekdayStrong,
            ]}
          >
            {format.date.weekdayInitial(date)}
          </Text>
        );
      })}
    </View>
  );
}

// ─── c) Mapa da dieta ────────────────────────────────────────────────────────

const MAP_LEGEND: readonly DietMapCellStatus[] = ['eaten', 'partial', 'deviated', 'skipped', 'unmarked', 'noDiet'];

export const DietMapSection = memo(function DietMapSection({
  map,
  dates,
  width,
  format,
  locked,
  onUnlock,
}: LockProps & {
  map: WeeklyReportDietMapResponse | null | undefined;
  dates: readonly LocalDate[];
  width: number;
  format: ProgressFormat;
}) {
  const colors = useColors();
  const { t } = useAppTranslation();
  const statusText = (status: DietMapCellStatus, fraction?: number) =>
    status === 'partial'
      ? t('weeklyReport.dietMap.status.partialFraction', { fraction: t(`weeklyReport.dietMap.fraction.${nearestPartial(fraction).name}`) })
      : t(`weeklyReport.dietMap.status.${status}`);

  const rows = useMemo<DietMapGridRow[]>(() => {
    if (locked || !map) {
      return exampleDietMap(position => t(EXAMPLE_MEALS[(position - 1) % EXAMPLE_MEALS.length] ?? EXAMPLE_MEALS[0]));
    }
    return map.meals.map((meal, rowIndex) => ({
      key: meal.id,
      label: meal.name,
      cells: (map.cells[rowIndex] ?? []).map((cell, column) => ({
        status: cell.status,
        fraction: cell.fraction,
        accessibilityLabel: t('weeklyReport.dietMap.cellA11y', {
          meal: meal.name,
          day: dates[column] ? format.date.weekdayLong(dates[column]) : '',
          status: statusText(cell.status, cell.fraction),
        }),
      })),
    }));
    // statusText só depende de t.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dates, format, locked, map, t]);

  const { label, cell } = dietMapMetrics(width, DAYS_PER_WEEK);
  const grid = <DietMapGrid rows={rows} width={width} testID={locked ? 'diet-map-example' : 'diet-map'} />;
  const percent = map?.adherence.followedPercent ?? null;

  return (
    <SectionCard
      testID="weekly-diet-map"
      title={t('weeklyReport.dietMap.title')}
      subtitle={t('weeklyReport.dietMap.subtitle')}
      info={<WeeklyReportInfoButton name="weeklyDietMap" />}
    >
      {locked ? (
        <Locked testID="weekly-diet-map-locked" onUnlock={onUnlock}>
          {grid}
        </Locked>
      ) : (
        <>
          <View style={[styles.mapHeader, { paddingLeft: label + report.map.gap, gap: report.map.gap }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            {dates.map(date => (
              <Text key={date} style={[styles.weekday, { width: cell, color: colors.text.secondary }]} maxFontSizeMultiplier={type.maxFontScale}>
                {format.date.weekdayInitial(date)}
              </Text>
            ))}
          </View>
          {grid}
          <Text testID="weekly-diet-followed" style={[styles.caption, { color: colors.text.primary }]}>
            {percent === null
              ? t('weeklyReport.dietMap.followedNone')
              : t('weeklyReport.dietMap.followed', { percent: format.count(percent) })}
          </Text>
        </>
      )}
      <DietMapLegend
        items={MAP_LEGEND.map(status => ({
          status,
          label: t(`weeklyReport.dietMap.status.${status}`),
          ...(status === 'partial' && { fraction: WEEKLY_REPORT_EXAMPLE.partialFraction }),
        }))}
      />
    </SectionCard>
  );
});

// ─── d) Melhor dia ───────────────────────────────────────────────────────────

export const BestDaySection = memo(function BestDaySection({
  best,
  exampleDate,
  format,
  locked,
  onUnlock,
}: LockProps & { best: WeeklyReportBestDayResponse | null; exampleDate: LocalDate; format: ProgressFormat }) {
  const { t } = useAppTranslation();
  const reasonText = (items: BestDayItem[]) => {
    const parts = items.map(item => {
      switch (item.kind) {
        case 'meals':
          return t('weeklyReport.bestDay.meals', { followed: item.followed, planned: item.planned });
        case 'calories':
          return t('weeklyReport.bestDay.calories');
        case 'protein':
          return t('weeklyReport.bestDay.protein', { grams: format.count(item.grams) });
        default: {
          const water = format.water(item.ml);
          return t('weeklyReport.bestDay.water', { value: t('progress.water.volume', water) });
        }
      }
    });
    if (parts.length <= 1) return parts.join('');
    return `${parts.slice(0, -1).join(t('weeklyReport.bestDay.separator'))}${t('weeklyReport.bestDay.lastSeparator')}${parts[parts.length - 1]}`;
  };

  const content = (date: LocalDate, goals: number, reason: string) => (
    <BestDayCard date={date} goals={goals} reason={reason} format={format} />
  );

  if (!locked && !best) return null;
  return (
    <SectionCard testID="weekly-best-day" title={t('weeklyReport.bestDay.title')} info={<WeeklyReportInfoButton name="weeklyBestDay" />}>
      {locked || !best ? (
        <Locked testID="weekly-best-day-locked" onUnlock={onUnlock}>
          {content(exampleDate, EXAMPLE_GAMIFICATION.bestDayGoals, t('weeklyReport.example.bestDay'))}
        </Locked>
      ) : (
        content(best.localDate as LocalDate, best.goalsHit, reasonText(bestDayItems(best)))
      )}
    </SectionCard>
  );
});

function BestDayCard({ date, goals, reason, format }: { date: LocalDate; goals: number; reason: string; format: ProgressFormat }) {
  const colors = useColors();
  const palette = colors.dataviz;
  const { t } = useAppTranslation();
  const goalsText = t('weeklyReport.bestDay.goals', { count: goals });
  return (
    <View
      testID="weekly-best-day-card"
      accessible
      accessibilityLabel={t('weeklyReport.bestDay.a11y', { day: format.date.weekdayLong(date), goals: goalsText, reason })}
      style={[styles.bestDay, { borderColor: palette.bestDayBorder }]}
    >
      <View style={[styles.bestDayBlock, { backgroundColor: palette.pillSelected }]}>
        <Text style={[styles.bestDayWeekday, { color: palette.pillSelectedText }]} maxFontSizeMultiplier={type.maxFontScale}>
          {format.date.weekdayShort(date)}
        </Text>
        <Text style={[styles.bestDayNumber, { color: palette.pillSelectedText }]} maxFontSizeMultiplier={type.maxFontScale}>
          {format.date.dayOfMonth(date)}
        </Text>
      </View>
      <View style={styles.bestDayText}>
        <Text style={[styles.bestDayGoals, { color: colors.text.primary }]}>{goalsText}</Text>
        <Text testID="weekly-best-day-reason" style={[styles.caption, { color: colors.text.secondary }]}>
          {reason}
        </Text>
      </View>
    </View>
  );
}

// ─── e) Água ─────────────────────────────────────────────────────────────────

export const WaterSection = memo(function WaterSection({
  water,
  width,
  format,
  locked,
  onUnlock,
}: LockProps & { water: WaterModel | null; width: number; format: ProgressFormat }) {
  const colors = useColors();
  const { t } = useAppTranslation();
  if (!locked && !water) return null;
  const volume = (ml: number) => t('progress.water.volume', format.water(ml));
  const summary =
    locked || !water
      ? t('weeklyReport.example.water')
      : water.goalMl === null
        ? t('weeklyReport.water.summaryNoGoal', { avg: volume(water.avgMl) })
        : t('weeklyReport.water.summary', { days: water.goalDays, total: water.ratios.length, goal: volume(water.goalMl), avg: volume(water.avgMl) });
  const drops = <WaterDrops ratios={locked || !water ? exampleWaterRatios() : water.ratios} width={width} />;
  return (
    <SectionCard testID="weekly-water" title={t('weeklyReport.water.title')} info={<WeeklyReportInfoButton name="weeklyWater" />}>
      {locked ? (
        <Locked testID="weekly-water-locked" onUnlock={onUnlock}>
          {drops}
        </Locked>
      ) : (
        <View accessible accessibilityLabel={t('weeklyReport.water.a11y', { summary })}>
          {drops}
        </View>
      )}
      {locked ? null : (
        <Text testID="weekly-water-summary" style={[styles.caption, { color: colors.text.primary }]}>
          {summary}
        </Text>
      )}
    </SectionCard>
  );
});

// ─── f) Suplementos ──────────────────────────────────────────────────────────

export const SupplementsSection = memo(function SupplementsSection({
  rings,
  width,
  format,
  locked,
  onUnlock,
}: LockProps & { rings: readonly SupplementRing[]; width: number; format: ProgressFormat }) {
  const { t } = useAppTranslation();
  if (!locked && rings.length === 0) return null;
  const items = locked
    ? exampleSupplements(position => t(EXAMPLE_SUPPLEMENTS[(position - 1) % EXAMPLE_SUPPLEMENTS.length] ?? EXAMPLE_SUPPLEMENTS[0]))
    : rings;
  const grid = <RingGrid rings={items} width={width} format={format} />;
  return (
    <SectionCard
      testID="weekly-supplements"
      title={t('weeklyReport.supplements.title')}
      subtitle={t('weeklyReport.supplements.subtitle')}
      info={<WeeklyReportInfoButton name="weeklySupplements" />}
    >
      {locked ? (
        <Locked testID="weekly-supplements-locked" onUnlock={onUnlock}>
          {grid}
        </Locked>
      ) : (
        grid
      )}
    </SectionCard>
  );
});

function RingGrid({ rings, width, format }: { rings: readonly SupplementRing[]; width: number; format: ProgressFormat }) {
  const colors = useColors();
  const { t } = useAppTranslation();
  const column = width / report.smallRing.columns;
  return (
    <View style={styles.rings}>
      {rings.map(ring => (
        <View
          key={ring.id}
          testID={`weekly-supplement-${ring.id}`}
          style={[styles.ringCell, { width: column }]}
          accessible
          accessibilityLabel={t('weeklyReport.supplements.a11y', { name: ring.name, taken: ring.taken, eligible: ring.eligible })}
        >
          <ProgressRing ratio={ring.ratio}>
            <Text style={[styles.ringSmallValue, { color: colors.text.primary }]} maxFontSizeMultiplier={type.maxFontScale}>
              {t('weeklyReport.supplements.value', { taken: format.count(ring.taken), eligible: format.count(ring.eligible) })}
            </Text>
          </ProgressRing>
          <Text style={[styles.ringName, { color: colors.text.secondary }]} numberOfLines={2}>
            {ring.name}
          </Text>
        </View>
      ))}
    </View>
  );
}

// ─── g) Streak e XP ──────────────────────────────────────────────────────────

export const GamificationSection = memo(function GamificationSection({
  gamification,
  format,
  locked,
  onUnlock,
}: LockProps & {
  gamification: { currentStreak: number; xpEarned: number; currentLevel: number; missionsCompleted: number };
  format: ProgressFormat;
}) {
  const colors = useColors();
  const palette = colors.dataviz;
  const { t } = useAppTranslation();
  const values = locked
    ? { streak: EXAMPLE_GAMIFICATION.streak, xp: EXAMPLE_GAMIFICATION.xp, level: EXAMPLE_GAMIFICATION.level, missions: EXAMPLE_GAMIFICATION.missions }
    : { streak: gamification.currentStreak, xp: gamification.xpEarned, level: gamification.currentLevel, missions: gamification.missionsCompleted };
  const blocks = [
    { key: 'streak', value: format.count(values.streak), label: t('weeklyReport.gamification.streak', { count: values.streak }), color: palette.carbs },
    { key: 'xp', value: t('weeklyReport.gamification.xp', { value: format.count(values.xp) }), label: t('weeklyReport.gamification.level', { level: values.level }), color: palette.protein },
    { key: 'missions', value: format.count(values.missions), label: t('weeklyReport.gamification.missions', { count: values.missions }), color: palette.fat },
  ];
  const row = (
    <View style={styles.blocks}>
      {blocks.map(block => (
        <View
          key={block.key}
          testID={`weekly-gamification-${block.key}`}
          accessible
          accessibilityLabel={`${block.value} ${block.label}`}
          style={[styles.block, { backgroundColor: palette.tile, borderColor: palette.tileBorder }]}
        >
          <Text style={[styles.blockValue, { color: block.color }]} numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={type.maxFontScale}>
            {block.value}
          </Text>
          <Text style={[styles.tileLabel, { color: colors.text.secondary }]} maxFontSizeMultiplier={type.maxFontScale}>
            {block.label}
          </Text>
        </View>
      ))}
    </View>
  );
  return (
    <SectionCard testID="weekly-gamification" title={t('weeklyReport.gamification.title')} info={<WeeklyReportInfoButton name="weeklyGamification" />}>
      {locked ? (
        <Locked testID="weekly-gamification-locked" onUnlock={onUnlock}>
          {row}
        </Locked>
      ) : (
        row
      )}
    </SectionCard>
  );
});

// ─── h) Compartilhar ─────────────────────────────────────────────────────────

export function ShareSection({ isPro, busy, onShare }: { isPro: boolean; busy: boolean; onShare: () => void }) {
  const colors = useColors();
  const palette = colors.dataviz;
  const { t } = useAppTranslation();
  return (
    <View style={styles.share}>
      <Pressable
        testID="weekly-share"
        accessibilityRole="button"
        accessibilityLabel={isPro ? t('weeklyReport.shareWeek') : t('weeklyReport.shareLockedA11y')}
        accessibilityState={{ disabled: busy, busy }}
        disabled={busy}
        onPress={onShare}
        style={({ pressed }) => [styles.cta, { backgroundColor: palette.ctaBackground }, (pressed || busy) && styles.pressed]}
      >
        {isPro ? null : <AppIcon testID="weekly-share-lock" name="lock" size={sizes.iconSm} color={palette.ctaText} />}
        <Text style={[styles.ctaText, { color: palette.ctaText }]}>{t('weeklyReport.shareWeek')}</Text>
      </Pressable>
      <Text style={[styles.shareNote, { color: colors.text.secondary }]}>{t('weeklyReport.shareNote')}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  hero: { borderRadius: card.radius, borderWidth: sizes.hairline, padding: card.padding, gap: card.gap, overflow: 'hidden' },
  overline: {
    fontFamily: fonts.body,
    fontSize: fontSizes.xs,
    fontWeight: fontWeights.bold,
    letterSpacing: type.overlineLetterSpacing,
    textTransform: 'uppercase',
  },
  heroRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.lg },
  headline: {
    flex: 1,
    fontFamily: fonts.display,
    fontSize: report.headlineSize,
    lineHeight: report.headlineLineHeight,
    fontWeight: fontWeights.extrabold,
  },
  ringValue: { fontFamily: fonts.display, fontSize: report.ring.labelSize, lineHeight: report.ring.labelLineHeight, fontWeight: fontWeights.bold },
  ringCaption: { fontFamily: fonts.body, fontSize: fontSizes.xs },
  grid: { flexDirection: 'row', gap: spacing.md },
  heroTile: {
    flex: 1,
    minHeight: card.tileMinHeight,
    justifyContent: 'center',
    gap: spacing.xs,
    padding: spacing.lg,
    borderRadius: card.tileRadius,
    borderWidth: sizes.hairline,
  },
  tileValue: { fontFamily: fonts.display, fontSize: type.statSize, lineHeight: type.statLineHeight, fontWeight: fontWeights.bold },
  tileLabel: { fontFamily: fonts.body, fontSize: fontSizes.xs },
  tileDelta: { fontFamily: fonts.body, fontSize: fontSizes.xs, lineHeight: fontSizes.xs * lineHeights.snug, fontWeight: fontWeights.bold },
  caption: { fontFamily: fonts.body, fontSize: fontSizes.sm, lineHeight: fontSizes.sm * lineHeights.normal },
  weekdays: { flexDirection: 'row' },
  weekday: { fontFamily: fonts.body, fontSize: type.axisSize, lineHeight: type.axisLineHeight, textAlign: 'center' },
  weekdayStrong: { fontFamily: fonts.body, fontWeight: fontWeights.bold },
  mapHeader: { flexDirection: 'row' },
  bestDay: { flexDirection: 'row', alignItems: 'center', gap: spacing.lg, padding: spacing.lg, borderRadius: card.tileRadius, borderWidth: sizes.hairline },
  bestDayBlock: {
    width: report.bestDay.block,
    height: report.bestDay.block,
    borderRadius: card.tileRadius,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bestDayWeekday: { fontFamily: fonts.body, fontSize: fontSizes.xs, fontWeight: fontWeights.bold, textTransform: 'uppercase' },
  bestDayNumber: { fontFamily: fonts.display, fontSize: report.bestDay.daySize, lineHeight: report.bestDay.dayLineHeight, fontWeight: fontWeights.extrabold },
  bestDayText: { flex: 1, gap: spacing.xs },
  bestDayGoals: { fontFamily: fonts.body, fontSize: fontSizes.md, fontWeight: fontWeights.bold },
  rings: { flexDirection: 'row', flexWrap: 'wrap', rowGap: spacing.lg },
  ringCell: { alignItems: 'center', gap: spacing.sm },
  ringSmallValue: { fontFamily: fonts.body, fontSize: legend.sizes[legend.sizes.length - 1], fontWeight: fontWeights.bold },
  ringName: { fontFamily: fonts.body, fontSize: fontSizes.xs, textAlign: 'center' },
  blocks: { flexDirection: 'row', gap: spacing.md },
  block: {
    flex: 1,
    minHeight: card.tileMinHeight,
    justifyContent: 'center',
    gap: spacing.xs,
    padding: spacing.lg,
    borderRadius: card.tileRadius,
    borderWidth: sizes.hairline,
  },
  blockValue: { fontFamily: fonts.display, fontSize: type.statSize, lineHeight: type.statLineHeight, fontWeight: fontWeights.bold },
  share: { gap: spacing.md, alignItems: 'stretch' },
  cta: {
    minHeight: report.cta.height,
    borderRadius: card.tileRadius,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.xl,
  },
  ctaText: { fontFamily: fonts.display, fontSize: fontSizes.md, fontWeight: fontWeights.bold },
  shareNote: { fontFamily: fonts.body, fontSize: fontSizes.xs, textAlign: 'center' },
  pressed: { opacity: opacities.pressed },
});
