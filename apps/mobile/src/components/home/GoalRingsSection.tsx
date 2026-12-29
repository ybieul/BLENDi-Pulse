// CP-N2.2 — Anéis da Home com o DIA INTEIRO (GET /nutrition/day: blends,
// registros manuais e o que mais entrar no diário), com a meta do dia.
//   • anel grande: calorias restantes; passou da meta → "X kcal acima" em
//     âmbar (nunca vermelho), anel cheio, sem comemoração;
//   • P/C/G em barras com número/meta e, no rodapé, consumido/meta e água.
// CP-R1 — redesign: tudo num card de destaque (hero plum, nos dois temas).
// A água ficou como texto com a gota (verde ao bater a meta), sem barra.
// Meta 0 (conta sem meta) mostra o consumido e nunca conta como batida.
// CP-N3.4 (B6) — "meta batida" de calorias é do SERVIDOR (day.calorieGoal.hit:
// faixa do objetivo E nunca abaixo do piso). O anel só comemora (e só diz
// "meta atingida") com hit true; abaixo do piso não há comemoração, mesmo
// com o consumido igual à meta. Sem o hit (quem não passa), a conta local.

import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import {
  fontSizes,
  fonts,
  fontWeights,
  sizes,
  spacing,
  surface,
  type NutrientTotals,
} from '@blendi/shared';
import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';
import { useFormatNumbers } from '../../hooks/useFormatNumbers';
import { useUnits } from '../../hooks/useUnits';
import { StaleDataIndicator } from '../ui/StaleDataIndicator';
import { GoalRing } from '../ui/GoalRing';
import { AppIcon } from '../surface/icons';
import { HeroHeader, Overline, SurfaceHero } from '../surface/SurfaceHero';
import { HomeDayInfoButton } from './homeDayInfo';
import { ProgressBar } from '../surface/Progress';

/** Recuo lateral da Home e respiro do hero: o anel divide a largura com as barras. */
const RING_WIDTH_SHARE = 0.45;

export interface GoalRingsSectionProps {
  /** Consumido no dia (já sem o que está sendo apagado no Diário). */
  totals: NutrientTotals;
  /** Metas DO DIA (NutritionDayResponse.targets). */
  targets: NutrientTotals;
  hydrationCurrent: number;
  hydrationTarget: number;
  dataUpdatedAt: number;
  /**
   * CP-N3.4 (B6) — day.calorieGoal.hit do servidor. undefined = conta local
   * (comportamento de antes). Com registros escondidos pelo Desfazer, quem
   * usa passa false (o hit do servidor é do dia sem esconder nada).
   */
  calorieGoalHit?: boolean;
  /** CP-R1 — tipo de dia de hoje ("Treino"); null/ausente = sem tipo de dia. */
  dayTypeName?: string | null;
}

function fractionOf(current: number, target: number): number {
  if (!(target > 0)) return 0;
  return Math.max(0, Math.min(current / target, 1));
}

/**
 * CP-R1 — Tamanho do anel de calorias pela largura da tela: no máximo o do
 * mockup (150 pt) e nunca mais que ~45% da largura útil do hero, para as
 * barras de P/C/G caberem ao lado em 320 pt.
 */
export function getGoalRingSize(windowWidth: number): number {
  const available = Math.max(0, windowWidth - surface.screen.paddingX * 2 - surface.hero.paddingX * 2);
  return Math.min(surface.ring.size, Math.floor(available * RING_WIDTH_SHARE));
}

export type CalorieRingStatus = 'remaining' | 'reached' | 'over' | 'noTarget';

/**
 * O que o anel grande mostra. A conta é arredondada UMA vez, no fim: 0,4 kcal
 * a mais não é "acima", e nunca aparece "-0".
 * CP-N3.4 (B6) — `serverHit` (day.calorieGoal.hit) decide o "reached":
 * true → 'reached' (dentro da faixa do objetivo, mesmo sem chegar a 100%;
 * o número continua sendo o que falta); false → nunca 'reached' (ex.: meta
 * abaixo do piso). undefined → a conta local de antes.
 */
