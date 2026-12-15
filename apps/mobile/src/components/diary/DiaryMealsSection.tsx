// CP-N2.1 — Refeições do dia na ordem de MEAL_SLOTS. Toda refeição
// (mesmo vazia) tem o "+" do registro rápido, com a refeição e o dia da tela. Cada registro: nome (itens),
// kcal, P/C/G, ícone da origem, "Pulei" se pulado e aviso discreto de
// kcal × macros. Blends da fila: selo "Aguardando envio".

import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { borderRadius, fontSizes, fonts, fontWeights, spacing, type FoodLogResponse, type MealSlot } from '@blendi/shared';

import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';
import { useFormatNumbers } from '../../hooks/useFormatNumbers';
import { isEditableSource, type DiaryMealGroup, type DiaryRow } from '../../features/diary/diaryDay.utils';
import { SwipeToDeleteRow } from './SwipeToDeleteRow';

type IoniconName = keyof typeof Ionicons.glyphMap;

function sourceIcon(source: FoodLogResponse['source']): IoniconName {
  if (source === 'blend') return 'flash-outline';
  if (source === 'manual') return 'create-outline';
  return 'restaurant-outline';
}

export interface DiaryMealsSectionProps {
  groups: DiaryMealGroup[];
  onAdd: (mealSlot: MealSlot) => void;
  onEdit: (log: FoodLogResponse) => void;
  onDeleteFood: (log: FoodLogResponse) => void;
  onDeletePending: (clientRequestId: string) => void;
}

export function DiaryMealsSection({ groups, onAdd, onEdit, onDeleteFood, onDeletePending }: DiaryMealsSectionProps) {
  const colors = useColors();
  const { t } = useAppTranslation();
  const { formatDecimal, formatCount } = useFormatNumbers();

  const styles = StyleSheet.create({
    meal: { gap: spacing.md },
    mealHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    addButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginVertical: -spacing.md },
    mealTitle: {
      flex: 1,
      color: colors.text.primary,
      fontFamily: fonts.display,
      fontSize: fontSizes.md,
      fontWeight: fontWeights.bold,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.lg,
      paddingVertical: spacing.lg,
      paddingHorizontal: spacing.lg,
      borderRadius: borderRadius.md,
      backgroundColor: colors.overlay.plum[6],
    },
    body: { flex: 1, gap: spacing.xs },
    name: { color: colors.text.primary, fontFamily: fonts.body, fontSize: fontSizes.md },
    nameSkipped: { textDecorationLine: 'line-through', color: colors.text.secondary },
    macros: { color: colors.text.secondary, fontFamily: fonts.mono, fontSize: fontSizes.xs },
    kcal: { color: colors.text.primary, fontFamily: fonts.mono, fontSize: fontSizes.sm, fontWeight: fontWeights.bold },
    badges: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    badge: {
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.xs,
      borderRadius: borderRadius.full,
      backgroundColor: colors.overlay.plum[8],
    },
    badgeText: { color: colors.text.secondary, fontFamily: fonts.body, fontSize: fontSizes.xs },
    warning: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    warningText: { color: colors.feedback.warning, fontFamily: fonts.body, fontSize: fontSizes.xs },
  });

  const grams = (value: number) => formatDecimal(value, 1);

  const renderRow = (row: DiaryRow) => {
    const isPending = row.kind === 'pending';
    const totals = isPending ? row.totals : row.log.totals;
    const name = isPending
      ? row.pending.recipeName?.trim() || t('diary.entry.sourceBlend')
      : row.log.items.map(item => item.name).join(', ');
    const source = isPending ? 'blend' : row.log.source;
    const skipped = !isPending && row.log.status === 'skipped';
    const mismatch = !isPending && row.log.macroMismatch;
    const kcalText = formatCount(Math.round(totals.calories));
    const label = [
      t('diary.entry.a11y', {
        name,
        kcal: kcalText,
        protein: grams(totals.protein),
        carbs: grams(totals.carbs),
        fat: grams(totals.fat),
      }),
      skipped ? t('diary.entry.skipped') : null,
      isPending ? t('diary.entry.pendingSync') : null,
      mismatch ? t('diary.entry.macroMismatch') : null,
    ]
      .filter(Boolean)
      .join('. ');

    const editable = !isPending && isEditableSource(row.log.source);
    return (
      <SwipeToDeleteRow
        key={row.key}
        testID={`diary-row-${row.key}`}
        accessibilityLabel={label}
        onEdit={editable ? () => onEdit(row.log) : undefined}
        onDelete={
          isPending
            ? () => onDeletePending(row.pending.clientRequestId)
            : editable
              ? () => onDeleteFood(row.log)
              : undefined
        }
      >
        <View style={styles.row}>
          <Ionicons name={sourceIcon(source)} size={18} color={colors.brand.pulse} />
          <View style={styles.body}>
            <Text style={[styles.name, skipped && styles.nameSkipped]} numberOfLines={2}>
              {name}
            </Text>
            <Text style={styles.macros}>
              {t('diary.entry.macros', {
                protein: grams(totals.protein),
                carbs: grams(totals.carbs),
                fat: grams(totals.fat),
              })}
            </Text>
            {skipped || isPending ? (
              <View style={styles.badges}>
                {skipped ? (
                  <View style={styles.badge}>
                    <Text style={styles.badgeText}>{t('diary.entry.skipped')}</Text>
                  </View>
                ) : null}
                {isPending ? (
                  <View style={styles.badge} testID="diary-pending-badge">
                    <Text style={styles.badgeText}>{t('diary.entry.pendingSync')}</Text>
                  </View>
                ) : null}
              </View>
            ) : null}
            {mismatch ? (
              <View style={styles.warning}>
                <Ionicons name="alert-circle-outline" size={12} color={colors.feedback.warning} />
                <Text style={styles.warningText}>{t('diary.entry.macroMismatch')}</Text>
              </View>
            ) : null}
          </View>
          <Text style={styles.kcal}>{t('diary.entry.kcal', { value: kcalText })}</Text>
        </View>
      </SwipeToDeleteRow>
    );
  };

  return (
    <View style={{ gap: spacing['2xl'] }}>
      {groups.map(group => (
        <View key={group.mealSlot} style={styles.meal} testID={`diary-meal-${group.mealSlot}`}>
          <View style={styles.mealHeader}>
            <Text style={styles.mealTitle} accessibilityRole="header">
              {t(`diary.meals.${group.mealSlot}`)}
            </Text>
            <Pressable
              testID={`diary-add-${group.mealSlot}`}
              accessibilityRole="button"
              accessibilityLabel={t(`diary.addToMeal.${group.mealSlot}`)}
              onPress={() => onAdd(group.mealSlot)}
              style={styles.addButton}
            >
              <Ionicons name="add" size={20} color={colors.text.secondary} />
            </Pressable>
          </View>
          {group.rows.map(renderRow)}
        </View>
      ))}
    </View>
  );
}
