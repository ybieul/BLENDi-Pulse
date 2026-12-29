// CP-R1 — redesign (mockup Diário): card do kit, título da seção com a
// contagem à direita e "Gerenciar" como link; itens no bloco interno.
import { useEffect, useRef } from 'react';
import {
  Animated,
  FlatList,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  type ListRenderItem,
} from 'react-native';
import * as Haptics from 'expo-haptics';

import { fonts, fontWeights, sizes, spacing, surface } from '@blendi/shared';
import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';
import type { SupplementStackItem } from '../../services/supplementStack.service';
import { SurfaceCard } from '../surface/SurfaceCard';
import { SupplementCheckItem } from './SupplementCheckItem';

const COMPLETION_SCALE = 1.15;
// Link de texto: respiro até 44 pt de toque.
const LINK_HIT_SLOP = { top: spacing.md, bottom: spacing.md, left: spacing.sm, right: spacing.sm };

function triggerSuccessHaptic() {
  if (Platform.OS === 'web') {
    return;
  }

  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
    () => undefined,
  );
}

export interface MyStackSectionProps {
  supplements: SupplementStackItem[];
  onIncrement: (supplement: SupplementStackItem) => void;
  onDecrement: (supplement: SupplementStackItem) => void;
  onManage: () => void;
  /** `isPending` da mutation compartilhada de progresso — desabilita os checks enquanto uma chamada está em voo. */
  isCheckPending?: boolean;
}

function ItemSeparator() {
  return <View style={separatorStyles.separator} />;
}

const separatorStyles = StyleSheet.create({
  separator: {
    height: spacing.sm,
  },
});

export function MyStackSection({
  supplements,
  onIncrement,
  onDecrement,
  onManage,
  isCheckPending = false,
}: MyStackSectionProps) {
  const colors = useColors();
  const palette = colors.surface;

  const { t } = useAppTranslation();
  const progressScale = useRef(new Animated.Value(1)).current;
  const wasCompleteRef = useRef(false);

  const totalCount = supplements.length;
  const checkedCount = supplements.filter((item) => item.checkedToday).length;
  const isComplete = totalCount > 0 && checkedCount === totalCount;

  useEffect(() => {
    if (isComplete && !wasCompleteRef.current) {
      triggerSuccessHaptic();

      Animated.sequence([
        Animated.spring(progressScale, {
          toValue: COMPLETION_SCALE,
          ...surface.motion.waterSpringUp,
          useNativeDriver: true,
        }),
        Animated.spring(progressScale, {
          toValue: 1,
          ...surface.motion.waterSpringDown,
          useNativeDriver: true,
        }),
      ]).start();
    }

    wasCompleteRef.current = isComplete;

    return () => {
      progressScale.stopAnimation();
    };
  }, [isComplete, progressScale]);

  const progressLabel = isComplete
    ? `${checkedCount} / ${totalCount} ✓`
    : `${checkedCount} / ${totalCount}`;

  const renderItem: ListRenderItem<SupplementStackItem> = ({ item }) => (
    <SupplementCheckItem
      supplement={item}
      onIncrement={() => onIncrement(item)}
      onDecrement={() => onDecrement(item)}
      isCheckPending={isCheckPending}
    />
  );

  const styles = StyleSheet.create({
    headerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.md,
    },
    headerLeft: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'baseline',
      gap: spacing.md,
    },
    title: {
      color: colors.text.primary,
      fontFamily: fonts.display,
      fontSize: surface.type.sectionTitle,
      lineHeight: surface.type.sectionTitleLineHeight,
      fontWeight: fontWeights.bold,
    },
    progressText: {
      color: palette.textMuted,
      fontFamily: fonts.body,
      fontSize: surface.type.body,
      fontWeight: fontWeights.medium,
    },
    progressTextComplete: {
      color: palette.tones.green.fg,
    },
    manageButton: {
      color: palette.accentText,
      fontFamily: fonts.body,
      fontSize: surface.type.body,
      fontWeight: fontWeights.bold,
    },
    emptyState: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.md,
    },
    emptyText: {
      flex: 1,
      color: palette.textMuted,
      fontFamily: fonts.body,
      fontSize: surface.type.body,
      lineHeight: surface.type.bodyLineHeight,
    },
    addLink: {
      color: palette.accentText,
      fontFamily: fonts.body,
      fontSize: surface.type.body,
      fontWeight: fontWeights.bold,
    },
    link: { minHeight: sizes.iconMd, justifyContent: 'center' },
  });

  return (
    <SurfaceCard>
      <View style={styles.headerRow}>
        <View style={styles.headerLeft}>
          <Text style={styles.title} accessibilityRole="header">
            {t('track.myStack')}
          </Text>
          {totalCount > 0 ? (
            <Animated.Text
              style={[
                styles.progressText,
                isComplete && styles.progressTextComplete,
                { transform: [{ scale: progressScale }] },
              ]}
            >
              {progressLabel}
            </Animated.Text>
          ) : null}
        </View>

        <Pressable accessibilityRole="button" onPress={onManage} hitSlop={LINK_HIT_SLOP} style={styles.link}>
          <Text style={styles.manageButton}>{t('track.manageStack')}</Text>
        </Pressable>
      </View>

      {totalCount === 0 ? (
        <View style={styles.emptyState}>
          <Text style={styles.emptyText}>{t('track.noSupplements')}</Text>
          <Pressable accessibilityRole="button" onPress={onManage} hitSlop={LINK_HIT_SLOP} style={styles.link}>
            <Text style={styles.addLink}>{t('track.addSupplement')}</Text>
          </Pressable>
        </View>
      ) : (
        <FlatList
          data={supplements}
          scrollEnabled={false}
          keyExtractor={(item) => item.supplementId}
          renderItem={renderItem}
          ItemSeparatorComponent={ItemSeparator}
        />
      )}
    </SurfaceCard>
  );
}