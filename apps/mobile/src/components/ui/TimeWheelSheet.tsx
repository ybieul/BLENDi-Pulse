// apps/mobile/src/components/ui/TimeWheelSheet.tsx
// Folha de baixo para cima com duas rodas (horas : minutos), sem lib nativa.
// CP-N3.5 — antes DailyPulseTimeSheet (components/me). Virou genérica porque
// serve a dois lugares: o horário do Daily Pulse (Perfil) e o horário da
// refeição (editor da dieta).
//
// Por que travava (CP-N3.5, Tarefa 1):
//  1. O fim do arrasto (onScrollEndDrag) e o fim do embalo (onMomentumScrollEnd)
//     chamavam scrollTo({animated:true}). O scrollTo cancelava o embalo que o
//     snapToInterval nativo já tinha calculado e disparava outro fim de embalo;
//     no Android o snap nativo e o scrollTo do JS disputavam destinos
//     diferentes e a roda era puxada de volta a cada giro.
//  2. O efeito de abertura dependia de initialHour/initialMinute/height. O
//     editor da refeição calculava o horário inicial com new Date() a cada
//     render: com a folha aberta, qualquer re-render depois da virada do minuto
//     reabria a folha e devolvia as rodas ao horário inicial.
// Correção: as rodas só LEEM a posição (nada de scrollTo durante o gesto; o
// snap nativo alinha), o valor escolhido acompanha o onScroll (confirmar no
// meio do embalo grava o que está no centro) e a abertura tira uma foto dos
// valores iniciais só na transição fechado → aberto.

import { memo, useCallback, useEffect, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type AccessibilityActionEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  borderRadius,
  colors as staticColors,
  fonts,
  fontSizes,
  fontWeights,
  HOURS_PER_DAY,
  layoutFractions,
  MINUTES_PER_HOUR,
  sheetMotion,
  sizes,
  spacing,
  timeWheel,
} from '@blendi/shared';

import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';
import { AuthButton } from './AuthButton';
import { useTutorialBlockingSurface } from '../../features/tutorial/useTutorialBlockingSurface';

// ─── Constantes ───────────────────────────────────────────────────────────────

const BACKDROP_COLOR = staticColors.overlay.black[55];
const ITEM_HEIGHT = timeWheel.itemHeight;
const WHEEL_HEIGHT = ITEM_HEIGHT * timeWheel.visibleItems;
/** Quantos itens cabem acima (e abaixo) do centro. */
const ITEMS_AROUND_CENTER = Math.floor(timeWheel.visibleItems / 2);
const PADDING_VERTICAL = ITEM_HEIGHT * ITEMS_AROUND_CENTER;
/** Passo do leitor de tela (deslizar para cima/baixo). */
const A11Y_STEP = 1;

export const TIME_WHEEL_HOURS: readonly number[] = Array.from({ length: HOURS_PER_DAY }, (_, i) => i);
export const TIME_WHEEL_MINUTES: readonly number[] = Array.from({ length: MINUTES_PER_HOUR }, (_, i) => i);

function twoDigits(n: number): string {
  return String(n).padStart(2, '0');
}

function clampIndex(index: number, length: number): number {
  return Math.max(0, Math.min(length - 1, index));
}

/** Índice no centro da roda a partir da posição da rolagem. */
export function timeWheelIndexFromOffset(offsetY: number, length: number): number {
  return clampIndex(Math.round(offsetY / ITEM_HEIGHT), length);
}

// ─── Props ────────────────────────────────────────────────────────────────────

export interface TimeWheelSheetProps {
  visible: boolean;
  /** Lidos só ao abrir: mudar com a folha aberta não mexe nas rodas. */
  initialHour: number;
  initialMinute: number;
  onConfirm: (time: { hour: number; minute: number }) => void;
  onClose: () => void;
  /** Título da folha (padrão: o do Daily Pulse). */
  title?: string;
  /** Texto do botão de confirmar (padrão: o do Daily Pulse). */
  confirmLabel?: string;
}

