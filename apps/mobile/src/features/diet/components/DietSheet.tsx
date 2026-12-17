// apps/mobile/src/features/diet/components/DietSheet.tsx
// CP-N3.2 — Folha (Modal) base das telas da dieta: fundo que fecha, cabeçalho
// com título e fechar, conteúdo rolável que respeita o teclado. Toda folha
// avisa o tutorial (useTutorialBlockingSurface: o tour pausa com folha aberta).
// Armadilhas (iOS): nunca abra outra folha/Modal por cima desta, nem navegue
// para o Upgrade/FoodPicker com ela aberta — feche antes. Toast aparece ATRÁS
// da folha: mostre avisos dentro dela.
// Ação que sai da folha (Alert, navegação, paywall): use useRunAfterSheetClose
// — ela roda DEPOIS que a folha terminou de descer (onDismiss no iOS; senão
// SHEET_CLOSE_MS), não no mesmo toque que a fecha (M3).

import { useCallback, useEffect, useMemo, useRef, type ReactNode } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { borderRadius, fontSizes, fonts, fontWeights, layoutFractions, sizes, spacing } from '@blendi/shared';

import { useAppTranslation } from '../../../hooks/useAppTranslation';
import { useColors } from '../../../hooks/useColors';
import { SHEET_CLOSE_MS } from '../../../utils/sheetTiming';
import { useTutorialBlockingSurface } from '../../tutorial/useTutorialBlockingSurface';

export interface DietSheetProps {
  visible: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  /** Fica fixo embaixo, fora da rolagem (ex.: botão Confirmar). */
  footer?: ReactNode;
  /** A folha terminou de descer (iOS). Ligue o `onDismiss` de useRunAfterSheetClose. */
  onDismiss?: () => void;
  testID?: string;
}

/**
 * M3 — Roda uma ação DEPOIS que a folha fechou: no `onDismiss` do Modal (iOS)
 * ou, se ele não vier (Android, teste), depois de SHEET_CLOSE_MS — o que
 * acontecer primeiro, uma vez só. Uso:
 *   const afterClose = useRunAfterSheetClose();
 *   <DietSheet onDismiss={afterClose.onDismiss} … />
 *   onPress={() => { setVisible(false); afterClose.run(() => Alert.alert(…)); }}
 */
export function useRunAfterSheetClose(): { run: (action: () => void) => void; onDismiss: () => void } {
  const pending = useRef<(() => void) | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flush = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const action = pending.current;
    pending.current = null;
    action?.();
  }, []);

  const run = useCallback(
    (action: () => void) => {
      pending.current = action;
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(flush, SHEET_CLOSE_MS);
    },
    [flush],
  );

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
      pending.current = null;
    },
    [],
  );

  return useMemo(() => ({ run, onDismiss: flush }), [run, flush]);
}

export function DietSheet({ visible, onClose, title, children, footer, onDismiss, testID = 'diet-sheet' }: DietSheetProps) {
  useTutorialBlockingSurface(visible);
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { t } = useAppTranslation();
  // Descendo, a folha mantém o título (senão some antes do fundo).
  const lastTitle = useRef(title);
  if (visible) lastTitle.current = title;

  const styles = StyleSheet.create({
    root: { flex: 1, justifyContent: 'flex-end' },
    backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: colors.overlay.black[45] },
    sheet: {
      maxHeight: layoutFractions.sheetMaxHeight,
      borderTopLeftRadius: borderRadius.lg,
      borderTopRightRadius: borderRadius.lg,
      backgroundColor: colors.background.primary,
      borderWidth: sizes.hairline,
      borderColor: colors.overlay.plum[10],
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      paddingTop: spacing.xl,
      paddingHorizontal: spacing.xl,
    },
    title: { flex: 1, color: colors.text.primary, fontFamily: fonts.display, fontSize: fontSizes.xl, fontWeight: fontWeights.bold },
    close: { width: sizes.touchTarget, height: sizes.touchTarget, alignItems: 'center', justifyContent: 'center' },
    content: { paddingHorizontal: spacing.xl, paddingTop: spacing.lg, paddingBottom: spacing['3xl'] },
    footer: { paddingHorizontal: spacing.xl, paddingTop: spacing.md, paddingBottom: insets.bottom + spacing.xl },
  });

  return (
    <Modal transparent visible={visible} animationType="slide" onRequestClose={onClose} onDismiss={onDismiss} statusBarTranslucent>
      <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Pressable
          style={styles.backdrop}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel={t('diet.common.close')}
          testID={`${testID}-backdrop`}
        />
        <View style={styles.sheet} testID={testID} accessibilityViewIsModal>
          <View style={styles.header}>
            <Text style={styles.title} accessibilityRole="header">
              {lastTitle.current}
            </Text>
            <Pressable
              testID={`${testID}-close`}
              accessibilityRole="button"
              accessibilityLabel={t('diet.common.close')}
              onPress={onClose}
              style={styles.close}
            >
              <Ionicons name="close" size={sizes.iconLg} color={colors.text.primary} />
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
            {children}
          </ScrollView>
          {footer ? <View style={styles.footer}>{footer}</View> : null}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
