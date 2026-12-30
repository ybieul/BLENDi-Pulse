// CP-R2 — Mensagens do chat do Pulse AI:
// • UserBubble: balão da pessoa à direita, no degradê do botão principal,
//   com a ponta de baixo à direita e a hora embaixo (opcional);
// • AiMessage: avatar da IA (quadrado no degradê do hero) à esquerda e o
//   conteúdo (card da receita, aviso) ao lado;
// • AiAvatar: só o avatar (skeleton, "digitando").
// Recebem textos prontos; não traduzem.
import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { fontSizes, fonts, lineHeights, spacing, surface } from '@blendi/shared';

import { useColors } from '../../hooks/useColors';
import { AppIcon } from './icons';

const GRADIENT_START = { x: 0, y: 0 };
const GRADIENT_END = { x: 1, y: 1 };

export interface UserBubbleProps {
  text: string;
  /** Linha pequena embaixo do balão (hora). */
  meta?: string;
  testID?: string;
}

export function UserBubble({ text, meta, testID }: UserBubbleProps) {
  const colors = useColors();
  const palette = colors.surface;
  return (
    <View style={styles.userWrap} testID={testID}>
      <LinearGradient colors={palette.primary.colors} start={GRADIENT_START} end={GRADIENT_END} style={styles.userBubble}>
        <Text style={[styles.userText, { color: palette.primaryText }]}>{text}</Text>
      </LinearGradient>
      {meta ? <Text style={[styles.meta, { color: palette.textMuted }]}>{meta}</Text> : null}
    </View>
  );
}

export function AiAvatar({ testID }: { testID?: string }) {
  const palette = useColors().surface;
  return (
    <LinearGradient
      testID={testID}
      colors={palette.hero.colors}
      locations={palette.hero.locations}
      start={GRADIENT_START}
      end={GRADIENT_END}
      style={styles.avatar}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <AppIcon name="pulseAi" size={surface.square.md.icon} color={palette.heroText} />
    </LinearGradient>
  );
}

export function AiMessage({ children, testID }: { children: ReactNode; testID?: string }) {
  return (
    <View style={styles.aiRow} testID={testID}>
      <AiAvatar />
      <View style={styles.aiContent}>{children}</View>
    </View>
  );
}

/** Raio do card ao lado do avatar: canto de cima à esquerda em ponta. */
export const AI_CARD_RADIUS = {
  borderRadius: surface.chat.cardRadius,
  borderTopLeftRadius: surface.chat.bubbleTail,
} as const;

const styles = StyleSheet.create({
  userWrap: { alignSelf: 'flex-end', maxWidth: surface.chat.bubbleMaxWidth, gap: spacing.sm },
  userBubble: {
    paddingHorizontal: surface.inner.padding + spacing.xs,
    paddingVertical: surface.inner.padding,
    borderRadius: surface.chat.bubbleRadius,
    borderBottomRightRadius: surface.chat.bubbleTail,
  },
  userText: { fontFamily: fonts.body, fontSize: surface.type.body, lineHeight: surface.type.body * lineHeights.snug },
  meta: { alignSelf: 'flex-end', fontFamily: fonts.body, fontSize: fontSizes.xs },
  aiRow: { flexDirection: 'row', alignItems: 'flex-start', gap: surface.chat.gap },
  aiContent: { flex: 1, minWidth: 0 },
  avatar: {
    width: surface.square.md.size,
    height: surface.square.md.size,
    borderRadius: surface.square.md.radius,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
