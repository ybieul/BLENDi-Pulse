// CP-N2.2 — Anéis da Home com o DIA INTEIRO (GET /nutrition/day: blends,
// registros manuais e o que mais entrar no diário), com a meta do dia.
//   • anel grande: calorias restantes; passou da meta → "X kcal acima" em
//     âmbar (nunca vermelho), anel cheio, sem comemoração;
//   • três menores: proteína, carboidrato e gordura com número/meta;
//   • barra de água, como antes.
// Meta 0 (conta sem meta) mostra o consumido e nunca conta como batida.
// CP-N3.4 (B6) — "meta batida" de calorias é do SERVIDOR (day.calorieGoal.hit:
// faixa do objetivo E nunca abaixo do piso). O anel só comemora (e só diz
// "meta atingida") com hit true; abaixo do piso não há comemoração, mesmo
// com o consumido igual à meta. Sem o hit (quem não passa), a conta local.

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  InteractionManager,
  LayoutChangeEvent,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import {
  fontSizes,
  fonts,
  fontWeights,
  spacing,
  type NutrientTotals,
} from '@blendi/shared';
import {
  GOAL_RING_ANIMATION_DURATION,
  HOME_INTERACTION_DELAY,
} from '../../config/cache.config';
import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';
import { useFormatNumbers } from '../../hooks/useFormatNumbers';
import { useUnits } from '../../hooks/useUnits';
import { StaleDataIndicator } from '../ui/StaleDataIndicator';
import { GoalRing } from '../ui/GoalRing';

const HYDRATION_TEXT_OPACITY = 0.6;
const HYDRATION_BAR_HEIGHT = 6;
const HYDRATION_BAR_RADIUS = 3;
const HYDRATION_BAR_SPACING = 20;
/** Recuo lateral da seção na Home (24 de cada lado) e espaço entre os anéis. */
const SECTION_HORIZONTAL_PADDING = 24;
const SMALL_RING_GAP = 12;
const SMALL_RING_MAX_SIZE = 100;
const CALORIE_RING_MAX_SIZE = 184;
const CALORIE_RING_STROKE = 12;
const GOAL_RING_ANIMATION_DURATION_MS: number = GOAL_RING_ANIMATION_DURATION;
const HOME_INTERACTION_DELAY_MS: number = HOME_INTERACTION_DELAY;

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
}

function clampProgress(current: number, target: number): number {
  if (target <= 0) {
    return 0;
  }

  return Math.max(0, Math.min(current / target, 1));
}

