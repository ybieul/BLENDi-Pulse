// apps/mobile/src/screens/ShoppingListsScreen.tsx
// Exibe as listas de compras do usuário (ativas e arquivadas).
//
// Dados:
//   • shoppingLists         → GET /shopping-lists (ativas + canCreateMore)
//   • shoppingListsArchived → GET /shopping-lists/archived (lazy, ao expandir seção)
//
// Mutations:
//   • createList  → POST /shopping-lists → navega para ShoppingListDetail
//   • updateList  → PATCH /shopping-lists/:id (renomear / arquivar / restaurar)
//   • deleteList  → DELETE /shopping-lists/:id
//
// CP-R9 (decisão 1) — visual do kit, na linguagem de Minha dieta: título de
// seção com o "+", um cartão por lista (nome, data, selo do que falta), o
// "…" como botão irmão do cartão (o leitor de tela alcança os dois), vazio e
// erro do kit e a folha do nome com o TextField e o PrimaryButton. Fundo: o
// do Diário (sem a aurora, decisão 2). Dados, limites do grátis × Pro,
// mensagens e navegação iguais.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActionSheetIOS,
  Alert,
  Animated,
  Easing,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { NavigationProp } from '@react-navigation/native';
import type { ShoppingListSummary, UpdateShoppingListInput } from '@blendi/shared';
import { fontSizes, fontWeights, fonts, opacities, sizes, spacing, surface, textLines } from '@blendi/shared';

import { CACHE_CONFIG, QUERY_KEYS } from '../config/cache.config';
import { useAppTranslation } from '../hooks/useAppTranslation';
import { useTutorialBlockingSurface } from '../features/tutorial/useTutorialBlockingSurface';
import { useColors } from '../hooks/useColors';
import { useDateFormat } from '../hooks/useDateFormat';
import { useNetworkStore } from '../store/network.store';
import {
  createList,
  deleteList,
  getArchivedLists,
  getLists,
  updateList,
  ShoppingListServiceError,
  type ShoppingListsResult,
} from '../services/shoppingList.service';
import type { RootStackParamList, TrackStackScreenProps } from '../navigation/types';
import {
  AppIcon,
  IconButton,
  IconSquare,
  InlineNotice,
  PrimaryButton,
  SecondaryButton,
  SectionHeader,
  SheetHandle,
  SheetTitle,
  SurfaceCard,
  Tag,
  TextField,
  sheetStyles,
} from '../components/surface';
import { showToast } from '../utils/toast.utils';

const motion = surface.motion;
const measures = surface.shoppingList;
const SKELETON_KEYS = Array.from({ length: measures.skeletonCards }, (_, index) => index);

// ─── Types ────────────────────────────────────────────────────────────────────

type NameSheetMode = 'create' | 'rename';

interface RenameTarget {
  id: string;
  name: string;
}

// ─── ShoppingListCard ─────────────────────────────────────────────────────────

interface ShoppingListCardProps {
  list: ShoppingListSummary;
  onPress: () => void;
  onPressOptions: () => void;
  dimmed?: boolean;
}

function ShoppingListCard({ list, onPress, onPressOptions, dimmed = false }: ShoppingListCardProps) {
  const colors = useColors();
  const palette = colors.surface;
  const { t } = useAppTranslation();
  const { formatDate } = useDateFormat();

  const allBought = list.pendingItems === 0;
  const pendingText = allBought ? t('shoppingList.allBought') : t('shoppingList.pendingItem', { count: list.pendingItems });

  return (
    <SurfaceCard size="sm" style={[styles.card, dimmed && styles.cardDimmed]} testID={`shopping-list-card-${list.id}`}>
      <Pressable
        accessibilityRole="button"
        onPress={onPress}
        style={({ pressed }) => [styles.cardMain, pressed && styles.pressed]}
        testID={`shopping-list-open-${list.id}`}
      >
        <IconSquare icon="cart" tone="pink" size="md" />
        <View style={styles.cardTexts}>
          <Text numberOfLines={textLines.double} style={[styles.cardName, { color: colors.text.primary }]}>
            {list.name}
          </Text>
          <Text style={[styles.cardDate, { color: palette.textMuted }]}>{formatDate(list.updatedAt)}</Text>
          <View style={styles.cardTag}>
            <Tag tone={allBought ? 'inner' : 'accent'}>{pendingText}</Tag>
          </View>
        </View>
      </Pressable>
      <IconButton
        icon="more"
        variant="ghost"
        iconColor={colors.text.secondary}
        accessibilityLabel={t('shoppingList.optionsA11y', { name: list.name })}
        onPress={onPressOptions}
        testID={`shopping-list-options-${list.id}`}
      />
    </SurfaceCard>
  );
}

