// CP-N2.1 — Linha que apaga ao deslizar para a esquerda. Sem biblioteca nova:
// PanResponder + Animated do próprio React Native (o app não monta o
// GestureHandlerRootView). Para leitor de tela, as mesmas ações vão como
// accessibilityActions ("Editar", "Apagar"), sem precisar do gesto.

import { useMemo, useRef, type ReactNode } from 'react';
import {
  Animated,
  PanResponder,
  Pressable,
  StyleSheet,
  Text,
  View,
  type AccessibilityActionEvent,
  type AccessibilityState,
} from 'react-native';
import { fontSizes, fonts, fontWeights, sizes, spacing, surface } from '@blendi/shared';

import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';
import { AppIcon } from '../surface/icons';

const SWIPE_DELETE_THRESHOLD = 88;
const SWIPE_START_DISTANCE = 12;

/** Ação extra do leitor de tela ('activate' = o toque duplo da linha). */
export interface SwipeRowAction {
  name: string;
  label: string;
  onAction: () => void;
}

export interface SwipeToDeleteRowProps {
  children: ReactNode;
  onDelete?: () => void;
  onEdit?: () => void;
  accessibilityLabel: string;
  /** CP-N3.3 — rótulo próprio do "Apagar" (marcação da dieta na fila: "Desmarcar"). */
  deleteLabel?: string;
  /** CP-N3.3 — ações extras (marcação da dieta: "Mais opções" / "Desmarcar"). */
  extraActions?: ReadonlyArray<SwipeRowAction>;
  accessibilityState?: AccessibilityState;
  testID?: string;
}

export function SwipeToDeleteRow({
  children,
  onDelete,
  onEdit,
  accessibilityLabel,
  deleteLabel,
  extraActions = [],
  accessibilityState,
  testID,
}: SwipeToDeleteRowProps) {
  const colors = useColors();
  const { t } = useAppTranslation();
  const translateX = useRef(new Animated.Value(0)).current;
  const onDeleteRef = useRef(onDelete);
  onDeleteRef.current = onDelete;

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_event, gesture) =>
          onDeleteRef.current !== undefined &&
          Math.abs(gesture.dx) > SWIPE_START_DISTANCE &&
          Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.5,
        onPanResponderMove: (_event, gesture) => {
          translateX.setValue(Math.min(0, gesture.dx));
        },
        onPanResponderRelease: (_event, gesture) => {
          if (gesture.dx <= -SWIPE_DELETE_THRESHOLD) {
            Animated.timing(translateX, {
              toValue: -surface.motion.swipeOutDistance,
              duration: surface.motion.swipeOutMs,
              useNativeDriver: true,
            }).start(() => {
              onDeleteRef.current?.();
              translateX.setValue(0);
            });
            return;
          }
          Animated.spring(translateX, { toValue: 0, useNativeDriver: true }).start();
        },
        onPanResponderTerminate: () => {
          Animated.spring(translateX, { toValue: 0, useNativeDriver: true }).start();
        },
      }),
    [translateX]
  );

  const activate = extraActions.find(action => action.name === 'activate');
  const actions = [
    ...extraActions.map(({ name, label }) => ({ name, label })),
    ...(onEdit ? [{ name: 'edit', label: t('diary.actions.edit') }] : []),
    ...(onDelete ? [{ name: 'delete', label: deleteLabel ?? t('diary.actions.delete') }] : []),
  ];

  const handleAction = (event: AccessibilityActionEvent) => {
    const { actionName } = event.nativeEvent;
    const extra = extraActions.find(action => action.name === actionName);
    if (extra) {
      extra.onAction();
      return;
    }
    if (actionName === 'activate') (onEdit ?? activate?.onAction)?.();
    if (actionName === 'edit') onEdit?.();
    if (actionName === 'delete') onDelete?.();
  };
  const onPress = onEdit ?? activate?.onAction;

  const styles = StyleSheet.create({
    container: { borderRadius: surface.inner.radiusSm, overflow: 'hidden' },
    behind: {
      ...StyleSheet.absoluteFillObject,
      backgroundColor: colors.feedback.error,
      alignItems: 'flex-end',
      justifyContent: 'center',
      paddingHorizontal: spacing.xl,
    },
    behindContent: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    behindLabel: {
      color: colors.text.inverse,
      fontFamily: fonts.body,
      fontSize: fontSizes.sm,
      fontWeight: fontWeights.bold,
    },
    // CP-R1 — as linhas agora ficam dentro de cards do kit: a frente tem a cor do card.
    front: { backgroundColor: colors.dataviz.card },
  });

  return (
    <View style={styles.container}>
      {onDelete ? (
        <View
          style={styles.behind}
          importantForAccessibility="no-hide-descendants"
          accessibilityElementsHidden
        >
          <View style={styles.behindContent}>
            <AppIcon name="trash" size={sizes.iconSm} color={colors.text.inverse} />
            <Text style={styles.behindLabel}>{t('diary.actions.delete')}</Text>
          </View>
        </View>
      ) : null}
      <Animated.View
        style={[styles.front, { transform: [{ translateX }] }]}
        {...panResponder.panHandlers}
      >
        <Pressable
          testID={testID}
          onPress={onPress}
          accessibilityRole={onPress ? 'button' : undefined}
          accessibilityLabel={accessibilityLabel}
          accessibilityState={accessibilityState}
          accessibilityHint={onDelete ? t('diary.entry.swipeHint') : undefined}
          accessibilityActions={actions}
          onAccessibilityAction={handleAction}
        >
          {children}
        </Pressable>
      </Animated.View>
    </View>
  );
}
