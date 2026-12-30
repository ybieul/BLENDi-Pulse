// apps/mobile/src/components/shoppingList/AddToListSheet.tsx
// "Adicionar em qual lista?" (receita do Pulse AI e do Pantry). Com uma lista
// só, adiciona direto sem abrir; com nenhuma ou várias, abre a folha.
//
// CP-R9 (decisão 1) — partes da folha do kit (alça, título, fechar), as
// listas num grupo do kit (ListRow com seta), vazio e erro do kit e "Criar
// nova lista" no SecondaryButton. A animação é a de antes (valores em
// surface.motion), e a regra de abrir, adicionar, fechar e o tour iguais.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Modal, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigation } from '@react-navigation/native';
import type { NavigationProp, ParamListBase } from '@react-navigation/native';
import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import type { ShoppingListSummary } from '@blendi/shared';
import { fontSizes, fontWeights, fonts, spacing, surface } from '@blendi/shared';

import { CACHE_CONFIG, QUERY_KEYS } from '../../config/cache.config';
import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';
import type { AppTabParamList } from '../../navigation/types';
import { getLists, type ShoppingListsResult } from '../../services/shoppingList.service';
import { appendIngredientsToShoppingList, type ShoppingListIngredientInput } from '../../utils/shoppingListAddItems.utils';
import { showToast } from '../../utils/toast.utils';
import { useTutorialBlockingSurface } from '../../features/tutorial/useTutorialBlockingSurface';
import { IconButton, IconSquare, InlineNotice, ListGroup, ListRow, SecondaryButton, SheetHandle, SheetTitle, sheetStyles } from '../surface';

const motion = surface.motion;

export interface AddToListSheetProps {
  visible: boolean;
  ingredients: ShoppingListIngredientInput[];
  onClose: () => void;
}

