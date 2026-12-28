// CP-N2.1 — ‹ data › com "Hoje". Limites: hoje (sem futuro) e `oldest`, o dia
// mais antigo que o plano abre (CP-N4.1; padrão: a janela de escrita).

import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { addDays, borderRadius, fontSizes, fonts, fontWeights, opacities, sizes, spacing, textLines, type LocalDate } from '@blendi/shared';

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
  oldest?: LocalDate;
  onChange: (date: LocalDate) => void;
}

export function DiaryDateNavigator({ date, today, oldest, onChange }: DiaryDateNavigatorProps) {
  const colors = useColors();
  const { t } = useAppTranslation();
  const { formatDate } = useDateFormat();

  const kind = diaryDateTitle(date, today);
  const title =
    kind === 'today' ? t('diary.dateNav.today') : kind === 'yesterday' ? t('diary.dateNav.yesterday') : formatDate(date);
  const canPrevious = canGoToPreviousDay(date, today, oldest);
  const canNext = canGoToNextDay(date, today);

  const styles = StyleSheet.create({
    row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    arrow: {
      width: sizes.touchTarget,
      height: sizes.touchTarget,
      borderRadius: borderRadius.full,
      alignItems: 'center',
      justifyContent: 'center',
    },
    arrowDisabled: { opacity: opacities.disabled },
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
      minHeight: spacing['4xl'],
      justifyContent: 'center',
      borderRadius: borderRadius.full,
      borderWidth: sizes.hairline,
      borderColor: colors.brand.pulse,
    },
    todayLabel: {
      color: colors.brand.pulse,
      fontFamily: fonts.body,
      fontSize: fontSizes.sm,
      fontWeight: fontWeights.medium,
    },
    todaySlot: { minWidth: spacing['7xl'], alignItems: 'flex-end' },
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
        hitSlop={spacing.sm}
      >
        <Ionicons name="chevron-back" size={sizes.iconLg} color={colors.text.primary} />
      </Pressable>

      <Text
        testID="diary-date-title"
        style={styles.title}
        accessibilityRole="header"
        accessibilityLabel={t('diary.dateNav.currentDay', { date: kind === 'date' ? title : `${title}, ${formatDate(date)}` })}
        numberOfLines={textLines.single}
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
        hitSlop={spacing.sm}
      >
        <Ionicons name="chevron-forward" size={sizes.iconLg} color={colors.text.primary} />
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
