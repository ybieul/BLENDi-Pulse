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
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { borderRadius, fontSizes, fonts, fontWeights, spacing } from '@blendi/shared';

import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';

const SWIPE_DELETE_THRESHOLD = 88;
const SWIPE_START_DISTANCE = 12;

export interface SwipeToDeleteRowProps {
  children: ReactNode;
  onDelete?: () => void;
  onEdit?: () => void;
  accessibilityLabel: string;
  testID?: string;
}

export function SwipeToDeleteRow({ children, onDelete, onEdit, accessibilityLabel, testID }: SwipeToDeleteRowProps) {
  const colors = useColors();
  const { t } = useAppTranslation();
  const translateX = useRef(new Animated.Value(0)).current;
  const onDeleteRef = useRef(onDelete);
  onDeleteRef.current = onDelete;

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_event, gesture) =>
          onDeleteRef.current !== undefined
          && Math.abs(gesture.dx) > SWIPE_START_DISTANCE
          && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.5,
        onPanResponderMove: (_event, gesture) => {
          translateX.setValue(Math.min(0, gesture.dx));
        },
        onPanResponderRelease: (_event, gesture) => {
          if (gesture.dx <= -SWIPE_DELETE_THRESHOLD) {
            Animated.timing(translateX, { toValue: -600, duration: 160, useNativeDriver: true }).start(() => {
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
    [translateX],
  );

  const actions = [
    ...(onEdit ? [{ name: 'edit', label: t('diary.actions.edit') }] : []),
    ...(onDelete ? [{ name: 'delete', label: t('diary.actions.delete') }] : []),
  ];

  const handleAction = (event: AccessibilityActionEvent) => {
    if (event.nativeEvent.actionName === 'edit') onEdit?.();
    if (event.nativeEvent.actionName === 'delete') onDelete?.();
  };

  const styles = StyleSheet.create({
    container: { borderRadius: borderRadius.md, overflow: 'hidden' },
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
    front: { backgroundColor: colors.background.primary },
  });

  return (
    <View style={styles.container}>
      {onDelete ? (
        <View style={styles.behind} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
          <View style={styles.behindContent}>
            <Ionicons name="trash-outline" size={18} color={colors.text.inverse} />
            <Text style={styles.behindLabel}>{t('diary.actions.delete')}</Text>
          </View>
        </View>
      ) : null}
      <Animated.View style={[styles.front, { transform: [{ translateX }] }]} {...panResponder.panHandlers}>
        <Pressable
          testID={testID}
          onPress={onEdit}
          accessibilityRole={onEdit ? 'button' : undefined}
          accessibilityLabel={accessibilityLabel}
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