// ─── WheelColumn ──────────────────────────────────────────────────────────────

interface WheelColumnProps {
  items: readonly number[];
  initialIndex: number;
  onIndexChange: (index: number) => void;
  accessibilityLabel: string;
  testID: string;
}

const WheelItem = memo(function WheelItem({
  value,
  dim,
  textStyle,
  dimStyle,
}: {
  value: number;
  dim: boolean;
  textStyle: object;
  dimStyle: object;
}) {
  return (
    <View style={wheelLayout.item}>
      <Text style={[textStyle, dim && dimStyle]}>{twoDigits(value)}</Text>
    </View>
  );
});

function WheelColumn({ items, initialIndex, onIndexChange, accessibilityLabel, testID }: WheelColumnProps) {
  const colors = useColors();
  const scrollRef = useRef<ScrollView>(null);
  const [selectedIndex, setSelectedIndex] = useState(() => clampIndex(initialIndex, items.length));
  const selectedRef = useRef(selectedIndex);
  // Posição inicial fixa: mudar contentOffset depois do mount faz a roda pular (iOS).
  const [initialOffset] = useState(() => ({ x: 0, y: selectedIndex * ITEM_HEIGHT }));
  const positionedRef = useRef(false);

  const select = useCallback(
    (index: number) => {
      if (index === selectedRef.current) return;
      selectedRef.current = index;
      setSelectedIndex(index);
      onIndexChange(index);
    },
    [onIndexChange],
  );

  // Só lê a posição: o snapToInterval nativo alinha a roda sozinho.
  const handleScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      select(timeWheelIndexFromOffset(event.nativeEvent.contentOffset.y, items.length));
    },
    [items.length, select],
  );

  // Android ignora contentOffset no primeiro layout: posiciona uma vez, sem animar.
  const handleLayout = useCallback(() => {
    if (positionedRef.current) return;
    positionedRef.current = true;
    scrollRef.current?.scrollTo({ y: selectedRef.current * ITEM_HEIGHT, animated: false });
  }, []);

  const handleAccessibilityAction = useCallback(
    (event: AccessibilityActionEvent) => {
      const step = event.nativeEvent.actionName === 'increment' ? A11Y_STEP
        : event.nativeEvent.actionName === 'decrement' ? -A11Y_STEP
          : 0;
      if (step === 0) return;
      const next = clampIndex(selectedRef.current + step, items.length);
      select(next);
      // Fora do gesto de rolagem: aqui o scrollTo não briga com o snap.
      scrollRef.current?.scrollTo({ y: next * ITEM_HEIGHT, animated: true });
    },
    [items.length, select],
  );

  const themed = StyleSheet.create({
    centerHighlight: {
      ...wheelLayout.centerHighlightBase,
      backgroundColor: colors.overlay.plum[7],
      borderColor: colors.overlay.plum[14],
    },
    itemText: {
      color: colors.text.primary,
      fontFamily: fonts.display,
      fontSize: timeWheel.digitFontSize,
      fontWeight: fontWeights.bold,
      letterSpacing: timeWheel.digitLetterSpacing,
    },
    itemTextDim: { opacity: timeWheel.dimOpacity },
  });

  const current = items[selectedIndex] ?? items[0] ?? 0;

  return (
    <View
      style={wheelLayout.column}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={accessibilityLabel}
      accessibilityValue={{ text: twoDigits(current) }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={handleAccessibilityAction}
      testID={testID}
    >
      {/* Faixa do centro: atrás dos números, não recebe toque. */}
      <View style={themed.centerHighlight} pointerEvents="none" />

      <ScrollView
        ref={scrollRef}
        testID={`${testID}-scroll`}
        showsVerticalScrollIndicator={false}
        snapToInterval={ITEM_HEIGHT}
        decelerationRate="fast"
        contentOffset={initialOffset}
        contentContainerStyle={wheelLayout.scrollContent}
        onLayout={handleLayout}
        onScroll={handleScroll}
        onScrollEndDrag={handleScroll}
        onMomentumScrollEnd={handleScroll}
        scrollEventThrottle={timeWheel.scrollThrottleMs}
        style={wheelLayout.scroll}
      >
        {items.map((item, idx) => (
          <WheelItem
            key={item}
            value={item}
            dim={idx !== selectedIndex}
            textStyle={themed.itemText}
            dimStyle={themed.itemTextDim}
          />
        ))}
      </ScrollView>
    </View>
  );
}

