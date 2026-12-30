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
// CP-R9 — aparência das folhas do kit (alça, título, fechar de 44 pt, véu e
// cores do tema, sombra). Modal, teclado, título mantido ao descer, testIDs e
// rótulos iguais.

import { useCallback, useEffect, useMemo, useRef, type ReactNode } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { layoutFractions, spacing } from '@blendi/shared';

import { useAppTranslation } from '../../../hooks/useAppTranslation';
import { useColors } from '../../../hooks/useColors';
import { IconButton, SheetHandle, SheetTitle, sheetStyles } from '../../../components/surface';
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

  const palette = colors.surface;

  return (
    <Modal transparent visible={visible} animationType="slide" onRequestClose={onClose} onDismiss={onDismiss} statusBarTranslucent>
      <KeyboardAvoidingView style={sheetStyles.root} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Pressable
          style={[StyleSheet.absoluteFill, { backgroundColor: palette.dim }]}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel={t('diet.common.close')}
          testID={`${testID}-backdrop`}
        />
        <View
          style={[sheetStyles.sheet, styles.sheet, { backgroundColor: palette.sheet, borderColor: palette.sheetBorder }]}
          testID={testID}
          accessibilityViewIsModal
        >
          <SheetHandle />
          <View style={styles.header}>
            <SheetTitle>{lastTitle.current}</SheetTitle>
            <IconButton
              icon="close"
              variant="ghost"
              accessibilityLabel={t('diet.common.close')}
              onPress={onClose}
              testID={`${testID}-close`}
            />
          </View>
          <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
            {children}
          </ScrollView>
          {footer ? <View style={[styles.footer, { paddingBottom: insets.bottom + spacing.xl }]}>{footer}</View> : null}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  // O respiro de baixo fica no conteúdo e no rodapé (o rodapé soma a área segura).
  sheet: { maxHeight: layoutFractions.sheetMaxHeight, paddingBottom: 0 },
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  content: { paddingTop: spacing.lg, paddingBottom: spacing['3xl'] },
  footer: { paddingTop: spacing.md },
});
