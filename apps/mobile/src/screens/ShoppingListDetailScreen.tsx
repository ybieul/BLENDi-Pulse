// apps/mobile/src/screens/ShoppingListDetailScreen.tsx
// Itens de uma lista de compras: marcar, apagar, adicionar, limpar comprados e
// importar dos favoritos, online e offline (fila: markListDirty).
//
// CP-R9 (decisão 1) — visual do kit, na linguagem de Minha dieta: cabeçalho
// da dieta (voltar + título grande + ações de 44 pt com rótulo), seções
// "Comprar" e "No carrinho" em grupos do kit, cada item na linha com check do
// Pantry (CheckRow: papel de checkbox com o estado anunciado, comprado riscado,
// lixeira ao lado com rótulo) e o rodapé com os campos e o "+" do kit. O
// rodapé mede a própria altura para a lista nunca ficar por baixo dele (fonte
// grande). Fundo: o brilho do kit no lugar da aurora (decisão 2). Lógica,
// ordem, mensagens e fila offline iguais.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Animated,
  Keyboard,
  LayoutAnimation,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import type { EmitterSubscription, KeyboardEvent, LayoutChangeEvent } from 'react-native';
import type { ShoppingListDetail, ShoppingListItem } from '@blendi/shared';
import { fontSizes, fontWeights, fonts, sizes, spacing, surface } from '@blendi/shared';
import { LinearGradient } from 'expo-linear-gradient';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { QUERY_KEYS } from '../config/cache.config';
import { ImportFromFavoritesSheet } from '../components/shoppingList/ImportFromFavoritesSheet';
import { ScreenGlow } from '../components/dataviz/RadialGlow';
import { CheckRow, IconButton, IconSquare, ListGroup, TextField } from '../components/surface';
import { DietScreenHeader } from '../features/diet/components/DietScreenHeader';
import { useAppTranslation } from '../hooks/useAppTranslation';
import { useColors } from '../hooks/useColors';
import type { TrackStackParamList } from '../navigation/types';
import {
  clearCheckedItems,
  getListById,
  toggleItemCheck,
  updateItems,
} from '../services/shoppingList.service';
import { useNetworkStore } from '../store/network.store';
import { markListDirty } from '../utils/shoppingListSync.utils';
import { showToast } from '../utils/toast.utils';

const DETAIL_STALE_TIME_MS = 30_000;
const motion = surface.motion;
const measures = surface.shoppingList;
const SKELETON_KEYS = Array.from({ length: measures.skeletonCards }, (_, index) => index);

interface ShoppingListItemRowProps {
  item: ShoppingListItem;
  divider: boolean;
  onToggle: (itemId: string) => void;
  onDelete: (itemId: string) => void;
}

function ShoppingListItemRow({ item, divider, onToggle, onDelete }: ShoppingListItemRowProps) {
  const palette = useColors().surface;
  const { t } = useAppTranslation();
  const quantity = item.quantity?.trim() ?? '';

  return (
    <CheckRow
      testID={`shopping-item-${item.itemId}`}
      title={item.name}
      checked={item.checked}
      struck={item.checked}
      divider={divider}
      trailing={quantity.length > 0 && !item.checked ? quantity : undefined}
      onToggle={() => onToggle(item.itemId)}
      action={
        <IconButton
          icon="trash"
          variant="ghost"
          iconColor={palette.tones.red.fg}
          accessibilityLabel={t('shoppingList.deleteItemA11y', { name: item.name })}
          onPress={() => onDelete(item.itemId)}
          testID={`shopping-item-delete-${item.itemId}`}
        />
      }
    />
  );
}

function ShoppingListLoadingPlaceholder() {
  const palette = useColors().surface;
  const pulseOpacity = useRef(new Animated.Value(motion.skeletonPulseFrom)).current;

  useEffect(() => {
    const animation = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseOpacity, { toValue: 1, duration: motion.skeletonPulseMs, useNativeDriver: true }),
        Animated.timing(pulseOpacity, { toValue: motion.skeletonPulseFrom, duration: motion.skeletonPulseMs, useNativeDriver: true }),
      ]),
    );

    animation.start();

    return () => {
      animation.stop();
    };
  }, [pulseOpacity]);

  return (
    <View style={styles.skeleton} testID="shopping-list-loading">
      {SKELETON_KEYS.map(key => (
        <Animated.View key={key} style={[styles.skeletonRow, { backgroundColor: palette.inner, opacity: pulseOpacity }]} />
      ))}
    </View>
  );
}

type ShoppingListDetailScreenProps = NativeStackScreenProps<
  TrackStackParamList,
  'ShoppingListDetail'
>;

