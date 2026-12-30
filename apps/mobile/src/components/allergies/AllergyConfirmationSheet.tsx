// apps/mobile/src/components/allergies/AllergyConfirmationSheet.tsx
// CP-B6 — confirmação NA HORA de um alérgeno cadastrado: "Você cadastrou
// alergia a X. Essa receita vai levar X. Continuar?" ("Sim, incluir" /
// "Não, fazer sem"). Mesmo padrão da folha de idade (AgeConfirmationSheet).
// Usada pelo Pulse AI (428 do backend) e pelo Pantry (marcar/adicionar item
// alergênico e pedido de texto). A resposta NUNCA é gravada: vale só para
// aquele pedido. Fechar sem responder não faz nada.
// CP-R2 — aparência do kit. Os dois botões são iguais (nenhuma resposta é
// empurrada) e o véu continua sem fechar, como antes.
import { Modal, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { fontSizes, fonts, spacing, surface, type AllergenSelection } from '@blendi/shared';
import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';
import { formatAllergenList } from '../../utils/allergies.utils';
import { useTutorialBlockingSurface } from '../../features/tutorial/useTutorialBlockingSurface';
import { IconSquare, SecondaryButton, SheetHandle, SheetTitle, sheetStyles } from '../surface';

export interface AllergyConfirmationSheetProps {
  /** Alérgenos citados; null = folha fechada. */
  allergens: AllergenSelection | null;
  /** "Sim, incluir". */
  onConfirm: () => void;
  /** "Não, fazer sem". */
  onDecline: () => void;
  /** Fechar sem responder (voltar do Android). */
  onDismiss: () => void;
}

export function AllergyConfirmationSheet({ allergens, onConfirm, onDecline, onDismiss }: AllergyConfirmationSheetProps) {
  // CP-C2: com esta folha aberta, o tutorial guiado espera.
  useTutorialBlockingSurface(allergens !== null);
  const colors = useColors();
  const palette = colors.surface;
  const insets = useSafeAreaInsets();
  const { t } = useAppTranslation();
  const items = formatAllergenList(allergens, t);
  const body = t('allergies.confirm.body', { items });

  return (
    <Modal animationType="slide" statusBarTranslucent transparent visible={allergens !== null} onRequestClose={onDismiss}>
      <View style={sheetStyles.root}>
        <View style={[StyleSheet.absoluteFill, { backgroundColor: palette.dim }]} />
        <View
          style={[
            sheetStyles.sheet,
            styles.sheet,
            { backgroundColor: palette.sheet, borderColor: palette.tones.red.bg, paddingBottom: insets.bottom + spacing['2xl'] },
          ]}
          accessibilityViewIsModal
          testID="allergy-confirmation-sheet"
        >
          <SheetHandle />
          <View style={styles.titleRow}>
            <IconSquare icon="warning" tone="red" size="sm" />
            <SheetTitle>{t('allergies.confirm.title')}</SheetTitle>
          </View>
          <Text style={[styles.body, { color: colors.text.primary }]} accessibilityRole="alert" testID="allergy-confirmation-body">
            {body}
          </Text>
          <SecondaryButton label={t('allergies.confirm.confirm')} onPress={onConfirm} testID="allergy-confirmation-confirm" />
          <SecondaryButton label={t('allergies.confirm.decline')} onPress={onDecline} testID="allergy-confirmation-decline" />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  sheet: { gap: spacing.md },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  body: {
    fontFamily: fonts.body,
    fontSize: fontSizes.md,
    lineHeight: surface.type.sectionTitleLineHeight,
    marginBottom: spacing.sm,
  },
});
