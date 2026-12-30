// Faixa "Sem conexão" / "Conectado de novo" no topo do app.
// CP-R9 — cores da paleta (contraste testado nos dois temas: antes o texto do
// tema ficava sobre vermelho e verde translúcidos), ícone pelo mapa, medidas e
// tempos pelos tokens (os mesmos valores de antes) e a mudança anunciada ao
// leitor de tela (announceForAccessibility, como o toast). Quando aparece e
// some, iguais.
import { useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Platform,
  StyleSheet,
  Text,
  View,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  fontSizes,
  fontWeights,
  fonts,
  layoutFractions,
  sizes,
  spacing,
  surface,
} from '@blendi/shared';

import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';
import { useNetworkStore } from '../../store/network.store';
import { AppIcon } from '../surface/icons';

const motion = surface.motion;
const BANNER_HEIGHT = surface.notice.bannerHeight;
const RECONNECT_VISIBLE_MS = motion.bannerVisibleMs;
const RECONNECT_HIDE_DURATION_MS = motion.bannerHideMs;

type BannerState = 'neutral' | 'offline' | 'reconnected';

const webBackdropStyle: ViewStyle | undefined =
  Platform.OS === 'web' ? ({ backdropFilter: 'blur(12px)' } as unknown as ViewStyle) : undefined;

export function OfflineBanner() {
  const themeColors = useColors();
  const { t } = useAppTranslation();
  const insets = useSafeAreaInsets();
  const isConnected = useNetworkStore(state => state.isConnected);
  const isInternetReachable = useNetworkStore(state => state.isInternetReachable);
  const connectionType = useNetworkStore(state => state.connectionType);
  const [hasInitialized, setHasInitialized] = useState(false);
  const [bannerState, setBannerState] = useState<BannerState>('neutral');
  const translateY = useRef(new Animated.Value(-BANNER_HEIGHT)).current;
  const opacity = useRef(new Animated.Value(0)).current;
  const previousOfflineState = useRef<boolean | null>(null);
  const reconnectTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!hasInitialized && connectionType !== null) {
      setHasInitialized(true);
    }
  }, [connectionType, hasInitialized]);

  useEffect(() => {
    if (!hasInitialized) {
      return;
    }

    const isOffline = !isConnected || !isInternetReachable;
    const wasOffline = previousOfflineState.current;

    if (reconnectTimeoutRef.current) {
      clearTimeout(reconnectTimeoutRef.current);
      reconnectTimeoutRef.current = null;
    }

    if (wasOffline === isOffline) {
      return;
    }

    if (isOffline) {
      setBannerState('offline');
      opacity.setValue(1);

      Animated.parallel([
        Animated.spring(translateY, {
          toValue: 0,
          ...motion.bannerSpring,
          useNativeDriver: true,
        }),
        Animated.timing(opacity, {
          toValue: 1,
          duration: motion.bannerFadeMs,
          useNativeDriver: true,
        }),
      ]).start();
    } else if (wasOffline) {
      setBannerState('reconnected');
      translateY.setValue(0);
      opacity.setValue(1);

      reconnectTimeoutRef.current = setTimeout(() => {
        Animated.parallel([
          Animated.timing(translateY, {
            toValue: -BANNER_HEIGHT,
            duration: RECONNECT_HIDE_DURATION_MS,
            useNativeDriver: true,
          }),
          Animated.timing(opacity, {
            toValue: 0,
            duration: RECONNECT_HIDE_DURATION_MS,
            useNativeDriver: true,
          }),
        ]).start(({ finished }) => {
          if (finished) {
            setBannerState('neutral');
          }
        });
      }, RECONNECT_VISIBLE_MS);
    } else {
      setBannerState('neutral');
      translateY.setValue(-BANNER_HEIGHT);
      opacity.setValue(0);
    }

    previousOfflineState.current = isOffline;

    return () => {
      if (reconnectTimeoutRef.current) {
        clearTimeout(reconnectTimeoutRef.current);
        reconnectTimeoutRef.current = null;
      }
    };
  }, [hasInitialized, isConnected, isInternetReachable, opacity, translateY]);

  // Leitor de tela: avisa a mudança (sem conexão / de volta).
  useEffect(() => {
    if (!hasInitialized || bannerState === 'neutral') return;
    AccessibilityInfo.announceForAccessibility?.(
      bannerState === 'offline' ? t('common.noConnection') : t('common.backOnline')
    );
  }, [bannerState, hasInitialized, t]);

  useEffect(() => {
    return () => {
      if (reconnectTimeoutRef.current) {
        clearTimeout(reconnectTimeoutRef.current);
      }
    };
  }, []);

  if (!hasInitialized || bannerState === 'neutral') {
    return null;
  }

  const isOffline = bannerState === 'offline';
  const palette = themeColors.surface;
  const message = isOffline ? t('common.noConnection') : t('common.backOnline');

  return (
    <Animated.View
      pointerEvents="none"
      accessibilityRole="alert"
      testID="offline-banner"
      style={[
        styles.container,
        webBackdropStyle,
        {
          top: insets.top,
          opacity,
          transform: [{ translateY }],
          backgroundColor: isOffline ? palette.bannerOffline : palette.bannerOnline,
        },
      ]}
    >
      <View style={styles.content}>
        <AppIcon
          name={isOffline ? 'offline' : 'check'}
          size={sizes.iconXs}
          color={palette.bannerText}
        />
        <Text style={[styles.message, { color: palette.bannerText }]}>{message}</Text>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    left: 0,
    width: layoutFractions.full,
    height: BANNER_HEIGHT,
    zIndex: surface.layers.banner,
  },
  content: {
    flex: 1,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.xl,
  },
  message: {
    fontFamily: fonts.body,
    fontWeight: fontWeights.medium,
    fontSize: fontSizes.sm,
    textAlign: 'center',
  },
});
