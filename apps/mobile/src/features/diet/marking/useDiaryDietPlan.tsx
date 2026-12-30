// apps/mobile/src/features/diet/marking/useDiaryDietPlan.tsx
// CP-N3.3 (Tarefa 4, M14) — A dieta dentro do Diário, montada aqui para o
// Diário não depender das regras da dieta:
//
// • renderPlanned(mealSlot): "Planejado" de cada refeição da dieta daquele
//   slot ainda sem marcação, com "Marcar" (o toque marca a opção do toque,
//   inteira). FORA dos anéis, do resumo e do dayHasFood: só a marcação vira
//   registro (o servidor ou a fila), nunca o planejado.
// • dietRow(row): linha do Diário que é marcação da dieta (registro
//   diet_plan do servidor ou marcação da fila) → selos de opção/porção/estado
//   e o toque que abre a folha (porção, trocar opção, comi diferente, pulei,
//   desmarcar). Marcação de uma versão anterior da dieta (refeição que não
//   está mais no dia) abre a folha só com o que dá para fazer sem a opção.
// • sheet: a folha de marcação (uma só, nunca Modal sobre Modal).
// CP-N4.1 — `readOnly` (dia fora da janela de escrita): os selos continuam;
// "Planejado", folha e desmarcar somem.
// Dias passados: o dia vem do servidor (a dieta daquele dia), dentro da
// janela de marcação (fora dela o servidor recusa e a folha explica).

import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import {
  borderRadius,
  fontSizes,
  fonts,
  fontWeights,
  sizes,
  spacing,
  textLines,
  type LocalDate,
  type MealSlot,
  surface,
} from '@blendi/shared';

import type { DiaryDietRowInfo } from '../../../components/diary/DiaryMealsSection';
import type { DiaryRow } from '../../diary/diaryDay.utils';
import { useAppTranslation } from '../../../hooks/useAppTranslation';
import { useColors } from '../../../hooks/useColors';
import { AppIcon } from '../../../components/surface/icons';
import type { TrackStackNavigationProp } from '../../../navigation/types';
import { useDietFormat } from '../hooks/useDietFormat';
import { useDietPaywall } from '../hooks/useDietPaywall';
import { getPendingLogs } from '../../../utils/pendingBlends.utils';
import { DietMarkSheet } from './DietMarkSheet';
import { dayMarkFromFoodLog, type DietDayMealView } from './dietDayView';
import { useDietDayView } from './useDietDay';
import { useDietMarkTexts } from './useDietMarkTexts';
import { useDietMealMarker } from './useDietMealMarker';

export interface DiaryDietPlan {
  renderPlanned: (mealSlot: MealSlot) => ReactNode;
  dietRow: (row: DiaryRow) => DiaryDietRowInfo | null;
  sheet: ReactNode;
  /** Deslizar uma marcação da fila: desmarca a refeição no dia (fila e servidor). */
  unmarkPending: (clientRequestId: string) => void;
}

/** O mínimo que o desmarcar usa (id da refeição; a do servidor é lida do cache na hora). */
function unmarkOnlyView(mealId: string): DietDayMealView {
  return {
    meal: {
      id: mealId,
      name: '',
      time: null,
      mealSlot: 'other',
      inDayType: false,
      referenceOptionId: '',
      lastEatenOptionId: null,
      tapOptionId: '',
      options: [],
      mark: null,
    },
    tapOption: null,
    mark: null,
    serverMark: null,
  };
}

/** Linha do Diário sem a refeição no dia (versão anterior): só a marcação, sem opções. */
function orphanView(row: DiaryRow): DietDayMealView | null {
  if (row.kind !== 'food') return null;
  const mark = dayMarkFromFoodLog(row.log);
  if (!mark || !row.log.dietMealId) return null;
  return {
    meal: {
      id: row.log.dietMealId,
      name: row.log.items.map(item => item.name).join(', '),
      time: null,
      mealSlot: row.log.mealSlot,
      inDayType: true,
      // Sem a refeição na versão do dia: sem opção de referência/toque (a folha não oferece opções).
      referenceOptionId: mark.optionId ?? '',
      lastEatenOptionId: null,
      tapOptionId: mark.optionId ?? '',
      options: [],
      mark,
    },
    tapOption: null,
    mark: { phase: 'server', ...mark, pendingClientRequestId: null },
    serverMark: mark,
  };
}