// ─── ArchivedSection ──────────────────────────────────────────────────────────

interface ArchivedSectionProps {
  isExpanded: boolean;
  isLoading: boolean;
  isError: boolean;
  lists: ShoppingListSummary[];
  onToggle: () => void;
  onPressCard: (list: ShoppingListSummary) => void;
  onPressOptions: (list: ShoppingListSummary) => void;
}

function ArchivedSection({ isExpanded, isLoading, isError, lists, onToggle, onPressCard, onPressOptions }: ArchivedSectionProps) {
  const colors = useColors();
  const palette = colors.surface;
  const { t } = useAppTranslation();

  return (
    <View style={styles.archivedSection}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: isExpanded }}
        onPress={onToggle}
        style={({ pressed }) => [styles.archivedToggle, { borderTopColor: palette.divider }, pressed && styles.pressed]}
        testID="shopping-lists-archived-toggle"
      >
        <IconSquare icon="archive" tone="plum" size="sm" />
        <Text style={[styles.archivedToggleLabel, { color: colors.text.secondary }]}>{t('shoppingList.archivedSection')}</Text>
        <AppIcon name={isExpanded ? 'collapse' : 'expand'} size={sizes.iconMd} color={colors.text.secondary} />
      </Pressable>

      {isExpanded ? (
        isLoading ? (
          <Text style={[styles.statusText, { color: palette.textMuted }]}>{t('common.states.loading')}</Text>
        ) : isError ? (
          <Text style={[styles.statusText, { color: palette.textMuted }]}>{t('common.states.error')}</Text>
        ) : lists.length === 0 ? null : (
          <View style={styles.archivedList}>
            {lists.map(list => (
              <ShoppingListCard
                key={list.id}
                dimmed
                list={list}
                onPress={() => onPressCard(list)}
                onPressOptions={() => onPressOptions(list)}
              />
            ))}
          </View>
        )
      ) : null}
    </View>
  );
}

// ─── ListNameSheet ────────────────────────────────────────────────────────────

interface ListNameSheetProps {
  visible: boolean;
  mode: NameSheetMode;
  initialName: string;
  isLoading: boolean;
  onConfirm: (name: string) => void;
  onClose: () => void;
}

function ListNameSheet({ visible, mode, initialName, isLoading, onConfirm, onClose }: ListNameSheetProps) {
  const colors = useColors();
  const palette = colors.surface;
  const { t } = useAppTranslation();
  const { height } = useWindowDimensions();

  const translateY = useRef(new Animated.Value(height)).current;
  const backdropOpacity = useRef(new Animated.Value(0)).current;
  const [isMounted, setIsMounted] = useState(visible);
  const [name, setName] = useState(initialName);
  // CP-N3.5 — montada (inclusive na animação de saída), o tour pausa.
  useTutorialBlockingSurface(isMounted);

  useEffect(() => {
    translateY.setValue(height);
  }, [height, translateY]);

  useEffect(() => {
    if (visible) {
      setName(initialName);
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

    animation.start(({ finished }) => {
      if (finished) {
        setIsMounted(false);
        setName('');
      }
    });

    return () => {
      animation.stop();
    };
  }, [backdropOpacity, height, initialName, translateY, visible]);

  if (!isMounted) {
    return null;
  }

  const title = mode === 'create' ? t('shoppingList.newList') : t('shoppingList.renameList');
  const buttonLabel = mode === 'create' ? t('shoppingList.createList') : t('common.actions.save');
  const trimmedName = name.trim();
  const confirm = () => {
    if (trimmedName.length > 0) {
      onConfirm(trimmedName);
    }
  };

  return (
    <Modal animationType="none" statusBarTranslucent transparent visible={isMounted}>
      <View style={sheetStyles.root}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('common.actions.close')}
          onPress={onClose}
          style={StyleSheet.absoluteFill}
          testID="shopping-list-name-sheet-backdrop"
        >
          <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: palette.dim, opacity: backdropOpacity }]} />
        </Pressable>

        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.keyboard}>
          <Animated.View
            accessibilityViewIsModal
            testID="shopping-list-name-sheet"
            style={[
              sheetStyles.sheet,
              {
                backgroundColor: palette.sheet,
                borderColor: palette.sheetBorder,
                paddingBottom: spacing['4xl'],
                maxHeight: height * surface.formSheet.maxHeightRatio,
                transform: [{ translateY }],
              },
            ]}
          >
            <SheetHandle />
            <View style={styles.sheetHeader}>
              <SheetTitle>{title}</SheetTitle>
              <IconButton icon="close" variant="ghost" accessibilityLabel={t('common.actions.close')} onPress={onClose} />
            </View>

            <View style={styles.sheetBody}>
              <TextField
                autoFocus
                label={t('shoppingList.listNameLabel')}
                onChangeText={setName}
                placeholder={t('shoppingList.listNamePlaceholder')}
                returnKeyType="done"
                validMark={false}
                value={name}
                testID="shopping-list-name-input"
              />
              <PrimaryButton
                label={buttonLabel}
                disabled={trimmedName.length === 0 || isLoading}
                loading={isLoading}
                onPress={confirm}
                testID="shopping-list-name-confirm"
              />
            </View>
          </Animated.View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

