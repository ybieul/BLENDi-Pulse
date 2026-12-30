// apps/mobile/src/components/pulseAi/ChatMessageSkeleton.tsx
// Skeleton de carregamento exibido como footer da FlatList enquanto o Pulse AI
// processa a resposta. Simula visualmente um cartão de receita sendo montado.
// CP-R2: no formato da resposta do redesign — avatar da IA ao lado, card com
// a faixa do copo, título, linhas e as pílulas de macros (medidas do kit).
import { StyleSheet, View } from 'react-native';
import { borderRadius, sizes, spacing, surface } from '@blendi/shared';

import { useColors } from '../../hooks/useColors';
import { AI_CARD_RADIUS, AiMessage } from '../surface';
import { SkeletonLoader } from '../ui/SkeletonLoader';

const SK = surface.chatSkeleton;

export function ChatMessageSkeleton() {
  const { dataviz, surface: palette } = useColors();
  return (
    <View style={styles.wrapper} testID="chat-message-skeleton">
      <AiMessage>
        <View style={[styles.card, AI_CARD_RADIUS, { backgroundColor: dataviz.card, borderColor: dataviz.cardBorder }]}>
          <View style={[styles.band, { backgroundColor: palette.track }]} />
          <View style={styles.body}>
            <SkeletonLoader variant="line" width="58%" height={SK.titleLine} />
            <View style={styles.macroRow}>
              <SkeletonLoader variant="line" width={SK.pillWidth} height={SK.pill} style={styles.macroPill} />
              <SkeletonLoader variant="line" width={SK.pillWidth} height={SK.pill} style={styles.macroPill} />
              <SkeletonLoader variant="line" width={SK.pillWidth} height={SK.pill} style={styles.macroPill} />
              <SkeletonLoader variant="line" width={SK.pillWidthWide} height={SK.pill} style={styles.macroPill} />
            </View>
            <SkeletonLoader variant="line" width="80%" height={SK.line} />
            <SkeletonLoader variant="line" width="65%" height={SK.line} />
            <SkeletonLoader variant="line" width="72%" height={SK.line} />
          </View>
        </View>
      </AiMessage>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: { marginHorizontal: surface.screen.paddingX, marginBottom: spacing.xl, marginTop: spacing.md },
  card: { borderWidth: sizes.hairline, overflow: 'hidden', minHeight: SK.cardMinHeight },
  band: { height: surface.recipeArt.md.band },
  body: { padding: surface.card.padding, gap: spacing.lg },
  macroRow: { flexDirection: 'row', gap: spacing.md, flexWrap: 'wrap' },
  macroPill: { borderRadius: borderRadius.full },
});
