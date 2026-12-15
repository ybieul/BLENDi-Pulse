// CP-N2.2 — A folha do "+ Registrar": Painel → Registro rápido | Água | Blend.

import { useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { borderRadius, fontSizes, fonts, fontWeights, spacing } from '@blendi/shared';

import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';
import { useTutorialBlockingSurface } from '../tutorial/useTutorialBlockingSurface';
import { QuickLogForm } from './QuickLogForm';
import { RegisterMenu } from './RegisterMenu';
import type { RegisterSession, RegisterStep } from './RegisterProvider';
import { WaterForm } from './WaterForm';

const TOUCH_SIZE = 44;

export interface RegisterSheetProps {
  /** null = fechada. */
  session: RegisterSession | null;
  onClose: () => void;
  onSelectBlend: () => void;
}

export function RegisterSheet({ session: openSession, onClose, onSelectBlend }: RegisterSheetProps) {
  const visible = openSession !== null;
  // Descendo, a folha continua com o conteúdo (senão some antes do fundo).
  const lastSession = useRef(openSession);
  if (openSession) lastSession.current = openSession;
  const session = openSession ?? lastSession.current;
  useTutorialBlockingSurface(visible);
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { t } = useAppTranslation();
  // O passo pertence à abertura: uma folha nova nunca pisca o passo da anterior.
  const [chosen, setChosen] = useState<{ sessionId: string; step: RegisterStep } | null>(null);
  const initialStep = session?.initialStep ?? 'menu';
  const step = session && chosen?.sessionId === session.id ? chosen.step : initialStep;
  const setStep = (next: RegisterStep) => {
    if (session) setChosen({ sessionId: session.id, step: next });
  };

  // Aberta pelo "+" de uma refeição não há Painel atrás: só fechar.
  const canGoBack = step !== 'menu' && initialStep === 'menu';
  const title =
    step === 'quick' ? t('register.quick.title') : step === 'water' ? t('register.water.title') : t('register.title');

  const styles = StyleSheet.create({
    root: { flex: 1, justifyContent: 'flex-end' },
    backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: colors.overlay.black[45] },
    sheet: {
      maxHeight: '90%',
      borderTopLeftRadius: borderRadius.lg * 2,
      borderTopRightRadius: borderRadius.lg * 2,
      backgroundColor: colors.background.primary,
      borderWidth: 1,
      borderColor: colors.overlay.plum[10],
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      paddingTop: spacing.xl,
      paddingHorizontal: spacing.xl,
    },
    headerButton: { width: TOUCH_SIZE, height: TOUCH_SIZE, alignItems: 'center', justifyContent: 'center' },
    title: {
      flex: 1,
      color: colors.text.primary,
      fontFamily: fonts.display,
      fontSize: fontSizes.xl,
      fontWeight: fontWeights.bold,
    },
    content: {
      paddingHorizontal: spacing.xl,
      paddingTop: spacing.lg,
      paddingBottom: insets.bottom + spacing['3xl'],
    },
  });

  return (
    <Modal
      transparent
      visible={visible}
      animationType="slide"
      onRequestClose={() => (canGoBack ? setStep('menu') : onClose())}
      statusBarTranslucent
    >
      <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Pressable
          style={styles.backdrop}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel={t('register.close')}
          testID="register-backdrop"
        />
        {session ? (
          <View style={styles.sheet} testID="register-sheet" accessibilityViewIsModal>
            <View style={styles.header}>
              {canGoBack ? (
                <Pressable
                  testID="register-back"
                  accessibilityRole="button"
                  accessibilityLabel={t('register.back')}
                  onPress={() => setStep('menu')}
                  style={styles.headerButton}
                >
                  <Ionicons name="arrow-back" size={22} color={colors.text.primary} />
                </Pressable>
              ) : null}
              <Text style={styles.title} accessibilityRole="header">
                {title}
              </Text>
              <Pressable
                testID="register-close"
                accessibilityRole="button"
                accessibilityLabel={t('register.close')}
                onPress={onClose}
                style={styles.headerButton}
              >
                <Ionicons name="close" size={22} color={colors.text.primary} />
              </Pressable>
            </View>
            <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
              {step === 'menu' ? (
                <RegisterMenu
                  onSelectQuick={() => setStep('quick')}
                  onSelectWater={() => setStep('water')}
                  onSelectBlend={onSelectBlend}
                />
              ) : null}
              {step === 'quick' ? (
                <QuickLogForm
                  key={session.id}
                  clientRequestId={session.id}
                  localDate={session.localDate}
                  initialMealSlot={session.mealSlot}
                  onDone={onClose}
                />
              ) : null}
              {step === 'water' ? (
                <WaterForm key={session.id} localDate={session.localDate} onDone={onClose} />
              ) : null}
            </ScrollView>
          </View>
        ) : null}
      </KeyboardAvoidingView>
    </Modal>
  );
}
