// apps/mobile/src/components/pulseAi/PulseAITabBar.tsx
// CP-D2 — Seletor do topo do Pulse AI: "Pulse AI" | "Pantry Scanner".
//
// Fica acima das duas telas (o PulseAITabNavigator desenha), com o inset do
// topo; as telas abaixo não aplicam mais o inset de cima. Cada aba tem 44 pt
// de altura mínima, papel "tab" e estado selecionado para o leitor de tela.
// No plano grátis, a aba do Pantry mostra as leituras restantes do ciclo
// (quando conhecidas; Pro não tem contador).
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import { borderRadius, fontSizes, fonts, fontWeights, spacing } from '@blendi/shared';

import { TutorialAnchor } from '../../features/tutorial/TutorialAnchor';
import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';

export type PulseAITabKey = 'chat' | 'pantry';

export const PULSE_AI_TAB_MIN_HEIGHT = 44;

interface PulseAITabBarProps {
  activeTab: PulseAITabKey;
  onSelect: (tab: PulseAITabKey) => void;
  /** Leituras restantes no ciclo (plano grátis). null = sem contador (Pro ou ainda desconhecido). */
  pantryScansRemaining: number | null;
}

export function PulseAITabBar({ activeTab, onSelect, pantryScansRemaining }: PulseAITabBarProps) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { t } = useAppTranslation();

  const styles = StyleSheet.create({
    container: {
      paddingTop: insets.top + spacing.md,
      paddingHorizontal: spacing['3xl'],
      paddingBottom: spacing.sm,
      backgroundColor: colors.background.primary,
    },
    tabList: {
      flexDirection: 'row',
      padding: spacing.xs,
      gap: spacing.xs,
      borderRadius: borderRadius.md,
      borderWidth: 1,
      borderColor: colors.overlay.plum[10],
      backgroundColor: colors.overlay.plum[6],
    },
    tabSlot: {
      flex: 1,
    },
    tab: {
      flex: 1,
      minHeight: PULSE_AI_TAB_MIN_HEIGHT,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.sm,
      paddingHorizontal: spacing.md,
      borderRadius: borderRadius.md - spacing.xs,
      borderWidth: 1,
      borderColor: colors.background.primaryTransparent,
    },
    tabSelected: {
      backgroundColor: colors.overlay.pulse[22],
      borderColor: colors.overlay.pulse[55],
    },
    label: {
      flexShrink: 1,
      color: colors.text.secondary,
      fontFamily: fonts.body,
      fontSize: fontSizes.sm,
      fontWeight: fontWeights.medium,
    },
    labelSelected: {
      color: colors.text.primary,
      fontWeight: fontWeights.bold,
    },
    badge: {
      minWidth: 20,
      height: 20,
      paddingHorizontal: spacing.sm,
      borderRadius: borderRadius.full,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.brand.pulse,
    },
    badgeText: {
      color: colors.text.inverse,
      fontFamily: fonts.body,
      fontSize: fontSizes.xs,
      fontWeight: fontWeights.bold,
    },
  });

  const isChat = activeTab === 'chat';
  const isPantry = activeTab === 'pantry';
  const pantryA11yLabel =
    pantryScansRemaining === null
      ? t('pulseAi.tabs.pantry')
      : t('pulseAi.tabs.pantryWithScansA11y', { count: pantryScansRemaining });

  return (
    <View style={styles.container}>
      <View accessibilityRole="tablist" style={styles.tabList}>
        <View style={styles.tabSlot}>
          <Pressable
            accessibilityRole="tab"
            accessibilityLabel={t('pulseAi.tabs.chat')}
            accessibilityState={{ selected: isChat }}
            onPress={() => onSelect('chat')}
            style={[styles.tab, isChat && styles.tabSelected]}
            testID="pulse-ai-tab-chat"
          >
            <Ionicons
              name={isChat ? 'chatbubble-ellipses' : 'chatbubble-ellipses-outline'}
              size={18}
              color={isChat ? colors.brand.pulse : colors.text.secondary}
            />
            <Text style={[styles.label, isChat && styles.labelSelected]} numberOfLines={1}>
              {t('pulseAi.tabs.chat')}
            </Text>
          </Pressable>
        </View>

        <TutorialAnchor id="pulseAi.pantryTab" style={styles.tabSlot}>
          <Pressable
            accessibilityRole="tab"
            accessibilityLabel={pantryA11yLabel}
            accessibilityState={{ selected: isPantry }}
            onPress={() => onSelect('pantry')}
            style={[styles.tab, isPantry && styles.tabSelected]}
            testID="pulse-ai-tab-pantry"
          >
            <Ionicons
              name={isPantry ? 'scan' : 'scan-outline'}
              size={18}
              color={isPantry ? colors.brand.pulse : colors.text.secondary}
            />
            <Text style={[styles.label, isPantry && styles.labelSelected]} numberOfLines={1}>
              {t('pulseAi.tabs.pantry')}
            </Text>
            {pantryScansRemaining !== null ? (
              <View
                style={styles.badge}
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
                testID="pulse-ai-tab-pantry-badge"
              >
                <Text style={styles.badgeText}>{String(pantryScansRemaining)}</Text>
              </View>
            ) : null}
          </Pressable>
        </TutorialAnchor>
      </View>
    </View>
  );
}
