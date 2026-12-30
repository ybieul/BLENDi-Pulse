// CP-N2.3 — "Copiar para outro dia…" / "Copiar dia para…": lista de dias da
// janela de registro (hoje − 30 … hoje), sem o dia de origem. Sem biblioteca
// nova de calendário: uma lista simples, do mais novo ao mais antigo.
// CP-R9 — partes da folha do kit (véu, alça, título), os dias num grupo do
// kit (ListRow) e "Cancelar" no LinkButton. Mesma lista, testIDs e ações.

import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { addDays, layoutFractions, spacing, type LocalDate } from '@blendi/shared';

import { diaryDateTitle, oldestNavigableDate } from '../../features/diary/diaryDay.utils';
import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';
import { useDateFormat } from '../../hooks/useDateFormat';
import { useTutorialBlockingSurface } from '../../features/tutorial/useTutorialBlockingSurface';
import { LinkButton, ListGroup, ListRow, SheetHandle, SheetTitle, sheetStyles } from '../surface';

export interface CopyDayPickerSheetProps {
  visible: boolean;
  today: LocalDate;
  fromDate: LocalDate;
  onPick: (toDate: LocalDate) => void;
  onClose: () => void;
  /**
   * CP-R1 — título da folha (padrão "Copiar para qual dia?"). O "+" usa a
   * mesma lista no sentido contrário ("Copiar de qual dia?"): `fromDate` é o
   * dia que NÃO aparece na lista (o de origem no Diário; o de destino no "+").
   */
  title?: string;
}

/** Dias que podem receber a cópia (puro, testável). */
export function copyTargetDays(today: LocalDate, fromDate: LocalDate): LocalDate[] {
  const days: LocalDate[] = [];
  const oldest = oldestNavigableDate(today);
  for (let day = today; day >= oldest; day = addDays(day, -1)) {
    if (day !== fromDate) days.push(day);
  }
  return days;
}

export function CopyDayPickerSheet({ visible, today, fromDate, onPick, onClose, title }: CopyDayPickerSheetProps) {
  const colors = useColors();
  const { t } = useAppTranslation();
  const { formatDate } = useDateFormat();
  // CP-N3.5 — aberta, o tour pausa (não fica balão por cima da folha).
  useTutorialBlockingSurface(visible);

  const palette = colors.surface;

  const label = (day: LocalDate) => {
    const kind = diaryDateTitle(day, today);
    if (kind === 'today') return t('diary.dateNav.today');
    if (kind === 'yesterday') return t('diary.dateNav.yesterday');
    return formatDate(day);
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={sheetStyles.root}>
        <Pressable
          style={[StyleSheet.absoluteFill, { backgroundColor: palette.dim }]}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel={t('copy.cancel')}
        />
        <View
          style={[sheetStyles.sheet, styles.sheet, { backgroundColor: palette.sheet, borderColor: palette.sheetBorder }]}
          accessibilityViewIsModal
          testID="copy-day-picker"
        >
          <SheetHandle />
          <View style={styles.titleRow}>
            <SheetTitle>{title ?? t('copy.pickDayTitle')}</SheetTitle>
          </View>
          <ScrollView>
            {visible ? (
              <ListGroup>
                {copyTargetDays(today, fromDate).map((day, index) => (
                  <ListRow key={day} testID={`copy-day-${day}`} title={label(day)} divider={index > 0} onPress={() => onPick(day)} />
                ))}
              </ListGroup>
            ) : null}
          </ScrollView>
          <View style={styles.cancel}>
            <LinkButton label={t('copy.cancel')} tone="muted" onPress={onClose} />
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  // Mesma altura máxima de antes (70% da tela).
  sheet: { maxHeight: layoutFractions.copySheetMaxHeight, gap: spacing.md, paddingBottom: spacing['2xl'] },
  titleRow: { flexDirection: 'row' },
  cancel: { alignItems: 'center' },
});