const wheelLayout = StyleSheet.create({
  column: {
    width: timeWheel.columnWidth,
    height: WHEEL_HEIGHT,
    overflow: 'hidden',
    position: 'relative',
  },
  centerHighlightBase: {
    position: 'absolute',
    top: PADDING_VERTICAL,
    left: 0,
    right: 0,
    height: ITEM_HEIGHT,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  scroll: { flex: 1 },
  scrollContent: { paddingVertical: PADDING_VERTICAL },
  item: {
    height: ITEM_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

// ─── TimeWheelSheet ───────────────────────────────────────────────────────────

export function TimeWheelSheet({
  visible,
  initialHour,
  initialMinute,
  onConfirm,
  onClose,
  title,
  confirmLabel,
}: TimeWheelSheetProps) {
  const { t } = useAppTranslation();
  const colors = useColors();

  const { height } = useWindowDimensions();
  const heightRef = useRef(height);
  heightRef.current = height;
  const insets = useSafeAreaInsets();

  const translateY = useRef(new Animated.Value(height)).current;
  const backdropOpacity = useRef(new Animated.Value(0)).current;

  const [isMounted, setIsMounted] = useState(false);
  // Com esta folha aberta, o tutorial guiado espera.
  useTutorialBlockingSurface(isMounted);

  // Foto dos valores iniciais, tirada só ao abrir. `openKey` remonta as rodas a
  // cada abertura (posição limpa, sem herdar o giro anterior).
  const [opening, setOpening] = useState({ key: 0, hour: initialHour, minute: initialMinute });
  const initialRef = useRef({ hour: initialHour, minute: initialMinute });
  initialRef.current = { hour: initialHour, minute: initialMinute };
  const selectedHourRef = useRef(initialHour);
  const selectedMinuteRef = useRef(initialMinute);
  const wasVisibleRef = useRef(false);

  useEffect(() => {
    const wasVisible = wasVisibleRef.current;
    wasVisibleRef.current = visible;

    if (visible) {
      if (wasVisible) return undefined;
      const { hour, minute } = initialRef.current;
      selectedHourRef.current = hour;
      selectedMinuteRef.current = minute;
      setOpening(prev => ({ key: prev.key + 1, hour, minute }));
      setIsMounted(true);

      // Espera o Modal ficar visível antes de animar.
      const openId = setTimeout(() => {
        Animated.parallel([
          Animated.timing(backdropOpacity, {
            toValue: 1,
            duration: sheetMotion.backdropInMs,
            easing: Easing.out(Easing.quad),
            useNativeDriver: true,
          }),
          Animated.spring(translateY, {
            toValue: 0,
            ...sheetMotion.spring,
            useNativeDriver: true,
          }),
        ]).start();
      }, sheetMotion.openDelayMs);

      return () => { clearTimeout(openId); };
    }

    if (!wasVisible) return undefined;

    const animation = Animated.parallel([
      Animated.timing(backdropOpacity, {
        toValue: 0,
        duration: sheetMotion.backdropOutMs,
        easing: Easing.in(Easing.quad),
        useNativeDriver: true,
      }),
      Animated.timing(translateY, {
        toValue: heightRef.current,
        duration: sheetMotion.slideOutMs,
        easing: Easing.inOut(Easing.cubic),
        useNativeDriver: true,
      }),
    ]);

    animation.start(({ finished }) => {
      if (finished) {
        setIsMounted(false);
        translateY.setValue(heightRef.current);
      }
    });

    return () => { animation.stop(); };
  }, [visible, backdropOpacity, translateY]);

  const handleHourChange = useCallback((idx: number) => {
    selectedHourRef.current = TIME_WHEEL_HOURS[idx] ?? idx;
  }, []);
  const handleMinuteChange = useCallback((idx: number) => {
    selectedMinuteRef.current = TIME_WHEEL_MINUTES[idx] ?? idx;
  }, []);

  const handleConfirm = useCallback(() => {
    onConfirm({
      hour: selectedHourRef.current,
      minute: selectedMinuteRef.current,
    });
    onClose();
  }, [onConfirm, onClose]);

  const styles = StyleSheet.create({
    sheet: {
      backgroundColor: colors.background.secondary,
      borderTopLeftRadius: timeWheel.sheetRadius,
      borderTopRightRadius: timeWheel.sheetRadius,
      borderTopWidth: sizes.hairline,
      borderColor: colors.overlay.plum[10],
      alignItems: 'center',
      paddingTop: spacing.lg,
      paddingHorizontal: spacing['3xl'],
    },
    handle: {
      width: timeWheel.handleWidth,
      height: timeWheel.handleHeight,
      borderRadius: borderRadius.full,
      backgroundColor: colors.overlay.plum[22],
    },
    title: {
      marginTop: spacing.xl,
      color: colors.text.primary,
      fontFamily: fonts.display,
      fontSize: fontSizes.lg,
      fontWeight: fontWeights.bold,
      opacity: timeWheel.titleOpacity,
      letterSpacing: timeWheel.titleLetterSpacing,
    },
    separator: {
      color: colors.text.primary,
      fontFamily: fonts.display,
      fontSize: timeWheel.digitFontSize,
      fontWeight: fontWeights.bold,
      opacity: timeWheel.separatorOpacity,
      marginBottom: spacing.sm,
    },
  });

  if (!isMounted) {
    return null;
  }

  return (
    <Modal transparent visible={isMounted} animationType="none" statusBarTranslucent onRequestClose={onClose}>
      <View style={sheetLayout.modalRoot}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('timeWheel.close')}
          onPress={onClose}
          style={StyleSheet.absoluteFillObject}
        >
          <Animated.View style={[sheetLayout.backdrop, { opacity: backdropOpacity }]} />
        </Pressable>

        <Animated.View
          style={[
            styles.sheet,
            { paddingBottom: Math.max(insets.bottom, spacing.xl) },
            { transform: [{ translateY }] },
          ]}
          testID="time-wheel-sheet"
        >
          <View style={styles.handle} />

          <Text style={styles.title} accessibilityRole="header">
            {title ?? t('me.notifications.timePicker.title')}
          </Text>

          <View style={sheetLayout.wheelsRow}>
            <WheelColumn
              key={`hour-${opening.key}`}
              items={TIME_WHEEL_HOURS}
              initialIndex={opening.hour}
              onIndexChange={handleHourChange}
              accessibilityLabel={t('timeWheel.hours')}
              testID="time-wheel-hours"
            />

            <Text style={styles.separator} importantForAccessibility="no" accessibilityElementsHidden>:</Text>

            <WheelColumn
              key={`minute-${opening.key}`}
              items={TIME_WHEEL_MINUTES}
              initialIndex={opening.minute}
              onIndexChange={handleMinuteChange}
              accessibilityLabel={t('timeWheel.minutes')}
              testID="time-wheel-minutes"
            />
          </View>

          <View style={sheetLayout.confirmButton}>
            <AuthButton onPress={handleConfirm} testID="time-wheel-confirm">
              {confirmLabel ?? t('me.notifications.timePicker.done')}
            </AuthButton>
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}

const sheetLayout = StyleSheet.create({
  modalRoot: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: BACKDROP_COLOR,
  },
  wheelsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.xl,
  },
  confirmButton: {
    width: layoutFractions.full,
    marginTop: spacing['3xl'],
  },
});
