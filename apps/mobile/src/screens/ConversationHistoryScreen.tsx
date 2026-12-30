// apps/mobile/src/screens/ConversationHistoryScreen.tsx
// CP3.3 — Histórico de conversas do Pulse AI.
// CP-R2 — no kit: título com voltar, conversas em linhas dentro de um cartão,
// vazio e erro com as peças do redesign. Mesma consulta e mesma navegação.

import { useCallback, useState } from 'react';
import { FlatList, StyleSheet, Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { fontWeights, fonts, sizes, spacing, surface } from '@blendi/shared';
import { ScreenGlow } from '../components/dataviz/RadialGlow';
import { IconSquare, ListRow, ScreenTitle, SecondaryButton, SurfaceCard } from '../components/surface';
import { SkeletonLoader } from '../components/ui';
import { useAppTranslation } from '../hooks/useAppTranslation';
import { useColors } from '../hooks/useColors';
import { useDateFormat } from '../hooks/useDateFormat';
import { QUERY_KEYS } from '../config/cache.config';
import {
  getConversationById,
  getConversations,
  type ConversationSummary,
} from '../services/conversation.service';
import type { PulseAIStackScreenProps } from '../navigation/types';
import { showToast } from '../utils/toast.utils';

const SKELETON = surface.historySkeleton;

// ─── Card de conversa ───────────────────────────────────────────────────────

interface ConversationHistoryCardProps {
  item: ConversationSummary;
  divider: boolean;
  onPress: (item: ConversationSummary) => void;
}

function ConversationHistoryCard({ item, onPress, divider }: ConversationHistoryCardProps) {
  const { t } = useAppTranslation();
  const { formatTime } = useDateFormat();

  const recipeName = item.lastRecipeName ?? t('pulseAi.historyNoRecipe');

  let relativeTime: string;
  if (item.daysAgo <= 0) {
    relativeTime = t('common.daysAgoToday', { time: formatTime(item.createdAt) });
  } else if (item.daysAgo === 1) {
    relativeTime = t('common.daysAgoYesterday');
  } else {
    relativeTime = t('common.daysAgoN', { days: item.daysAgo });
  }
  const messages = t('pulseAi.historyMessages', { count: item.messageCount });

  return (
    <ListRow
      title={recipeName}
      detail={relativeTime}
      value={messages}
      chevron
      divider={divider}
      leading={<IconSquare icon="chat" tone="plum" size="sm" />}
      // Abrindo outra conversa: o toque é ignorado em handleConversationPress.
      onPress={() => onPress(item)}
      accessibilityLabel={`${recipeName}, ${relativeTime}, ${messages}`}
      testID={`conversation-history-${item.id}`}
    />
  );
}

// ─── Skeleton de carregamento ───────────────────────────────────────────────

function ConversationCardSkeleton() {
  return (
    <View style={styles.skeletonRow}>
      <SkeletonLoader variant="line" width={SKELETON.titleWidth} height={SKELETON.titleLine} />
      <View style={styles.skeletonFooter}>
        <SkeletonLoader variant="line" width={SKELETON.metaWidth} height={SKELETON.metaLine} />
        <SkeletonLoader variant="line" width={SKELETON.countWidth} height={SKELETON.metaLine} />
      </View>
    </View>
  );
}

// ─── ConversationHistoryScreen ───────────────────────────────────────────────

export function ConversationHistoryScreen({
  navigation,
}: PulseAIStackScreenProps<'ConversationHistory'>) {
  const colors = useColors();
  const { t } = useAppTranslation();
  const insets = useSafeAreaInsets();
  const [openingConversationId, setOpeningConversationId] = useState<string | null>(null);

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: QUERY_KEYS.conversations,
    queryFn: getConversations,
  });

  const handleConversationPress = useCallback(
    async (item: ConversationSummary) => {
      if (openingConversationId) {
        return;
      }

      setOpeningConversationId(item.id);

      try {
        const conversation = await getConversationById(item.id);
        navigation.navigate('PulseAITabs', { screen: 'PulseAIChat', params: { conversation } });
      } catch {
        showToast({ message: t('common.states.error'), tone: 'error' });
      } finally {
        setOpeningConversationId(null);
      }
    },
    [navigation, openingConversationId, t],
  );

  const renderContent = () => {
    if (isLoading) {
      return (
        <View style={styles.listContent}>
          <SurfaceCard size="sm" style={styles.groupCard}>
            {Array.from({ length: SKELETON.rows }).map((_, index) => (
              <ConversationCardSkeleton key={index} />
            ))}
          </SurfaceCard>
        </View>
      );
    }

    if (isError) {
      return (
        <View style={styles.centeredContainer}>
          <IconSquare icon="offline" tone="red" size="xl" />
          <Text style={[styles.errorText, { color: colors.text.secondary }]} accessibilityRole="alert">
            {t('common.states.error')}
          </Text>
          <SecondaryButton label={t('common.actions.retry')} onPress={() => void refetch()} icon="refresh" />
        </View>
      );
    }

    if (!data || data.length === 0) {
      return (
        <View style={styles.centeredContainer}>
          <IconSquare icon="history" tone="plum" size="xl" />
          <Text style={[styles.emptyTitle, { color: colors.text.primary }]} accessibilityRole="header">
            {t('pulseAi.historyEmptyTitle')}
          </Text>
          <Text style={[styles.emptySubtitle, { color: colors.text.secondary }]}>{t('pulseAi.historyEmptySubtitle')}</Text>
        </View>
      );
    }

    return (
      <FlatList
        data={data}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.listContent}
        showsVerticalScrollIndicator={false}
        ListHeaderComponent={header}
        renderItem={({ item, index }) => (
          <View style={[styles.rowShell, { backgroundColor: colors.dataviz.card, borderColor: colors.dataviz.cardBorder }, index === 0 && styles.rowFirst, index === data.length - 1 && styles.rowLast]}>
            <ConversationHistoryCard
              item={item}
              divider={index > 0}
              onPress={(conversation) => void handleConversationPress(conversation)}
            />
          </View>
        )}
      />
    );
  };

  const header = (
    <View style={styles.header}>
      <ScreenTitle
        title={t('pulseAi.historyTitle')}
        back={{ label: t('navigation.pulseAI'), accessibilityLabel: t('common.actions.back'), onPress: () => navigation.goBack() }}
      />
    </View>
  );

  const hasList = !isLoading && !isError && Boolean(data && data.length > 0);

  return (
    <View style={[styles.screen, { backgroundColor: colors.background.primary, paddingTop: insets.top + surface.screen.topGap }]}>
      <ScreenGlow />
      {hasList ? null : <View style={styles.headerPad}>{header}</View>}
      {renderContent()}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: { marginBottom: spacing.lg },
  headerPad: { paddingHorizontal: surface.screen.paddingX },
  listContent: {
    paddingHorizontal: surface.screen.paddingX,
    paddingBottom: surface.screen.bottomGap,
  },
  groupCard: { paddingVertical: 0 },
  // Cada linha é um pedaço do mesmo cartão (a FlatList não aceita um cartão
  // em volta de todas): borda dos lados, cantos só na primeira e na última.
  rowShell: {
    borderLeftWidth: sizes.hairline,
    borderRightWidth: sizes.hairline,
    paddingHorizontal: surface.card.paddingSm,
  },
  rowFirst: {
    borderTopWidth: sizes.hairline,
    borderTopLeftRadius: surface.card.radiusSm,
    borderTopRightRadius: surface.card.radiusSm,
  },
  rowLast: {
    borderBottomWidth: sizes.hairline,
    borderBottomLeftRadius: surface.card.radiusSm,
    borderBottomRightRadius: surface.card.radiusSm,
  },
  skeletonRow: { gap: spacing.md, paddingVertical: surface.list.rowPaddingY },
  skeletonFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  centeredContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.lg,
    paddingHorizontal: surface.screen.paddingX,
    paddingBottom: surface.screen.bottomGap,
  },
  errorText: { fontFamily: fonts.body, fontSize: surface.type.body, lineHeight: surface.type.bodyLineHeight, textAlign: 'center' },
  emptyTitle: {
    fontFamily: fonts.display,
    fontSize: surface.type.sectionTitle,
    lineHeight: surface.type.sectionTitleLineHeight,
    fontWeight: fontWeights.bold,
    textAlign: 'center',
  },
  emptySubtitle: { fontFamily: fonts.body, fontSize: surface.type.body, lineHeight: surface.type.bodyLineHeight, textAlign: 'center' },
});
