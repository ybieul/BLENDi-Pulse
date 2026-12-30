// apps/mobile/src/components/pulseAi/AgeConfirmationSheet.tsx
// CP-B5 — confirmação única de idade. Só aparece quando o backend responde
// pulseai/age-confirmation-required (o pedido tem bebida alcoólica e a conta
// não tem data de nascimento real nem resposta gravada). Texto neutro: diz
// por que pergunta, sem incentivo. Fechar sem responder não grava nada.
// CP-R2 — aparência do kit (sheetStyles/SheetHandle/SheetTitle). Os dois
// botões são iguais (SecondaryButton) para não puxar nenhuma resposta, e o
// véu continua sem fechar: só o voltar do Android fecha (como antes).
import { Modal, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { fontSizes, fonts, spacing, surface } from '@blendi/shared';
import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';
import { useTutorialBlockingSurface } from '../../features/tutorial/useTutorialBlockingSurface';
import { SecondaryButton, SheetHandle, SheetTitle, sheetStyles } from '../surface';

export interface AgeConfirmationSheetProps {
  visible: boolean;
  /** true = "Tenho 21 anos ou mais"; false = "Não". */
  onAnswer: (isAdult: boolean) => void;
  /** Fechar sem responder (voltar do Android): nada é gravado. */
  onDismiss: () => void;
}

export function AgeConfirmationSheet({ visible, onAnswer, onDismiss }: AgeConfirmationSheetProps) {
  // CP-C2: com esta folha aberta, o tutorial guiado espera.
  useTutorialBlockingSurface(visible);
  const colors = useColors();
  const palette = colors.surface;
  const insets = useSafeAreaInsets();
  const { t } = useAppTranslation();

  return (
    <Modal animationType="slide" statusBarTranslucent transparent visible={visible} onRequestClose={onDismiss}>
      <View style={sheetStyles.root}>
        <View style={[StyleSheet.absoluteFill, { backgroundColor: palette.dim }]} />
        <View
          style={[
            sheetStyles.sheet,
            styles.sheet,
            { backgroundColor: palette.sheet, borderColor: palette.sheetBorder, paddingBottom: insets.bottom + spacing['2xl'] },
          ]}
          accessibilityViewIsModal
          testID="age-confirmation-sheet"
        >
          <SheetHandle />
          <SheetTitle>{t('pulseAi.ageConfirmation.title')}</SheetTitle>
          <Text style={[styles.body, { color: colors.text.secondary }]}>{t('pulseAi.ageConfirmation.body')}</Text>
          <SecondaryButton label={t('pulseAi.ageConfirmation.confirm')} onPress={() => onAnswer(true)} />
          <SecondaryButton label={t('pulseAi.ageConfirmation.decline')} onPress={() => onAnswer(false)} />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  sheet: { gap: spacing.md },
  body: {
    fontFamily: fonts.body,
    fontSize: fontSizes.sm,
    lineHeight: surface.type.bodyLineHeight,
    marginBottom: spacing.sm,
  },
});