// ─── ShoppingListsScreen ──────────────────────────────────────────────────────

// CP-N2.1 — Mora no segmento Listas do Diário (sem rota própria): sem voltar
// nem título (o Diário tem), o "+" fica. "Meus alimentos", refeições salvas
// e dieta entram aqui no bloco 3.
export function ShoppingListsScreen({
  navigation,
}: {
  navigation: TrackStackScreenProps<'TrackMain'>['navigation'];
}) {
  const colors = useColors();
  const palette = colors.surface;
  const { t } = useAppTranslation();
  const queryClient = useQueryClient();
  const isConnected = useNetworkStore((state) => state.isConnected);

  // ── State ────────────────────────────────────────────────────────────────

  const [createSheetVisible, setCreateSheetVisible] = useState(false);
  const [renameTarget, setRenameTarget] = useState<RenameTarget | null>(null);
  const [isArchivedExpanded, setIsArchivedExpanded] = useState(false);

  // ── Queries ──────────────────────────────────────────────────────────────

  const {
    data: shoppingListsData,
    isLoading,
    isFetching,
    isError,
    refetch,
  } = useQuery<
    ShoppingListsResult,
    Error,
    ShoppingListsResult,
    typeof QUERY_KEYS.shoppingLists
  >({
    queryKey: QUERY_KEYS.shoppingLists,
    queryFn: getLists,
    staleTime: CACHE_CONFIG.SHOPPING_LISTS_TTL,
    retry: 1,
  });

  const {
    data: archivedData,
    isLoading: isLoadingArchived,
    isError: isErrorArchived,
  } = useQuery<
    ShoppingListSummary[],
    Error,
    ShoppingListSummary[],
    typeof QUERY_KEYS.shoppingListsArchived
  >({
    queryKey: QUERY_KEYS.shoppingListsArchived,
    queryFn: getArchivedLists,
    enabled: isArchivedExpanded,
    staleTime: 0,
    retry: 1,
  });

  const activeLists = shoppingListsData?.lists ?? [];
  const canCreateMore = shoppingListsData?.canCreateMore ?? true;
  const archivedLists = useMemo(() => archivedData ?? [], [archivedData]);

  const navigateToUpgrade = useCallback(() => {
    navigation
      .getParent()
      ?.getParent<NavigationProp<RootStackParamList>>()
      // CP-N2.3: chega aqui quando o plano grátis bateu o limite de listas.
      ?.navigate('Upgrade', { trigger: 'quota_exhausted' });
  }, [navigation]);

  // ── Mutations ────────────────────────────────────────────────────────────

  const { mutate: mutateCreate, isPending: isCreating } = useMutation({
    mutationFn: (name: string) => createList(name),
    onSuccess: (newList) => {
      void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.shoppingLists });
      setCreateSheetVisible(false);
      navigation.navigate('ShoppingListDetail', {
        listId: newList.id,
        listName: newList.name,
      });
    },
    onError: (error: unknown) => {
      if (error instanceof ShoppingListServiceError) {
        if (error.upgradeRequired) {
          setCreateSheetVisible(false);
          navigateToUpgrade();
          return;
        }
        showToast({ message: t(error.translationKey), tone: 'error' });
        return;
      }
      showToast({ message: t('common.states.error'), tone: 'error' });
    },
  });

  const { mutate: mutateUpdate, isPending: isUpdating } = useMutation({
    mutationFn: ({ id, updates }: { id: string; updates: UpdateShoppingListInput }) =>
      updateList(id, updates),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.shoppingLists });
      void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.shoppingListsArchived });
      setRenameTarget(null);
    },
    onError: (error: unknown) => {
      if (error instanceof ShoppingListServiceError && error.upgradeRequired) {
        navigateToUpgrade();
        return;
      }
      showToast({ message: t('common.states.error'), tone: 'error' });
    },
  });

  const { mutate: mutateDelete } = useMutation({
    mutationFn: (listId: string) => deleteList(listId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.shoppingLists });
      void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.shoppingListsArchived });
    },
    onError: () => {
      showToast({ message: t('common.states.error'), tone: 'error' });
    },
  });

  // ── Handlers ─────────────────────────────────────────────────────────────

  const handlePressAdd = useCallback(() => {
    if (!canCreateMore) {
      navigateToUpgrade();
      return;
    }
    setCreateSheetVisible(true);
  }, [canCreateMore, navigateToUpgrade]);

  const handlePressCard = useCallback(
    (list: ShoppingListSummary) => {
      navigation.navigate('ShoppingListDetail', {
        listId: list.id,
        listName: list.name,
      });
    },
    [navigation],
  );

  const handleDeleteConfirm = useCallback(
    (listId: string) => {
      Alert.alert(
        t('shoppingList.deleteList'),
        t('shoppingList.deleteListConfirm'),
        [
          { text: t('common.actions.cancel'), style: 'cancel' },
          {
            text: t('shoppingList.deleteList'),
            style: 'destructive',
            onPress: () => mutateDelete(listId),
          },
        ],
      );
    },
    [mutateDelete, t],
  );

  const handleArchive = useCallback(
    (listId: string) => {
      if (!isConnected) {
        showToast(t('common.actionRequiresConnection'));
        return;
      }
      mutateUpdate({ id: listId, updates: { isArchived: true } });
    },
    [isConnected, mutateUpdate, t],
  );

  const handleRestore = useCallback(
    (listId: string) => {
      if (!isConnected) {
        showToast(t('common.actionRequiresConnection'));
        return;
      }
      if (!canCreateMore) {
        showToast(t('shoppingList.freeTierLimit'));
        return;
      }
      mutateUpdate({ id: listId, updates: { isArchived: false } });
    },
    [canCreateMore, isConnected, mutateUpdate, t],
  );

  const handlePressOptions = useCallback(
    (list: ShoppingListSummary, isArchived: boolean) => {
      const activeOptions = [
        t('shoppingList.rename'),
        t('shoppingList.archive'),
        t('shoppingList.deleteList'),
        t('common.actions.cancel'),
      ];
      const archivedOptions = [
        t('shoppingList.restore'),
        t('shoppingList.deleteList'),
        t('common.actions.cancel'),
      ];

      if (Platform.OS === 'ios') {
        if (!isArchived) {
          ActionSheetIOS.showActionSheetWithOptions(
            {
              options: activeOptions,
              cancelButtonIndex: 3,
              destructiveButtonIndex: 2,
            },
            (buttonIndex) => {
              if (buttonIndex === 0) setRenameTarget({ id: list.id, name: list.name });
              else if (buttonIndex === 1) handleArchive(list.id);
              else if (buttonIndex === 2) handleDeleteConfirm(list.id);
            },
          );
        } else {
          ActionSheetIOS.showActionSheetWithOptions(
            {
              options: archivedOptions,
              cancelButtonIndex: 2,
              destructiveButtonIndex: 1,
            },
            (buttonIndex) => {
              if (buttonIndex === 0) handleRestore(list.id);
              else if (buttonIndex === 1) handleDeleteConfirm(list.id);
            },
          );
        }
      } else {
        if (!isArchived) {
          Alert.alert(list.name, undefined, [
            {
              text: activeOptions[0],
              onPress: () => setRenameTarget({ id: list.id, name: list.name }),
            },
            { text: activeOptions[1], onPress: () => handleArchive(list.id) },
            {
              text: activeOptions[2],
              style: 'destructive',
              onPress: () => handleDeleteConfirm(list.id),
            },
            { text: activeOptions[3], style: 'cancel' },
          ]);
        } else {
          Alert.alert(list.name, undefined, [
            { text: archivedOptions[0], onPress: () => handleRestore(list.id) },
            {
              text: archivedOptions[1],
              style: 'destructive',
              onPress: () => handleDeleteConfirm(list.id),
            },
            { text: archivedOptions[2], style: 'cancel' },
          ]);
        }
      }
    },
    [handleArchive, handleDeleteConfirm, handleRestore, t],
  );

  const handleCreateConfirm = useCallback(
    (name: string) => {
      if (!isConnected) {
        showToast(t('common.actionRequiresConnection'));
        return;
      }
      mutateCreate(name);
    },
    [isConnected, mutateCreate, t],
  );

  const handleRenameConfirm = useCallback(
    (name: string) => {
      if (!renameTarget) return;
      if (!isConnected) {
        showToast(t('common.actionRequiresConnection'));
        return;
      }
      mutateUpdate({ id: renameTarget.id, updates: { name } });
    },
    [isConnected, mutateUpdate, renameTarget, t],
  );

  const handleCloseNameSheet = useCallback(() => {
    setCreateSheetVisible(false);
    setRenameTarget(null);
  }, []);

  const handleToggleArchived = useCallback(() => {
    setIsArchivedExpanded((prev) => !prev);
  }, []);

  const handleArchivedOptions = useCallback(
    (list: ShoppingListSummary) => handlePressOptions(list, true),
    [handlePressOptions],
  );

  // ── Derived state ─────────────────────────────────────────────────────────

  const nameSheetVisible = createSheetVisible || renameTarget !== null;
  const nameSheetMode: NameSheetMode = renameTarget !== null ? 'rename' : 'create';
  const nameSheetInitialName = renameTarget?.name ?? '';
  const nameSheetLoading = nameSheetMode === 'create' ? isCreating : isUpdating;
  const nameSheetConfirm =
    nameSheetMode === 'create' ? handleCreateConfirm : handleRenameConfirm;

  // ── Render helpers ────────────────────────────────────────────────────────

  const renderItem = useCallback(
    ({ item }: { item: ShoppingListSummary }) => (
      <ShoppingListCard
        list={item}
        onPress={() => handlePressCard(item)}
        onPressOptions={() => handlePressOptions(item, false)}
      />
    ),
    [handlePressCard, handlePressOptions],
  );

  const renderEmpty = useCallback(
    () => (
      <View style={styles.centered} testID="shopping-lists-empty">
        <IconSquare icon="cart" tone="pink" size="hero" />
        <Text accessibilityRole="header" style={[styles.emptyTitle, { color: colors.text.primary }]}>
          {t('shoppingList.emptyTitle')}
        </Text>
        <Text style={[styles.emptySubtitle, { color: colors.text.secondary }]}>{t('shoppingList.emptySubtitle')}</Text>
        <PrimaryButton label={t('shoppingList.createFirst')} onPress={handlePressAdd} style={styles.emptyButton} />
      </View>
    ),
    [colors.text.primary, colors.text.secondary, handlePressAdd, t],
  );

  const renderFooter = useCallback(
    () => (
      <ArchivedSection
        isError={isErrorArchived}
        isExpanded={isArchivedExpanded}
        isLoading={isLoadingArchived}
        lists={archivedLists}
        onPressCard={handlePressCard}
        onPressOptions={handleArchivedOptions}
        onToggle={handleToggleArchived}
      />
    ),
    [
      archivedLists,
      handleArchivedOptions,
      handlePressCard,
      handleToggleArchived,
      isArchivedExpanded,
      isErrorArchived,
      isLoadingArchived,
    ],
  );

  // ── Render ────────────────────────────────────────────────────────────────

  return (
    <View style={styles.screen}>
      <View style={styles.header}>
        <SectionHeader
          title={t('shoppingList.title')}
          right={
            <View style={!canCreateMore && styles.locked}>
              <IconButton
                icon="add"
                variant="outline"
                iconColor={canCreateMore ? palette.accentText : colors.text.secondary}
                accessibilityLabel={t('shoppingList.createNewList')}
                onPress={handlePressAdd}
                testID="shopping-lists-add"
              />
            </View>
          }
        />
      </View>

      {isLoading ? (
        <View style={styles.skeleton} testID="shopping-lists-loading">
          {SKELETON_KEYS.map(key => (
            <View key={key} style={[styles.skeletonCard, { backgroundColor: palette.inner }]} />
          ))}
        </View>
      ) : isError ? (
        <View style={styles.centered}>
          <InlineNotice tone="warning" icon="offline" text={t('common.states.error')} accessibilityRole="alert" />
          <SecondaryButton label={t('common.actions.retry')} icon="refresh" onPress={() => void refetch()} style={styles.retryButton} />
        </View>
      ) : (
        <FlatList
          contentContainerStyle={[styles.listContent, activeLists.length === 0 && styles.listContentEmpty]}
          data={activeLists}
          ItemSeparatorComponent={ListSeparator}
          keyExtractor={item => item.id}
          keyboardShouldPersistTaps="handled"
          ListEmptyComponent={renderEmpty}
          ListFooterComponent={renderFooter}
          refreshControl={
            <RefreshControl
              refreshing={isFetching}
              onRefresh={() => {
                void refetch();
              }}
              tintColor={palette.accentText}
            />
          }
          renderItem={renderItem}
          showsVerticalScrollIndicator={false}
        />
      )}

      {/* Bottom sheets */}
      <ListNameSheet
        initialName={nameSheetInitialName}
        isLoading={nameSheetLoading}
        mode={nameSheetMode}
        onClose={handleCloseNameSheet}
        onConfirm={nameSheetConfirm}
        visible={nameSheetVisible}
      />
    </View>
  );
}

