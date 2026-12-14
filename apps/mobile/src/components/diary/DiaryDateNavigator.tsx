// CP-N2.1 — ‹ data › com "Hoje". Limites: hoje (sem futuro) e hoje − janela
// de registro retroativo (DATE_RULES.backdateMaxDays).

import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { addDays, borderRadius, fontSizes, fonts, fontWeights, spacing, type LocalDate } from '@blendi/shared';

import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';
import { useDateFormat } from '../../hooks/useDateFormat';
import {
  canGoToNextDay,
  canGoToPreviousDay,
  diaryDateTitle,
} from '../../features/diary/diaryDay.utils';

export interface DiaryDateNavigatorProps {
  date: LocalDate;
  today: LocalDate;
  onChange: (date: LocalDate) => void;
}

export function DiaryDateNavigator({ date, today, onChange }: DiaryDateNavigatorProps) {
  const colors = useColors();
  const { t } = useAppTranslation();
  const { formatDate } = useDateFormat();

  const kind = diaryDateTitle(date, today);
  const title =
    kind === 'today' ? t('diary.dateNav.today') : kind === 'yesterday' ? t('diary.dateNav.yesterday') : formatDate(date);
  const canPrevious = canGoToPreviousDay(date, today);
  const canNext = canGoToNextDay(date, today);

  const styles = StyleSheet.create({
    row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    arrow: {
      width: 44,
      height: 44,
      borderRadius: borderRadius.full,
      alignItems: 'center',
      justifyContent: 'center',
    },
    arrowDisabled: { opacity: 0.3 },
    title: {
      flex: 1,
      textAlign: 'center',
      color: colors.text.primary,
      fontFamily: fonts.display,
      fontSize: fontSizes.lg,
      fontWeight: fontWeights.bold,
    },
    todayButton: {
      paddingHorizontal: spacing.lg,
      minHeight: 32,
      justifyContent: 'center',
      borderRadius: borderRadius.full,
      borderWidth: 1,
      borderColor: colors.brand.pulse,
    },
    todayLabel: {
      color: colors.brand.pulse,
      fontFamily: fonts.body,
      fontSize: fontSizes.sm,
      fontWeight: fontWeights.medium,
    },
    todaySlot: { minWidth: 64, alignItems: 'flex-end' },
  });

  return (
    <View style={styles.row}>
      <Pressable
        testID="diary-date-previous"
        accessibilityRole="button"
        accessibilityLabel={t('diary.dateNav.previousDay')}
        accessibilityState={{ disabled: !canPrevious }}
        disabled={!canPrevious}
        onPress={() => onChange(addDays(date, -1))}
        style={[styles.arrow, !canPrevious && styles.arrowDisabled]}
        hitSlop={4}
      >
        <Ionicons name="chevron-back" size={22} color={colors.text.primary} />
      </Pressable>

      <Text
        testID="diary-date-title"
        style={styles.title}
        accessibilityRole="header"
        accessibilityLabel={t('diary.dateNav.currentDay', { date: kind === 'date' ? title : `${title}, ${formatDate(date)}` })}
        numberOfLines={1}
      >
        {title}
      </Text>

      <Pressable
        testID="diary-date-next"
        accessibilityRole="button"
        accessibilityLabel={t('diary.dateNav.nextDay')}
        accessibilityState={{ disabled: !canNext }}
        disabled={!canNext}
        onPress={() => onChange(addDays(date, 1))}
        style={[styles.arrow, !canNext && styles.arrowDisabled]}
        hitSlop={4}
      >
        <Ionicons name="chevron-forward" size={22} color={colors.text.primary} />
      </Pressable>

      <View style={styles.todaySlot}>
        {date !== today ? (
          <Pressable
            testID="diary-date-today"
            accessibilityRole="button"
            accessibilityLabel={t('diary.dateNav.goToTodayA11y')}
            onPress={() => onChange(today)}
            style={styles.todayButton}
          >
            <Text style={styles.todayLabel}>{t('diary.dateNav.goToToday')}</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}
