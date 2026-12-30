// apps/mobile/src/screens/FavoritesListScreen.tsx
// CP1.7 — Lista de receitas favoritas do usuário.
// CP-R2 — no kit: título com voltar, FavoriteCard com o copo, vazio e erro
// com as peças do redesign. Mesma lista, mesma remoção otimista.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  LayoutAnimation,
  Platform,
  StyleSheet,
  Text,
  UIManager,
  View,
} from 'react-native';
import { FlashList } from '@shopify/flash-list';
import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { FavoriteItem, PulseAiRecipe } from '@blendi/shared';
import { fontWeights, fonts, spacing, surface } from '@blendi/shared';

import { FavoriteCard } from '../components/favorites/FavoriteCard';
import { ScreenGlow } from '../components/dataviz/RadialGlow';
import { IconSquare, PrimaryButton, ScreenTitle, SecondaryButton } from '../components/surface';
import { RecipeCardSkeleton } from '../components/ui';
import { StaleDataIndicator } from '../components/ui/StaleDataIndicator';
import { useAppTranslation } from '../hooks/useAppTranslation';
import { useColors } from '../hooks/useColors';
import { useFavorites, useRemoveFavorite } from '../hooks/useFavorites';
import { useNetworkStore } from '../store/network.store';
import type { AppTabParamList, PulseAIStackParamList } from '../navigation/types';
import { showToast } from '../utils/toast.utils';

if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

type Props = NativeStackScreenProps<PulseAIStackParamList, 'Favorites'>;

function favoriteItemToRecipe(item: FavoriteItem): PulseAiRecipe {
  return {
    title: item.recipeName,
    ingredients: item.ingredients,
    macros: {
      protein: item.protein,
      carbs: item.carbs,
      fat: item.fat,
      calories: item.calories,
    },
    prepTimeSeconds: item.prepTimeSeconds,
    blendInstruction: item.blendInstruction,
    tip: item.tip,
    hasSubstitutes: item.hasSubstitutes,
  };
}

