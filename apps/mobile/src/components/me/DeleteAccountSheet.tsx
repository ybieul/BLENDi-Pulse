// Folha de excluir conta (Perfil): os dois avisos, a frase de confirmação e
// o botão destrutivo.
//
// CP-R2: aparência do kit (folha, alça, avisos em InlineNotice, botão
// destrutivo do kit). A lógica (frase, envio, erro na própria folha, sem
// fechar durante o envio) e a animação (valores em surface.motion) são as de
// antes.
import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { fontWeights, fonts, sizes, spacing, surface } from '@blendi/shared';

import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';
import { AuthInput } from '../ui/AuthInput';
import { InlineNotice, PrimaryButton, SheetHandle, sheetStyles } from '../surface';
import { useTutorialBlockingSurface } from '../../features/tutorial/useTutorialBlockingSurface';

const motion = surface.motion;

interface DeleteAccountSheetProps {
  onConfirm: () => Promise<void>;
  onClose: () => void;
}

export function DeleteAccountSheet({ onConfirm, onClose }: DeleteAccountSheetProps) {
  // CP-C2: com esta folha aberta, o tutorial guiado espera.
  useTutorialBlockingSurface(true);
  const { t } = useAppTranslation();
  const colors = useColors();
  const palette = colors.surface;
  const { height } = useWindowDimensions();

  const translateY = useRef(new Animated.Value(height)).current;
  const backdropOpacity = useRef(new Animated.Value(0)).current;
  const isClosingRef = useRef(false);

  const [confirmationText, setConfirmationText] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const confirmPhrase = t('me.deleteAccount.confirmPhrase');
  const isPhraseMatched = confirmationText.trim().toUpperCase() === confirmPhrase.toUpperCase();

  useEffect(() => {
    translateY.setValue(height);

    Animated.parallel([
      Animated.timing(backdropOpacity, {
        toValue: 1,
        duration: motion.sheetInMs,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }),
      Animated.spring(translateY, { toValue: 0, ...motion.sheetSpring, useNativeDriver: true }),
    ]).start();
  }, [backdropOpacity, height, translateY]);

  const closeSheet = () => {
    if (isClosingRef.current || isSubmitting) {
      return;
    }

    isClosingRef.current = true;

    Animated.parallel([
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
    ]).start(({ finished }) => {
      isClosingRef.current = false;

      if (finished) {
        onClose();
      }
    });
  };

  const handleConfirmPress = () => {
    if (!isPhraseMatched || isSubmitting) {
      return;
    }

    setErrorMessage(null);
    setIsSubmitting(true);

    // onConfirm resolve apenas quando o backend confirma a exclusão — a sessão
    // local só é limpa pelo caller depois disso, nunca aqui. Em caso de falha,
    // o sheet permanece aberto com o erro visível, sem fingir que a conta foi
    // excluída enquanto ela ainda existe no servidor.
    onConfirm()
      .catch(() => {
        setErrorMessage(t('me.deleteAccount.errorMessage'));
        setIsSubmitting(false);
      });
  };

  return (
    <Modal transparent visible animationType="none" statusBarTranslucent onRequestClose={closeSheet}>
      <View style={sheetStyles.root}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('me.deleteAccount.cancelButton')}
          onPress={closeSheet}
          style={StyleSheet.absoluteFill}
          testID="delete-account-backdrop"
        >
          <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: palette.dim, opacity: backdropOpacity }]} />
        </Pressable>

        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.kvContainer}>
          <Animated.View
            accessibilityViewIsModal
            testID="delete-account-sheet"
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

            <Text accessibilityRole="header" style={[sheetStyles.title, styles.title, { color: colors.text.primary }]}>
              {t('me.deleteAccount.sheetTitle')}
            </Text>

            <ScrollView bounces={false} contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false} style={styles.scrollView}>
              <InlineNotice tone="danger" icon="warning" text={t('me.deleteAccount.warning')} testID="delete-account-warning" />
              <InlineNotice tone="warning" icon="plan" text={t('me.deleteAccount.subscriptionWarning')} testID="delete-account-subscription" />

              <Text style={[styles.instruction, { color: colors.text.secondary }]}>
                {t('me.deleteAccount.confirmInstruction', { phrase: confirmPhrase })}
              </Text>

              <AuthInput
                autoCapitalize="characters"
                autoCorrect={false}
                editable={!isSubmitting}
                error={errorMessage ?? undefined}
                onChangeText={setConfirmationText}
                placeholder={t('me.deleteAccount.inputPlaceholder')}
                value={confirmationText}
              />
            </ScrollView>

            <PrimaryButton
              tone="danger"
              label={t('me.deleteAccount.confirmButton')}
              disabled={!isPhraseMatched}
              loading={isSubmitting}
              onPress={handleConfirmPress}
              testID="delete-account-confirm"
            />

            <Pressable
              accessibilityRole="button"
              disabled={isSubmitting}
              onPress={closeSheet}
              style={styles.cancelButton}
              testID="delete-account-cancel"
            >
              <Text style={[styles.cancelButtonText, { color: colors.text.secondary }]}>{t('me.deleteAccount.cancelButton')}</Text>
            </Pressable>
          </Animated.View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  kvContainer: { justifyContent: 'flex-end' },
  title: { flex: 0, textAlign: 'center' },
  scrollView: { marginVertical: spacing.lg },
  scrollContent: { gap: spacing.lg, paddingBottom: spacing.sm },
  instruction: {
    fontFamily: fonts.body,
    fontSize: surface.type.body,
    lineHeight: surface.type.bodyLineHeight,
    fontWeight: fontWeights.medium,
  },
  cancelButton: { marginTop: spacing.md, minHeight: sizes.touchTarget, alignItems: 'center', justifyContent: 'center' },
  cancelButtonText: { fontFamily: fonts.body, fontSize: surface.type.body, fontWeight: fontWeights.medium },
});
