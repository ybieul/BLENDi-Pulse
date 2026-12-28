// CP-N4.2 — Minha dieta, Água e Suplementos no Progresso (depois do Ritmo).
// Cada seção recebe o dado pronto (progressModel / API) e desenha com o kit.
import { memo, useMemo, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Pressable, StyleSheet, Text, View } from 'react-native';
import {
  DIET_ADHERENCE_SLICES,
  PERCENT_SCALE,
  PROGRESS_AXIS_DATES,
  PROGRESS_EXAMPLE_N42,
  SUPPLEMENT_DAY_STATES,
  dataviz,
  fontSizes,
  fonts,
  fontWeights,
  lineHeights,
  spacing,
  type DietAdherenceSlice,
  type DietAdherenceSummaryResponse,
  type LocalDate,
  type LocalDateSpan,
  type NutritionHistoryDay,
  type SupplementSeriesResponse,
} from '@blendi/shared';

import { CapsuleColumns, type CapsuleDay } from '../../components/charts/CapsuleColumns';
import { ChartTouchLayer } from '../../components/charts/ChartTouchLayer';
import { columnAt, columnLayout, spreadIndexes } from '../../components/charts/chartGeometry';
import { DonutChart, type DonutSlice } from '../../components/charts/DonutChart';
import { DoseDots } from '../../components/charts/DoseDots';
import { GradientMeter, SplitMeter } from '../../components/charts/MeterBars';
import { ChartLegend, ChartTooltip, LegendMark, LockedOverlay, SectionCard, type ChartLegendItem } from '../../components/dataviz';
import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';
import { ProgressInfoButton } from './progressInfo';
import { dietSlices, partialPortions, waterView, type DietSliceView } from './progressModel';
import type { ProgressFormat } from './useProgressFormat';

const { donut, type, waterHero } = dataviz;
const PORTION_KEYS = ['quarter', 'half', 'threeQuarters'] as const;

interface SectionProps {
  width: number;
  format: ProgressFormat;
}

function announce(text: string): void {
  AccessibilityInfo.announceForAccessibility(text);
}

function useSliceStyle() {
  const { dataviz: palette } = useColors();
  return useMemo(() => {
    const color: Record<DietAdherenceSlice, string> = {
      eaten: palette.dietEaten,
      partial: palette.dietPartial,
      deviated: palette.dietDeviated,
      skipped: palette.dietSkippedStripe,
      unmarked: palette.dietUnmarked,
    };
    return {
      color,
      /** "Pulei" é listrado (a diferença não fica só na cor). */
      base: (slice: DietAdherenceSlice) => (slice === 'skipped' ? palette.dietSkippedBase : undefined),
    };
  }, [palette]);
}

// ─── Minha dieta ─────────────────────────────────────────────────────────────

export interface DietSectionProps extends SectionProps {
  adherence: DietAdherenceSummaryResponse | undefined;
  /** % das kcal que vieram de blends; null/undefined sem blend (o bloco some). */
  blendShare: number | null | undefined;
  onOpenDiet: () => void;
}

export const DietSection = memo(function DietSection({ adherence, blendShare, width, format, onOpenDiet }: DietSectionProps) {
  const colors = useColors();
  const { t } = useAppTranslation();
  const followed = adherence && adherence.planned > 0 && adherence.followedPercent !== null ? adherence : null;

  return (
    <SectionCard
      testID="progress-diet"
      title={t('progress.diet.title')}
      subtitle={followed ? t('progress.diet.subtitle') : undefined}
      info={<ProgressInfoButton name="progressDiet" />}
    >
      {followed ? (
        <DietAdherenceBody adherence={followed} width={width} format={format} />
      ) : (
        <View style={styles.invite} testID={adherence ? 'progress-diet-goals-only' : 'progress-diet-invite'}>
          <Text style={[styles.detail, { color: colors.text.secondary }]}>
            {t(adherence ? 'progress.diet.goalsOnly' : 'progress.diet.invite')}
          </Text>
          <Pressable accessibilityRole="button" onPress={onOpenDiet} testID="progress-diet-open" hitSlop={spacing.md}>
            <Text style={[styles.link, { color: colors.brand.pulse }]}>
              {t(adherence ? 'progress.diet.openMeals' : 'progress.diet.openDiet')}
            </Text>
          </Pressable>
        </View>
      )}
      {typeof blendShare === 'number' ? <BlendShareBlock share={blendShare} width={width} format={format} /> : null}
    </SectionCard>
  );
});

