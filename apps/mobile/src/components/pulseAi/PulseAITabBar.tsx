// apps/mobile/src/components/pulseAi/PulseAITabBar.tsx
// CP-D2 — Seletor do topo do Pulse AI: "Pulse AI" | "Pantry Scanner".
//
// Fica acima das duas telas (o PulseAITabNavigator desenha), com o inset do
// topo; as telas abaixo não aplicam mais o inset de cima. Cada aba tem 44 pt
// de altura mínima, papel "tab" e estado selecionado para o leitor de tela.
// No plano grátis, a aba do Pantry mostra as leituras restantes do ciclo
// (quando conhecidas; Pro não tem contador).
//
// CP-D2a — Layout (bug do CP-D2: o seletor saía como uma linha de ~8 pt):
// - A aba NÃO usa `flex: 1`. Dentro do slot (coluna sem altura definida),
//   `flex: 1` vira flexBasis 0 no eixo vertical: a altura do botão não entra
//   na altura do slot nem da linha, a linha encolhe para padding + borda e o
//   botão é desenhado transbordando por baixo da tela. Agora a aba usa
//   `flexGrow: 1` (base = conteúdo, minHeight 44) e a linha tem altura mínima.
// - O slot tem `flex: 1` só no eixo da linha (larguras iguais).
// - O nome encolhe com "…" (numberOfLines 1); o ícone e o selo não encolhem.
//   A fonte do sistema escala até PULSE_AI_TAB_MAX_FONT_SCALE e a altura cresce com
//   ela (minHeight, nunca height fixa).
// - Sem fundo próprio: o navegador desenha a Aurora atrás do seletor e das
//   telas (sem emenda de cor).
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import { borderRadius, fontSizes, fonts, fontWeights, spacing } from '@blendi/shared';

import { TutorialAnchor } from '../../features/tutorial/TutorialAnchor';
import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';

export type PulseAITabKey = 'chat' | 'pantry';

export const PULSE_AI_TAB_MIN_HEIGHT = 44;

const TAB_LIST_PADDING = spacing.xs;
const TAB_LIST_BORDER = 1;
/** Altura mínima da linha: a aba (44) + padding + borda, em cima e embaixo. */
export const PULSE_AI_TAB_LIST_MIN_HEIGHT =
  PULSE_AI_TAB_MIN_HEIGHT + 2 * (TAB_LIST_PADDING + TAB_LIST_BORDER);
/** Teto da fonte grande no seletor: legível sem tirar o nome de vez. */
export const PULSE_AI_TAB_MAX_FONT_SCALE = 1.4;
const TAB_ICON_SIZE = 18;
const BADGE_MIN_SIZE = 20;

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
      paddingTop: insets.top + spacing.sm,
      paddingHorizontal: spacing.lg,
      paddingBottom: spacing.sm,
    },
    tabList: {
      flexDirection: 'row',
      alignItems: 'stretch',
      minHeight: PULSE_AI_TAB_LIST_MIN_HEIGHT,
      padding: TAB_LIST_PADDING,
      gap: spacing.xs,
      borderRadius: borderRadius.md,
      borderWidth: TAB_LIST_BORDER,
      borderColor: colors.overlay.plum[10],
      backgroundColor: colors.overlay.plum[6],
    },
    tabSlot: {
      flex: 1,
      minWidth: 0,
    },
    tab: {
      flexGrow: 1,
      minHeight: PULSE_AI_TAB_MIN_HEIGHT,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.sm,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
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
      flexShrink: 0,
      minWidth: BADGE_MIN_SIZE,
      minHeight: BADGE_MIN_SIZE,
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
    <View style={styles.container} testID="pulse-ai-tab-bar">
      <View accessibilityRole="tablist" style={styles.tabList} testID="pulse-ai-tab-list">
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
              size={TAB_ICON_SIZE}
              color={isChat ? colors.brand.pulse : colors.text.secondary}
            />
            <Text
              style={[styles.label, isChat && styles.labelSelected]}
              numberOfLines={1}
              maxFontSizeMultiplier={PULSE_AI_TAB_MAX_FONT_SCALE}
              testID="pulse-ai-tab-chat-label"
            >
              {t('pulseAi.tabs.chat')}
            </Text>
          </Pressable>
        </View>

        <TutorialAnchor id="pulseAi.pantryTab" style={styles.tabSlot} testID="pulse-ai-tab-pantry-anchor">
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
              size={TAB_ICON_SIZE}
              color={isPantry ? colors.brand.pulse : colors.text.secondary}
            />
            <Text
              style={[styles.label, isPantry && styles.labelSelected]}
              numberOfLines={1}
              maxFontSizeMultiplier={PULSE_AI_TAB_MAX_FONT_SCALE}
              testID="pulse-ai-tab-pantry-label"
            >
              {t('pulseAi.tabs.pantry')}
            </Text>
            {pantryScansRemaining !== null ? (
              <View
                style={styles.badge}
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
                testID="pulse-ai-tab-pantry-badge"
              >
                <Text style={styles.badgeText} maxFontSizeMultiplier={PULSE_AI_TAB_MAX_FONT_SCALE}>
                  {String(pantryScansRemaining)}
                </Text>
              </View>
            ) : null}
          </Pressable>
        </TutorialAnchor>
      </View>
    </View>
  );
}