export function AddToListSheet({
  visible,
  ingredients,
  onClose,
}: AddToListSheetProps) {
  const colors = useColors();
  const palette = colors.surface;

  const { t } = useAppTranslation();
  const queryClient = useQueryClient();
  const navigation = useNavigation<NavigationProp<ParamListBase>>();
  const { height } = useWindowDimensions();

  const translateY = useRef(new Animated.Value(height)).current;
  const backdropOpacity = useRef(new Animated.Value(0)).current;
  const autoAddTriggeredRef = useRef(false);
  const [isMounted, setIsMounted] = useState(false);
  // CP-C2: com esta folha aberta, o tutorial guiado espera.
  useTutorialBlockingSurface(isMounted);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const shoppingListsQuery = useQuery<
    ShoppingListsResult,
    Error,
    ShoppingListsResult,
    typeof QUERY_KEYS.shoppingLists
  >({
    queryKey: QUERY_KEYS.shoppingLists,
    queryFn: getLists,
    enabled: visible,
    staleTime: CACHE_CONFIG.SHOPPING_LISTS_TTL,
    retry: 1,
  });

  const activeLists = useMemo(
    () => shoppingListsQuery.data?.lists ?? [],
    [shoppingListsQuery.data],
  );
  const shouldOpenSheet = (shoppingListsQuery.isSuccess && activeLists.length !== 1) || shoppingListsQuery.isError;

  useEffect(() => {
    translateY.setValue(height);
  }, [height, translateY]);

  useEffect(() => {
    if (!visible) {
      autoAddTriggeredRef.current = false;
      setIsMounted(false);
      setIsSubmitting(false);
      return;
    }

    if (shouldOpenSheet) {
      setIsMounted(true);

      Animated.parallel([
        Animated.timing(backdropOpacity, {
          toValue: 1,
          duration: motion.sheetInMs,
          easing: Easing.out(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.spring(translateY, { toValue: 0, ...motion.sheetSpring, useNativeDriver: true }),
      ]).start();
    }
  }, [backdropOpacity, height, shouldOpenSheet, translateY, visible]);

  useEffect(() => {
    if (visible) {
      return undefined;
    }

    const animation = Animated.parallel([
      Animated.timing(backdropOpacity, {
        toValue: 0,
        duration: motion.sheetOutMs,
        easing: Easing.in(Easing.quad),
        useNativeDriver: true,
      }),
      Animated.timing(translateY, {
        toValue: height,
        duration: motion.sheetSlideOutMs,
        easing: Easing.inOut(Easing.cubic),
        useNativeDriver: true,
      }),
    ]);

    animation.start();

    return () => {
      animation.stop();
    };
  }, [backdropOpacity, height, translateY, visible]);

  const closeSheet = useCallback(() => {
    setIsMounted(false);
    onClose();
  }, [onClose]);

  const showAddConfirmation = useCallback(
    (listName: string, didSync: boolean) => {
      showToast(
        didSync
          ? t('shoppingList.addedToList', { listName })
          : t('shoppingList.savedLocally'),
      );
    },
    [t],
  );

  const handleAddToList = useCallback(
    async (list: ShoppingListSummary) => {
      if (isSubmitting || ingredients.length === 0) {
        return;
      }

      setIsSubmitting(true);

      try {
        const result = await appendIngredientsToShoppingList(queryClient, list.id, ingredients);
        showAddConfirmation(list.name, result.didSync);
        closeSheet();
      } catch {
        showToast({ message: t('common.states.error'), tone: 'error' });
        closeSheet();
      }
    },
    [closeSheet, ingredients, isSubmitting, queryClient, showAddConfirmation, t],
  );

  useEffect(() => {
    if (!visible || !shoppingListsQuery.isSuccess || activeLists.length !== 1 || autoAddTriggeredRef.current) {
      return;
    }

    autoAddTriggeredRef.current = true;
    void handleAddToList(activeLists[0]);
  }, [activeLists, handleAddToList, shoppingListsQuery.isSuccess, visible]);

  const handleCreateNewList = () => {
    closeSheet();
    // CP-N2.1: as listas moram no segmento Listas do Diário.
    navigation.getParent<BottomTabNavigationProp<AppTabParamList>>()?.navigate('Track', {
      screen: 'TrackMain',
      params: { segment: 'lists' },
    });
  };

  const shouldRenderSheet = visible && shouldOpenSheet;

  if (!shouldRenderSheet || !isMounted) {
    return null;
  }

  return (
    <Modal animationType="none" statusBarTranslucent transparent visible={isMounted}>
      <View style={sheetStyles.root}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('common.actions.close')}
          disabled={isSubmitting}
          onPress={closeSheet}
          style={StyleSheet.absoluteFill}
          testID="add-to-list-backdrop"
        >
          <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: palette.dim, opacity: backdropOpacity }]} />
        </Pressable>

        <Animated.View
          accessibilityViewIsModal
          testID="add-to-list-sheet"
          style={[
            sheetStyles.sheet,
            {
              backgroundColor: palette.sheet,
              borderColor: palette.sheetBorder,
              paddingBottom: spacing['4xl'],
              maxHeight: height * surface.shoppingList.sheetMaxHeightRatio,
              transform: [{ translateY }],
            },
          ]}
        >
          <SheetHandle />

          <View style={styles.header}>
            <SheetTitle>{t('shoppingList.addToWhichList')}</SheetTitle>
            <IconButton icon="close" variant="ghost" accessibilityLabel={t('common.actions.close')} disabled={isSubmitting} onPress={closeSheet} />
          </View>
          {activeLists.length === 0 && shoppingListsQuery.isSuccess ? (
            <Text style={[styles.subtitle, { color: colors.text.secondary }]}>{t('shoppingList.noActiveLists')}</Text>
          ) : null}

          {shoppingListsQuery.isError ? (
            <View style={styles.state}>
              <InlineNotice tone="warning" icon="offline" text={t('common.states.error')} accessibilityRole="alert" />
              <SecondaryButton label={t('common.actions.retry')} icon="refresh" onPress={() => void shoppingListsQuery.refetch()} style={styles.stretch} />
            </View>
          ) : activeLists.length === 0 ? (
            <View style={styles.state}>
              <IconSquare icon="cart" tone="pink" size="hero" />
              <Text accessibilityRole="header" style={[styles.emptyTitle, { color: colors.text.primary }]}>
                {t('shoppingList.emptyTitle')}
              </Text>
              <Text style={[styles.emptySubtitle, { color: colors.text.secondary }]}>{t('shoppingList.emptySubtitle')}</Text>
            </View>
          ) : (
            <ScrollView contentContainerStyle={styles.listContent} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
              <ListGroup>
                {activeLists.map((item, index) => (
                  <ListRow
                    key={item.id}
                    testID={`add-to-list-${item.id}`}
                    title={item.name}
                    detail={t('shoppingList.pendingItem', { count: item.pendingItems })}
                    leading={<IconSquare icon="cart" tone="pink" size="sm" />}
                    chevron
                    divider={index > 0}
                    onPress={() => {
                      void handleAddToList(item);
                    }}
                  />
                ))}
              </ListGroup>
            </ScrollView>
          )}

          <SecondaryButton
            label={t('shoppingList.createNewList')}
            icon="add"
            disabled={isSubmitting}
            onPress={handleCreateNewList}
            testID="add-to-list-create"
          />
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginBottom: spacing.md },
  subtitle: { fontFamily: fonts.body, fontSize: fontSizes.sm, marginBottom: spacing.lg },
  listContent: { paddingBottom: spacing.lg },
  state: { alignItems: 'center', justifyContent: 'center', gap: spacing.lg, paddingVertical: spacing['3xl'] },
  stretch: { alignSelf: 'stretch' },
  emptyTitle: { fontFamily: fonts.display, fontSize: surface.type.sectionTitle, fontWeight: fontWeights.bold, textAlign: 'center' },
  emptySubtitle: { fontFamily: fonts.body, fontSize: fontSizes.sm, textAlign: 'center' },
});
