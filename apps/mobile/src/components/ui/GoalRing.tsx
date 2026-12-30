import { useEffect, useRef } from 'react';
import {
  Animated,
  Easing,
  InteractionManager,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import {
  colors,
  fontSizes,
  fonts,
  fontWeights,
  surface,
} from '@blendi/shared';
import {
  GOAL_RING_ANIMATION_DURATION,
  HOME_INTERACTION_DELAY,
} from '../../config/cache.config';
import { useColors } from '../../hooks/useColors';
import { useFormatNumbers } from '../../hooks/useFormatNumbers';
import { getRingGeometry, RingArc } from './RingArc';

const LABEL_OPACITY = 0.6;
const CONTENT_PADDING = 4;
const MIN_FONT_SCALE = 0.5;
const MAX_FONT_SIZE_MULTIPLIER = 1.3;
const SEPARATOR_OPACITY = 0.45;
const CELEBRATION_SCALE = 1.05;
const CELEBRATION_STEP_DURATION = 140;
const GOAL_RING_ANIMATION_DURATION_MS: number = GOAL_RING_ANIMATION_DURATION;
const HOME_INTERACTION_DELAY_MS: number = HOME_INTERACTION_DELAY;

export interface GoalRingProps {
  current: number;
  target: number;
  label: string;
  size?: number;
  strokeWidth?: number;
  color?: string;
  /** Quando false, pula a animação de preenchimento progressivo e renderiza
   * o arco já no valor final — usado em snapshots estáticos (ex: relatório
   * semanal) onde não há "chegada" do valor para celebrar. Padrão: true. */
  animate?: boolean;
  /**
   * CP-L1a: o que o leitor de tela lê (o anel vira um elemento só). Vem de
   * quem usa, já traduzido: nome, valor, meta, unidade e "meta atingida".
   * Sem ele, o anel continua como antes (textos lidos um a um).
   */
  accessibilityLabel?: string;
  /**
   * CP-N2.2 — texto grande do centro no lugar de "atual/meta" (ex.: as
   * calorias que restam). Já formatado por quem usa.
   */
  centerValue?: string;
  /**
   * CP-N2.2 — passou da meta numa medida em que passar não é comemoração
   * (calorias): anel cheio em âmbar, sem a animação de meta batida.
   */
  isOver?: boolean;
  /**
   * CP-N3.4 (B6) — quem decide se a meta foi batida (ex.: calorieGoal.hit do
   * servidor, que respeita o piso). undefined = progresso ≥ 100% e não
   * passou (como antes). false: nem comemora nem fica verde.
   */
  celebrate?: boolean;
  /**
   * CP-R1 — cores para um fundo forte (hero da Home, plum nos dois temas).
   * Sem ela, as cores de sempre (relatório semanal e onboarding não mudam).
   */
  appearance?: GoalRingAppearance;
}

export interface GoalRingAppearance {
  track: string;
  text: string;
  label: string;
  over: string;
  reached: string;
}

function clampProgress(current: number, target: number): number {
  if (target <= 0) {
    return 0;
  }

  return Math.max(0, Math.min(current / target, 1));
}

function createCelebrationAnimation(scale: Animated.Value): Animated.CompositeAnimation {
  return Animated.sequence(
    Array.from({ length: 3 }, () =>
      Animated.sequence([
        Animated.timing(scale, {
          toValue: CELEBRATION_SCALE,
          duration: CELEBRATION_STEP_DURATION,
          easing: Easing.out(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.timing(scale, {
          toValue: 1,
          duration: CELEBRATION_STEP_DURATION,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }),
      ])
    )
  );
}

export function GoalRing({
  current,
  target,
  label,
  size = 110,
  strokeWidth = 8,
  color = colors.brand.pulse,
  animate = true,
  accessibilityLabel,
  centerValue,
  isOver = false,
  celebrate,
  appearance,
}: GoalRingProps) {
  const themeColors = useColors();
  const TRACK_STROKE = appearance?.track ?? themeColors.overlay.plum[8];
  const TEXT_COLOR = appearance?.text ?? themeColors.text.primary;
  const OVER_COLOR = appearance?.over ?? themeColors.feedback.warning;
  const REACHED_COLOR = appearance?.reached ?? themeColors.feedback.success;

  const { formatDecimal } = useFormatNumbers();
  const progress = clampProgress(current, target);
  const isComplete = progress >= 1;
  const celebrates = !isOver && (celebrate ?? isComplete);
  const ringColor = isOver ? OVER_COLOR : celebrates ? REACHED_COLOR : color;

  const { circumference } = getRingGeometry(size, strokeWidth);
  const targetDashOffset = circumference * (1 - progress);

  const dashOffset = useRef(new Animated.Value(circumference)).current;
  const celebrationScale = useRef(new Animated.Value(1)).current;
  const hasMounted = useRef(false);

  useEffect(() => {
    celebrationScale.setValue(1);

    if (!animate) {
      dashOffset.setValue(targetDashOffset);
      hasMounted.current = true;
      return;
    }

    if (!hasMounted.current) {
      hasMounted.current = true;
      dashOffset.setValue(circumference);
    }

    let timeoutId: ReturnType<typeof setTimeout> | null = null;
    let ringAnimation: Animated.CompositeAnimation | null = null;
    let celebrationAnimation: Animated.CompositeAnimation | null = null;

    const interactionTask = InteractionManager.runAfterInteractions(() => {
      timeoutId = setTimeout(() => {
        ringAnimation = Animated.timing(dashOffset, {
          toValue: targetDashOffset,
          duration: GOAL_RING_ANIMATION_DURATION_MS,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: false,
        });

        ringAnimation.start(({ finished }) => {
          if (!finished || !celebrates) {
            return;
          }

          celebrationAnimation = createCelebrationAnimation(celebrationScale);
          celebrationAnimation.start();
        });
      }, HOME_INTERACTION_DELAY_MS);
    });

    return () => {
      interactionTask.cancel();
      if (timeoutId !== null) {
        clearTimeout(timeoutId);
      }
      ringAnimation?.stop();
      celebrationAnimation?.stop();
      dashOffset.stopAnimation();
      celebrationScale.stopAnimation();
    };
  }, [
    animate,
    celebrationScale,
    celebrates,
    circumference,
    dashOffset,
    targetDashOffset,
  ]);

  const valueFontSize = Math.max(size * 0.19, fontSizes.xl);
  const centerFontSize = Math.max(size * 0.22, fontSizes['2xl']);
  // Largura útil dentro do anel: o texto encolhe em vez de encostar no traço.
  const contentWidth = Math.max(size - strokeWidth * 2 - CONTENT_PADDING * 2, 0);
  const targetFontSize = Math.max(size * 0.105, fontSizes.sm);

  const styles = StyleSheet.create({
    container: {
      alignItems: 'center',
      justifyContent: 'center',
    },
    content: {
      position: 'absolute',
      width: contentWidth,
      alignItems: 'center',
      justifyContent: 'center',
    },
    valueRow: {
      flexDirection: 'row',
      alignItems: 'flex-end',
      color: themeColors.text.primary,
      lineHeight: fontSizes['3xl'],
    },
    centerValue: {
      color: isOver ? OVER_COLOR : TEXT_COLOR,
      fontFamily: fonts.display,
      fontSize: centerFontSize,
      fontWeight: fontWeights.bold,
      textAlign: 'center',
    },
    currentValue: {
      color: themeColors.text.primary,
      fontFamily: fonts.display,
      fontWeight: fontWeights.bold,
    },
    separator: {
      color: themeColors.text.primary,
      fontFamily: fonts.body,
      fontWeight: fontWeights.regular,
      opacity: SEPARATOR_OPACITY,
      marginHorizontal: surface.goalRing.separatorMarginX,
    },
    targetValue: {
      color: themeColors.text.primary,
      fontFamily: fonts.body,
      fontWeight: fontWeights.regular,
      opacity: surface.goalRing.targetOpacity,
    },
    label: {
      marginTop: surface.goalRing.labelMarginTop,
      color: appearance?.label ?? themeColors.text.primary,
      fontFamily: fonts.body,
      fontSize: surface.goalRing.labelSize,
      fontWeight: fontWeights.regular,
      opacity: appearance ? 1 : LABEL_OPACITY,
    },
    centerLabel: {
      fontSize: fontSizes.sm,
      opacity: appearance ? 1 : 0.8,
    },
  });

  const accessibilityProps = accessibilityLabel
    ? {
        accessible: true,
        accessibilityRole: 'progressbar' as const,
        accessibilityLabel,
        // Mínimo/máximo/atual: VoiceOver e TalkBack anunciam o percentual.
        ...(target > 0 && {
          accessibilityValue: { min: 0, max: target, now: Math.max(0, Math.min(current, target)) },
        }),
      }
    : {};

  return (
    <Animated.View
      {...accessibilityProps}
      testID="goal-ring"
      style={[
        styles.container,
        {
          width: size,
          height: size,
          transform: [{ scale: celebrationScale }],
        },
      ]}
    >
      <RingArc
        size={size}
        strokeWidth={strokeWidth}
        color={ringColor}
        trackColor={TRACK_STROKE}
        dashOffset={dashOffset}
      />

      <View pointerEvents="none" style={styles.content}>
        {centerValue !== undefined ? (
          <Text
            adjustsFontSizeToFit
            maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}
            minimumFontScale={MIN_FONT_SCALE}
            numberOfLines={1}
            style={styles.centerValue}
          >
            {centerValue}
          </Text>
        ) : (
          <Text
            adjustsFontSizeToFit
            maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}
            minimumFontScale={MIN_FONT_SCALE}
            numberOfLines={1}
            style={[styles.valueRow, { fontSize: valueFontSize }]}
          >
            <Text style={[styles.currentValue, { fontSize: valueFontSize }]}>
              {formatDecimal(current)}
            </Text>
            <Text style={[styles.separator, { fontSize: targetFontSize }]}>
              /
            </Text>
            <Text style={[styles.targetValue, { fontSize: targetFontSize }]}>
              {formatDecimal(target)}
            </Text>
          </Text>
        )}
        {label ? (
          <Text
            maxFontSizeMultiplier={MAX_FONT_SIZE_MULTIPLIER}
            numberOfLines={1}
            style={[styles.label, centerValue !== undefined && styles.centerLabel]}
          >
            {label}
          </Text>
        ) : null}
      </View>
    </Animated.View>
  );
}