/** Tamanho dos anéis pela largura da tela: cabem os três lado a lado em 320 pt. */
export function getGoalRingSizes(windowWidth: number): { calories: number; macro: number } {
  const available = Math.max(0, windowWidth - SECTION_HORIZONTAL_PADDING * 2);
  return {
    calories: Math.min(CALORIE_RING_MAX_SIZE, Math.floor(available * 0.6)),
    macro: Math.min(SMALL_RING_MAX_SIZE, Math.floor((available - SMALL_RING_GAP * 2) / 3)),
  };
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
}: GoalRingsSectionProps) {
  const colors = useColors();
  const HYDRATION_TRACK_COLOR = colors.overlay.plum[8];
  // CP-L1: mesma cor de meta batida da barra do Track (overlay.success[70]).
  const HYDRATION_FILL_COLOR = colors.overlay.info[70];
  const HYDRATION_GOAL_FILL_COLOR = colors.overlay.success[70];

  const { t } = useAppTranslation();
  const { formatCount, formatDecimal } = useFormatNumbers();
  const { width: windowWidth } = useWindowDimensions();
  const ringSizes = getGoalRingSizes(windowWidth);

  // CP-L1a: rótulo do leitor de tela de cada anel, no formato de número do
  // idioma e com "meta atingida" como na barra de água.
  const ringAccessibilityLabel = (label: string, current: number, target: number, unit: string) => {
    const values = { label, current: formatDecimal(current), target: formatDecimal(target), unit };
    return target > 0 && current >= target
      ? t('home.ringA11yGoalReached', values)
      : t('home.ringA11y', values);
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

  const macroRings = [
    { key: 'protein', label: t('home.proteinRing') },
    { key: 'carbs', label: t('home.carbsRing') },
    { key: 'fat', label: t('home.fatRing') },
  ] as const;
  const { displayHydration } = useUnits();
  const [hydrationTrackWidth, setHydrationTrackWidth] = useState(0);
  const hydrationProgress = useMemo(
    () => clampProgress(hydrationCurrent, hydrationTarget),
    [hydrationCurrent, hydrationTarget]
  );
  const hydrationAnimatedProgress = useRef(new Animated.Value(0)).current;
  const hasMounted = useRef(false);

  useEffect(() => {
    let timeoutId: ReturnType<typeof setTimeout> | null = null;
    let hydrationAnimation: Animated.CompositeAnimation | null = null;

    if (!hasMounted.current) {
      hasMounted.current = true;
      hydrationAnimatedProgress.setValue(0);
    }

    const interactionTask = InteractionManager.runAfterInteractions(() => {
      timeoutId = setTimeout(() => {
        hydrationAnimation = Animated.timing(hydrationAnimatedProgress, {
          toValue: hydrationProgress,
          duration: GOAL_RING_ANIMATION_DURATION_MS,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: false,
        });

        hydrationAnimation.start();
      }, HOME_INTERACTION_DELAY_MS);
    });

    return () => {
      interactionTask.cancel();
      if (timeoutId !== null) {
        clearTimeout(timeoutId);
      }
      hydrationAnimation?.stop();
      hydrationAnimatedProgress.stopAnimation();
    };
  }, [hydrationAnimatedProgress, hydrationProgress]);

  const handleHydrationTrackLayout = (event: LayoutChangeEvent) => {
    const nextWidth = event.nativeEvent.layout.width;
    setHydrationTrackWidth((currentWidth) => (
      currentWidth === nextWidth ? currentWidth : nextWidth
    ));
  };

  const isHydrationGoalReached = hydrationTarget > 0 && hydrationCurrent >= hydrationTarget;

  // A cor acompanha a animação da largura: fica verde quando a barra chega
  // ao fim (progresso 1 = meta batida), sem animação nova.
  const hydrationAnimatedColor = hydrationAnimatedProgress.interpolate({
    inputRange: [0, 0.999, 1],
    outputRange: [HYDRATION_FILL_COLOR, HYDRATION_FILL_COLOR, HYDRATION_GOAL_FILL_COLOR],
  });

  const hydrationAnimatedWidth = hydrationAnimatedProgress.interpolate({
    inputRange: [0, 1],
    outputRange: [0, hydrationTrackWidth],
  });

  const hydrationLabelValues = {
    current: displayHydration(hydrationCurrent),
    target: displayHydration(hydrationTarget),
  };
  const hydrationProgressLabel = t('home.hydrationBar', hydrationLabelValues);
  const hydrationAccessibilityLabel = isHydrationGoalReached
    ? t('home.hydrationBarGoalReached', hydrationLabelValues)
    : hydrationProgressLabel;

  const styles = StyleSheet.create({
    section: {
      width: '100%',
      position: 'relative',
    },
    ringsRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    caloriesRow: {
      alignItems: 'center',
      marginBottom: spacing.xl,
    },
    macroRingSlot: {
      flex: 1,
      alignItems: 'center',
      gap: spacing.sm,
    },
    macroLabel: {
      color: colors.text.secondary,
      fontFamily: fonts.body,
      fontSize: fontSizes.xs,
      fontWeight: fontWeights.medium,
    },
    hydrationRow: {
      marginTop: HYDRATION_BAR_SPACING,
      flexDirection: 'row',
      alignItems: 'center',
    },
    hydrationTrackWrapper: {
      flex: 1,
      marginLeft: spacing.md,
      marginRight: spacing.md,
    },
    hydrationTrack: {
      height: HYDRATION_BAR_HEIGHT,
      borderRadius: HYDRATION_BAR_RADIUS,
      backgroundColor: HYDRATION_TRACK_COLOR,
      overflow: 'hidden',
    },
    hydrationFill: {
      height: HYDRATION_BAR_HEIGHT,
      borderRadius: HYDRATION_BAR_RADIUS,
    },
    hydrationText: {
      color: colors.text.primary,
      fontFamily: fonts.body,
      fontSize: fontSizes.xs,
      fontWeight: fontWeights.regular,
      opacity: HYDRATION_TEXT_OPACITY,
    },
    staleIndicatorAnchor: {
      position: 'relative',
      alignSelf: 'center',
      width: '100%',
      minHeight: spacing.xl,
      marginTop: spacing.sm,
    },
  });

  return (
    <View style={styles.section}>
      <View style={styles.caloriesRow} testID="home-calories-ring">
        <GoalRing
          current={totals.calories}
          target={targets.calories}
          centerValue={formatCount(calorieState.value)}
          label={caloriesCaption}
          isOver={isCaloriesOver}
          celebrate={calorieGoalHit === undefined ? undefined : calorieState.status === 'reached'}
          accessibilityLabel={caloriesAccessibilityLabel()}
          size={ringSizes.calories}
          strokeWidth={CALORIE_RING_STROKE}
        />
      </View>

      <View style={styles.ringsRow}>
        {macroRings.map(({ key, label }) => (
          <View key={key} style={styles.macroRingSlot} testID={`home-${key}-ring`}>
            <GoalRing
              current={totals[key]}
              target={targets[key]}
              label=""
              accessibilityLabel={ringAccessibilityLabel(label, totals[key], targets[key], t('common.units.grams'))}
              size={ringSizes.macro}
            />
            {/* O nome fica embaixo ("Carboidratos" não cabe dentro do anel em
                tela estreita); o leitor de tela já o ouve no próprio anel. */}
            <Text
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
              numberOfLines={1}
              style={styles.macroLabel}
            >
              {label}
            </Text>
          </View>
        ))}
      </View>

      <View
        accessibilityLabel={hydrationAccessibilityLabel}
        style={styles.hydrationRow}
        testID="home-hydration-bar"
      >
        <Ionicons name="water-outline" size={14} color={colors.feedback.info} />

        <View style={styles.hydrationTrackWrapper}>
          <View onLayout={handleHydrationTrackLayout} style={styles.hydrationTrack}>
            <Animated.View
              style={[
                styles.hydrationFill,
                { width: hydrationAnimatedWidth, backgroundColor: hydrationAnimatedColor },
              ]}
            />
          </View>
        </View>

        <Text style={styles.hydrationText}>
          {hydrationProgressLabel}
        </Text>
      </View>

      <View style={styles.staleIndicatorAnchor}>
        <StaleDataIndicator dataUpdatedAt={dataUpdatedAt} />
      </View>
    </View>
  );
}