export function getCalorieRingState(
  consumed: number,
  target: number,
  serverHit?: boolean,
): { status: CalorieRingStatus; value: number } {
  if (!(target > 0)) return { status: 'noTarget', value: Math.round(consumed) };
  const difference = Math.round(target - consumed);
  if (difference < 0) return { status: 'over', value: -difference };
  const remaining = Math.max(0, difference);
  if (serverHit === true) return { status: 'reached', value: remaining };
  if (serverHit === undefined && consumed >= target) return { status: 'reached', value: 0 };
  return { status: 'remaining', value: remaining };
}

export function GoalRingsSection({
  totals,
  targets,
  hydrationCurrent,
  hydrationTarget,
  dataUpdatedAt,
  calorieGoalHit,
  dayTypeName,
}: GoalRingsSectionProps) {
  const colors = useColors();
  const palette = colors.surface;
  const { t } = useAppTranslation();
  const { formatCount, formatDecimal } = useFormatNumbers();
  const { displayHydration } = useUnits();
  const { width: windowWidth } = useWindowDimensions();
  const ringSize = getGoalRingSize(windowWidth);

  // CP-L1a: rótulo do leitor de tela de cada macro, no formato de número do
  // idioma e com "meta atingida" como na água.
  const macroAccessibilityLabel = (label: string, current: number, target: number, unit: string) => {
    const values = { label, current: formatDecimal(current), target: formatDecimal(target), unit };
    return target > 0 && current >= target ? t('home.ringA11yGoalReached', values) : t('home.ringA11y', values);
  };

  const calorieState = getCalorieRingState(totals.calories, targets.calories, calorieGoalHit);
  const isCaloriesOver = calorieState.status === 'over';
  const caloriesCaption =
    calorieState.status === 'noTarget'
      ? t('common.units.kilocalories')
      : isCaloriesOver
        ? t('home.caloriesOver')
        : t('home.caloriesRemaining');
  const caloriesAccessibilityLabel = () => {
    const values = {
      label: t('home.caloriesRing'),
      current: formatCount(totals.calories),
      target: formatCount(targets.calories),
      value: formatCount(calorieState.value),
      unit: t('common.units.kilocalories'),
    };
    if (calorieState.status === 'over') return t('home.caloriesRingA11yOver', values);
    if (calorieState.status === 'reached') return t('home.ringA11yGoalReached', values);
    if (calorieState.status === 'remaining') return t('home.caloriesRingA11yRemaining', values);
    return t('home.ringA11y', values);
  };

  const macros = [
    { key: 'protein', label: t('home.proteinRing'), color: palette.heroProtein },
    { key: 'carbs', label: t('home.carbsRing'), color: palette.heroCarbs },
    { key: 'fat', label: t('home.fatRing'), color: palette.heroFat },
  ] as const;

  const isHydrationGoalReached = hydrationTarget > 0 && hydrationCurrent >= hydrationTarget;
  const hydrationLabelValues = {
    current: displayHydration(hydrationCurrent),
    target: displayHydration(hydrationTarget),
  };
  const hydrationProgressLabel = t('home.hydrationBar', hydrationLabelValues);
  const hydrationAccessibilityLabel = isHydrationGoalReached
    ? t('home.hydrationBarGoalReached', hydrationLabelValues)
    : hydrationProgressLabel;

  return (
    <View style={styles.section}>
      <SurfaceHero size="lg" testID="home-day-hero">
        <HeroHeader accessory={<HomeDayInfoButton color={palette.heroText} />}>
          <Overline>{dayTypeName ? t('home.hero.overlineDayType', { dayType: dayTypeName }) : t('home.hero.overline')}</Overline>
        </HeroHeader>

        <View style={styles.ringRow}>
          <View testID="home-calories-ring">
            <GoalRing
              current={totals.calories}
              target={targets.calories}
              centerValue={formatCount(calorieState.value)}
              label={caloriesCaption}
              isOver={isCaloriesOver}
              celebrate={calorieGoalHit === undefined ? undefined : calorieState.status === 'reached'}
              accessibilityLabel={caloriesAccessibilityLabel()}
              size={ringSize}
              strokeWidth={surface.ring.stroke}
              color={palette.heroRing.colors[0]}
              appearance={{
                track: palette.heroTrack,
                text: palette.heroText,
                label: palette.heroTextSecondary,
                over: palette.heroOver,
                reached: palette.heroGoalReached,
              }}
            />
          </View>

          <View style={styles.macros}>
            {macros.map(({ key, label, color }) => (
              <View
                key={key}
                testID={`home-${key}-ring`}
                accessible
                accessibilityRole="progressbar"
                accessibilityLabel={macroAccessibilityLabel(label, totals[key], targets[key], t('common.units.grams'))}
                // Como o anel de antes: mínimo/máximo/atual para o leitor anunciar o percentual.
                {...(targets[key] > 0 && {
                  accessibilityValue: { min: 0, max: targets[key], now: Math.max(0, Math.min(totals[key], targets[key])) },
                })}
                style={styles.macro}
              >
                <View style={styles.macroHeader}>
                  <Text style={[styles.macroName, { color: palette.heroText }]} numberOfLines={1}>
                    {label}
                  </Text>
                  <Text style={[styles.macroValue, { color: palette.heroTextSecondary }]} numberOfLines={1}>
                    {t('home.hero.macroOf', { current: formatDecimal(totals[key]), target: formatDecimal(targets[key]) })}
                  </Text>
                </View>
                <ProgressBar fraction={fractionOf(totals[key], targets[key])} color={color} track={palette.heroTrack} />
              </View>
            ))}
          </View>
        </View>

        <View style={[styles.footer, { borderTopColor: palette.heroDivider }]}>
          <Text style={[styles.footerText, { color: palette.heroTextSecondary }]} numberOfLines={1}>
            <Text style={[styles.footerStrong, { color: palette.heroText }]}>{formatCount(totals.calories)}</Text>
            {` ${t('home.hero.ofTarget', { target: formatCount(targets.calories) })}`}
          </Text>
          <View accessible accessibilityLabel={hydrationAccessibilityLabel} style={styles.water} testID="home-hydration-bar">
            <AppIcon
              name="water"
              size={sizes.iconXs}
              color={isHydrationGoalReached ? palette.heroGoalReached : palette.heroWater}
              testID="home-hydration-icon"
            />
            <Text style={[styles.footerText, styles.footerStrong, { color: palette.heroText }]} numberOfLines={1}>
              {hydrationProgressLabel}
            </Text>
          </View>
        </View>
      </SurfaceHero>

      <View style={styles.staleIndicatorAnchor}>
        <StaleDataIndicator dataUpdatedAt={dataUpdatedAt} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: spacing.sm },
  ringRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xl },
  macros: { flex: 1, minWidth: 0, gap: spacing.lg },
  macro: { gap: spacing.sm },
  macroHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: spacing.sm },
  macroName: { flexShrink: 1, fontFamily: fonts.body, fontSize: fontSizes.sm, fontWeight: fontWeights.bold },
  macroValue: { flexShrink: 0, fontFamily: fonts.body, fontSize: surface.type.caption },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    paddingTop: spacing.lg,
    borderTopWidth: sizes.hairline,
  },
  footerText: { flexShrink: 1, fontFamily: fonts.body, fontSize: fontSizes.sm },
  footerStrong: { fontFamily: fonts.body, fontWeight: fontWeights.bold },
  water: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexShrink: 1 },
  staleIndicatorAnchor: {
    alignSelf: 'center',
    minHeight: spacing.xl,
  },
});
