import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { borderRadius, colors, fontSizes, fonts, shadows, spacing } from '@blendi/shared';

import { subscribeToToastDismissals, subscribeToToasts, type ToastPayload } from './toast.events';

export { showPersistentToast, showToast } from './toast.events';

const IOS_TOAST_ENTRY_OFFSET = -12;
const IOS_TOAST_BORDER_COLOR = colors.decorative.toastBorder;
const IOS_TOAST_BACKGROUND_COLOR = colors.decorative.toastBackground;
const TOAST_ACTION_BACKGROUND_COLOR = colors.brand.pulse;

export function ToastViewport() {
  const insets = useSafeAreaInsets();
  const [toast, setToast] = useState<ToastPayload | null>(null);
  const opacity = useRef(new Animated.Value(0)).current;
  const translateY = useRef(new Animated.Value(IOS_TOAST_ENTRY_OFFSET)).current;

  // useCallback: opacity/translateY sao refs estaveis e setToast e estavel, entao a
  // referencia nao muda entre renders (o efeito do toast nao reinicia a cada render).
  const dismissToast = useCallback(
    (toastId: number) => {
      Animated.parallel([
        Animated.timing(opacity, {
          toValue: 0,
          duration: 180,
          useNativeDriver: true,
        }),
        Animated.timing(translateY, {
          toValue: IOS_TOAST_ENTRY_OFFSET,
          duration: 180,
          useNativeDriver: true,
        }),
      ]).start(({ finished }) => {
        if (finished) {
          setToast((currentToast) => (currentToast?.id === toastId ? null : currentToast));
        }
      });
    },
    [opacity, translateY],
  );

  useEffect(() => {
    return subscribeToToasts((payload) => {
      setToast(payload);
      // CP-N2.1: leitor de tela ouve o aviso (ex.: "Registro apagado").
      AccessibilityInfo.announceForAccessibility?.(payload.message);
    });
  }, []);

  // CP-N2.1: fechar por código (o "Desfazer" venceu ou foi confirmado antes).
  const toastRef = useRef<ToastPayload | null>(null);
  toastRef.current = toast;
  useEffect(() => {
    return subscribeToToastDismissals((key) => {
      const current = toastRef.current;
      if (current?.key === key) dismissToast(current.id);
    });
  }, [dismissToast]);

  useEffect(() => {
    if (!toast) {
      return;
    }

    opacity.setValue(0);
    translateY.setValue(IOS_TOAST_ENTRY_OFFSET);

    Animated.parallel([
      Animated.timing(opacity, {
        toValue: 1,
        duration: 180,
        useNativeDriver: true,
      }),
      Animated.timing(translateY, {
        toValue: 0,
        duration: 180,
        useNativeDriver: true,
      }),
    ]).start();

    if (toast.duration === null) {
      return undefined;
    }

    const timeoutId = setTimeout(() => {
      dismissToast(toast.id);
    }, toast.duration);

    return () => {
      clearTimeout(timeoutId);
    };
  }, [dismissToast, opacity, toast, translateY]);

  if (!toast) {
    return null;
  }

  const handleActionPress = () => {
    toast.action?.onPress();
    dismissToast(toast.id);
  };

  const handleToastPress = () => {
    if (toast.dismissOnPress !== true) {
      return;
    }

    dismissToast(toast.id);
  };

  return (
    <View pointerEvents="box-none" style={[styles.viewport, { top: insets.top + spacing.lg }]}>
      <Pressable onPress={handleToastPress}>
        <Animated.View
          pointerEvents={toast.action || toast.dismissOnPress ? 'auto' : 'none'}
        style={[
          styles.toast,
          {
            opacity,
            transform: [{ translateY }],
          },
        ]}
        >
          {toast.title ? <Text style={styles.toastTitle}>{toast.title}</Text> : null}
          <Text style={styles.toastText}>{toast.message}</Text>
          {toast.action ? (
            <Pressable
              onPress={handleActionPress}
              style={styles.actionButton}
              accessibilityRole="button"
              accessibilityLabel={toast.action.label}
              hitSlop={8}
            >
              <Text style={styles.actionButtonText}>{toast.action.label}</Text>
            </Pressable>
          ) : null}
        </Animated.View>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  viewport: {
    position: 'absolute',
    left: spacing.lg,
    right: spacing.lg,
    zIndex: 200,
  },
  toast: {
    borderRadius: borderRadius.md,
    borderWidth: 1,
    borderColor: IOS_TOAST_BORDER_COLOR,
    backgroundColor: IOS_TOAST_BACKGROUND_COLOR,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    shadowColor: shadows.high.shadowColor,
    shadowOpacity: 0.22,
    shadowRadius: 18,
    shadowOffset: {
      width: 0,
      height: 8,
    },
  },
  toastTitle: {
    color: colors.text.inverse,
    fontFamily: fonts.display,
    fontSize: fontSizes.md,
    marginBottom: spacing.xs,
  },
  toastText: {
    color: colors.text.inverse,
    fontFamily: fonts.body,
    fontSize: fontSizes.sm,
    lineHeight: 20,
  },
  actionButton: {
    alignSelf: 'flex-start',
    marginTop: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderRadius: borderRadius.full,
    backgroundColor: TOAST_ACTION_BACKGROUND_COLOR,
  },
  actionButtonText: {
    color: colors.text.inverse,
    fontFamily: fonts.body,
    fontSize: fontSizes.sm,
    lineHeight: 18,
  },
});