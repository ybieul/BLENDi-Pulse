// Toast do topo do app (um por vez): mensagem, título e ação opcionais,
// some sozinho (ou fica, com duration null) e é anunciado ao leitor de tela.
//
// CP-R9 — visual do kit: cartão na cor da folha do tema (claro e escuro, com o
// contraste testado em surfaceTokens.test.ts), borda e sombra da folha e a
// ação no botão compacto do kit. Antes era um cartão avermelhado fixo para
// todo aviso, inclusive os de sucesso. Tempos, posição, fila e anúncio iguais
// (announceForAccessibility nos dois sistemas; sem região viva para não falar
// duas vezes no Android).
// CP-R9 (ajustes) — tom do toast (ToastPayload.tone): 'error' e 'success'
// ganham ícone e borda da paleta (vermelho e verde dos tons, contraste testado
// nos dois temas); 'default' fica como estava.
import { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { fontSizes, fonts, lineHeights, sizes, spacing, surface, surfaceShadows } from '@blendi/shared';

import { CompactButton } from '../components/surface/Buttons';
import { AppIcon, type AppIconName } from '../components/surface/icons';
import { useColors } from '../hooks/useColors';
import { subscribeToToastDismissals, subscribeToToasts, type ToastPayload, type ToastTone } from './toast.events';

export { showPersistentToast, showToast, type ToastTone } from './toast.events';

const TONE_ICON: Record<Exclude<ToastTone, 'default'>, AppIconName> = { error: 'error', success: 'checkCircle' };

const motion = surface.motion;
const IOS_TOAST_ENTRY_OFFSET = motion.toastEntryOffset;

export function ToastViewport() {
  const colors = useColors();
  const palette = colors.surface;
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
          duration: motion.toastMs,
          useNativeDriver: true,
        }),
        Animated.timing(translateY, {
          toValue: IOS_TOAST_ENTRY_OFFSET,
          duration: motion.toastMs,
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
        duration: motion.toastMs,
        useNativeDriver: true,
      }),
      Animated.timing(translateY, {
        toValue: 0,
        duration: motion.toastMs,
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

  const toneColor =
    toast.tone === 'error' ? palette.tones.red.fg : toast.tone === 'success' ? palette.tones.green.fg : null;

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
            { backgroundColor: palette.sheet, borderColor: toneColor ?? palette.sheetBorder },
            { opacity, transform: [{ translateY }] },
          ]}
          testID="toast"
        >
          <View style={styles.body}>
            {toneColor && toast.tone !== 'default' ? (
              <View testID={`toast-icon-${toast.tone}`}>
                <AppIcon name={TONE_ICON[toast.tone]} size={sizes.iconSm} color={toneColor} />
              </View>
            ) : null}
            <View style={styles.texts}>
              {toast.title ? <Text style={[styles.toastTitle, { color: colors.text.primary }]}>{toast.title}</Text> : null}
              <Text style={[styles.toastText, { color: colors.text.primary }]}>{toast.message}</Text>
            </View>
          </View>
          {toast.action ? (
            <View style={styles.action}>
              <CompactButton label={toast.action.label} onPress={handleActionPress} />
            </View>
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
    zIndex: surface.layers.toast,
  },
  toast: {
    borderRadius: surface.inner.radius,
    borderWidth: sizes.hairline,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    ...surfaceShadows.toast,
  },
  body: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md },
  texts: { flex: 1 },
  toastTitle: {
    fontFamily: fonts.display,
    fontSize: fontSizes.md,
    marginBottom: spacing.xs,
  },
  toastText: {
    fontFamily: fonts.body,
    fontSize: fontSizes.sm,
    lineHeight: fontSizes.sm * lineHeights.normal,
  },
  action: { alignItems: 'flex-start', marginTop: spacing.md },
});