function ListSeparator() {
  return <View style={styles.separator} />;
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  pressed: { opacity: opacities.pressed },
  locked: { opacity: opacities.disabled },

  // Cabeçalho da seção (o Diário já tem o título grande e o fundo)
  header: { paddingHorizontal: surface.screen.paddingX, paddingTop: surface.screen.gap, paddingBottom: spacing.md },

  // Cartão da lista
  card: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.md },
  cardDimmed: { opacity: measures.archivedOpacity },
  cardMain: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: spacing.lg, minHeight: sizes.touchTarget },
  cardTexts: { flex: 1, minWidth: 0, gap: spacing.xs },
  cardName: { fontFamily: fonts.display, fontSize: fontSizes.md, fontWeight: fontWeights.bold },
  cardDate: { fontFamily: fonts.body, fontSize: surface.type.caption },
  cardTag: { flexDirection: 'row', marginTop: spacing.xs },

  // Arquivadas
  archivedSection: { marginTop: spacing['3xl'], gap: spacing.md },
  archivedToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.lg,
    minHeight: sizes.touchTarget,
    paddingVertical: spacing.md,
    borderTopWidth: sizes.hairline,
  },
  archivedToggleLabel: { flex: 1, fontFamily: fonts.body, fontSize: fontSizes.sm, fontWeight: fontWeights.bold },
  archivedList: { gap: spacing.md },
  statusText: { fontFamily: fonts.body, fontSize: fontSizes.sm, textAlign: 'center', paddingVertical: spacing.lg },

  // Carregando
  skeleton: { paddingHorizontal: surface.screen.paddingX, paddingTop: spacing.lg, gap: spacing.lg },
  skeletonCard: { height: measures.cardSkeletonHeight, borderRadius: surface.card.radiusSm },

  // Erro e vazio
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.lg,
    paddingHorizontal: surface.screen.paddingX,
    paddingVertical: spacing['4xl'],
  },
  retryButton: { alignSelf: 'stretch' },
  emptyTitle: { fontFamily: fonts.display, fontSize: surface.type.sectionTitle, fontWeight: fontWeights.bold, textAlign: 'center' },
  emptySubtitle: { fontFamily: fonts.body, fontSize: fontSizes.sm, textAlign: 'center' },
  emptyButton: { alignSelf: 'stretch' },

  // Lista
  listContent: { paddingHorizontal: surface.screen.paddingX, paddingTop: spacing.md, paddingBottom: spacing['3xl'] },
  listContentEmpty: { flexGrow: 1 },
  separator: { height: spacing.md },

  // Folha do nome
  keyboard: { justifyContent: 'flex-end' },
  sheetHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginBottom: spacing.md },
  sheetBody: { gap: spacing['2xl'] },
});
