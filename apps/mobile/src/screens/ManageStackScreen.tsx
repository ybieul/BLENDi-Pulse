// apps/mobile/src/screens/ManageStackScreen.tsx
// CP1.8 — Tela de gerenciamento do stack de suplementos.
// Pode ser usada diretamente como screen do navigator; os callbacks de
// persistência serão conectados na TrackScreen nas próximas partes.
// CP-R2: visual do kit (título grande com voltar, itens num cartão com o
// interruptor do kit e excluir por IconButton, "+ Adicionar" tracejado,
// folha com alça e partes do kit, horários em Pill, botão principal). A
// lógica, a fila de salvar e a animação (valores em surface.motion) são as
// de antes. Interruptor e excluir ganharam rótulo para o leitor de tela.

import { useEffect, useRef, useState } from 'react';
import { Alert, Animated, Easing, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import { fontSizes, fontWeights, fonts, sizes, spacing, surface } from '@blendi/shared';
import { ScreenGlow } from '../components/dataviz/RadialGlow';
import { AuthInput } from '../components/ui/AuthInput';
import { DashedButton, IconButton, Pill, PrimaryButton, ScreenTitle, SheetHandle, SurfaceCard, sheetStyles } from '../components/surface';
import { NumericKeyboardAccessory } from '../components/ui/NumericKeyboardAccessory';
import { useAppTranslation } from '../hooks/useAppTranslation';
import { useColors } from '../hooks/useColors';
import { useNumericFieldChain } from '../hooks/useNumericFieldChain';
import { useTutorialBlockingSurface } from '../features/tutorial/useTutorialBlockingSurface';
import { useNetworkStore } from '../store/network.store';
import type { SupplementStackItem } from '../services/supplementStack.service';
import type { TrackStackParamList } from '../navigation/types';
import { showToast } from '../utils/toast.utils';

// "Meta diária" usa teclado numérico: no iPhone ele não tem tecla de retorno,
// então a barra NumericKeyboardAccessory dá o "Concluir" (é o último campo do
// formulário). No Android, a tecla de ação do teclado fecha.
const DAILY_TARGET_NUMERIC_FIELDS = ['dailyTarget'] as const;
const DAILY_TARGET_KEYBOARD_ACCESSORY_ID = 'manageStackDailyTargetKeyboardAccessory';

// ─── Types ───────────────────────────────────────────────────────────────────

type TimingValue = SupplementStackItem['timing'];

export interface NewSupplementFormData {
  name: string;
  dosage: string;
  dailyTargetCount: number;
  timing: TimingValue;
}

export interface ManageStackScreenProps {
  supplements?: SupplementStackItem[];
  onAdd?: (data: NewSupplementFormData) => void;
  onDelete?: (supplementId: string) => void;
  onToggleActive?: (supplementId: string, isActive: boolean) => void;
  /** `isPending` da mutation de adicionar suplemento — controla quando a sheet pode fechar. */
  isSaving?: boolean;
  /** `isError` da mesma mutation — se true, a sheet permanece aberta com o toast de erro visível. */
  isSaveError?: boolean;
}

// ─── Constants ───────────────────────────────────────────────────────────────

const TIMING_ORDER: TimingValue[] = [
  'morning',
  'preWorkout',
  'postWorkout',
  'evening',
  'withMeal',
];

const TIMING_TRANSLATION_KEYS = {
  morning: 'track.timingMorning',
  preWorkout: 'track.timingPreWorkout',
  postWorkout: 'track.timingPostWorkout',
  evening: 'track.timingEvening',
  withMeal: 'track.timingWithMeal',
} as const;

const motion = surface.motion;
const EMPTY_SUPPLEMENTS: SupplementStackItem[] = [];
const DEFAULT_DAILY_TARGET_COUNT = '1';
const MAX_DAILY_TARGET_COUNT = 20;
/** "20" cabe em 2 dígitos. */
const MAX_DAILY_TARGET_DIGITS = String(MAX_DAILY_TARGET_COUNT).length;

// ─── SupplementManageItem (inline) ──────────────────────────────────────────

interface SupplementManageItemProps {
  item: SupplementStackItem;
  onToggleActive: (id: string, isActive: boolean) => void;
  onDelete: (id: string) => void;
  deleteTitle: string;
  deleteMessage: string;
  deleteConfirm: string;
  deleteCancel: string;
  /** Linha fina em cima (todas menos a primeira do cartão). */
  divider: boolean;
}

function SupplementManageItem({
  item,
  onToggleActive,
  onDelete,
  deleteTitle,
  deleteMessage,
  deleteConfirm,
  deleteCancel,
  divider,
}: SupplementManageItemProps) {
  const colors = useColors();
  const palette = colors.surface;
  const { t } = useAppTranslation();

  function handleDeletePress() {
    if (Platform.OS === 'web' && typeof globalThis.confirm === 'function') {
      const didConfirm = globalThis.confirm(`${deleteTitle}\n\n${deleteMessage}`);

      if (didConfirm) {
        onDelete(item.supplementId);
      }

      return;
    }

    Alert.alert(deleteTitle, deleteMessage, [
      { text: deleteCancel, style: 'cancel' },
      {
        text: deleteConfirm,
        style: 'destructive',
        onPress: () => onDelete(item.supplementId),
      },
    ]);
  }

  const timingLabel = t(TIMING_TRANSLATION_KEYS[item.timing]);
  const rawDailyTargetCount = (item as { dailyTargetCount?: unknown }).dailyTargetCount;
  const dailyTargetCount =
    typeof rawDailyTargetCount === 'number'
    && Number.isSafeInteger(rawDailyTargetCount)
    && rawDailyTargetCount >= 1
      ? rawDailyTargetCount
      : 1;
  const dailyTargetLabel = t('track.dailyTargetSummary', {
    count: dailyTargetCount,
  });
  const subText = item.dosage
    ? `${item.dosage} · ${dailyTargetLabel} · ${timingLabel}`
    : `${dailyTargetLabel} · ${timingLabel}`;

  return (
    <View style={[itemStyles.itemRow, divider && { borderTopWidth: sizes.hairline, borderTopColor: palette.divider }]} testID={`manage-stack-item-${item.supplementId}`}>
      <View style={itemStyles.itemInfo}>
        <Text style={[itemStyles.itemName, { color: colors.text.primary }]} numberOfLines={1}>
          {item.name}
        </Text>
        <Text style={[itemStyles.itemSub, { color: palette.textMuted }]} numberOfLines={1}>
          {subText}
        </Text>
      </View>

      <View style={itemStyles.itemActions}>
        <Switch
          accessibilityLabel={item.name}
          accessibilityHint={subText}
          value={item.isActive}
          onValueChange={(val) => onToggleActive(item.supplementId, val)}
          trackColor={{ false: palette.switchOff, true: palette.switchOn }}
          thumbColor={palette.switchThumb}
          ios_backgroundColor={palette.switchOff}
        />
        <IconButton
          icon="trash"
          variant="ghost"
          accessibilityLabel={`${deleteTitle} · ${item.name}`}
          onPress={handleDeletePress}
        />
      </View>
    </View>
  );
}

const itemStyles = StyleSheet.create({
  itemRow: { flexDirection: 'row', alignItems: 'center', minHeight: surface.setting.minHeight, paddingVertical: spacing.sm, gap: spacing.md },
  itemInfo: { flex: 1, gap: spacing.xs },
  itemName: { fontFamily: fonts.body, fontSize: surface.type.body, lineHeight: surface.type.bodyLineHeight, fontWeight: fontWeights.bold },
  itemSub: { fontFamily: fonts.body, fontSize: surface.type.caption, lineHeight: surface.type.captionLineHeight, fontWeight: fontWeights.regular },
  itemActions: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
});

// ─── ManageStackScreen ───────────────────────────────────────────────────────

export function ManageStackScreen({
  supplements = EMPTY_SUPPLEMENTS,
  onAdd = () => {},
  onDelete = () => {},
  onToggleActive = () => {},
  isSaving = false,
  isSaveError = false,
}: ManageStackScreenProps) {
  const colors = useColors();
  const palette = colors.surface;

  const { t } = useAppTranslation();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const navigation = useNavigation<NativeStackNavigationProp<TrackStackParamList>>();
  const isConnected = useNetworkStore((state) => state.isConnected);

  // ── Bottom sheet visibility ─────────────────────────────────────────────
  const [sheetVisible, setSheetVisible] = useState(false);
  const [sheetMounted, setSheetMounted] = useState(false);
  // CP-N3.5 — a folha do suplemento montada pausa o tour.
  useTutorialBlockingSurface(sheetMounted);
  // Setado em handleSave, consultado quando isSaving vira false — evita
  // fechar a sheet antes da mutation de adicionar suplemento resolver.
  const awaitingSaveRef = useRef(false);

  // ── Form state ──────────────────────────────────────────────────────────
  const [formName, setFormName] = useState('');
  const [formDosage, setFormDosage] = useState('');
  const [formDailyTargetCount, setFormDailyTargetCount] = useState(DEFAULT_DAILY_TARGET_COUNT);
  const [formTiming, setFormTiming] = useState<TimingValue>('morning');
  const [nameError, setNameError] = useState<string | undefined>();
  const [dailyTargetError, setDailyTargetError] = useState<string | undefined>();
  const dosageRef = useRef<TextInput>(null);
  const dailyTargetRef = useRef<TextInput | null>(null);
  const { fieldProps: dailyTargetFieldProps, accessoryProps: dailyTargetAccessoryProps } = useNumericFieldChain(
    DAILY_TARGET_NUMERIC_FIELDS,
    DAILY_TARGET_KEYBOARD_ACCESSORY_ID,
  );
  const { ref: dailyTargetChainRef, ...dailyTargetChainProps } = dailyTargetFieldProps('dailyTarget');

  // ── Bottom sheet animation (same pattern as RatingBottomSheet) ──────────
  const translateY = useRef(new Animated.Value(height)).current;
  const backdropOpacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    translateY.setValue(height);
  }, [height, translateY]);

  useEffect(() => {
    if (sheetVisible) {
      setSheetMounted(true);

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
        setSheetMounted(false);
        resetForm();
      }
    });

    return () => {
      animation.stop();
    };
  }, [backdropOpacity, height, sheetVisible, translateY]);

  // ── Fecha a sheet só depois que a mutation de adicionar resolver ────────
  useEffect(() => {
    if (!awaitingSaveRef.current || isSaving) {
      return;
    }

    awaitingSaveRef.current = false;

    if (!isSaveError) {
      setSheetVisible(false);
    }
  }, [isSaving, isSaveError]);

  // ── Form helpers ────────────────────────────────────────────────────────

  function resetForm() {
    setFormName('');
    setFormDosage('');
    setFormDailyTargetCount(DEFAULT_DAILY_TARGET_COUNT);
    setFormTiming('morning');
    setNameError(undefined);
    setDailyTargetError(undefined);
  }

  function openSheet() {
    setSheetVisible(true);
  }

  function closeSheet() {
    setSheetVisible(false);
  }

  function handleSave() {
    const trimmedName = formName.trim();
    const normalizedDailyTargetCount = formDailyTargetCount.trim();
    const parsedDailyTargetCount = Number(normalizedDailyTargetCount);

    if (!trimmedName) {
      setNameError(t('track.supplementNameRequired'));
      return;
    }

    if (!normalizedDailyTargetCount) {
      setDailyTargetError(t('track.dailyTargetRequired'));
      return;
    }

    if (
      !Number.isSafeInteger(parsedDailyTargetCount)
      || parsedDailyTargetCount < 1
      || parsedDailyTargetCount > MAX_DAILY_TARGET_COUNT
    ) {
      setDailyTargetError(t('track.dailyTargetInvalid'));
      return;
    }

    if (!isConnected) {
      showToast(t('common.actionRequiresConnection'));
      return;
    }

    awaitingSaveRef.current = true;
    onAdd({
      name: trimmedName,
      dosage: formDosage.trim(),
      dailyTargetCount: parsedDailyTargetCount,
      timing: formTiming,
    });
    // A sheet só fecha quando isSaving voltar a false com sucesso — ver o
    // useEffect acima. Em caso de erro, ela permanece aberta com o toast.
  }

  function handleDelete(supplementId: string) {
    if (!isConnected) {
      showToast(t('common.actionRequiresConnection'));
      return;
    }

    onDelete(supplementId);
  }

  function handleToggleActive(supplementId: string, isActive: boolean) {
    if (!isConnected) {
      showToast(t('common.actionRequiresConnection'));
      return;
    }

    onToggleActive(supplementId, isActive);
  }

  // ── Render ──────────────────────────────────────────────────────────────

  return (
    <View style={[styles.root, { backgroundColor: colors.background.primary, paddingBottom: insets.bottom }]}>
      <ScreenGlow />

      <ScrollView
        contentContainerStyle={[styles.scrollContent, { paddingTop: insets.top + surface.screen.topGap }]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <ScreenTitle
          title={t('track.manageStack')}
          back={{ label: t('navigation.track'), accessibilityLabel: t('common.actions.back'), onPress: () => navigation.goBack() }}
        />

        {supplements.length > 0 ? (
          <SurfaceCard size="sm" style={styles.listCard}>
            {supplements.map((item, index) => (
              <SupplementManageItem
                key={item.supplementId}
                item={item}
                onToggleActive={handleToggleActive}
                onDelete={handleDelete}
                deleteTitle={t('track.deleteConfirmTitle')}
                deleteMessage={t('track.deleteConfirmMessage')}
                deleteConfirm={t('track.delete')}
                deleteCancel={t('common.actions.cancel')}
                divider={index > 0}
              />
            ))}
          </SurfaceCard>
        ) : null}

        <DashedButton icon="add" label={t('track.addSupplement')} onPress={openSheet} testID="manage-stack-add" />
      </ScrollView>

      {/* Form bottom sheet */}
      {sheetMounted && (
        <Modal transparent visible={sheetMounted} animationType="none" statusBarTranslucent onRequestClose={closeSheet}>
          <View style={sheetStyles.root}>
            <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: palette.dim, opacity: backdropOpacity }]}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('common.actions.close')}
                style={StyleSheet.absoluteFill}
                onPress={closeSheet}
                testID="manage-stack-sheet-backdrop"
              />
            </Animated.View>

            <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.kvContainer}>
              <Animated.View
                accessibilityViewIsModal
                style={[
                  sheetStyles.sheet,
                  { backgroundColor: palette.sheet, borderColor: palette.sheetBorder, paddingBottom: spacing['4xl'], transform: [{ translateY }] },
                ]}
              >
                <SheetHandle />

                <Text accessibilityRole="header" style={[sheetStyles.title, styles.sheetTitle, { color: colors.text.primary }]}>
                  {t('track.addSupplement')}
                </Text>

                {/* Name */}
                <View style={styles.inputSpacing}>
                  <AuthInput
                    placeholder={t('track.supplementName')}
                    value={formName}
                    onChangeText={(text) => {
                      setFormName(text);
                      if (nameError) setNameError(undefined);
                    }}
                    error={nameError}
                    returnKeyType="next"
                    onSubmitEditing={() => dosageRef.current?.focus()}
                  />
                </View>

                {/* Dosage */}
                <View style={styles.inputSpacing}>
                  <AuthInput
                    ref={dosageRef}
                    placeholder={t('track.dosage')}
                    value={formDosage}
                    onChangeText={setFormDosage}
                    returnKeyType="next"
                    onSubmitEditing={() => dailyTargetRef.current?.focus()}
                  />
                </View>

                {/* Daily target */}
                <View style={styles.inputSpacing}>
                  <AuthInput
                    {...dailyTargetChainProps}
                    ref={(node) => {
                      // O "Próximo" da dosagem foca por dailyTargetRef; a
                      // corrente usa o próprio ref.
                      dailyTargetRef.current = node;
                      dailyTargetChainRef(node);
                    }}
                    placeholder={t('track.dailyTarget')}
                    value={formDailyTargetCount}
                    onChangeText={(text) => {
                      setFormDailyTargetCount(text.replace(/[^\d]/g, ''));
                      if (dailyTargetError) setDailyTargetError(undefined);
                    }}
                    error={dailyTargetError}
                    inputMode="numeric"
                    keyboardType="number-pad"
                    maxLength={MAX_DAILY_TARGET_DIGITS}
                  />
                </View>

                {/* Timing chips */}
                <Text style={[styles.timingLabel, { color: palette.textMuted }]}>{t('track.timing')}</Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.chipsRow}
                  keyboardShouldPersistTaps="handled"
                >
                  {TIMING_ORDER.map((timing) => (
                    <Pill
                      key={timing}
                      label={t(TIMING_TRANSLATION_KEYS[timing])}
                      selected={formTiming === timing}
                      onPress={() => setFormTiming(timing)}
                      testID={`manage-stack-timing-${timing}`}
                    />
                  ))}
                </ScrollView>

                <PrimaryButton label={t('track.save')} onPress={handleSave} style={styles.saveButton} testID="manage-stack-save" />
              </Animated.View>
            </KeyboardAvoidingView>
          </View>

          {/* Dentro do Modal: no iOS a barra precisa estar na mesma janela do campo. */}
          <NumericKeyboardAccessory nativeID={DAILY_TARGET_KEYBOARD_ACCESSORY_ID} {...dailyTargetAccessoryProps} />
        </Modal>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  scrollContent: { paddingHorizontal: surface.screen.paddingX, paddingBottom: spacing['4xl'], gap: surface.screen.gap },
  listCard: { paddingVertical: 0 },
  kvContainer: { justifyContent: 'flex-end' },
  sheetTitle: { flex: 0, marginBottom: spacing.lg },
  inputSpacing: { marginBottom: spacing.lg },
  timingLabel: { fontFamily: fonts.body, fontSize: fontSizes.sm, fontWeight: fontWeights.medium, marginBottom: spacing.sm },
  chipsRow: { flexDirection: 'row', gap: spacing.sm, paddingVertical: spacing.xs, paddingRight: spacing.xl },
  saveButton: { marginTop: spacing['2xl'] },
});