export function FavoritesListScreen({ navigation }: Props) {
  const colors = useColors();

  const { t } = useAppTranslation();
  const insets = useSafeAreaInsets();
  const { favorites, isLoading, isError, refetch, dataUpdatedAt } = useFavorites();
  const removeFavorite = useRemoveFavorite();
  const isConnected = useNetworkStore((state) => state.isConnected);

  const [pendingRemovals, setPendingRemovals] = useState<Set<string>>(new Set());
  const [isRefreshing, setIsRefreshing] = useState(false);

  const displayedFavorites = useMemo(
    () => favorites.filter((favorite) => !pendingRemovals.has(favorite.id)),
    [favorites, pendingRemovals],
  );

  const emptyOpacity = useRef(new Animated.Value(0)).current;
  const emptyScale = useRef(new Animated.Value(surface.motion.emptyEntryScale)).current;

  useEffect(() => {
    if (!isLoading && !isError && displayedFavorites.length === 0) {
      emptyOpacity.setValue(0);
      emptyScale.setValue(surface.motion.emptyEntryScale);

      Animated.parallel([
        Animated.timing(emptyOpacity, {
          toValue: 1,
          duration: surface.motion.emptyEntryMs,
          useNativeDriver: true,
        }),
        Animated.timing(emptyScale, {
          toValue: 1,
          duration: surface.motion.emptyEntryMs,
          useNativeDriver: true,
        }),
      ]).start();
    }
  }, [displayedFavorites.length, emptyOpacity, emptyScale, isError, isLoading]);

  const handleStartBlend = useCallback(
    (item: FavoriteItem) => {
      const recipe = favoriteItemToRecipe(item);
      navigation
        .getParent<BottomTabNavigationProp<AppTabParamList>>()
        ?.navigate('Blend', { recipe, favoriteId: item.id });
    },
    [navigation],
  );

  const handleRemove = useCallback(
    (item: FavoriteItem) => {
      if (!isConnected) {
        showToast(t('common.actionRequiresConnection'));
        return;
      }

      LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
      setPendingRemovals((prev) => new Set([...prev, item.id]));

      removeFavorite.mutate(item.id, {
        onError: (error) => {
          LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
          setPendingRemovals((prev) => {
            const next = new Set(prev);
            next.delete(item.id);
            return next;
          });
          showToast({ message: t(error.translationKey), tone: 'error' });
        },
        onSuccess: () => {
          setPendingRemovals((prev) => {
            const next = new Set(prev);
            next.delete(item.id);
            return next;
          });
        },
      });
    },
    [isConnected, removeFavorite, t],
  );

  const handleRefresh = useCallback(async () => {
    try {
      setIsRefreshing(true);
      await refetch();
    } finally {
      setIsRefreshing(false);
    }
  }, [refetch]);

  const renderContent = () => {
    if (isLoading) {
      return (
        <View style={styles.skeletonList}>
          <RecipeCardSkeleton />
          <RecipeCardSkeleton />
          <RecipeCardSkeleton />
        </View>
      );
    }

    if (isError) {
      return (
        <View style={styles.centeredContainer}>
          <IconSquare icon="offline" tone="red" size="xl" />
          <Text style={[styles.bodyText, { color: colors.text.secondary }]} accessibilityRole="alert">
            {t('common.states.error')}
          </Text>
          <SecondaryButton label={t('common.actions.retry')} icon="refresh" onPress={() => void refetch()} />
        </View>
      );
    }

    if (displayedFavorites.length === 0) {
      return (
        <Animated.View
          style={[
            styles.centeredContainer,
            { opacity: emptyOpacity, transform: [{ scale: emptyScale }] },
          ]}
        >
          <IconSquare icon="heartOutline" tone="pink" size="xl" />
          <Text style={[styles.emptyTitle, { color: colors.text.primary }]} accessibilityRole="header">
            {t('favorites.emptyTitle')}
          </Text>
          <Text style={[styles.bodyText, { color: colors.text.secondary }]}>{t('favorites.emptySubtitle')}</Text>
          <PrimaryButton label={t('favorites.discoverRecipes')} icon="pulseAi" onPress={() => navigation.goBack()} style={styles.discoverButton} />
        </Animated.View>
      );
    }

    return (
      <FlashList
        data={displayedFavorites}
        keyExtractor={(item) => item.id}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.listContent}
        ItemSeparatorComponent={() => <View style={styles.separator} />}
        onRefresh={() => void handleRefresh()}
        refreshing={isRefreshing}
        renderItem={({ item }) => (
          <FavoriteCard
            item={item}
            onStartBlend={() => handleStartBlend(item)}
            onRemove={() => handleRemove(item)}
          />
        )}
        style={styles.list}
      />
    );
  };

  return (
    <View style={[styles.screen, { backgroundColor: colors.background.primary }]}>
      <ScreenGlow />

      <View style={[styles.header, { paddingTop: insets.top + surface.screen.topGap }]}>
        <ScreenTitle
          title={t('favorites.title')}
          back={{ label: t('navigation.pulseAI'), accessibilityLabel: t('common.actions.back'), onPress: () => navigation.goBack() }}
        />
        {/* O aviso "atualizado há N h" é absoluto (canto de baixo à direita). */}
        <View style={styles.staleIndicatorAnchor}>
          <StaleDataIndicator dataUpdatedAt={dataUpdatedAt} />
        </View>
      </View>

      {renderContent()}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: { paddingHorizontal: surface.screen.paddingX, paddingBottom: spacing.md },
  staleIndicatorAnchor: {
    position: 'relative',
    width: '100%',
    minHeight: surface.type.captionLineHeight,
  },
  skeletonList: {
    paddingHorizontal: surface.screen.paddingX,
    paddingTop: spacing.lg,
    gap: spacing.lg,
  },
  centeredContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.lg,
    paddingHorizontal: surface.screen.paddingX,
    paddingBottom: surface.screen.bottomGap,
  },
  bodyText: { fontFamily: fonts.body, fontSize: surface.type.body, lineHeight: surface.type.bodyLineHeight, textAlign: 'center' },
  emptyTitle: {
    fontFamily: fonts.display,
    fontSize: surface.type.sectionTitle,
    lineHeight: surface.type.sectionTitleLineHeight,
    fontWeight: fontWeights.bold,
    textAlign: 'center',
  },
  discoverButton: { alignSelf: 'stretch' },
  list: { flex: 1 },
  listContent: {
    paddingHorizontal: surface.screen.paddingX,
    paddingTop: spacing.lg,
    paddingBottom: surface.screen.bottomGap,
  },
  separator: { height: spacing.lg },
});
