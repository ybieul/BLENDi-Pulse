// CP-N2.1 — Copos do dia (hora + quantidade), do mais antigo ao mais novo.
// Água não se edita: só apaga (deslizar ou ação do leitor de tela).
// API sem `entries` (anterior ao CP-N2.1): a lista não aparece, só o total.

import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { borderRadius, fontSizes, fonts, spacing, type HydrationLogEntry } from '@blendi/shared';

import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';
import { useDateFormat } from '../../hooks/useDateFormat';
import { useUnits } from '../../hooks/useUnits';
import { SwipeToDeleteRow } from './SwipeToDeleteRow';

export interface DiaryWaterEntriesProps {
  entries: HydrationLogEntry[];
  onDelete: (entry: HydrationLogEntry) => void;
}

export function DiaryWaterEntries({ entries, onDelete }: DiaryWaterEntriesProps) {
  const colors = useColors();
  const { t } = useAppTranslation();
  const { formatTime } = useDateFormat();
  const { displayHydration } = useUnits();

  const styles = StyleSheet.create({
    list: { gap: spacing.md },
    title: { color: colors.text.secondary, fontFamily: fonts.body, fontSize: fontSizes.sm },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.lg,
      paddingVertical: spacing.md,
      paddingHorizontal: spacing.lg,
      borderRadius: borderRadius.md,
      backgroundColor: colors.overlay.plum[6],
    },
    text: { flex: 1, color: colors.text.primary, fontFamily: fonts.body, fontSize: fontSizes.sm },
    empty: { color: colors.text.secondary, fontFamily: fonts.body, fontSize: fontSizes.sm },
  });

  if (entries.length === 0) {
    return <Text style={styles.empty}>{t('diary.water.empty')}</Text>;
  }

  return (
    <View style={styles.list} testID="diary-water-entries">
      <Text style={styles.title} accessibilityRole="header">
        {t('diary.water.entries')}
      </Text>
      {entries.map(entry => {
        const amount = displayHydration(entry.amountMl);
        const time = formatTime(entry.createdAt);
        return (
          <SwipeToDeleteRow
            key={entry.id}
            testID={`diary-water-${entry.id}`}
            accessibilityLabel={t('diary.water.entryA11y', { amount, time })}
            onDelete={() => onDelete(entry)}
          >
            <View style={styles.row}>
              <Ionicons name="water-outline" size={16} color={colors.brand.pulse} />
              <Text style={styles.text}>{t('diary.water.entry', { amount, time })}</Text>
            </View>
          </SwipeToDeleteRow>
        );
      })}
    </View>
  );
}
