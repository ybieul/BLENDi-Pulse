// CP-N2.3 — "Copiar para outro dia…" / "Copiar dia para…": lista de dias da
// janela de registro (hoje − 30 … hoje), sem o dia de origem. Sem biblioteca
// nova de calendário: uma lista simples, do mais novo ao mais antigo.

import { Modal, Pressable, ScrollView, StyleSheet, Text } from 'react-native';
import { addDays, borderRadius, fontSizes, fonts, fontWeights, spacing, type LocalDate } from '@blendi/shared';

import { diaryDateTitle, oldestNavigableDate } from '../../features/diary/diaryDay.utils';
import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';
import { useDateFormat } from '../../hooks/useDateFormat';
import { useTutorialBlockingSurface } from '../../features/tutorial/useTutorialBlockingSurface';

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

  const styles = StyleSheet.create({
    backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: colors.overlay.black[45] },
    sheet: {
      maxHeight: '70%',
      padding: spacing.xl,
      gap: spacing.md,
      borderTopLeftRadius: borderRadius.lg,
      borderTopRightRadius: borderRadius.lg,
      backgroundColor: colors.background.primary,
    },
    title: { color: colors.text.primary, fontFamily: fonts.display, fontSize: fontSizes.lg, fontWeight: fontWeights.bold },
    day: { minHeight: 44, justifyContent: 'center', paddingHorizontal: spacing.md },
    dayText: { color: colors.text.primary, fontFamily: fonts.body, fontSize: fontSizes.md },
    cancel: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
    cancelText: { color: colors.text.secondary, fontFamily: fonts.body, fontSize: fontSizes.md },
  });

  const label = (day: LocalDate) => {
    const kind = diaryDateTitle(day, today);
    if (kind === 'today') return t('diary.dateNav.today');
    if (kind === 'yesterday') return t('diary.dateNav.yesterday');
    return formatDate(day);
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityRole="none">
        <Pressable style={styles.sheet} onPress={() => undefined} accessibilityViewIsModal testID="copy-day-picker">
          <Text style={styles.title} accessibilityRole="header">
            {title ?? t('copy.pickDayTitle')}
          </Text>
          <ScrollView>
            {visible
              ? copyTargetDays(today, fromDate).map(day => (
                  <Pressable
                    key={day}
                    testID={`copy-day-${day}`}
                    accessibilityRole="button"
                    onPress={() => onPick(day)}
                    style={styles.day}
                  >
                    <Text style={styles.dayText}>{label(day)}</Text>
                  </Pressable>
                ))
              : null}
          </ScrollView>
          <Pressable accessibilityRole="button" onPress={onClose} style={styles.cancel}>
            <Text style={styles.cancelText}>{t('copy.cancel')}</Text>
          </Pressable>
        </Pressable>
      </Pressable>
    </Modal>
  );
}