function DietAdherenceBody({ adherence, width, format }: SectionProps & { adherence: DietAdherenceSummaryResponse }) {
  const colors = useColors();
  const { t } = useAppTranslation();
  const style = useSliceStyle();
  const [selected, setSelected] = useState<DietAdherenceSlice | null>(null);
  const [selectedMeal, setSelectedMeal] = useState<string | null>(null);
  const slices = useMemo(() => dietSlices(adherence), [adherence]);
  const portions = useMemo(() => partialPortions(adherence), [adherence]);
  const size = Math.min(donut.maxSize, width * donut.widthShare);
  const followedPercent = format.percent((adherence.followedPercent ?? 0) / PERCENT_SCALE);

  const sliceText = (view: DietSliceView) =>
    t('progress.diet.sliceA11y', {
      name: t(`progress.diet.slices.${view.slice}`),
      percent: format.percent(view.share),
      count: view.count,
    });
  const pickSlice = (key: string) => {
    const view = slices.find(item => item.slice === key);
    if (!view) return;
    setSelected(current => (current === view.slice ? null : view.slice));
    announce(sliceText(view));
  };
  const donutSlices: DonutSlice[] = slices.map(view => ({
    key: view.slice,
    value: view.count,
    color: style.color[view.slice],
    stripedBase: style.base(view.slice),
  }));

  return (
    <>
      <View style={styles.donutRow}>
        <DonutChart
          testID="progress-diet-donut"
          slices={donutSlices}
          size={size}
          selectedKey={selected}
          onSelect={pickSlice}
          accessibilityLabel={t('progress.diet.donutA11y', { percent: followedPercent, planned: adherence.planned })}
        >
          <Text style={[styles.donutValue, { color: colors.text.primary }]} maxFontSizeMultiplier={type.maxFontScale} numberOfLines={1} adjustsFontSizeToFit>
            {t('progress.diet.percent', { value: followedPercent })}
          </Text>
          <Text style={[styles.donutLabel, { color: colors.text.secondary }]} maxFontSizeMultiplier={type.maxFontScale}>
            {t('progress.diet.followed')}
          </Text>
        </DonutChart>
        <View style={styles.sliceList}>
          {slices.map(view => (
            <Pressable
              key={view.slice}
              testID={`progress-diet-slice-${view.slice}`}
              accessibilityRole="button"
              accessibilityState={{ selected: selected === view.slice }}
              accessibilityLabel={sliceText(view)}
              onPress={() => pickSlice(view.slice)}
              style={[styles.sliceRow, selected === view.slice && { backgroundColor: colors.dataviz.band }]}
            >
              <LegendMark
                color={style.color[view.slice]}
                shape={view.slice === 'skipped' ? 'striped' : 'filled'}
                base={style.base(view.slice)}
              />
              <View style={styles.sliceTexts}>
                <Text style={[styles.sliceName, { color: colors.text.primary }]} numberOfLines={1}>
                  {t(`progress.diet.slices.${view.slice}`)}
                </Text>
                {view.slice === 'partial' && portions.length > 0 ? (
                  <Text style={[styles.sliceDetail, { color: colors.text.secondary }]} numberOfLines={1}>
                    {portions
                      .map(({ index, count }) => t('progress.diet.portion', { portion: t(`progress.diet.portions.${PORTION_KEYS[index] ?? 'half'}`), count }))
                      .join(t('progress.summary.separator'))}
                  </Text>
                ) : null}
              </View>
              <Text style={[styles.slicePercent, { color: colors.text.primary }]}>
                {t('progress.diet.percent', { value: format.percent(view.share) })}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>

      <View style={styles.block}>
        <Text style={[styles.blockTitle, { color: colors.text.primary }]} accessibilityRole="header">
          {t('progress.diet.byMeal')}
        </Text>
        {adherence.byMeal.map(meal => {
          const ratio = meal.percent === null ? 0 : meal.percent / PERCENT_SCALE;
          const label = t('progress.diet.mealA11y', {
            name: meal.name,
            percent: format.percent(ratio),
            followed: meal.followed,
            planned: meal.planned,
          });
          return (
            <Pressable
              key={meal.mealId}
              testID={`progress-diet-meal-${meal.mealId}`}
              accessibilityRole="button"
              accessibilityState={{ selected: selectedMeal === meal.mealId }}
              accessibilityLabel={label}
              onPress={() => {
                setSelectedMeal(current => (current === meal.mealId ? null : meal.mealId));
                announce(label);
              }}
              style={[styles.mealRow, selectedMeal === meal.mealId && { backgroundColor: colors.dataviz.band }]}
            >
              <View style={styles.mealHeader}>
                <Text style={[styles.mealName, { color: colors.text.primary }]} numberOfLines={1}>
                  {meal.name}
                </Text>
                <Text style={[styles.mealPercent, { color: colors.text.primary }]}>
                  {meal.percent === null ? t('progress.summary.noValue') : t('progress.diet.percent', { value: format.percent(ratio) })}
                </Text>
              </View>
              <GradientMeter ratio={ratio} width={width} />
              {selectedMeal === meal.mealId ? (
                <Text style={[styles.sliceDetail, { color: colors.text.secondary }]}>
                  {t('progress.diet.mealDetail', { followed: meal.followed, planned: meal.planned })}
                </Text>
              ) : null}
            </Pressable>
          );
        })}
        {adherence.orphanMarks + adherence.offDayTypeMarks > 0 ? (
          <Text style={[styles.sliceDetail, { color: colors.text.secondary }]} testID="progress-diet-outside">
            {t('progress.diet.outside', { count: adherence.orphanMarks + adherence.offDayTypeMarks })}
          </Text>
        ) : null}
      </View>
    </>
  );
}

function BlendShareBlock({ share, width, format }: SectionProps & { share: number }) {
  const colors = useColors();
  const palette = colors.dataviz;
  const { t } = useAppTranslation();
  const ratio = share / PERCENT_SCALE;
  const percent = format.percent(ratio);
  const legend: ChartLegendItem[] = [
    { key: 'meals', label: t('progress.diet.blendShare.meals'), color: palette.shareMeals },
    { key: 'blends', label: t('progress.diet.blendShare.blends'), color: palette.shareBlendStripe, shape: 'striped', base: palette.progressTrack },
  ];
  return (
    <View style={styles.block} testID="progress-diet-blends" accessible accessibilityLabel={t('progress.diet.blendShare.a11y', { percent })}>
      <View style={styles.mealHeader}>
        <Text style={[styles.blockTitle, { color: colors.text.primary }]}>{t('progress.diet.blendShare.title')}</Text>
        <Text style={[styles.mealPercent, { color: colors.text.primary }]}>{t('progress.diet.percent', { value: percent })}</Text>
      </View>
      <SplitMeter share={ratio} width={width} />
      <ChartLegend items={legend} />
    </View>
  );
}

// ─── Água ────────────────────────────────────────────────────────────────────

export interface WaterSectionProps extends SectionProps {
  days: readonly NutritionHistoryDay[];
  today: LocalDate;
  onOpenDay: (date: LocalDate) => void;
}

export const WaterSection = memo(function WaterSection({ days, today, width, format, onOpenDay }: WaterSectionProps) {
  const colors = useColors();
  const palette = colors.dataviz;
  const { t } = useAppTranslation();
  const water = useMemo(() => waterView(days, today), [days, today]);
  const [picked, setPicked] = useState<LocalDate | null>(null);
  const pickedIndex = picked === null ? -1 : water.days.findIndex(day => day.localDate === picked);
  const selectedIndex = pickedIndex >= 0 ? pickedIndex : null;
  const selected = selectedIndex === null ? undefined : water.days[selectedIndex];
  const layout = columnLayout(water.days.length, width, dataviz.capsules);

  const volume = (ml: number) => {
    const { value, unit } = format.water(ml);
    return t('progress.water.volume', { value, unit });
  };
  const hero = water.averageMl === null ? null : format.water(water.averageMl);
  const target = water.targetLineMl === null ? null : volume(water.targetLineMl);
  const line = [
    t('progress.water.perDay'),
    target ? t(water.targetVaries ? 'progress.water.targetAverage' : 'progress.water.target', { target }) : null,
    t('progress.water.goalDays', { count: water.goalDays }),
  ]
    .filter(Boolean)
    .join(t('progress.summary.separator'));

  const describe = (index: number) => {
    const day = water.days[index];
    if (!day) return '';
    const label = format.date.weekdayDayMonth(day.localDate);
    if (day.value <= 0) return t('progress.water.dayEmptyA11y', { day: label });
    return t(day.targetMl > 0 ? 'progress.water.dayA11y' : 'progress.water.dayNoTargetA11y', {
      day: label,
      value: volume(day.value),
      target: volume(day.targetMl),
      status: t(day.hit ? 'progress.water.hit' : 'progress.water.below'),
    });
  };
  const tooltip = (day: (typeof water.days)[number]) => {
    const label = format.date.weekdayDay(day.localDate);
    if (day.value <= 0) return t('progress.water.tooltipEmpty', { day: label });
    return day.targetMl > 0
      ? t('progress.water.tooltip', { day: label, value: volume(day.value), target: volume(day.targetMl) })
      : t('progress.water.tooltipNoTarget', { day: label, value: volume(day.value) });
  };

  return (
    <SectionCard testID="progress-water" title={t('progress.water.title')} info={<ProgressInfoButton name="progressWater" />}>
      <View
        accessible
        accessibilityLabel={
          hero ? t('progress.water.heroA11y', { value: volume(water.averageMl ?? 0), line }) : t('progress.water.empty')
        }
        testID="progress-water-hero"
      >
        <Text style={[styles.waterHero, { color: colors.text.primary }]} numberOfLines={1} maxFontSizeMultiplier={type.maxFontScale}>
          {hero ? t('progress.water.volume', hero) : t('progress.summary.noValue')}
        </Text>
        <Text style={[styles.detail, { color: colors.text.secondary }]}>{hero ? line : t('progress.water.empty')}</Text>
      </View>
      {selected && selectedIndex !== null ? (
        <ChartTooltip
          testID="progress-water-tooltip"
          title={tooltip(selected)}
          hint={t('progress.calories.open')}
          onPress={() => onOpenDay(selected.localDate)}
          anchorX={layout.center(selectedIndex)}
          chartWidth={width}
        />
      ) : null}
      <View>
        <CapsuleColumns days={water.days} width={width} goal={water.targetLineMl} selectedIndex={selectedIndex} />
        <ChartTouchLayer
          testID="progress-water-touch"
          count={water.days.length}
          selectedIndex={selectedIndex}
          indexAt={x => columnAt(x, water.days.length, width)}
          onSelect={index => setPicked(water.days[index]?.localDate ?? null)}
          onActivate={index => {
            const day = water.days[index];
            if (day) onOpenDay(day.localDate);
          }}
          accessibilityLabel={t('progress.water.a11y')}
          accessibilityHint={t('progress.calories.a11yHint')}
          describe={describe}
        />
      </View>
      <View style={styles.axis} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {spreadIndexes(water.days.length, PROGRESS_AXIS_DATES).map(index => {
          const day = water.days[index];
          return day ? (
            <Text key={day.localDate} maxFontSizeMultiplier={1} style={[styles.axisLabel, { color: colors.text.secondary }]}>
              {format.date.dayMonth(day.localDate)}
            </Text>
          ) : null;
        })}
      </View>
      <ChartLegend
        items={[
          { key: 'hit', label: t('progress.water.hit'), color: palette.waterGradient[1] },
          { key: 'below', label: t('progress.water.below'), color: palette.waterGradient[0] },
          { key: 'goal', label: t(water.targetVaries ? 'progress.water.goalLineAverage' : 'progress.water.goalLine'), color: palette.waterGoalLine, shape: 'dashed' },
        ]}
      />
    </SectionCard>
  );
});

// ─── Suplementos ─────────────────────────────────────────────────────────────

export interface SupplementsSectionProps extends SectionProps {
  supplements: { stackSize: number; items: readonly SupplementSeriesResponse[] } | undefined;
  span: LocalDateSpan;
  onManageStack: () => void;
}

export const SupplementsSection = memo(function SupplementsSection({
  supplements,
  span,
  width,
  format,
  onManageStack,
}: SupplementsSectionProps) {
  const colors = useColors();
  const palette = colors.dataviz;
  const { t } = useAppTranslation();
  const items = supplements?.items ?? [];
  const legend: ChartLegendItem[] = [
    { key: 'taken', label: t('progress.supplements.states.taken'), color: palette.doseTaken },
    { key: 'partial', label: t('progress.supplements.states.partial'), color: palette.doseTaken, shape: 'ring' },
    { key: 'missed', label: t('progress.supplements.states.missed'), color: palette.doseMissed, shape: 'ring' },
    { key: 'notInStack', label: t('progress.supplements.states.notInStack'), color: palette.doseOff, size: dataviz.legend.sizes[0] },
  ];

  return (
    <SectionCard
      testID="progress-supplements"
      title={t('progress.supplements.title')}
      subtitle={items.length > 0 ? t('progress.supplements.subtitle') : undefined}
      info={<ProgressInfoButton name="progressSupplements" />}
    >
      {items.length === 0 ? (
        <View style={styles.invite} testID="progress-supplements-invite">
          <Text style={[styles.detail, { color: colors.text.secondary }]}>
            {t(supplements && supplements.stackSize > 0 ? 'progress.supplements.noneTaken' : 'progress.supplements.invite')}
          </Text>
          <Pressable accessibilityRole="button" onPress={onManageStack} testID="progress-supplements-manage" hitSlop={spacing.md}>
            <Text style={[styles.link, { color: colors.brand.pulse }]}>{t('progress.supplements.manage')}</Text>
          </Pressable>
        </View>
      ) : (
        <>
          {items.map(item => (
            <SupplementRow key={item.supplementId} item={item} span={span} width={width} format={format} />
          ))}
          <ChartLegend items={legend} />
        </>
      )}
    </SectionCard>
  );
});

function SupplementRow({ item, span, width, format }: SectionProps & { item: SupplementSeriesResponse; span: LocalDateSpan }) {
  const colors = useColors();
  const { t } = useAppTranslation();
  const since = item.since !== null && item.since > span.from ? format.date.dayMonth(item.since) : null;
  const count = t('progress.supplements.days', { taken: item.taken, eligible: item.eligible });
  const streak = item.currentStreak > 0 ? t('progress.supplements.streak', { count: item.currentStreak }) : null;
  const label = [
    t('progress.supplements.rowA11y', { name: item.name, taken: item.taken, eligible: item.eligible }),
    streak,
    since ? t('progress.supplements.since', { date: since }) : null,
  ]
    .filter(Boolean)
    .join(t('progress.summary.separator'));
  return (
    <View style={styles.doseRow} accessible accessibilityLabel={label} testID={`progress-supplement-${item.supplementId}`}>
      <View style={styles.mealHeader}>
        <View style={styles.sliceTexts}>
          <Text style={[styles.supplementName, { color: colors.text.primary }]} numberOfLines={1}>
            {item.name}
          </Text>
          {since ? (
            <Text style={[styles.sliceDetail, { color: colors.text.secondary }]}>{t('progress.supplements.since', { date: since })}</Text>
          ) : null}
        </View>
        <Text style={[styles.sliceDetail, { color: colors.text.secondary }]}>{streak ? [count, streak].join(t('progress.summary.separator')) : count}</Text>
      </View>
      <DoseDots days={item.days} width={width} />
    </View>
  );
}

// ─── Período bloqueado (grátis) ──────────────────────────────────────────────

const at = <T,>(cycle: readonly T[], index: number): T => cycle[index % cycle.length];

/** As três seções no período do Pro, com desenho de exemplo (nada da pessoa). */
export const LockedHabitSections = memo(function LockedHabitSections({
  period,
  width,
  onUnlock,
  lockedHint,
}: Omit<SectionProps, 'format'> & { period: number; onUnlock: () => void; lockedHint: string }) {
  const { t } = useAppTranslation();
  const style = useSliceStyle();
  const example = useMemo(() => {
    const capsules: CapsuleDay[] = Array.from({ length: period }, (_, index) => {
      const ratio = at(PROGRESS_EXAMPLE_N42.waterRatios, index);
      return { key: String(index), value: ratio, hit: ratio >= 1 };
    });
    const doses = Array.from({ length: PROGRESS_EXAMPLE_N42.doseRows }, (_, row) =>
      Array.from({ length: period }, (_day, index) => SUPPLEMENT_DAY_STATES[at(PROGRESS_EXAMPLE_N42.doseStates, index + row)] ?? 'taken'),
    );
    return { capsules, doses };
  }, [period]);
  const slices: DonutSlice[] = DIET_ADHERENCE_SLICES.map((slice, index) => ({
    key: slice,
    value: PROGRESS_EXAMPLE_N42.dietShares[index] ?? 0,
    color: style.color[slice],
    stripedBase: style.base(slice),
  }));
  const overlay = (name: string, children: ReactNode) => (
    <LockedOverlay testID={`progress-locked-${name}`} label={t('progress.locked.cta')} accessibilityHint={lockedHint} onPress={onUnlock}>
      {children}
    </LockedOverlay>
  );
  return (
    <>
      <SectionCard title={t('progress.diet.title')} info={<ProgressInfoButton name="progressDiet" />}>
        {overlay('diet', <DonutChart slices={slices} size={Math.min(donut.maxSize, width * donut.widthShare)} />)}
      </SectionCard>
      <SectionCard title={t('progress.water.title')} info={<ProgressInfoButton name="progressWater" />}>
        {overlay('water', <CapsuleColumns days={example.capsules} width={width} goal={1} animate={false} />)}
      </SectionCard>
      <SectionCard title={t('progress.supplements.title')} info={<ProgressInfoButton name="progressSupplements" />}>
        {overlay(
          'supplements',
          <View style={styles.exampleRows}>
            {example.doses.map((days, row) => (
              <DoseDots key={row} days={days} width={width} />
            ))}
          </View>,
        )}
      </SectionCard>
    </>
  );
});

const styles = StyleSheet.create({
  detail: { fontFamily: fonts.body, fontSize: fontSizes.sm, lineHeight: fontSizes.sm * lineHeights.normal },
  link: { fontFamily: fonts.body, fontSize: fontSizes.sm, fontWeight: fontWeights.bold },
  invite: { gap: spacing.md, alignItems: 'flex-start' },
  donutRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.lg },
  donutValue: { fontFamily: fonts.display, fontSize: donut.centerSize, lineHeight: donut.centerLineHeight, fontWeight: fontWeights.extrabold },
  donutLabel: { fontFamily: fonts.body, fontSize: type.axisSize },
  sliceList: { flex: 1, gap: spacing.xs },
  sliceRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.xs, paddingHorizontal: spacing.sm, borderRadius: dataviz.tooltip.radius },
  sliceTexts: { flex: 1, flexShrink: 1 },
  sliceName: { fontFamily: fonts.body, fontSize: fontSizes.sm, fontWeight: fontWeights.medium },
  sliceDetail: { fontFamily: fonts.body, fontSize: type.legendSize },
  slicePercent: { fontFamily: fonts.body, fontSize: fontSizes.sm, fontWeight: fontWeights.bold },
  block: { gap: spacing.md },
  blockTitle: { fontFamily: fonts.body, fontSize: fontSizes.md, fontWeight: fontWeights.bold },
  mealRow: { gap: spacing.sm, paddingVertical: spacing.xs, borderRadius: dataviz.tooltip.radius },
  mealHeader: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: spacing.md },
  mealName: { flexShrink: 1, fontFamily: fonts.body, fontSize: fontSizes.sm },
  mealPercent: { fontFamily: fonts.body, fontSize: fontSizes.sm, fontWeight: fontWeights.bold },
  waterHero: { fontFamily: fonts.display, fontSize: waterHero.size, lineHeight: waterHero.lineHeight, fontWeight: fontWeights.extrabold },
  axis: { flexDirection: 'row', justifyContent: 'space-between' },
  axisLabel: { fontFamily: fonts.body, fontSize: type.axisSize },
  doseRow: { gap: spacing.sm },
  supplementName: { fontFamily: fonts.body, fontSize: fontSizes.md, fontWeight: fontWeights.bold },
  exampleRows: { gap: spacing.lg },
});
