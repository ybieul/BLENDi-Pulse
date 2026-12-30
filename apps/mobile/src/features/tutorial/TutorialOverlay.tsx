// CP-C2 — Overlay do tutorial: escurece a tela com um recorte em volta do
// elemento (react-native-svg) e mostra o balão. Enquanto o tour roda, o
// overlay pega todos os toques: só os botões do balão respondem.
// CP-R9 — balão no kit, nos dois temas: folha da paleta com borda e sombra,
// título Syne, contador apagado, "Pular"/"Voltar" como LinkButton e
// "Próximo" como CompactButton; véu e contorno do recorte pela paleta
// (tutorialDim, accentText) e tempos/camadas pelos tokens (os mesmos valores).
// Lógica, posições, foco do leitor de tela e testIDs iguais.
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  findNodeHandle,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type LayoutChangeEvent,
} from 'react-native';
import Animated, {
  Easing,
  useAnimatedProps,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import { fontSizes, fontWeights, fonts, spacing, surface, surfaceShadows } from '@blendi/shared';

import { CompactButton } from '../../components/surface/Buttons';
import { LinkButton } from '../../components/surface/LinkButton';
import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';
import { useReduceMotion } from './useReduceMotion';
import { SPOTLIGHT_RADIUS, computeBalloonLayout, computeSpotlightRect } from './balloonLayout';
import type { TutorialViewState } from './tutorial.types';

const AnimatedPath = Animated.createAnimatedComponent(Path);

const TRANSITION_MS = surface.motion.tutorialMoveMs;
const FADE_MS = surface.motion.tutorialFadeMs;
const FOCUS_DELAY_MS = surface.motion.tutorialFocusDelayMs;
const DEFAULT_BALLOON_HEIGHT = surface.notice.balloonDefaultHeight;

export interface TutorialOverlayProps {
  state: TutorialViewState;
  onNext: () => void;
  onBack: () => void;
  onSkip: () => void;
}

/** Retângulo arredondado como caminho SVG. */
function buildRoundedRectPath(
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number
): string {
  'worklet';
  if (width <= 0 || height <= 0) {
    return '';
  }
  const r = Math.max(0, Math.min(radius, width / 2, height / 2));
  const right = x + width;
  const bottom = y + height;
  return (
    `M${x + r} ${y}H${right - r}A${r} ${r} 0 0 1 ${right} ${y + r}` +
    `V${bottom - r}A${r} ${r} 0 0 1 ${right - r} ${bottom}H${x + r}` +
    `A${r} ${r} 0 0 1 ${x} ${bottom - r}V${y + r}A${r} ${r} 0 0 1 ${x + r} ${y}Z`
  );
}

/** Tela inteira menos o recorte (fillRule evenodd). */
function buildSpotlightPath(
  screenWidth: number,
  screenHeight: number,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number
): string {
  'worklet';
  return `M0 0H${screenWidth}V${screenHeight}H0Z${buildRoundedRectPath(x, y, width, height, radius)}`;
}

export function TutorialOverlay({ state, onNext, onBack, onSkip }: TutorialOverlayProps) {
  const colors = useColors();
  const palette = colors.surface;
  const { t } = useAppTranslation();
  const insets = useSafeAreaInsets();
  const windowDimensions = useWindowDimensions();
  // Tamanho real do overlay (cobre a tela toda, inclusive a barra de navegação
  // do Android em edge-to-edge, que useWindowDimensions pode não contar).
  const [layoutSize, setLayoutSize] = useState<{ width: number; height: number } | null>(null);
  const window = useMemo(
    () => layoutSize ?? { width: windowDimensions.width, height: windowDimensions.height },
    [layoutSize, windowDimensions.height, windowDimensions.width]
  );
  const reduceMotion = useReduceMotion();
  const textGroupRef = useRef<View>(null);
  const [balloonHeight, setBalloonHeight] = useState<number>(DEFAULT_BALLOON_HEIGHT);

  const isShowing = state.isRunning && state.phase === 'showing' && state.step !== null;
  // Pausado (folha/paywall/celebração por cima): o overlay some e não pega toques.
  const isBlocking = state.isRunning && state.phase !== 'paused';

  const spot = useMemo(
    () => (isShowing && state.targetRect ? computeSpotlightRect(state.targetRect, window) : null),
    [isShowing, state.targetRect, window]
  );

  const holeX = useSharedValue(0);
  const holeY = useSharedValue(0);
  const holeW = useSharedValue(0);
  const holeH = useSharedValue(0);
  const balloonOpacity = useSharedValue(0);
  const screenW = useSharedValue(window.width);
  const screenH = useSharedValue(window.height);

  useEffect(() => {
    screenW.value = window.width;
    screenH.value = window.height;
  }, [screenH, screenW, window.height, window.width]);

  useEffect(() => {
    const next = spot ?? { x: window.width / 2, y: window.height / 2, width: 0, height: 0 };
    if (reduceMotion) {
      holeX.value = next.x;
      holeY.value = next.y;
      holeW.value = next.width;
      holeH.value = next.height;
      return;
    }
    const config = { duration: TRANSITION_MS, easing: Easing.out(Easing.cubic) };
    holeX.value = withTiming(next.x, config);
    holeY.value = withTiming(next.y, config);
    holeW.value = withTiming(next.width, config);
    holeH.value = withTiming(next.height, config);
  }, [holeH, holeW, holeX, holeY, reduceMotion, spot, window.height, window.width]);

  useEffect(() => {
    if (!isShowing) {
      balloonOpacity.value = 0;
      return;
    }
    balloonOpacity.value = 0;
    balloonOpacity.value = reduceMotion ? 1 : withTiming(1, { duration: FADE_MS });
  }, [balloonOpacity, isShowing, reduceMotion, state.step?.id]);

  // Leitor de tela: foco no texto do balão a cada etapa.
  useEffect(() => {
    if (!isShowing) return;
    const timer = setTimeout(() => {
      const node = findNodeHandle(textGroupRef.current);
      if (node) AccessibilityInfo.setAccessibilityFocus(node);
    }, FOCUS_DELAY_MS);
    return () => clearTimeout(timer);
  }, [isShowing, state.step?.id]);

  const dimProps = useAnimatedProps(() => ({
    d: buildSpotlightPath(
      screenW.value,
      screenH.value,
      holeX.value,
      holeY.value,
      holeW.value,
      holeH.value,
      SPOTLIGHT_RADIUS
    ),
  }));
  const ringProps = useAnimatedProps(() => ({
    d: buildRoundedRectPath(holeX.value, holeY.value, holeW.value, holeH.value, SPOTLIGHT_RADIUS),
  }));
  const balloonStyle = useAnimatedStyle(() => ({ opacity: balloonOpacity.value }));

  if (!state.isRunning) {
    return null;
  }

  const layout = computeBalloonLayout({
    target: spot ? state.targetRect : null,
    balloonHeight,
    window,
    insets,
    placement: state.step?.placement ?? 'auto',
  });

  const isFirst = state.index === 0;
  const isLast = state.index >= state.total - 1;
  const current = state.index + 1;
  const counter = t('tutorial.stepCounter', { current, total: state.total });
  const counterA11y = t('tutorial.stepA11y', { current, total: state.total });
  const nextLabel = isLast ? t('tutorial.done') : t('tutorial.next');
  const backLabel = t('tutorial.back');
  const skipLabel = t('tutorial.skip');

  const handleRootLayout = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    if (width > 0 && height > 0 && (width !== layoutSize?.width || height !== layoutSize?.height)) {
      setLayoutSize({ width, height });
    }
  };

  const handleBalloonLayout = (event: LayoutChangeEvent) => {
    const height = Math.round(event.nativeEvent.layout.height);
    if (height > 0 && Math.abs(height - balloonHeight) > 1) {
      setBalloonHeight(height);
    }
  };

  const balloonPosition = {
    top: layout.top,
    left: layout.left,
    width: layout.width,
    maxHeight: layout.maxHeight,
    backgroundColor: palette.sheet,
    borderColor: palette.sheetBorder,
  };

  return (
    <View
      style={styles.root}
      pointerEvents={isBlocking ? 'auto' : 'none'}
      // Toque fora dos botões do balão não chega ao app.
      onStartShouldSetResponder={() => isBlocking}
      accessibilityViewIsModal={isBlocking}
      importantForAccessibility={isBlocking ? 'yes' : 'no-hide-descendants'}
      testID="tutorial-overlay"
      onLayout={handleRootLayout}
    >
      {isBlocking ? (
        <View style={StyleSheet.absoluteFill} pointerEvents="none">
          <Svg width={window.width} height={window.height}>
            <AnimatedPath animatedProps={dimProps} fill={palette.tutorialDim} fillRule="evenodd" />
            <AnimatedPath
              animatedProps={ringProps}
              fill="none"
              stroke={palette.accentText}
              strokeWidth={surface.notice.spotlightStroke}
            />
          </Svg>
        </View>
      ) : null}

      {isShowing && state.step ? (
        <Animated.View
          style={[styles.balloon, balloonPosition, balloonStyle]}
          onLayout={handleBalloonLayout}
          testID="tutorial-balloon"
        >
          <ScrollView
            bounces={false}
            showsVerticalScrollIndicator={false}
            style={styles.bodyScroll}
          >
            <View
              ref={textGroupRef}
              accessible
              accessibilityLabel={`${state.step.title}. ${state.step.body} ${counterA11y}`}
              accessibilityLiveRegion="polite"
            >
              <Text style={[styles.title, { color: colors.text.primary }]}>{state.step.title}</Text>
              <Text style={[styles.body, { color: colors.text.secondary }]}>{state.step.body}</Text>
            </View>
          </ScrollView>

          <View style={styles.footer}>
            <Text
              style={[styles.counter, { color: palette.textMuted }]}
              importantForAccessibility="no"
              accessibilityElementsHidden
            >
              {counter}
            </Text>
            <View style={styles.actions}>
              <LinkButton
                tone="muted"
                label={skipLabel}
                accessibilityHint={t('tutorial.skipA11yHint')}
                onPress={onSkip}
                testID="tutorial-skip"
              />
              <LinkButton
                tone="muted"
                label={backLabel}
                disabled={isFirst}
                onPress={onBack}
                testID="tutorial-back"
              />
              <CompactButton label={nextLabel} onPress={onNext} testID="tutorial-next" />
            </View>
          </View>
        </Animated.View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    ...StyleSheet.absoluteFillObject,
    zIndex: surface.layers.tutorial,
    elevation: surface.layers.tutorial,
  },
  balloon: {
    position: 'absolute',
    padding: surface.card.padding,
    borderRadius: surface.card.radiusSm,
    borderWidth: surface.stroke.hairline,
    ...surfaceShadows.toast,
  },
  bodyScroll: {
    flexGrow: 0,
  },
  title: {
    fontFamily: fonts.display,
    fontSize: fontSizes.lg,
    fontWeight: fontWeights.bold,
    marginBottom: spacing.md,
  },
  body: {
    fontFamily: fonts.body,
    fontSize: fontSizes.md,
    lineHeight: surface.notice.balloonBodyLineHeight,
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: spacing.lg,
    gap: spacing.md,
  },
  counter: {
    fontFamily: fonts.mono,
    fontSize: fontSizes.sm,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
});
