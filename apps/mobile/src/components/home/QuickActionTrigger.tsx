import { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';

import {
  fontSizes,
  fonts,
  fontWeights,
  sizes,
  spacing,
  surface,
  QUICK_WATER_GLASS_ML,
} from '@blendi/shared';
import { AppIcon } from '../surface/icons';
import { TutorialAnchor } from '../../features/tutorial/TutorialAnchor';
import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';
import { useUnits } from '../../hooks/useUnits';
import type { AppTabNavigationProp } from '../../navigation/types';
import { useBlendStore } from '../../store/blend.store';
import { useNetworkStore } from '../../store/network.store';

const { motion } = surface;

export interface QuickActionTriggerProps {
  onLogWater: () => void | Promise<void>;
}

export function QuickActionTrigger({
  onLogWater,
}: QuickActionTriggerProps) {
  const colors = useColors();
  const palette = colors.surface;
  const WATER_ICON_COLOR = palette.tones.water.fg;

  const { t } = useAppTranslation();
  const { displayVolume } = useUnits();
  const navigation = useNavigation<AppTabNavigationProp<'Home'>>();
  const lastBlend = useBlendStore((state) => state.lastBlend);
  const isConnected = useNetworkStore((state) => state.isConnected);
  const waterScale = useRef(new Animated.Value(1)).current;
  const waterConfirmationOpacity = useRef(new Animated.Value(0)).current;
  const waterConfirmationTranslateY = useRef(new Animated.Value(0)).current;
  const offlineIndicatorTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [showOfflineIndicator, setShowOfflineIndicator] = useState(false);

  useEffect(() => {
    return () => {
      if (offlineIndicatorTimeoutRef.current) {
        clearTimeout(offlineIndicatorTimeoutRef.current);
      }

      waterScale.stopAnimation();
      waterConfirmationOpacity.stopAnimation();
      waterConfirmationTranslateY.stopAnimation();
    };
  }, [waterConfirmationOpacity, waterConfirmationTranslateY, waterScale]);

  const animateWaterConfirmation = (offlineFeedback: boolean) => {
    waterScale.stopAnimation();
    waterConfirmationOpacity.stopAnimation();
    waterConfirmationTranslateY.stopAnimation();

    if (offlineIndicatorTimeoutRef.current) {
      clearTimeout(offlineIndicatorTimeoutRef.current);
    }

    waterScale.setValue(1);
    waterConfirmationOpacity.setValue(1);
    waterConfirmationTranslateY.setValue(0);
    setShowOfflineIndicator(offlineFeedback);

    Animated.sequence([
      Animated.spring(waterScale, {
        toValue: motion.waterIconScale,
        ...motion.waterSpringUp,
        useNativeDriver: true,
      }),
      Animated.spring(waterScale, {
        toValue: 1,
        ...motion.waterSpringDown,
        useNativeDriver: true,
      }),
    ]).start();

    Animated.parallel([
      Animated.timing(waterConfirmationOpacity, {
        toValue: 0,
        duration: motion.waterConfirmMs,
        useNativeDriver: true,
      }),
      Animated.timing(waterConfirmationTranslateY, {
        toValue: -motion.waterConfirmDistance,
        duration: motion.waterConfirmMs,
        useNativeDriver: true,
      }),
    ]).start();

    offlineIndicatorTimeoutRef.current = setTimeout(() => {
      setShowOfflineIndicator(false);
      offlineIndicatorTimeoutRef.current = null;
    }, motion.waterConfirmMs);
  };

  const handleLogWaterPress = () => {
    const isOffline = !isConnected;

    animateWaterConfirmation(isOffline);

    // CP-N2.3: sem internet o copo vai para a fila (quem registra avisa
    // "Salvo — será enviado quando houver internet").
    void onLogWater();
  };

  const handleBlendPress = () => {
    if (lastBlend !== null) {
      navigation.navigate('Blend', { recipe: lastBlend });
      return;
    }

    navigation.navigate('Blend');
  };

  const waterConfirmationText = displayVolume(QUICK_WATER_GLASS_ML);

  const buttonColors = { backgroundColor: colors.dataviz.card, borderColor: colors.dataviz.cardBorder };

  return (
    <View style={styles.row}>
      <TutorialAnchor id="home.logWater" style={styles.buttonSlot}>
        <Pressable
          onPress={handleLogWaterPress}
          accessibilityRole="button"
          style={[styles.button, buttonColors]}
        >
          <Animated.View
            pointerEvents="none"
            style={[
              styles.waterConfirmation,
              {
                opacity: waterConfirmationOpacity,
                transform: [{ translateY: waterConfirmationTranslateY }],
              },
            ]}
          >
            <Text style={[styles.waterConfirmationText, { color: WATER_ICON_COLOR }]}>
              {waterConfirmationText === '—' ? waterConfirmationText : `+${waterConfirmationText}`}
            </Text>
            {showOfflineIndicator ? (
              <AppIcon name="offline" size={sizes.iconXs} color={colors.text.secondary} />
            ) : null}
          </Animated.View>

          <View style={styles.buttonContent}>
            <Animated.View style={{ transform: [{ scale: waterScale }] }}>
              <AppIcon name="water" size={sizes.iconMd} color={WATER_ICON_COLOR} />
            </Animated.View>
            <Text style={[styles.buttonLabel, { color: colors.text.primary }]} numberOfLines={1}>
              {t('home.logWater')}
            </Text>
          </View>
        </Pressable>
      </TutorialAnchor>

      <TutorialAnchor id="home.quickBlend" style={styles.buttonSlot}>
        <Pressable
          onPress={handleBlendPress}
          accessibilityRole="button"
          style={[styles.button, buttonColors]}
        >
          <View style={styles.buttonContent}>
            <AppIcon name="blend" size={sizes.iconMd} color={palette.tones.pink.fg} />
            <Text style={[styles.buttonLabel, { color: colors.text.primary }]} numberOfLines={1}>
              {lastBlend !== null ? t('home.lastBlend') : t('home.startBlend')}
            </Text>
          </View>
        </Pressable>
      </TutorialAnchor>
    </View>
  );
}
const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  // CP-C2: o flex do botão foi para o invólucro da âncora (mesmo layout).
  buttonSlot: {
    flex: 1,
  },
  button: {
    minHeight: surface.button.secondaryHeight,
    borderRadius: surface.button.secondaryRadius,
    borderWidth: sizes.hairline,
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
    overflow: 'visible',
  },
  buttonContent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
  },
  buttonLabel: {
    flexShrink: 1,
    fontFamily: fonts.body,
    fontSize: surface.type.body,
    fontWeight: fontWeights.bold,
  },
  waterConfirmation: {
    position: 'absolute',
    top: -spacing.lg,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  waterConfirmationText: {
    fontFamily: fonts.body,
    fontSize: fontSizes.xs,
    fontWeight: fontWeights.bold,
  },
});