function sortItemsByAddedAtDesc(items: ShoppingListItem[]): ShoppingListItem[] {
  return [...items].sort(
    (left, right) => new Date(right.addedAt).getTime() - new Date(left.addedAt).getTime(),
  );
}

export function ShoppingListDetailScreen({ navigation, route }: ShoppingListDetailScreenProps) {
  const colors = useColors();
  const palette = colors.surface;

  const { t } = useAppTranslation();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const isConnected = useNetworkStore((state) => state.isConnected);
  const isInternetReachable = useNetworkStore((state) => state.isInternetReachable);
  const isOffline = !isConnected || !isInternetReachable;
  const { listId, listName } = route.params;

  const [localItems, setLocalItems] = useState<ShoppingListItem[]>([]);
  const [newItemName, setNewItemName] = useState('');
  const [newItemQuantity, setNewItemQuantity] = useState('');
  const [isAdding, setIsAdding] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isImportSheetVisible, setIsImportSheetVisible] = useState(false);
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  // CP-R9 — altura real do rodapé (campos com rótulo e fonte grande): a lista
  // reserva esse espaço embaixo para o último item nunca ficar coberto.
  const [footerHeight, setFooterHeight] = useState(0);
  // Marcado antes de um patch otimista no cache offline para o useEffect abaixo
  // pular o reset de localItems a partir de `data` nesse ciclo — evita que o
  // patch otimista seja imediatamente sobrescrito pelo próprio dado que ele gerou.
  const isOfflinePatchRef = useRef(false);

  const { data, isLoading } = useQuery({
    queryKey: [...QUERY_KEYS.shoppingListDetail, listId] as const,
    queryFn: () => getListById(listId),
    staleTime: DETAIL_STALE_TIME_MS,
    enabled: true,
  });

  useEffect(() => {
    if (isOfflinePatchRef.current) {
      isOfflinePatchRef.current = false;
      return;
    }

    if (data?.items) {
      setLocalItems(data.items);
    }
  }, [data]);

  // Altura do teclado rastreada manualmente em vez de KeyboardAvoidingView:
  // o rodapé de "adicionar item" é posicionado com position:absolute/bottom:0
  // (para o conteúdo da lista rolar por baixo dele), e o cálculo automático do
  // KeyboardAvoidingView depende de medir o próprio frame via onLayout, que é
  // relativo ao pai — dentro de uma tela empilhada por react-native-screens
  // isso já se mostrou instável. Aplicar a altura do teclado direto como
  // `bottom` do rodapé elimina essa dependência.
  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

    const handleShow = (event: KeyboardEvent) => {
      if (Platform.OS === 'ios' && event.duration && event.easing) {
        LayoutAnimation.configureNext({
          duration: event.duration,
          update: { duration: event.duration, type: LayoutAnimation.Types[event.easing] ?? 'keyboard' },
        });
      }

      setKeyboardHeight(event.endCoordinates.height);
    };

    const handleHide = (event: KeyboardEvent) => {
      if (Platform.OS === 'ios' && event.duration && event.easing) {
        LayoutAnimation.configureNext({
          duration: event.duration,
          update: { duration: event.duration, type: LayoutAnimation.Types[event.easing] ?? 'keyboard' },
        });
      }

      setKeyboardHeight(0);
    };

    const subscriptions: EmitterSubscription[] = [
      Keyboard.addListener(showEvent, handleShow),
      Keyboard.addListener(hideEvent, handleHide),
    ];

    return () => {
      subscriptions.forEach((subscription) => subscription.remove());
    };
  }, []);

  const patchShoppingListDetailCache = useCallback(
    (nextItems: ShoppingListItem[]) => {
      const detailKey = [...QUERY_KEYS.shoppingListDetail, listId] as const;
      const currentDetail = queryClient.getQueryData<ShoppingListDetail>(detailKey);

      if (!currentDetail) {
        return;
      }

      isOfflinePatchRef.current = true;
      queryClient.setQueryData<ShoppingListDetail>(detailKey, {
        ...currentDetail,
        items: nextItems,
        totalItems: nextItems.length,
        pendingItems: nextItems.filter((item) => !item.checked).length,
        updatedAt: new Date().toISOString(),
      });
    },
    [listId, queryClient],
  );

  const pendingItems = useMemo(
    () => sortItemsByAddedAtDesc(localItems.filter((item) => !item.checked)),
    [localItems],
  );

  const checkedItems = useMemo(
    () => sortItemsByAddedAtDesc(localItems.filter((item) => item.checked)),
    [localItems],
  );

  const handleToggleCheck = useCallback(
    (itemId: string) => {
      const previousItems = localItems;
      const currentItem = previousItems.find((item) => item.itemId === itemId);

      if (!currentItem) {
        return;
      }

      const nextItems = previousItems.map((item) =>
        item.itemId === itemId
          ? {
              ...item,
              checked: !item.checked,
            }
          : item,
      );

      setLocalItems(nextItems);

      if (isOffline) {
        markListDirty(listId);
        patchShoppingListDetailCache(nextItems);
        showToast(t('shoppingList.savedLocally'));
        return;
      }

      setIsSyncing(true);

      void toggleItemCheck(listId, itemId)
        .then((syncedItem) => {
          setLocalItems((currentItems) =>
            currentItems.map((item) => (item.itemId === itemId ? syncedItem : item)),
          );
          void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.shoppingLists });
        })
        .catch(() => {
          setLocalItems(previousItems);
        })
        .finally(() => {
          setIsSyncing(false);
        });
    },
    [isOffline, listId, localItems, patchShoppingListDetailCache, queryClient, t],
  );

  const handleDeleteItem = useCallback(
    (itemId: string) => {
      const previousItems = localItems;
      const nextItems = previousItems.filter((item) => item.itemId !== itemId);

      if (nextItems.length === previousItems.length) {
        return;
      }

      setLocalItems(nextItems);
      setIsSyncing(true);

      void updateItems(listId, nextItems)
        .then((shoppingList) => {
          setLocalItems(shoppingList.items);
          void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.shoppingLists });
        })
        .catch(() => {
          setLocalItems(previousItems);
          showToast({ message: t('common.states.error'), tone: 'error' });
        })
        .finally(() => {
          setIsSyncing(false);
        });
    },
    [listId, localItems, queryClient, t],
  );

  const handleAddItem = useCallback(() => {
    const trimmedName = newItemName.trim();

    if (trimmedName.length === 0 || isAdding) {
      return;
    }

    const previousItems = localItems;
    const nextItem: ShoppingListItem = {
      itemId: `temp_${Date.now()}`,
      name: trimmedName,
      quantity: newItemQuantity.trim() || '',
      checked: false,
      addedAt: new Date().toISOString(),
      source: 'manual',
    };
    const nextItems = [nextItem, ...previousItems];

    setIsAdding(true);
    setIsSyncing(true);
    setLocalItems(nextItems);
    setNewItemName('');
    setNewItemQuantity('');

    void updateItems(listId, nextItems)
      .then((shoppingList) => {
        setLocalItems(shoppingList.items);
        void queryClient.invalidateQueries({
          queryKey: [...QUERY_KEYS.shoppingListDetail, listId] as const,
        });
        void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.shoppingLists });
      })
      .catch(() => {
        // Não reverte o item local — mesmo padrão de appendIngredientsToShoppingList:
        // mantém o item otimista, marca a lista dirty, e deixa o reconnect sync
        // reenviar o array completo (incluindo este item) para o backend.
        markListDirty(listId);
        patchShoppingListDetailCache(nextItems);
        showToast(t('shoppingList.savedLocally'));
      })
      .finally(() => {
        setIsAdding(false);
        setIsSyncing(false);
      });
  }, [isAdding, listId, localItems, newItemName, newItemQuantity, patchShoppingListDetailCache, queryClient, t]);

  const handleClearChecked = useCallback(() => {
    if (checkedItems.length === 0 || isSyncing) {
      return;
    }

    Alert.alert(
      t('shoppingList.clearChecked'),
      t('shoppingList.clearCheckedConfirm', { count: checkedItems.length }),
      [
        {
          text: t('common.actions.cancel'),
          style: 'cancel',
        },
        {
          text: t('shoppingList.clearChecked'),
          style: 'destructive',
          onPress: () => {
            setIsSyncing(true);

            void clearCheckedItems(listId)
              .then((result) => {
                setLocalItems(result.shoppingList.items);
                void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.shoppingLists });
              })
              .catch(() => {
                showToast({ message: t('common.states.error'), tone: 'error' });
              })
              .finally(() => {
                setIsSyncing(false);
              });
          },
        },
      ],
    );
  }, [checkedItems.length, isSyncing, listId, queryClient, t]);

  const sections = useMemo(
    () => [
      {
        key: 'toBuy',
        title: t('shoppingList.sectionToBuy'),
        data: pendingItems,
      },
      {
        key: 'inCart',
        title: t('shoppingList.sectionInCart'),
        data: checkedItems,
      },
    ].filter((section) => section.data.length > 0),
    [checkedItems, pendingItems, t],
  );

  const handleFooterLayout = useCallback((event: LayoutChangeEvent) => {
    setFooterHeight(event.nativeEvent.layout.height);
  }, []);

  return (
    <View style={[styles.root, { backgroundColor: colors.background.primary }]}>
      <ScreenGlow />

      <DietScreenHeader
        testID="shopping-list-header"
        title={listName}
        variant="editor"
        onBack={() => navigation.goBack()}
        right={
          <View style={styles.headerActions}>
            {checkedItems.length > 0 ? (
              <IconButton
                icon="clearChecked"
                variant="outline"
                accessibilityLabel={t('shoppingList.clearChecked')}
                onPress={handleClearChecked}
                testID="shopping-list-clear-checked"
              />
            ) : null}
            <IconButton
              icon="importFavorites"
              variant="outline"
              accessibilityLabel={t('shoppingList.importFromFavorites')}
              onPress={() => setIsImportSheetVisible(true)}
              testID="shopping-list-import"
            />
          </View>
        }
      />

      {isLoading && localItems.length === 0 ? (
        <ShoppingListLoadingPlaceholder />
      ) : (
        <ScrollView
          contentContainerStyle={[
            styles.listContent,
            { paddingBottom: footerHeight + spacing['3xl'] },
            localItems.length === 0 && styles.listContentEmpty,
          ]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          testID="shopping-list-items"
        >
          {sections.length === 0 ? (
            <View style={styles.emptyState} testID="shopping-list-empty">
              <IconSquare icon="cart" tone="pink" size="hero" />
              <Text accessibilityRole="header" style={[styles.emptyStateTitle, { color: colors.text.primary }]}>
                {t('shoppingList.emptyListTitle')}
              </Text>
              <Text style={[styles.emptyStateSubtitle, { color: colors.text.secondary }]}>{t('shoppingList.emptyListSubtitle')}</Text>
            </View>
          ) : (
            sections.map(section => (
              <ListGroup key={section.key} title={section.title} testID={`shopping-list-section-${section.key}`}>
                {section.data.map((item, index) => (
                  <ShoppingListItemRow
                    key={item.itemId}
                    item={item}
                    divider={index > 0}
                    onDelete={handleDeleteItem}
                    onToggle={handleToggleCheck}
                  />
                ))}
              </ListGroup>
            ))
          )}
        </ScrollView>
      )}

      <View
        onLayout={handleFooterLayout}
        style={[
          styles.footer,
          { backgroundColor: colors.background.primary, borderTopColor: palette.divider },
          keyboardHeight > 0
            ? { bottom: keyboardHeight, paddingBottom: spacing.md }
            : { paddingBottom: insets.bottom + spacing.md },
        ]}
      >
        <LinearGradient
          colors={[colors.background.primaryTransparent, colors.background.primary]}
          pointerEvents="none"
          style={styles.footerGradient}
        />

        <View style={styles.footerRow}>
          <View style={styles.nameField}>
            <TextField
              label={t('shoppingList.itemLabel')}
              onChangeText={setNewItemName}
              onSubmitEditing={handleAddItem}
              placeholder={t('shoppingList.addItemPlaceholder')}
              returnKeyType="done"
              validMark={false}
              value={newItemName}
              testID="shopping-list-new-item"
            />
          </View>

          <View style={styles.quantityField}>
            <TextField
              label={t('shoppingList.quantityLabel')}
              onChangeText={setNewItemQuantity}
              placeholder={t('shoppingList.quantityPlaceholder')}
              returnKeyType="done"
              validMark={false}
              value={newItemQuantity}
              testID="shopping-list-new-quantity"
            />
          </View>

          <IconButton
            icon="add"
            variant="primary"
            size="lg"
            accessibilityLabel={t('common.actions.add')}
            disabled={isAdding}
            onPress={handleAddItem}
            testID="shopping-list-add-item"
          />
        </View>
      </View>

      <ImportFromFavoritesSheet
        listId={listId}
        onClose={() => setIsImportSheetVisible(false)}
        visible={isImportSheetVisible}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  skeleton: { paddingHorizontal: surface.screen.paddingX, gap: spacing.md },
  skeletonRow: { height: measures.rowSkeletonHeight, borderRadius: surface.inner.radiusSm },
  listContent: { paddingHorizontal: surface.screen.paddingX, paddingTop: spacing.md, gap: spacing.xl },
  listContentEmpty: { flexGrow: 1, justifyContent: 'center' },
  emptyState: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.lg, paddingHorizontal: spacing['4xl'] },
  emptyStateTitle: { fontFamily: fonts.display, fontSize: surface.type.sectionTitle, fontWeight: fontWeights.bold, textAlign: 'center' },
  emptyStateSubtitle: { fontFamily: fonts.body, fontSize: fontSizes.sm, textAlign: 'center' },
  footer: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    paddingTop: spacing.lg,
    paddingHorizontal: surface.screen.paddingX,
    borderTopWidth: sizes.hairline,
  },
  footerGradient: { position: 'absolute', top: -spacing['2xl'], left: 0, right: 0, height: spacing['2xl'] },
  footerRow: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing.md },
  nameField: { flex: 1, minWidth: 0 },
  quantityField: { width: measures.quantityWidth },
});
