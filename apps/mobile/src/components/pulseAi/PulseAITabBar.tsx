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
// a aba não usa `flex: 1` (flexGrow + minHeight 44), a linha tem altura
// mínima, o nome encolhe com "…" e a fonte grande tem teto. Sem fundo
// próprio: o navegador desenha o fundo atrás do seletor e das telas.
//
// CP-R2 — desenho do segmentado ÚNICO do kit (size 'touch', ícone e selo por
// opção). As regras do CP-D2a continuam (o kit segue as mesmas), os testIDs
// e a âncora pulseAi.pantryTab (que É o slot da aba) também. Resolve a
// pendência de fonte do R0 (peso sem família no rótulo escolhido).
import type { ReactNode } from 'react';
import { StyleSheet, View, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { sizes, spacing, surface } from '@blendi/shared';

import { TutorialAnchor } from '../../features/tutorial/TutorialAnchor';
import { useAppTranslation } from '../../hooks/useAppTranslation';
import { SEGMENTED_TOUCH_TRACK_MIN_HEIGHT, SegmentedControl } from '../surface/SegmentedControl';

export type PulseAITabKey = 'chat' | 'pantry';

export const PULSE_AI_TAB_MIN_HEIGHT = sizes.touchTarget;
/** Altura mínima da linha: a aba (44) + o respiro do trilho em cima e embaixo. */
export const PULSE_AI_TAB_LIST_MIN_HEIGHT = SEGMENTED_TOUCH_TRACK_MIN_HEIGHT;
/** Teto da fonte grande no seletor: legível sem tirar o nome de vez. */
export const PULSE_AI_TAB_MAX_FONT_SCALE = surface.type.maxFontScale;

interface PulseAITabBarProps {
  activeTab: PulseAITabKey;
  onSelect: (tab: PulseAITabKey) => void;
  /** Leituras restantes no ciclo (plano grátis). null = sem contador (Pro ou ainda desconhecido). */
  pantryScansRemaining: number | null;
}

export function PulseAITabBar({ activeTab, onSelect, pantryScansRemaining }: PulseAITabBarProps) {
  const insets = useSafeAreaInsets();
  const { t } = useAppTranslation();

  const pantryA11yLabel =
    pantryScansRemaining === null
      ? t('pulseAi.tabs.pantry')
      : t('pulseAi.tabs.pantryWithScansA11y', { count: pantryScansRemaining });

  // A âncora do tutorial é o próprio slot da aba do Pantry (a aba inteira).
  const renderSlot = (tab: PulseAITabKey, segment: ReactNode, slotStyle: ViewStyle) =>
    tab === 'pantry' ? (
      <TutorialAnchor id="pulseAi.pantryTab" key={tab} style={slotStyle} testID="pulse-ai-tab-pantry-anchor">
        {segment}
      </TutorialAnchor>
    ) : (
      <View key={tab} style={slotStyle}>
        {segment}
      </View>
    );

  return (
    <View style={[styles.container, { paddingTop: insets.top + spacing.sm }]} testID="pulse-ai-tab-bar">
      <SegmentedControl
        testID="pulse-ai-tab-list"
        testIDPrefix="pulse-ai-tab"
        size="touch"
        labelTestIDs
        ownSlot
        renderSlot={renderSlot}
        accessibilityLabel={t('pulseAi.tabs.chat')}
        value={activeTab}
        onChange={onSelect}
        options={[
          { value: 'chat', label: t('pulseAi.tabs.chat'), icon: 'chat', iconSelected: 'chatActive' },
          {
            value: 'pantry',
            label: t('pulseAi.tabs.pantry'),
            accessibilityLabel: pantryA11yLabel,
            icon: 'scan',
            iconSelected: 'scanActive',
            badge: pantryScansRemaining === null ? undefined : String(pantryScansRemaining),
            badgeTestID: 'pulse-ai-tab-pantry-badge',
          },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { paddingHorizontal: surface.screen.paddingX, paddingBottom: spacing.sm },
});