export function useDiaryDietPlan(date: LocalDate, today: LocalDate, { readOnly = false }: { readOnly?: boolean } = {}): DiaryDietPlan {
  const colors = useColors();
  const { t } = useAppTranslation();
  const { formatKcal, formatMealTime } = useDietFormat();
  const texts = useDietMarkTexts();
  const marker = useDietMealMarker();
  const paywall = useDietPaywall();
  const navigation = useNavigation<TrackStackNavigationProp<'TrackMain'>>();
  const { view } = useDietDayView(date, { fetchWithoutActivePlan: date !== today });
  const [sheetMealId, setSheetMealId] = useState<string | null>(null);
  const [orphan, setOrphan] = useState<DietDayMealView | null>(null);

  const styles = StyleSheet.create({
    planned: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.lg,
      paddingVertical: spacing.md,
      paddingHorizontal: spacing.lg,
      borderRadius: surface.inner.radiusSm,
      borderWidth: sizes.hairline,
      borderStyle: 'dashed',
      borderColor: colors.surface.dashed,
    },
    body: { flex: 1, gap: spacing.xs },
    label: { color: colors.text.secondary, fontFamily: fonts.body, fontSize: fontSizes.xs },
    name: { color: colors.text.primary, fontFamily: fonts.body, fontSize: fontSizes.md },
    markButton: {
      minHeight: sizes.touchTarget,
      paddingHorizontal: spacing.lg,
      borderRadius: borderRadius.full,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.surface.accentBg,
    },
    markText: {
      color: colors.surface.accentText,
      fontFamily: fonts.body,
      fontSize: fontSizes.sm,
      fontWeight: fontWeights.bold,
    },
  });

  const byId = useMemo(
    () => new Map((view?.meals ?? []).map(meal => [meal.meal.id, meal])),
    [view]
  );
  const sheetView = orphan ?? (sheetMealId ? (byId.get(sheetMealId) ?? null) : null);

  const openSheet = useCallback((mealView: DietDayMealView, isOrphan: boolean) => {
    setOrphan(isOrphan ? mealView : null);
    setSheetMealId(mealView.meal.id);
  }, []);
  const closeSheet = useCallback(() => {
    setSheetMealId(null);
    setOrphan(null);
  }, []);

  const renderPlanned = useCallback(
    (mealSlot: MealSlot): ReactNode => {
      if (!view || readOnly) return null;
      const planned = view.meals.filter(
        meal =>
          meal.meal.inDayType &&
          meal.meal.mealSlot === mealSlot &&
          (meal.mark === null || (meal.mark.phase === 'sending' && !meal.serverMark))
      );
      if (planned.length === 0) return null;
      return planned.map(meal => {
        const time = formatMealTime(meal.meal.time);
        const sending = meal.mark?.phase === 'sending';
        const kcal = meal.tapOption?.totals
          ? t('dietMark.kcal', { value: formatKcal(meal.tapOption.totals.calories) })
          : null;
        return (
          <View
            key={`planned-${meal.meal.id}`}
            style={styles.planned}
            testID={`diary-planned-${meal.meal.id}`}
            accessible
            accessibilityRole="button"
            accessibilityLabel={texts.rowA11y(meal)}
            accessibilityState={{ busy: sending }}
            accessibilityActions={[
              { name: 'activate', label: t('dietMark.actions.mark') },
              { name: 'more', label: t('dietMark.actions.more') },
            ]}
            onAccessibilityAction={event => {
              if (event.nativeEvent.actionName === 'activate') marker.tap(meal, date);
              else openSheet(meal, false);
            }}
          >
            <AppIcon name="topicDiet" size={sizes.iconMd} color={colors.text.secondary} />
            <Pressable
              style={styles.body}
              onLongPress={() => openSheet(meal, false)}
              accessibilityElementsHidden
            >
              <Text style={styles.label}>
                {[t('dietToday.planned'), time, kcal].filter(Boolean).join(t('dietMark.separator'))}
              </Text>
              <Text style={styles.name} numberOfLines={textLines.double}>
                {meal.meal.name}
              </Text>
            </Pressable>
            <Pressable
              testID={`diary-planned-${meal.meal.id}-mark`}
              accessibilityRole="button"
              accessibilityLabel={t('dietMark.actions.mark')}
              disabled={sending}
              onPress={() => marker.tap(meal, date)}
              style={styles.markButton}
            >
              <Text style={styles.markText}>
                {sending ? t('dietMark.status.sending') : t('dietMark.actions.mark')}
              </Text>
            </Pressable>
          </View>
        );
      });
    },
    [colors, date, formatKcal, formatMealTime, marker, openSheet, readOnly, styles, t, texts, view]
  );

  const dietRow = useCallback(
    (row: DiaryRow): DiaryDietRowInfo | null => {
      let mealId: string | null = null;
      if (row.kind === 'food') {
        if (row.log.source !== 'diet_plan') return null;
        mealId = row.log.dietMealId ?? null;
      } else if (row.pending.type === 'diet_meal') {
        mealId = row.pending.mealId;
      }
      if (!mealId) return null;
      const known = byId.get(mealId);
      const mealView = known?.mark ? known : orphanView(row);
      if (!mealView?.mark) return null;
      return {
        badges: [texts.markStateText(mealView, mealView.mark)],
        // Leitor de tela: pontuação do idioma, sem o " · " visual.
        a11y: texts.markStateA11y(mealView, mealView.mark),
        ...(readOnly
          ? {}
          : { onPress: () => openSheet(mealView, mealView !== known), onUnmark: () => marker.unmark(mealView, date) }),
        busy: mealView.mark.phase === 'sending',
      };
    },
    [byId, date, marker, openSheet, readOnly, texts]
  );

  const sheet = readOnly ? null : (
    <DietMarkSheet
      visible={sheetView !== null}
      view={sheetView}
      localDate={date}
      marker={marker}
      onClose={closeSheet}
      onDeviate={(mealView, localDate) =>
        navigation.navigate('DietDeviation', {
          localDate,
          mealId: mealView.meal.id,
          optionId: mealView.mark?.optionId ?? mealView.tapOption?.id ?? null,
        })
      }
      onLockedOption={paywall.openProFeaturePaywall}
      testID="diary-diet-sheet"
    />
  );

  const unmarkPending = useCallback(
    (clientRequestId: string) => {
      const id = clientRequestId.toLowerCase();
      const item = getPendingLogs().find(entry => entry.type === 'diet_meal' && entry.clientRequestId === id);
      if (item?.type !== 'diet_meal') return;
      marker.unmark(byId.get(item.mealId) ?? unmarkOnlyView(item.mealId), date);
    },
    [byId, date, marker],
  );

  return { renderPlanned, dietRow, sheet, unmarkPending };
}
